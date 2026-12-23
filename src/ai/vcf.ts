import { BOARD_SIZE, WIN_LENGTH } from '../game/rules';
import type { CellValue, Coord, Player } from '../types';

const AXES: ReadonlyArray<readonly [number, number]> = [
  [0, 1],
  [1, 0],
  [1, 1],
  [1, -1],
];

function inBounds(r: number, c: number): boolean {
  return r >= 0 && r < BOARD_SIZE && c >= 0 && c < BOARD_SIZE;
}

function flip(player: Player): Player {
  return player === 'X' ? 'O' : 'X';
}

/**
 * Checks if placing `player` at (row, col) immediately forms 5-in-a-row.
 */
export function isWinningMove(
  board: CellValue[][],
  row: number,
  col: number,
  player: Player,
): boolean {
  if (board[row][col] !== null) return false;
  for (const [dr, dc] of AXES) {
    let count = 1;
    let r = row + dr;
    let c = col + dc;
    while (inBounds(r, c) && board[r][c] === player) {
      count++;
      r += dr;
      c += dc;
    }
    r = row - dr;
    c = col - dc;
    while (inBounds(r, c) && board[r][c] === player) {
      count++;
      r -= dr;
      c -= dc;
    }
    if (count >= WIN_LENGTH) return true;
  }
  return false;
}

/**
 * Returns all empty cells where `player` would immediately win (5-in-a-row).
 */
export function findImmediateWins(board: CellValue[][], player: Player): Coord[] {
  const wins: Coord[] = [];
  for (let r = 0; r < BOARD_SIZE; r++) {
    for (let c = 0; c < BOARD_SIZE; c++) {
      if (board[r][c] === null && isWinningMove(board, r, c, player)) {
        wins.push({ row: r, col: c });
      }
    }
  }
  return wins;
}

interface MoveThreatProfile {
  win: boolean;
  open4Count: number;
  fourDefenseCells: Coord[]; // cells that block the 4s created by this move
  open3Count: number;
}

/**
 * Analyzes what immediate threats (5, open4, closed/split 4, open3) are created
 * by placing `player` at (row, col). Mutates and restores board[row][col].
 */
export function analyzeMoveThreats(
  board: CellValue[][],
  row: number,
  col: number,
  player: Player,
): MoveThreatProfile {
  board[row][col] = player;

  let win = false;
  let open4Count = 0;
  let open3Count = 0;
  const defenseSet = new Map<number, Coord>();

  for (const [dr, dc] of AXES) {
    // Extract the full line passing through (row, col) along (dr, dc)
    let sr = row;
    let sc = col;
    while (inBounds(sr - dr, sc - dc)) {
      sr -= dr;
      sc -= dc;
    }

    const coords: Coord[] = [];
    const vals: number[] = [];
    let myIdx = -1;
    let r = sr;
    let c = sc;
    while (inBounds(r, c)) {
      if (r === row && c === col) myIdx = coords.length;
      coords.push({ row: r, col: c });
      const v = board[r][c];
      vals.push(v === player ? 1 : v === null ? 0 : 2);
      r += dr;
      c += dc;
    }

    const len = vals.length;
    if (len < WIN_LENGTH) continue;

    // Check contiguous run containing myIdx
    let runL = myIdx;
    while (runL > 0 && vals[runL - 1] === 1) runL--;
    let runR = myIdx;
    while (runR < len - 1 && vals[runR + 1] === 1) runR++;
    const runLen = runR - runL + 1;

    if (runLen >= WIN_LENGTH) {
      win = true;
      break;
    }

    if (runLen === 4) {
      const leftOpen = runL > 0 && vals[runL - 1] === 0;
      const rightOpen = runR < len - 1 && vals[runR + 1] === 0;
      if (leftOpen && rightOpen) {
        open4Count++;
        const lc = coords[runL - 1];
        const rc = coords[runR + 1];
        defenseSet.set(lc.row * BOARD_SIZE + lc.col, lc);
        defenseSet.set(rc.row * BOARD_SIZE + rc.col, rc);
        continue;
      }
    }

    // Check 5-cell windows containing myIdx for closed/split 4s
    const wStart = Math.max(0, myIdx - 4);
    const wEnd = Math.min(len - 5, myIdx);
    let foundFourOnAxis = false;
    for (let w = wStart; w <= wEnd; w++) {
      let stones = 0;
      let gapIdx = -1;
      let blocked = false;
      for (let k = w; k < w + 5; k++) {
        if (vals[k] === 1) stones++;
        else if (vals[k] === 0) {
          if (gapIdx !== -1) {
            blocked = true;
            break;
          }
          gapIdx = k;
        } else {
          blocked = true;
          break;
        }
      }
      if (!blocked && stones === 4 && gapIdx !== -1) {
        foundFourOnAxis = true;
        const gc = coords[gapIdx];
        defenseSet.set(gc.row * BOARD_SIZE + gc.col, gc);
      }
    }

    if (foundFourOnAxis) continue;

    // Check 6-cell windows containing myIdx for open3 (.XXX.. / ..XXX. / .XX.X. / .X.XX.)
    const oStart = Math.max(0, myIdx - 4);
    const oEnd = Math.min(len - 6, myIdx - 1);
    for (let w = oStart; w <= oEnd; w++) {
      if (vals[w] !== 0 || vals[w + 5] !== 0) continue;
      let stones = 0;
      let empties = 0;
      let blocked = false;
      for (let k = w + 1; k <= w + 4; k++) {
        if (vals[k] === 1) stones++;
        else if (vals[k] === 0) empties++;
        else {
          blocked = true;
          break;
        }
      }
      if (!blocked && stones === 3 && empties === 1) {
        open3Count++;
        break;
      }
    }
  }

  board[row][col] = null;

  return {
    win,
    open4Count,
    fourDefenseCells: Array.from(defenseSet.values()),
    open3Count,
  };
}

/**
 * Collects empty cells within Chebyshev distance 2 of occupied stones.
 */
function getNearbyEmptyCells(board: CellValue[][]): Coord[] {
  const seen = new Uint8Array(BOARD_SIZE * BOARD_SIZE);
  const cells: Coord[] = [];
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
            cells.push({ row: nr, col: nc });
          }
        }
      }
    }
  }
  return cells;
}

/**
 * Finds immediate tactical winning moves (open4, 4+4 fork, 4+3 fork).
 */
export function findTacticalForkMove(board: CellValue[][], player: Player): Coord | null {
  const candidates = getNearbyEmptyCells(board);
  let bestFork: Coord | null = null;
  let bestPriority = 0;

  for (const cell of candidates) {
    const profile = analyzeMoveThreats(board, cell.row, cell.col, player);
    if (profile.win) return cell;
    // Open 4 or double 4 (two distinct defense cells) -> unstoppable win
    if (profile.open4Count >= 1 || profile.fourDefenseCells.length >= 2) {
      return cell;
    }
    // 4 + open 3 fork -> very strong forcing fork
    if (profile.fourDefenseCells.length === 1 && profile.open3Count >= 1 && bestPriority < 2) {
      bestFork = cell;
      bestPriority = 2;
    }
  }

  return bestFork;
}

/**
 * Finds all cells that block opponent's existing open-3 threats (cells where opponent
 * would create an open4 on their next move).
 */
export function findOpenThreeBlocks(board: CellValue[][], opponent: Player): Coord[] {
  const candidates = getNearbyEmptyCells(board);
  const urgent: Coord[] = [];

  for (const cell of candidates) {
    const profile = analyzeMoveThreats(board, cell.row, cell.col, opponent);
    if (profile.open4Count >= 1 || profile.fourDefenseCells.length >= 2) {
      urgent.push(cell);
    }
  }

  return urgent;
}

/**
 * Recursive VCF (Victory by Continuous Fours) solver.
 * Searches for a forced winning sequence for `attacker` using only 4-in-a-row forcing moves.
 */
export function findVCF(
  board: CellValue[][],
  attacker: Player,
  maxDepth: number,
  deadlineMs: number,
): Coord | null {
  // Immediate 5-in-a-row win
  const immediateWins = findImmediateWins(board, attacker);
  if (immediateWins.length > 0) return immediateWins[0];

  const defender = flip(attacker);
  const oppWins = findImmediateWins(board, defender);

  // If defender already has >=2 immediate wins, attacker cannot stop both
  if (oppWins.length >= 2) return null;

  // If defender has 1 immediate win, attacker MUST play there; check if that move itself starts a VCF
  if (oppWins.length === 1) {
    const block = oppWins[0];
    const profile = analyzeMoveThreats(board, block.row, block.col, attacker);
    if (profile.open4Count >= 1 || profile.fourDefenseCells.length >= 2) {
      return block;
    }
    if (profile.fourDefenseCells.length === 1 && maxDepth > 2) {
      const defCell = profile.fourDefenseCells[0];
      board[block.row][block.col] = attacker;
      if (!isWinningMove(board, defCell.row, defCell.col, defender)) {
        board[defCell.row][defCell.col] = defender;
        const next = vcfSearch(board, attacker, maxDepth - 2, deadlineMs);
        board[defCell.row][defCell.col] = null;
        board[block.row][block.col] = null;
        if (next) return block;
      } else {
        board[block.row][block.col] = null;
      }
    }
    return null;
  }

  return vcfSearch(board, attacker, maxDepth, deadlineMs);
}

function vcfSearch(
  board: CellValue[][],
  attacker: Player,
  depthLeft: number,
  deadlineMs: number,
): Coord | null {
  if (depthLeft <= 0 || Date.now() >= deadlineMs) return null;

  const defender = flip(attacker);
  const candidates = getNearbyEmptyCells(board);

  const forcingMoves: { cell: Coord; defenseCell: Coord; priority: number }[] = [];

  for (const cell of candidates) {
    const profile = analyzeMoveThreats(board, cell.row, cell.col, attacker);
    if (profile.win) return cell;
    // Unstoppable open4 or double-4
    if (profile.open4Count >= 1 || profile.fourDefenseCells.length >= 2) {
      return cell;
    }
    if (profile.fourDefenseCells.length === 1) {
      forcingMoves.push({
        cell,
        defenseCell: profile.fourDefenseCells[0],
        priority: profile.open3Count > 0 ? 2 : 1,
      });
    }
  }

  // Try 4+3 forks before plain 4s
  forcingMoves.sort((a, b) => b.priority - a.priority);

  for (const { cell, defenseCell } of forcingMoves) {
    if (Date.now() >= deadlineMs) return null;

    board[cell.row][cell.col] = attacker;

    // If defender's forced block immediately wins for defender, this line fails
    if (isWinningMove(board, defenseCell.row, defenseCell.col, defender)) {
      board[cell.row][cell.col] = null;
      continue;
    }

    board[defenseCell.row][defenseCell.col] = defender;

    // If defender's forced block created a counter-4 threat, attacker must respond
    const defCounterWins = findImmediateWins(board, defender);
    let won = false;
    if (defCounterWins.length === 0) {
      // Check if attacker now has an immediate win or further VCF
      if (findImmediateWins(board, attacker).length > 0) {
        won = true;
      } else if (depthLeft > 2) {
        won = vcfSearch(board, attacker, depthLeft - 2, deadlineMs) !== null;
      }
    } else if (defCounterWins.length === 1 && depthLeft > 2) {
      // Only survives if attacker's block of defender's 4 also continues the VCF
      const mustBlock = defCounterWins[0];
      if (isWinningMove(board, mustBlock.row, mustBlock.col, attacker)) {
        won = true;
      } else {
        const p = analyzeMoveThreats(board, mustBlock.row, mustBlock.col, attacker);
        if (p.open4Count >= 1 || p.fourDefenseCells.length >= 2) {
          won = true;
        }
      }
    }

    board[defenseCell.row][defenseCell.col] = null;
    board[cell.row][cell.col] = null;

    if (won) return cell;
  }

  return null;
}
