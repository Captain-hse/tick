import { BOARD_SIZE } from '../game/rules';
import type { CellValue, Player } from '../types';

export interface ZobristHash {
  hi: number;
  lo: number;
}

export const TT_EXACT = 0;
export const TT_LOWER = 1;
export const TT_UPPER = 2;

export interface TTEntry {
  depth: number;
  score: number;
  flag: number;
  bestMove: number; // row * 8 + col, or -1
}

// Deterministic mulberry32 PRNG for reproducible Zobrist keys
function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return (t ^ (t >>> 14)) >>> 0;
  };
}

const rng = createRng(0x5a7b9c3d);

// 64 cells * 2 players (0 = X, 1 = O)
const CELL_COUNT = BOARD_SIZE * BOARD_SIZE;
const TABLE_HI = new Uint32Array(CELL_COUNT * 2);
const TABLE_LO = new Uint32Array(CELL_COUNT * 2);

for (let i = 0; i < CELL_COUNT * 2; i++) {
  TABLE_HI[i] = rng();
  TABLE_LO[i] = rng();
}

const TURN_HI = rng();
const TURN_LO = rng();

function playerOffset(player: Player): number {
  return player === 'X' ? 0 : 1;
}

export function computeHash(board: CellValue[][], sideToMove: Player): ZobristHash {
  let hi = 0;
  let lo = 0;
  for (let r = 0; r < BOARD_SIZE; r++) {
    for (let c = 0; c < BOARD_SIZE; c++) {
      const cell = board[r][c];
      if (cell !== null) {
        const idx = (r * BOARD_SIZE + c) * 2 + playerOffset(cell);
        hi = (hi ^ TABLE_HI[idx]) >>> 0;
        lo = (lo ^ TABLE_LO[idx]) >>> 0;
      }
    }
  }
  if (sideToMove === 'O') {
    hi = (hi ^ TURN_HI) >>> 0;
    lo = (lo ^ TURN_LO) >>> 0;
  }
  return { hi, lo };
}

export function xorCell(hash: ZobristHash, row: number, col: number, player: Player): void {
  const idx = (row * BOARD_SIZE + col) * 2 + playerOffset(player);
  hash.hi = (hash.hi ^ TABLE_HI[idx]) >>> 0;
  hash.lo = (hash.lo ^ TABLE_LO[idx]) >>> 0;
}

export function xorTurn(hash: ZobristHash): void {
  hash.hi = (hash.hi ^ TURN_HI) >>> 0;
  hash.lo = (hash.lo ^ TURN_LO) >>> 0;
}

/**
 * Fixed-size typed-array Transposition Table (power of 2 slots, zero GC during search).
 */
export class TranspositionTable {
  private readonly mask: number;
  private readonly keyHi: Uint32Array;
  private readonly keyLo: Uint32Array;
  private readonly depth: Int8Array;
  private readonly score: Int32Array;
  private readonly flag: Uint8Array;
  private readonly bestMove: Int8Array;
  private readonly occupied: Uint8Array;

  constructor(sizePowerOfTwo = 1 << 16) {
    this.mask = sizePowerOfTwo - 1;
    this.keyHi = new Uint32Array(sizePowerOfTwo);
    this.keyLo = new Uint32Array(sizePowerOfTwo);
    this.depth = new Int8Array(sizePowerOfTwo);
    this.score = new Int32Array(sizePowerOfTwo);
    this.flag = new Uint8Array(sizePowerOfTwo);
    this.bestMove = new Int8Array(sizePowerOfTwo);
    this.occupied = new Uint8Array(sizePowerOfTwo);
  }

  clear(): void {
    this.occupied.fill(0);
  }

  get(hash: ZobristHash): TTEntry | null {
    const slot = hash.lo & this.mask;
    if (
      this.occupied[slot] === 1 &&
      this.keyHi[slot] === hash.hi &&
      this.keyLo[slot] === hash.lo
    ) {
      return {
        depth: this.depth[slot],
        score: this.score[slot],
        flag: this.flag[slot],
        bestMove: this.bestMove[slot],
      };
    }
    return null;
  }

  set(
    hash: ZobristHash,
    depth: number,
    score: number,
    flag: number,
    bestMove: number,
  ): void {
    const slot = hash.lo & this.mask;
    if (
      this.occupied[slot] === 0 ||
      this.depth[slot] <= depth ||
      (this.keyHi[slot] === hash.hi && this.keyLo[slot] === hash.lo)
    ) {
      this.occupied[slot] = 1;
      this.keyHi[slot] = hash.hi;
      this.keyLo[slot] = hash.lo;
      this.depth[slot] = depth;
      this.score[slot] = score;
      this.flag[slot] = flag;
      this.bestMove[slot] = bestMove;
    }
  }
}
