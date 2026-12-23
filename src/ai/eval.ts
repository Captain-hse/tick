import { BOARD_SIZE, WIN_LENGTH } from '../game/rules';
import type { CellValue, Coord, Player } from '../types';

export const WIN_SCORE = 1_000_000;

const WEIGHT_FIVE = 1_000_000;
const WEIGHT_OPEN4 = 120_000;
const WEIGHT_CLOSED4 = 14_000;
const WEIGHT_BROKEN4 = 12_500;
const WEIGHT_OPEN3 = 5_200;
const WEIGHT_BROKEN_OPEN3 = 4_200;
const WEIGHT_CLOSED3 = 480;
const WEIGHT_OPEN2 = 210;
const WEIGHT_CLOSED2 = 38;

const DEFENSE_MULTIPLIER = 1.15;

// Precompute all lines of length >= 5 across the 4 axes (automatically discards dead <5 diagonals)
interface LineDef {
  rows: Uint8Array;
  cols: Uint8Array;
  length: number;
}

function buildLines(): LineDef[] {
  const result: LineDef[] = [];
  const push = (coords: Coord[]) => {
    if (coords.length < WIN_LENGTH) return;
    const rows = new Uint8Array(coords.length);
    const cols = new Uint8Array(coords.length);
    for (let i = 0; i < coords.length; i++) {
      rows[i] = coords[i].row;
      cols[i] = coords[i].col;
    }
    result.push({ rows, cols, length: coords.length });
  };

  // Horizontal
  for (let r = 0; r < BOARD_SIZE; r++) {
    const line: Coord[] = [];
    for (let c = 0; c < BOARD_SIZE; c++) line.push({ row: r, col: c });
    push(line);
  }
  // Vertical
  for (let c = 0; c < BOARD_SIZE; c++) {
    const line: Coord[] = [];
    for (let r = 0; r < BOARD_SIZE; r++) line.push({ row: r, col: c });
    push(line);
  }
  // Main diagonals
  for (let sr = 0; sr < BOARD_SIZE; sr++) {
    const line: Coord[] = [];
    for (let r = sr, c = 0; r < BOARD_SIZE && c < BOARD_SIZE; r++, c++) {
      line.push({ row: r, col: c });
    }
    push(line);
  }
  for (let sc = 1; sc < BOARD_SIZE; sc++) {
    const line: Coord[] = [];
    for (let r = 0, c = sc; r < BOARD_SIZE && c < BOARD_SIZE; r++, c++) {
      line.push({ row: r, col: c });
    }
    push(line);
  }
  // Anti-diagonals
  for (let sc = 0; sc < BOARD_SIZE; sc++) {
    const line: Coord[] = [];
    for (let r = 0, c = sc; r < BOARD_SIZE && c >= 0; r++, c--) {
      line.push({ row: r, col: c });
    }
    push(line);
  }
  for (let sr = 1; sr < BOARD_SIZE; sr++) {
    const line: Coord[] = [];
    for (let r = sr, c = BOARD_SIZE - 1; r < BOARD_SIZE && c >= 0; r++, c--) {
      line.push({ row: r, col: c });
    }
    push(line);
  }

  return result;
}

const EVAL_LINES: readonly LineDef[] = buildLines();

// Center positional bonus table (higher near d4/d5/e4/e5)
const CENTER_BONUS: number[][] = Array.from({ length: BOARD_SIZE }, (_, r) =>
  Array.from({ length: BOARD_SIZE }, (_, c) => {
    const dist = Math.abs(r - 3.5) + Math.abs(c - 3.5);
    return Math.round(Math.max(0, 26 - dist * 3.5));
  }),
);

// Reusable line buffer (0 = empty, 1 = player, 2 = opponent)
const lineBuf = new Uint8Array(BOARD_SIZE);

function scoreLineForPlayer(len: number): {
  score: number;
  hasFive: boolean;
  open4Count: number;
  closed4Count: number;
  open3Count: number;
} {
  let score = 0;
  let hasFive = false;
  let open4Count = 0;
  let closed4Count = 0;
  let open3Count = 0;

  // Split line into contiguous segments without opponent stones (2)
  let segStart = 0;
  while (segStart < len) {
    while (segStart < len && lineBuf[segStart] === 2) segStart++;
    if (segStart >= len) break;
    let segEnd = segStart;
    while (segEnd < len && lineBuf[segEnd] !== 2) segEnd++;
    const segLen = segEnd - segStart;

    // Discard dead segments shorter than 5 cells (cannot ever form 5-in-a-row)
    if (segLen >= WIN_LENGTH) {
      let i = segStart;
      while (i < segEnd) {
        if (lineBuf[i] !== 1) {
          i++;
          continue;
        }
        const runStart = i;
        while (i < segEnd && lineBuf[i] === 1) i++;
        const runEnd = i - 1;
        const runLen = runEnd - runStart + 1;

        if (runLen >= WIN_LENGTH) {
          hasFive = true;
          score += WEIGHT_FIVE;
          continue;
        }

        const leftOpen = runStart > segStart && lineBuf[runStart - 1] === 0;
        const rightOpen = runEnd < segEnd - 1 && lineBuf[runEnd + 1] === 0;
        const openEnds = (leftOpen ? 1 : 0) + (rightOpen ? 1 : 0);

        if (runLen === 4) {
          if (openEnds === 2) {
            open4Count++;
            score += WEIGHT_OPEN4;
          } else if (openEnds === 1) {
            closed4Count++;
            score += WEIGHT_CLOSED4;
          }
        } else if (runLen === 3) {
          if (openEnds === 2) {
            // Check if at least 6 cells available around it for a true open 3 (can become open 4)
            const leftSpace = runStart - segStart;
            const rightSpace = segEnd - 1 - runEnd;
            if (leftSpace + rightSpace >= 3 && (leftSpace >= 2 || rightSpace >= 2)) {
              open3Count++;
              score += WEIGHT_OPEN3;
            } else {
              score += WEIGHT_CLOSED3;
            }
          } else if (openEnds === 1) {
            score += WEIGHT_CLOSED3;
          }
        } else if (runLen === 2) {
          if (openEnds === 2) {
            score += WEIGHT_OPEN2;
          } else if (openEnds === 1) {
            score += WEIGHT_CLOSED2;
          }
        }
      }

      // Detect gapped (broken) 4s and broken open 3s inside this non-dead segment
      // Broken 4: 5-window with 4 stones and 1 internal gap (e.g. 11101, 11011, 10111)
      for (let w = segStart; w <= segEnd - 5; w++) {
        if (lineBuf[w] === 1 && lineBuf[w + 4] === 1) {
          const sum =
            lineBuf[w] +
            lineBuf[w + 1] +
            lineBuf[w + 2] +
            lineBuf[w + 3] +
            lineBuf[w + 4];
          if (sum === 4) {
            // Ensure this isn't already part of a contiguous 4 or 5
            const leftExt = w > segStart && lineBuf[w - 1] === 1;
            const rightExt = w + 5 < segEnd && lineBuf[w + 5] === 1;
            if (!leftExt && !rightExt) {
              closed4Count++;
              score += WEIGHT_BROKEN4;
            }
          }
        }
      }

      // Broken open 3: 6-window 0 1 0 1 1 0 or 0 1 1 0 1 0
      for (let w = segStart; w <= segEnd - 6; w++) {
        if (lineBuf[w] === 0 && lineBuf[w + 5] === 0) {
          const a = lineBuf[w + 1];
          const b = lineBuf[w + 2];
          const c = lineBuf[w + 3];
          const d = lineBuf[w + 4];
          if (a === 1 && d === 1 && b + c === 1) {
            open3Count++;
            score += WEIGHT_BROKEN_OPEN3;
          }
        }
      }
    }

    segStart = segEnd + 1;
  }

  return { score, hasFive, open4Count, closed4Count, open3Count };
}

export interface RawEval {
  scoreX: number;
  scoreO: number;
  xWin: boolean;
  oWin: boolean;
}

export function evaluateBoardRaw(board: CellValue[][]): RawEval {
  let scoreX = 0;
  let scoreO = 0;
  let xWin = false;
  let oWin = false;
  let xOpen4 = 0;
  let xClosed4 = 0;
  let xOpen3 = 0;
  let oOpen4 = 0;
  let oClosed4 = 0;
  let oOpen3 = 0;

  for (let li = 0; li < EVAL_LINES.length; li++) {
    const line = EVAL_LINES[li];
    const len = line.length;
    let hasX = false;
    let hasO = false;

    for (let i = 0; i < len; i++) {
      const cell = board[line.rows[i]][line.cols[i]];
      if (cell === 'X') {
        lineBuf[i] = 1;
        hasX = true;
      } else if (cell === 'O') {
        lineBuf[i] = 2;
        hasO = true;
      } else {
        lineBuf[i] = 0;
      }
    }

    if (hasX) {
      const resX = scoreLineForPlayer(len);
      scoreX += resX.score;
      if (resX.hasFive) xWin = true;
      xOpen4 += resX.open4Count;
      xClosed4 += resX.closed4Count;
      xOpen3 += resX.open3Count;
    }

    if (hasO) {
      // Flip 1 <-> 2 in lineBuf for O
      for (let i = 0; i < len; i++) {
        const v = lineBuf[i];
        lineBuf[i] = v === 1 ? 2 : v === 2 ? 1 : 0;
      }
      const resO = scoreLineForPlayer(len);
      scoreO += resO.score;
      if (resO.hasFive) oWin = true;
      oOpen4 += resO.open4Count;
      oClosed4 += resO.closed4Count;
      oOpen3 += resO.open3Count;
    }
  }

  // Fork bonuses (double threats)
  if (xClosed4 >= 2 || (xClosed4 >= 1 && xOpen3 >= 1)) scoreX += 45_000;
  else if (xOpen3 >= 2) scoreX += 18_000;
  if (xOpen4 >= 1) scoreX += 20_000;

  if (oClosed4 >= 2 || (oClosed4 >= 1 && oOpen3 >= 1)) scoreO += 45_000;
  else if (oOpen3 >= 2) scoreO += 18_000;
  if (oOpen4 >= 1) scoreO += 20_000;

  // Center positional bonus
  for (let r = 0; r < BOARD_SIZE; r++) {
    for (let c = 0; c < BOARD_SIZE; c++) {
      const cell = board[r][c];
      if (cell === 'X') scoreX += CENTER_BONUS[r][c];
      else if (cell === 'O') scoreO += CENTER_BONUS[r][c];
    }
  }

  return { scoreX, scoreO, xWin, oWin };
}

/**
 * Evaluate board from `sideToMove`'s perspective (for Negamax search).
 * Applies defensive multiplier (~1.15) to opponent threats.
 */
export function evaluateForPlayer(board: CellValue[][], sideToMove: Player): number {
  const raw = evaluateBoardRaw(board);
  if (raw.xWin) return sideToMove === 'X' ? WIN_SCORE : -WIN_SCORE;
  if (raw.oWin) return sideToMove === 'O' ? WIN_SCORE : -WIN_SCORE;

  if (sideToMove === 'X') {
    return Math.round(raw.scoreX - raw.scoreO * DEFENSE_MULTIPLIER);
  }
  return Math.round(raw.scoreO - raw.scoreX * DEFENSE_MULTIPLIER);
}

/**
 * Normalize a raw score (from X's perspective) into [-1000, 1000].
 * +1000 = X win / forced win, -1000 = O win / forced win.
 * Uses smooth asinh compression across 4+ orders of magnitude of Gomoku scores:
 *   - Opening / center edge (~15..100)       -> ±20..±110  (+0.2..+1.1)
 *   - Positional / open2 / closed3 (~200..1k)-> ±175..±360 (+1.8..+3.6)
 *   - Strong tactical pressure (open3..c4)   -> ±450..±675 (+4.5..+6.8)
 *   - Decisive advantage (forks / open4)     -> ±730..±950 (+7.3..+9.5)
 *   - Forced win / 5-in-a-row (>= WIN/2)     -> ±1000      (±M)
 */
export function normalizeEvalForX(rawScoreForX: number): number {
  if (rawScoreForX >= WIN_SCORE * 0.5) return 1000;
  if (rawScoreForX <= -WIN_SCORE * 0.5) return -1000;
  if (rawScoreForX === 0) return 0;
  const scaled = 118 * Math.asinh(rawScoreForX / 95);
  return Math.max(-960, Math.min(960, Math.round(scaled)));
}

/**
 * Static evaluation normalized to [-1000, 1000] always from X's perspective.
 */
export function evaluateNormalizedForX(board: CellValue[][], nextPlayer: Player): number {
  const raw = evaluateBoardRaw(board);
  if (raw.xWin) return 1000;
  if (raw.oWin) return -1000;
  const diffX =
    nextPlayer === 'X'
      ? raw.scoreX - raw.scoreO * DEFENSE_MULTIPLIER
      : raw.scoreX * DEFENSE_MULTIPLIER - raw.scoreO;
  return normalizeEvalForX(diffX);
}

/**
 * Fast local move-ordering score for placing `player` at `(row, col)`.
 * Evaluates both offensive and defensive impact along the 4 axes through `(row, col)`.
 */
export function scoreMoveHeuristic(
  board: CellValue[][],
  row: number,
  col: number,
  player: Player,
): number {
  const opp: Player = player === 'X' ? 'O' : 'X';
  let score = CENTER_BONUS[row][col];

  const axes: ReadonlyArray<readonly [number, number]> = [
    [0, 1],
    [1, 0],
    [1, 1],
    [1, -1],
  ];

  for (const [dr, dc] of axes) {
    // Offensive line strength
    const off = analyzeLocalAxis(board, row, col, dr, dc, player);
    // Defensive line strength (what opponent would get if they played here)
    const def = analyzeLocalAxis(board, row, col, dr, dc, opp);

    score += off * 1.05 + def;
  }

  return score;
}

function analyzeLocalAxis(
  board: CellValue[][],
  row: number,
  col: number,
  dr: number,
  dc: number,
  player: Player,
): number {
  let count = 1;
  let openEnds = 0;

  // Forward
  let r = row + dr;
  let c = col + dc;
  while (r >= 0 && r < BOARD_SIZE && c >= 0 && c < BOARD_SIZE && board[r][c] === player) {
    count++;
    r += dr;
    c += dc;
  }
  let gapForward = 0;
  if (r >= 0 && r < BOARD_SIZE && c >= 0 && c < BOARD_SIZE && board[r][c] === null) {
    openEnds++;
    // Check 1-cell jump for split patterns (e.g., XX.X)
    let r2 = r + dr;
    let c2 = c + dc;
    while (r2 >= 0 && r2 < BOARD_SIZE && c2 >= 0 && c2 < BOARD_SIZE && board[r2][c2] === player) {
      gapForward++;
      r2 += dr;
      c2 += dc;
    }
  }

  // Backward
  r = row - dr;
  c = col - dc;
  while (r >= 0 && r < BOARD_SIZE && c >= 0 && c < BOARD_SIZE && board[r][c] === player) {
    count++;
    r -= dr;
    c -= dc;
  }
  let gapBackward = 0;
  if (r >= 0 && r < BOARD_SIZE && c >= 0 && c < BOARD_SIZE && board[r][c] === null) {
    openEnds++;
    let r2 = r - dr;
    let c2 = c - dc;
    while (r2 >= 0 && r2 < BOARD_SIZE && c2 >= 0 && c2 < BOARD_SIZE && board[r2][c2] === player) {
      gapBackward++;
      r2 -= dr;
      c2 -= dc;
    }
  }

  const bestSplit = count + Math.max(gapForward, gapBackward);

  if (count >= 5) return 200_000;
  if (count === 4 && openEnds === 2) return 50_000;
  if (count === 4 && openEnds === 1) return 10_000;
  if (bestSplit >= 4 && openEnds >= 1) return 8_500;
  if (count === 3 && openEnds === 2) return 4_500;
  if (bestSplit === 3 && openEnds === 2) return 3_200;
  if (count === 3 && openEnds === 1) return 550;
  if (count === 2 && openEnds === 2) return 240;
  if (count === 2 && openEnds === 1) return 50;
  return 0;
}
