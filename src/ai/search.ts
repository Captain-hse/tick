import { BOARD_SIZE, checkWinner, cloneBoard } from '../game/rules';
import type { CellValue, Coord, Difficulty, Player } from '../types';
import {
  evaluateForPlayer,
  evaluateNormalizedForX,
  normalizeEvalForX,
  scoreMoveHeuristic,
  WIN_SCORE,
} from './eval';
import {
  analyzeMoveThreats,
  findImmediateWins,
  findOpenThreeBlocks,
  findTacticalForkMove,
  findVCF,
  isWinningMove,
} from './vcf';
import {
  computeHash,
  TranspositionTable,
  TT_EXACT,
  TT_LOWER,
  TT_UPPER,
  xorCell,
  xorTurn,
  type ZobristHash,
} from './zobrist';

export interface SearchResult {
  bestMove: Coord | null;
  evalScore: number;
  depth: number;
  isForcedWin?: boolean;
}

export interface EvalResult {
  evalScore: number;
  depth: number;
  isForcedWin?: boolean;
}

interface SearchContext {
  deadlineMs: number;
  timedOut: boolean;
  nodes: number;
  tt: TranspositionTable;
  maxBranchRoot: number;
  maxBranchInner: number;
}

interface ScoredMove {
  row: number;
  col: number;
  idx: number;
  score: number;
}

const CENTER_OPENINGS: readonly Coord[] = [
  { row: 3, col: 3 }, // d4
  { row: 3, col: 4 }, // e4
  { row: 4, col: 3 }, // d5
  { row: 4, col: 4 }, // e5
];

const sharedTT = new TranspositionTable(1 << 16);

function flip(player: Player): Player {
  return player === 'X' ? 'O' : 'X';
}

function toEvalForX(scoreForPlayer: number, player: Player): number {
  const rawForX = player === 'X' ? scoreForPlayer : -scoreForPlayer;
  return normalizeEvalForX(rawForX);
}

function isBoardEmpty(board: CellValue[][]): boolean {
  for (let r = 0; r < BOARD_SIZE; r++) {
    for (let c = 0; c < BOARD_SIZE; c++) {
      if (board[r][c] !== null) return false;
    }
  }
  return true;
}

/**
 * Generates candidate empty cells within Chebyshev distance 2 of occupied stones,
 * ordered by TT best move first and scoreMoveHeuristic descending.
 */
export function generateCandidates(
  board: CellValue[][],
  player: Player,
  ttBestMove: number,
  maxCount: number,
): ScoredMove[] {
  const seen = new Uint8Array(BOARD_SIZE * BOARD_SIZE);
  const moves: ScoredMove[] = [];

  for (let r = 0; r < BOARD_SIZE; r++) {
    for (let c = 0; c < BOARD_SIZE; c++) {
      if (board[r][c] === null) continue;
      const rMin = Math.max(0, r - 2);
      const rMax = Math.min(BOARD_SIZE - 1, r + 2);
      const cMin = Math.max(0, c - 2);
      const cMax = Math.min(BOARD_SIZE - 1, c + 2);

      for (let nr = rMin; nr <= rMax; nr++) {
        for (let nc = cMin; nc <= cMax; nc++) {
          const idx = nr * BOARD_SIZE + nc;
          if (board[nr][nc] === null && seen[idx] === 0) {
            seen[idx] = 1;
            const bonus = idx === ttBestMove ? 10_000_000 : 0;
            moves.push({
              row: nr,
              col: nc,
              idx,
              score: bonus + scoreMoveHeuristic(board, nr, nc, player),
            });
          }
        }
      }
    }
  }

  moves.sort((a, b) => b.score - a.score);
  if (moves.length > maxCount) {
    moves.length = maxCount;
  }
  return moves;
}

function negamax(
  board: CellValue[][],
  sideToMove: Player,
  depth: number,
  ply: number,
  alpha: number,
  beta: number,
  hash: ZobristHash,
  ctx: SearchContext,
): number {
  ctx.nodes++;
  if ((ctx.nodes & 511) === 0 && Date.now() >= ctx.deadlineMs) {
    ctx.timedOut = true;
    return 0;
  }

  const origAlpha = alpha;
  const ttEntry = ctx.tt.get(hash);
  let ttBestMove = -1;

  if (ttEntry !== null) {
    ttBestMove = ttEntry.bestMove;
    if (ttEntry.depth >= depth) {
      if (ttEntry.flag === TT_EXACT) return ttEntry.score;
      if (ttEntry.flag === TT_LOWER && ttEntry.score >= beta) return ttEntry.score;
      if (ttEntry.flag === TT_UPPER && ttEntry.score <= alpha) return ttEntry.score;
    }
  }

  if (depth <= 0) {
    return evaluateForPlayer(board, sideToMove);
  }

  const maxBranch = ply === 0 ? ctx.maxBranchRoot : ctx.maxBranchInner;
  const candidates = generateCandidates(board, sideToMove, ttBestMove, maxBranch);
  if (candidates.length === 0) {
    return 0;
  }

  // Fast check for immediate 5-in-a-row win
  for (let i = 0; i < candidates.length; i++) {
    const m = candidates[i];
    if (isWinningMove(board, m.row, m.col, sideToMove)) {
      const winVal = WIN_SCORE - ply;
      ctx.tt.set(hash, depth, winVal, TT_EXACT, m.idx);
      return winVal;
    }
  }

  const opp = flip(sideToMove);
  let bestScore = -WIN_SCORE * 2;
  let bestMoveIdx = candidates[0].idx;

  for (let i = 0; i < candidates.length; i++) {
    const m = candidates[i];
    board[m.row][m.col] = sideToMove;
    xorCell(hash, m.row, m.col, sideToMove);
    xorTurn(hash);

    const score = -negamax(board, opp, depth - 1, ply + 1, -beta, -alpha, hash, ctx);

    xorTurn(hash);
    xorCell(hash, m.row, m.col, sideToMove);
    board[m.row][m.col] = null;

    if (ctx.timedOut) {
      return 0;
    }

    if (score > bestScore) {
      bestScore = score;
      bestMoveIdx = m.idx;
    }
    if (score > alpha) {
      alpha = score;
    }
    if (alpha >= beta) {
      break;
    }
  }

  let flag = TT_EXACT;
  if (bestScore <= origAlpha) {
    flag = TT_UPPER;
  } else if (bestScore >= beta) {
    flag = TT_LOWER;
  }
  ctx.tt.set(hash, depth, bestScore, flag, bestMoveIdx);

  return bestScore;
}

function iterativeDeepeningSearch(
  board: CellValue[][],
  player: Player,
  rootCandidates: ScoredMove[],
  maxDepth: number,
  budgetMs: number,
  maxBranchRoot: number,
  maxBranchInner: number,
): SearchResult {
  const startMs = Date.now();
  const deadlineMs = startMs + budgetMs;

  sharedTT.clear();
  const ctx: SearchContext = {
    deadlineMs,
    timedOut: false,
    nodes: 0,
    tt: sharedTT,
    maxBranchRoot,
    maxBranchInner,
  };

  const hash = computeHash(board, player);
  const opp = flip(player);

  let bestMove: Coord = { row: rootCandidates[0].row, col: rootCandidates[0].col };
  let bestScore = evaluateForPlayer(board, player);
  let completedDepth = 0;

  // Order list that gets promoted with PV best move each iteration
  const ordered = [...rootCandidates];

  for (let depth = 1; depth <= maxDepth; depth++) {
    if (depth > 1 && Date.now() >= deadlineMs) break;

    ctx.timedOut = false;
    let alpha = -WIN_SCORE * 2;
    const beta = WIN_SCORE * 2;
    let iterBestScore = -WIN_SCORE * 2;
    let iterBestIdx = 0;

    for (let i = 0; i < ordered.length; i++) {
      const m = ordered[i];
      board[m.row][m.col] = player;
      xorCell(hash, m.row, m.col, player);
      xorTurn(hash);

      let score: number;
      if (depth === 1) {
        score = -evaluateForPlayer(board, opp);
      } else {
        score = -negamax(board, opp, depth - 1, 1, -beta, -alpha, hash, ctx);
      }

      xorTurn(hash);
      xorCell(hash, m.row, m.col, player);
      board[m.row][m.col] = null;

      if (ctx.timedOut) break;

      if (score > iterBestScore) {
        iterBestScore = score;
        iterBestIdx = i;
      }
      if (score > alpha) {
        alpha = score;
      }
    }

    if (ctx.timedOut) break;

    completedDepth = depth;
    bestScore = iterBestScore;
    const chosen = ordered[iterBestIdx];
    bestMove = { row: chosen.row, col: chosen.col };

    // Promote PV move to front for next iteration
    if (iterBestIdx > 0) {
      ordered.splice(iterBestIdx, 1);
      ordered.unshift(chosen);
    }

    // Early exit if forced win/loss found
    if (Math.abs(bestScore) >= WIN_SCORE * 0.5) {
      break;
    }
  }

  return {
    bestMove,
    evalScore: toEvalForX(bestScore, player),
    depth: Math.max(1, completedDepth),
    isForcedWin: bestScore >= WIN_SCORE * 0.5 ? true : undefined,
  };
}

function pickBestMoveByHeuristic(
  board: CellValue[][],
  cells: Coord[],
  player: Player,
): Coord {
  let best = cells[0];
  let bestVal = -Infinity;
  for (const c of cells) {
    const val = scoreMoveHeuristic(board, c.row, c.col, player);
    if (val > bestVal) {
      bestVal = val;
      best = c;
    }
  }
  return best;
}

/**
 * Computes the best move for `player` at the requested difficulty level.
 * `evalScore` is ALWAYS from X's perspective in [-1000, 1000].
 */
export function computeBestMove(
  board: CellValue[][],
  player: Player,
  difficulty: Difficulty,
): SearchResult {
  const workBoard = cloneBoard(board);
  const terminal = checkWinner(workBoard);
  if (terminal.winner !== null) {
    const evalScore =
      terminal.winner === 'X' ? 1000 : terminal.winner === 'O' ? -1000 : 0;
    return { bestMove: null, evalScore, depth: 0 };
  }

  // Empty board -> play one of the 4 center squares (d4/e4/d5/e5)
  if (isBoardEmpty(workBoard)) {
    const pick = CENTER_OPENINGS[Math.floor(Math.random() * CENTER_OPENINGS.length)];
    return {
      bestMove: { row: pick.row, col: pick.col },
      evalScore: 0,
      depth: 1,
    };
  }

  const opp = flip(player);

  // 1. Immediate 5-in-a-row win (all difficulties see this)
  const myWins = findImmediateWins(workBoard, player);
  if (myWins.length > 0) {
    return {
      bestMove: myWins[0],
      evalScore: player === 'X' ? 1000 : -1000,
      depth: 1,
      isForcedWin: true,
    };
  }

  // Novice: depth 1 + slight noise (does not always block threats perfectly)
  if (difficulty === 'novice') {
    const candidates = generateCandidates(workBoard, player, -1, 16);
    if (candidates.length === 0) {
      return { bestMove: null, evalScore: 0, depth: 0 };
    }

    let bestMove = candidates[0];
    let bestNoisyScore = -Infinity;
    let trueBestScore = 0;

    for (const m of candidates) {
      workBoard[m.row][m.col] = player;
      const rawScore = -evaluateForPlayer(workBoard, opp);
      workBoard[m.row][m.col] = null;

      // Slight noise (~600) so novice plays plausible moves with occasional inaccuracies
      const noise = (Math.random() - 0.5) * 1200;
      const noisyScore = rawScore + noise;
      if (noisyScore > bestNoisyScore) {
        bestNoisyScore = noisyScore;
        bestMove = m;
        trueBestScore = rawScore;
      }
    }

    return {
      bestMove: { row: bestMove.row, col: bestMove.col },
      evalScore: toEvalForX(trueBestScore, player),
      depth: 1,
    };
  }

  // 2. Block opponent's immediate 5-in-a-row threat (amateur, master, grandmaster)
  const oppWins = findImmediateWins(workBoard, opp);
  if (oppWins.length > 0) {
    const block = pickBestMoveByHeuristic(workBoard, oppWins, player);
    workBoard[block.row][block.col] = player;
    const evalAfter = evaluateNormalizedForX(workBoard, opp);
    workBoard[block.row][block.col] = null;
    return {
      bestMove: block,
      evalScore: oppWins.length >= 2 ? (opp === 'X' ? 1000 : -1000) : evalAfter,
      depth: 1,
    };
  }

  // 3. Tactical winning sequences (VCF / forks)
  if (difficulty === 'grandmaster') {
    const vcfDeadline = Date.now() + 110;
    const vcfMove = findVCF(workBoard, player, 10, vcfDeadline);
    if (vcfMove !== null) {
      return {
        bestMove: vcfMove,
        evalScore: player === 'X' ? 1000 : -1000,
        depth: 6,
        isForcedWin: true,
      };
    }
  } else if (difficulty === 'master') {
    const vcfDeadline = Date.now() + 50;
    const vcfMove = findVCF(workBoard, player, 4, vcfDeadline);
    if (vcfMove !== null) {
      return {
        bestMove: vcfMove,
        evalScore: player === 'X' ? 1000 : -1000,
        depth: 4,
        isForcedWin: true,
      };
    }
  }

  // Immediate open4 / fork check for amateur+ (before defending opponent's open3)
  const forkMove = findTacticalForkMove(workBoard, player);
  if (forkMove !== null) {
    const profile = analyzeMoveThreats(workBoard, forkMove.row, forkMove.col, player);
    if (profile.open4Count >= 1 || profile.fourDefenseCells.length >= 2) {
      return {
        bestMove: forkMove,
        evalScore: player === 'X' ? 1000 : -1000,
        depth: 2,
        isForcedWin: true,
      };
    }
    if (difficulty !== 'amateur') {
      // 4+3 fork for master/grandmaster
      return {
        bestMove: forkMove,
        evalScore: player === 'X' ? 1000 : -1000,
        depth: 3,
        isForcedWin: true,
      };
    }
  }

  // 4. Urgent defense against opponent's open 3
  const oppOpen3Blocks = findOpenThreeBlocks(workBoard, opp);

  const rootMax = difficulty === 'grandmaster' ? 16 : difficulty === 'master' ? 14 : 12;
  let rootCandidates = generateCandidates(workBoard, player, -1, rootMax);
  if (rootCandidates.length === 0) {
    return { bestMove: null, evalScore: 0, depth: 0 };
  }

  if (oppOpen3Blocks.length > 0) {
    const blockSet = new Set(oppOpen3Blocks.map((c) => c.row * BOARD_SIZE + c.col));

    // Allow counter-4 forcing moves on master/grandmaster alongside direct open-3 blocks
    const filtered: ScoredMove[] = [];
    for (const c of oppOpen3Blocks) {
      const idx = c.row * BOARD_SIZE + c.col;
      filtered.push({
        row: c.row,
        col: c.col,
        idx,
        score: scoreMoveHeuristic(workBoard, c.row, c.col, player) + 50_000,
      });
    }

    if (difficulty === 'master' || difficulty === 'grandmaster') {
      for (const m of rootCandidates) {
        if (blockSet.has(m.idx)) continue;
        const p = analyzeMoveThreats(workBoard, m.row, m.col, player);
        if (p.fourDefenseCells.length >= 1) {
          filtered.push(m);
        }
      }
    }

    filtered.sort((a, b) => b.score - a.score);
    rootCandidates = filtered;
  }

  // 5. Iterative Deepening Negamax Alpha-Beta per difficulty
  if (difficulty === 'amateur') {
    return iterativeDeepeningSearch(workBoard, player, rootCandidates, 2, 120, 12, 10);
  }

  if (difficulty === 'master') {
    return iterativeDeepeningSearch(workBoard, player, rootCandidates, 4, 240, 14, 11);
  }

  // grandmaster: depth 4-6 within <= 420ms total budget (leaving headroom under 450ms)
  return iterativeDeepeningSearch(workBoard, player, rootCandidates, 6, 310, 16, 12);
}

/**
 * Evaluates a position and returns evalScore ALWAYS from X's perspective in [-1000, 1000].
 * Runs a fast 2-ply alpha-beta search so blockable threats show realistic advantages
 * rather than saturating to ±1000, while unstoppable threats/forks report forced wins.
 */
export function computeEval(board: CellValue[][], nextPlayer: Player): EvalResult {
  const workBoard = cloneBoard(board);
  const terminal = checkWinner(workBoard);
  if (terminal.winner !== null) {
    const evalScore =
      terminal.winner === 'X' ? 1000 : terminal.winner === 'O' ? -1000 : 0;
    return { evalScore, depth: 0, isForcedWin: terminal.winner !== 'draw' };
  }

  if (isBoardEmpty(workBoard)) {
    return { evalScore: 0, depth: 0 };
  }

  // Immediate 5-in-a-row win for side to move
  if (findImmediateWins(workBoard, nextPlayer).length > 0) {
    return {
      evalScore: nextPlayer === 'X' ? 1000 : -1000,
      depth: 1,
      isForcedWin: true,
    };
  }

  const opp = flip(nextPlayer);
  const oppWins = findImmediateWins(workBoard, opp);

  // Opponent threatens 2+ winning squares -> unstoppable forced loss
  if (oppWins.length >= 2) {
    return {
      evalScore: opp === 'X' ? 1000 : -1000,
      depth: 1,
      isForcedWin: true,
    };
  }

  let candidates: ScoredMove[];
  if (oppWins.length === 1) {
    // Only legal defense is blocking opponent's 4; search resulting position after block
    const blk = oppWins[0];
    candidates = [
      {
        row: blk.row,
        col: blk.col,
        idx: blk.row * BOARD_SIZE + blk.col,
        score: 1_000_000,
      },
    ];
  } else {
    // Check if side to move has an unstoppable immediate open-4 or double-4 fork
    const forkMove = findTacticalForkMove(workBoard, nextPlayer);
    if (forkMove !== null) {
      const profile = analyzeMoveThreats(workBoard, forkMove.row, forkMove.col, nextPlayer);
      if (profile.open4Count >= 1 || profile.fourDefenseCells.length >= 2) {
        return {
          evalScore: nextPlayer === 'X' ? 1000 : -1000,
          depth: 2,
          isForcedWin: true,
        };
      }
    }
    candidates = generateCandidates(workBoard, nextPlayer, -1, 10);
  }

  if (candidates.length === 0) {
    return { evalScore: evaluateNormalizedForX(workBoard, nextPlayer), depth: 0 };
  }

  const res = iterativeDeepeningSearch(workBoard, nextPlayer, candidates, 2, 35, 10, 8);
  return {
    evalScore: res.evalScore,
    depth: res.depth,
    isForcedWin: res.isForcedWin,
  };
}
