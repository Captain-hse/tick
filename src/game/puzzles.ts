import type { CellValue, Coord, GameSnapshot, Player } from '../types';
import {
  BOARD_SIZE,
  WIN_LENGTH,
  checkWinner,
  createEmptyBoard,
} from './rules';

export type PuzzleDifficulty = 'Лёгкая' | 'Средняя' | 'Сложная';

export interface PuzzleDef {
  id: string;
  title: string;
  subtitle: string;
  difficulty: PuzzleDifficulty;
  playerToMove: Player;
  initialStones: Array<{ coord: Coord; player: Player }>;
  solutionFirstMoves: Coord[];
}

export interface PuzzleFirstMoveEvaluation {
  isMateInTwo: boolean;
  winningReplies: Coord[];
  opponentBestDefense: Coord | null;
}

const AXES: ReadonlyArray<readonly [number, number]> = [
  [0, 1],
  [1, 0],
  [1, 1],
  [1, -1],
];

function isInBounds(row: number, col: number): boolean {
  return row >= 0 && row < BOARD_SIZE && col >= 0 && col < BOARD_SIZE;
}

function flipPlayer(player: Player): Player {
  return player === 'X' ? 'O' : 'X';
}

function isImmediateWinningCell(
  board: CellValue[][],
  row: number,
  col: number,
  player: Player,
): boolean {
  if (board[row][col] !== null) {
    return false;
  }

  for (const [dr, dc] of AXES) {
    let count = 1;

    let r = row + dr;
    let c = col + dc;
    while (isInBounds(r, c) && board[r][c] === player) {
      count++;
      r += dr;
      c += dc;
    }

    r = row - dr;
    c = col - dc;
    while (isInBounds(r, c) && board[r][c] === player) {
      count++;
      r -= dr;
      c -= dc;
    }

    if (count >= WIN_LENGTH) {
      return true;
    }
  }

  return false;
}

function findImmediateWinningCells(
  board: CellValue[][],
  player: Player,
): Coord[] {
  const wins: Coord[] = [];
  for (let r = 0; r < BOARD_SIZE; r++) {
    for (let c = 0; c < BOARD_SIZE; c++) {
      if (board[r][c] === null && isImmediateWinningCell(board, r, c, player)) {
        wins.push({ row: r, col: c });
      }
    }
  }
  return wins;
}

export const PUZZLES: readonly PuzzleDef[] = [
  {
    id: 'split-open4-x',
    title: 'Скрытый разрыв',
    subtitle: 'Ход X · Плотная позиция. Найдите единственный форсированный мат в 2 хода.',
    difficulty: 'Лёгкая',
    playerToMove: 'X',
    initialStones: [
      { coord: { row: 1, col: 5 }, player: 'O' },
      { coord: { row: 2, col: 0 }, player: 'X' },
      { coord: { row: 2, col: 1 }, player: 'O' },
      { coord: { row: 3, col: 1 }, player: 'X' },
      { coord: { row: 3, col: 6 }, player: 'X' },
      { coord: { row: 4, col: 1 }, player: 'X' },
      { coord: { row: 4, col: 2 }, player: 'X' },
      { coord: { row: 4, col: 4 }, player: 'X' },
      { coord: { row: 4, col: 7 }, player: 'X' },
      { coord: { row: 5, col: 0 }, player: 'X' },
      { coord: { row: 5, col: 1 }, player: 'O' },
      { coord: { row: 5, col: 4 }, player: 'O' },
      { coord: { row: 5, col: 5 }, player: 'O' },
      { coord: { row: 7, col: 0 }, player: 'X' },
      { coord: { row: 7, col: 1 }, player: 'O' },
      { coord: { row: 7, col: 2 }, player: 'O' },
    ],
    solutionFirstMoves: [{ row: 4, col: 3 }],
  },
  {
    id: 'split-diag-o',
    title: 'Диагональный мираж',
    subtitle: 'Ход O · Несколько четвёрок ведут в тупик. Найдите единственную решающую.',
    difficulty: 'Лёгкая',
    playerToMove: 'O',
    initialStones: [
      { coord: { row: 0, col: 0 }, player: 'O' },
      { coord: { row: 0, col: 2 }, player: 'O' },
      { coord: { row: 0, col: 3 }, player: 'X' },
      { coord: { row: 1, col: 6 }, player: 'O' },
      { coord: { row: 2, col: 2 }, player: 'O' },
      { coord: { row: 2, col: 3 }, player: 'O' },
      { coord: { row: 2, col: 4 }, player: 'X' },
      { coord: { row: 3, col: 4 }, player: 'O' },
      { coord: { row: 3, col: 6 }, player: 'O' },
      { coord: { row: 3, col: 7 }, player: 'X' },
      { coord: { row: 4, col: 4 }, player: 'X' },
      { coord: { row: 4, col: 7 }, player: 'O' },
      { coord: { row: 5, col: 1 }, player: 'X' },
      { coord: { row: 5, col: 2 }, player: 'O' },
      { coord: { row: 5, col: 5 }, player: 'O' },
      { coord: { row: 5, col: 6 }, player: 'O' },
      { coord: { row: 6, col: 3 }, player: 'X' },
      { coord: { row: 7, col: 5 }, player: 'O' },
    ],
    solutionFirstMoves: [{ row: 4, col: 5 }],
  },
  {
    id: 'camo-cross-x',
    title: 'Замаскированный крест',
    subtitle: 'Ход X · Среди ложных атак скрыта одна двойная угроза.',
    difficulty: 'Лёгкая',
    playerToMove: 'X',
    initialStones: [
      { coord: { row: 0, col: 1 }, player: 'X' },
      { coord: { row: 0, col: 2 }, player: 'X' },
      { coord: { row: 0, col: 4 }, player: 'O' },
      { coord: { row: 0, col: 6 }, player: 'O' },
      { coord: { row: 1, col: 1 }, player: 'X' },
      { coord: { row: 1, col: 2 }, player: 'O' },
      { coord: { row: 1, col: 3 }, player: 'X' },
      { coord: { row: 1, col: 4 }, player: 'X' },
      { coord: { row: 1, col: 5 }, player: 'X' },
      { coord: { row: 2, col: 1 }, player: 'X' },
      { coord: { row: 2, col: 3 }, player: 'X' },
      { coord: { row: 2, col: 6 }, player: 'X' },
      { coord: { row: 3, col: 0 }, player: 'X' },
      { coord: { row: 3, col: 3 }, player: 'O' },
      { coord: { row: 3, col: 6 }, player: 'X' },
      { coord: { row: 4, col: 6 }, player: 'X' },
      { coord: { row: 6, col: 5 }, player: 'O' },
      { coord: { row: 6, col: 6 }, player: 'O' },
      { coord: { row: 7, col: 3 }, player: 'X' },
    ],
    solutionFirstMoves: [{ row: 1, col: 6 }],
  },
  {
    id: 'split-fork-x',
    title: 'Двойной разрыв',
    subtitle: 'Ход X · Обе угрозы разорваны и перекрыты шумом миттельшпиля.',
    difficulty: 'Средняя',
    playerToMove: 'X',
    initialStones: [
      { coord: { row: 0, col: 2 }, player: 'O' },
      { coord: { row: 0, col: 4 }, player: 'O' },
      { coord: { row: 1, col: 3 }, player: 'X' },
      { coord: { row: 3, col: 0 }, player: 'O' },
      { coord: { row: 3, col: 1 }, player: 'X' },
      { coord: { row: 3, col: 3 }, player: 'X' },
      { coord: { row: 3, col: 4 }, player: 'X' },
      { coord: { row: 3, col: 6 }, player: 'O' },
      { coord: { row: 4, col: 1 }, player: 'X' },
      { coord: { row: 4, col: 6 }, player: 'X' },
      { coord: { row: 5, col: 0 }, player: 'X' },
      { coord: { row: 5, col: 1 }, player: 'O' },
      { coord: { row: 5, col: 4 }, player: 'O' },
      { coord: { row: 5, col: 7 }, player: 'X' },
      { coord: { row: 6, col: 0 }, player: 'X' },
      { coord: { row: 6, col: 3 }, player: 'O' },
      { coord: { row: 6, col: 5 }, player: 'X' },
      { coord: { row: 6, col: 6 }, player: 'X' },
      { coord: { row: 7, col: 3 }, player: 'O' },
      { coord: { row: 7, col: 4 }, player: 'X' },
      { coord: { row: 7, col: 6 }, player: 'X' },
      { coord: { row: 7, col: 7 }, player: 'X' },
    ],
    solutionFirstMoves: [{ row: 3, col: 5 }],
  },
  {
    id: 'diag-cross-o',
    title: 'Косой перекрёсток',
    subtitle: 'Ход O · Пересечение двух скрытых диагоналей в плотной борьбе.',
    difficulty: 'Средняя',
    playerToMove: 'O',
    initialStones: [
      { coord: { row: 0, col: 1 }, player: 'O' },
      { coord: { row: 0, col: 2 }, player: 'X' },
      { coord: { row: 0, col: 3 }, player: 'X' },
      { coord: { row: 1, col: 2 }, player: 'X' },
      { coord: { row: 1, col: 7 }, player: 'O' },
      { coord: { row: 2, col: 0 }, player: 'X' },
      { coord: { row: 2, col: 3 }, player: 'O' },
      { coord: { row: 2, col: 5 }, player: 'O' },
      { coord: { row: 2, col: 7 }, player: 'O' },
      { coord: { row: 3, col: 2 }, player: 'X' },
      { coord: { row: 3, col: 7 }, player: 'O' },
      { coord: { row: 4, col: 3 }, player: 'O' },
      { coord: { row: 5, col: 4 }, player: 'O' },
      { coord: { row: 5, col: 6 }, player: 'O' },
      { coord: { row: 5, col: 7 }, player: 'X' },
      { coord: { row: 6, col: 2 }, player: 'O' },
      { coord: { row: 6, col: 3 }, player: 'O' },
      { coord: { row: 6, col: 4 }, player: 'X' },
      { coord: { row: 6, col: 7 }, player: 'O' },
      { coord: { row: 7, col: 2 }, player: 'X' },
      { coord: { row: 7, col: 6 }, player: 'X' },
    ],
    solutionFirstMoves: [{ row: 4, col: 5 }],
  },
  {
    id: 'tactical-l-x',
    title: 'Ложный след',
    subtitle: 'Ход X · Очевидные четвёрки не работают — ищите тихий ключевой ход.',
    difficulty: 'Средняя',
    playerToMove: 'X',
    initialStones: [
      { coord: { row: 0, col: 2 }, player: 'O' },
      { coord: { row: 0, col: 5 }, player: 'O' },
      { coord: { row: 0, col: 6 }, player: 'O' },
      { coord: { row: 1, col: 3 }, player: 'O' },
      { coord: { row: 1, col: 4 }, player: 'O' },
      { coord: { row: 1, col: 5 }, player: 'X' },
      { coord: { row: 2, col: 1 }, player: 'O' },
      { coord: { row: 2, col: 4 }, player: 'X' },
      { coord: { row: 3, col: 1 }, player: 'X' },
      { coord: { row: 3, col: 3 }, player: 'X' },
      { coord: { row: 3, col: 5 }, player: 'X' },
      { coord: { row: 4, col: 6 }, player: 'X' },
      { coord: { row: 5, col: 0 }, player: 'O' },
      { coord: { row: 5, col: 2 }, player: 'O' },
      { coord: { row: 5, col: 4 }, player: 'X' },
      { coord: { row: 5, col: 5 }, player: 'O' },
      { coord: { row: 5, col: 6 }, player: 'O' },
      { coord: { row: 6, col: 0 }, player: 'O' },
      { coord: { row: 6, col: 1 }, player: 'X' },
      { coord: { row: 6, col: 5 }, player: 'X' },
      { coord: { row: 6, col: 6 }, player: 'X' },
      { coord: { row: 6, col: 7 }, player: 'X' },
      { coord: { row: 7, col: 1 }, player: 'X' },
      { coord: { row: 7, col: 4 }, player: 'X' },
    ],
    solutionFirstMoves: [{ row: 5, col: 1 }],
  },
  {
    id: 'counter-attack-x',
    title: 'Перехват инициативы',
    subtitle: 'Ход X · Острая позиция: защита и смертельная контратака в одном ходе.',
    difficulty: 'Сложная',
    playerToMove: 'X',
    initialStones: [
      { coord: { row: 0, col: 3 }, player: 'X' },
      { coord: { row: 0, col: 6 }, player: 'X' },
      { coord: { row: 1, col: 3 }, player: 'X' },
      { coord: { row: 1, col: 6 }, player: 'O' },
      { coord: { row: 1, col: 7 }, player: 'X' },
      { coord: { row: 2, col: 1 }, player: 'O' },
      { coord: { row: 2, col: 5 }, player: 'O' },
      { coord: { row: 2, col: 7 }, player: 'O' },
      { coord: { row: 3, col: 3 }, player: 'X' },
      { coord: { row: 3, col: 4 }, player: 'O' },
      { coord: { row: 4, col: 0 }, player: 'X' },
      { coord: { row: 4, col: 2 }, player: 'O' },
      { coord: { row: 4, col: 4 }, player: 'X' },
      { coord: { row: 4, col: 5 }, player: 'X' },
      { coord: { row: 4, col: 7 }, player: 'X' },
      { coord: { row: 5, col: 1 }, player: 'X' },
      { coord: { row: 5, col: 2 }, player: 'O' },
      { coord: { row: 5, col: 5 }, player: 'X' },
      { coord: { row: 5, col: 7 }, player: 'O' },
      { coord: { row: 6, col: 3 }, player: 'O' },
      { coord: { row: 6, col: 6 }, player: 'O' },
      { coord: { row: 7, col: 1 }, player: 'O' },
      { coord: { row: 7, col: 3 }, player: 'O' },
    ],
    solutionFirstMoves: [{ row: 4, col: 3 }],
  },
  {
    id: 'master-diag-o',
    title: 'Лабиринт диагоналей',
    subtitle: 'Ход O · 24 камня на доске, 6 ложных четвёрок. Только один ход побеждает.',
    difficulty: 'Сложная',
    playerToMove: 'O',
    initialStones: [
      { coord: { row: 0, col: 3 }, player: 'O' },
      { coord: { row: 0, col: 4 }, player: 'O' },
      { coord: { row: 0, col: 7 }, player: 'X' },
      { coord: { row: 1, col: 0 }, player: 'X' },
      { coord: { row: 1, col: 3 }, player: 'O' },
      { coord: { row: 1, col: 6 }, player: 'O' },
      { coord: { row: 1, col: 7 }, player: 'X' },
      { coord: { row: 2, col: 0 }, player: 'X' },
      { coord: { row: 2, col: 5 }, player: 'O' },
      { coord: { row: 2, col: 6 }, player: 'X' },
      { coord: { row: 3, col: 0 }, player: 'O' },
      { coord: { row: 3, col: 4 }, player: 'O' },
      { coord: { row: 3, col: 5 }, player: 'X' },
      { coord: { row: 3, col: 6 }, player: 'O' },
      { coord: { row: 3, col: 7 }, player: 'X' },
      { coord: { row: 4, col: 0 }, player: 'O' },
      { coord: { row: 5, col: 1 }, player: 'X' },
      { coord: { row: 5, col: 5 }, player: 'X' },
      { coord: { row: 6, col: 1 }, player: 'X' },
      { coord: { row: 6, col: 3 }, player: 'O' },
      { coord: { row: 6, col: 6 }, player: 'O' },
      { coord: { row: 7, col: 3 }, player: 'X' },
      { coord: { row: 7, col: 4 }, player: 'O' },
      { coord: { row: 7, col: 5 }, player: 'X' },
    ],
    solutionFirstMoves: [{ row: 5, col: 2 }],
  },
  {
    id: 'grandmaster-x',
    title: 'Гроссмейстерский расчёт',
    subtitle: 'Ход X · Максимальная плотность и 8 ложных угроз. Найдите единственный мат в 2.',
    difficulty: 'Сложная',
    playerToMove: 'X',
    initialStones: [
      { coord: { row: 0, col: 0 }, player: 'O' },
      { coord: { row: 0, col: 3 }, player: 'O' },
      { coord: { row: 0, col: 4 }, player: 'X' },
      { coord: { row: 0, col: 5 }, player: 'O' },
      { coord: { row: 0, col: 6 }, player: 'O' },
      { coord: { row: 1, col: 0 }, player: 'O' },
      { coord: { row: 1, col: 1 }, player: 'O' },
      { coord: { row: 1, col: 4 }, player: 'X' },
      { coord: { row: 1, col: 7 }, player: 'X' },
      { coord: { row: 2, col: 2 }, player: 'X' },
      { coord: { row: 2, col: 3 }, player: 'X' },
      { coord: { row: 2, col: 6 }, player: 'X' },
      { coord: { row: 4, col: 0 }, player: 'O' },
      { coord: { row: 4, col: 1 }, player: 'X' },
      { coord: { row: 4, col: 2 }, player: 'X' },
      { coord: { row: 4, col: 5 }, player: 'X' },
      { coord: { row: 4, col: 6 }, player: 'O' },
      { coord: { row: 5, col: 3 }, player: 'X' },
      { coord: { row: 5, col: 5 }, player: 'X' },
      { coord: { row: 5, col: 7 }, player: 'X' },
      { coord: { row: 6, col: 1 }, player: 'X' },
      { coord: { row: 6, col: 2 }, player: 'O' },
      { coord: { row: 7, col: 1 }, player: 'O' },
      { coord: { row: 7, col: 5 }, player: 'O' },
      { coord: { row: 7, col: 6 }, player: 'O' },
    ],
    solutionFirstMoves: [{ row: 4, col: 4 }],
  },
];

export function buildPuzzleSnapshot(puzzle: PuzzleDef): GameSnapshot {
  const board = createEmptyBoard();
  for (const stone of puzzle.initialStones) {
    if (isInBounds(stone.coord.row, stone.coord.col)) {
      board[stone.coord.row][stone.coord.col] = stone.player;
    }
  }

  return {
    board,
    currentTurn: puzzle.playerToMove,
    humanPlayer: puzzle.playerToMove,
    moves: [],
    viewPly: 0,
    winner: null,
    winningLine: null,
    lastMove: null,
    threats: [],
    canSwap: false,
    swapped: false,
    config: {
      mode: 'ai',
      humanSide: puzzle.playerToMove,
      difficulty: 'grandmaster',
      swapRule: false,
    },
  };
}

export function evaluatePuzzleFirstMove(
  boardAfterMove: CellValue[][],
  player: Player,
): PuzzleFirstMoveEvaluation {
  const { winner } = checkWinner(boardAfterMove);
  if (winner !== null) {
    return {
      isMateInTwo: false,
      winningReplies: [],
      opponentBestDefense: null,
    };
  }

  const opponent = flipPlayer(player);
  const oppImmediateWins = findImmediateWinningCells(boardAfterMove, opponent);
  const winningReplies = findImmediateWinningCells(boardAfterMove, player);

  return {
    isMateInTwo: winningReplies.length >= 2 && oppImmediateWins.length === 0,
    winningReplies,
    opponentBestDefense: winningReplies[0] ?? null,
  };
}

export function getPuzzleHintCell(
  puzzle: PuzzleDef,
  board: CellValue[][],
  step: 1 | 2,
): Coord | null {
  if (step === 1) {
    for (const move of puzzle.solutionFirstMoves) {
      if (isInBounds(move.row, move.col) && board[move.row][move.col] === null) {
        return { row: move.row, col: move.col };
      }
    }
    return null;
  }

  const immediateWins = findImmediateWinningCells(board, puzzle.playerToMove);
  return immediateWins[0] ?? null;
}

export interface RandomPuzzleOptions {
  difficulty?: PuzzleDifficulty | 'any';
  player?: Player;
  sequenceNumber?: number;
}

const ALL_DIFFICULTIES: readonly PuzzleDifficulty[] = [
  'Лёгкая',
  'Средняя',
  'Сложная',
];

function randInt(min: number, max: number): number {
  return min + Math.floor(Math.random() * (max - min + 1));
}

function pickRandom<T>(items: readonly T[]): T {
  return items[Math.floor(Math.random() * items.length)];
}

function coordKey(row: number, col: number): string {
  return `${row},${col}`;
}

interface CandidateBoard {
  board: CellValue[][];
  title: string;
}

function addMiddlegameStones(
  board: CellValue[][],
  reservedEmpty: Set<string>,
  player: Player,
  minStones: number,
  maxStones: number,
  allowOpponentImmediateWin: boolean,
): void {
  const opponent = flipPlayer(player);
  const targetCount = randInt(minStones, maxStones);
  let placed = 0;

  for (let attempt = 0; attempt < targetCount * 10 && placed < targetCount; attempt++) {
    const candidates: Coord[] = [];
    for (let r = 0; r < BOARD_SIZE; r++) {
      for (let c = 0; c < BOARD_SIZE; c++) {
        if (board[r][c] !== null || reservedEmpty.has(coordKey(r, c))) continue;
        // Prefer cells within Chebyshev distance 1..2 of existing stones for realistic clusters
        let nearStone = false;
        for (let dr = -2; dr <= 2 && !nearStone; dr++) {
          for (let dc = -2; dc <= 2 && !nearStone; dc++) {
            const nr = r + dr;
            const nc = c + dc;
            if (isInBounds(nr, nc) && board[nr][nc] !== null) {
              nearStone = true;
            }
          }
        }
        if (nearStone) {
          candidates.push({ row: r, col: c });
        }
      }
    }

    if (candidates.length === 0) break;
    const cell = pickRandom(candidates);
    const stoneOwner: Player = Math.random() < 0.6 ? opponent : player;

    board[cell.row][cell.col] = stoneOwner;
    const invalid =
      checkWinner(board).winner !== null ||
      findImmediateWinningCells(board, player).length > 0 ||
      (!allowOpponentImmediateWin &&
        findImmediateWinningCells(board, opponent).length > 0);

    if (invalid) {
      board[cell.row][cell.col] = null;
    } else {
      placed++;
    }
  }
}

function buildEasyCandidate(player: Player): CandidateBoard | null {
  const opponent = flipPlayer(player);
  const board = createEmptyBoard();
  const reservedEmpty = new Set<string>();
  const [dr, dc] = pickRandom(AXES);

  const windows: Array<{ r0: number; c0: number }> = [];
  for (let r = 0; r < BOARD_SIZE; r++) {
    for (let c = 0; c < BOARD_SIZE; c++) {
      const endR = r + 5 * dr;
      const endC = c + 5 * dc;
      if (isInBounds(endR, endC)) {
        windows.push({ r0: r, c0: c });
      }
    }
  }
  if (windows.length === 0) return null;

  const { r0, c0 } = pickRandom(windows);
  // Only 2 or 3: always gapped split 3-in-a-row (X _ X X or X X _ X), never trivial contiguous
  const focalIdx = randInt(2, 3);

  for (let i = 0; i < 6; i++) {
    const r = r0 + i * dr;
    const c = c0 + i * dc;
    if (i === 0 || i === 5 || i === focalIdx) {
      reservedEmpty.add(coordKey(r, c));
    } else {
      board[r][c] = player;
    }
  }

  // Naturally block one outer cell beyond the 6-cell window if in bounds
  const outerCandidates: Coord[] = [
    { row: r0 - dr, col: c0 - dc },
    { row: r0 + 6 * dr, col: c0 + 6 * dc },
  ].filter((pt) => isInBounds(pt.row, pt.col));
  for (const pt of outerCandidates) {
    if (Math.random() < 0.7) {
      board[pt.row][pt.col] = opponent;
    }
  }

  addMiddlegameStones(board, reservedEmpty, player, 8, 12, false);
  return { board, title: 'Случайная · Скрытый разрыв' };
}

interface LineWindowChoice {
  cells: Coord[];
  focalIdx: number;
  replyIdx: number;
  before: Coord;
  after: Coord;
}

function pickLineWindowThroughFocal(
  focal: Coord,
  axis: readonly [number, number],
  requireSplit: boolean,
): LineWindowChoice | null {
  const [dr, dc] = axis;
  const options: LineWindowChoice[] = [];

  for (let focalIdx = 0; focalIdx < WIN_LENGTH; focalIdx++) {
    const r0 = focal.row - focalIdx * dr;
    const c0 = focal.col - focalIdx * dc;
    const r4 = r0 + 4 * dr;
    const c4 = c0 + 4 * dc;
    if (!isInBounds(r0, c0) || !isInBounds(r4, c4)) continue;

    const cells: Coord[] = [];
    for (let i = 0; i < WIN_LENGTH; i++) {
      cells.push({ row: r0 + i * dr, col: c0 + i * dc });
    }

    const replyIndices = requireSplit ? [1, 2, 3] : [0, 1, 2, 3, 4];
    for (const replyIdx of replyIndices) {
      if (replyIdx === focalIdx) continue;
      options.push({
        cells,
        focalIdx,
        replyIdx,
        before: { row: r0 - dr, col: c0 - dc },
        after: { row: r0 + 5 * dr, col: c0 + 5 * dc },
      });
    }
  }

  return options.length > 0 ? pickRandom(options) : null;
}

function buildForkCandidate(
  player: Player,
  requireSplitBoth: boolean,
): CandidateBoard | null {
  const opponent = flipPlayer(player);
  const board = createEmptyBoard();
  const reservedEmpty = new Set<string>();

  const focal: Coord = { row: randInt(1, BOARD_SIZE - 2), col: randInt(1, BOARD_SIZE - 2) };
  const axisIdx1 = randInt(0, AXES.length - 1);
  let axisIdx2 = randInt(0, AXES.length - 2);
  if (axisIdx2 >= axisIdx1) axisIdx2++;

  const w1 = pickLineWindowThroughFocal(focal, AXES[axisIdx1], true);
  const w2 = pickLineWindowThroughFocal(focal, AXES[axisIdx2], requireSplitBoth);
  if (!w1 || !w2) return null;

  reservedEmpty.add(coordKey(focal.row, focal.col));
  reservedEmpty.add(coordKey(w1.cells[w1.replyIdx].row, w1.cells[w1.replyIdx].col));
  reservedEmpty.add(coordKey(w2.cells[w2.replyIdx].row, w2.cells[w2.replyIdx].col));

  for (const w of [w1, w2]) {
    for (let i = 0; i < WIN_LENGTH; i++) {
      if (i === w.focalIdx || i === w.replyIdx) continue;
      const cell = w.cells[i];
      if (reservedEmpty.has(coordKey(cell.row, cell.col))) return null;
      board[cell.row][cell.col] = player;
    }
  }

  // Cap outer ends of both lines with opponent stones where in bounds & free
  for (const w of [w1, w2]) {
    for (const cap of [w.before, w.after]) {
      if (
        isInBounds(cap.row, cap.col) &&
        board[cap.row][cap.col] === null &&
        !reservedEmpty.has(coordKey(cap.row, cap.col))
      ) {
        if (requireSplitBoth || Math.random() < 0.75) {
          board[cap.row][cap.col] = opponent;
        }
      }
    }
  }

  addMiddlegameStones(
    board,
    reservedEmpty,
    player,
    requireSplitBoth ? 13 : 9,
    requireSplitBoth ? 18 : 13,
    false,
  );
  return {
    board,
    title: requireSplitBoth
      ? 'Случайная · Двойной разрыв'
      : 'Случайная · Вилка 4×4',
  };
}

function buildCounterAttackCandidate(player: Player): CandidateBoard | null {
  const opponent = flipPlayer(player);
  const board = createEmptyBoard();
  const reservedEmpty = new Set<string>();

  const focal: Coord = { row: randInt(1, BOARD_SIZE - 2), col: randInt(1, BOARD_SIZE - 2) };
  const oppAxisIdx = randInt(0, AXES.length - 1);
  const [odr, odc] = AXES[oppAxisIdx];

  // Build opponent's live 4-in-a-row whose UNIQUE winning cell is focal
  const oppOptions: Array<{
    cells: Coord[];
    focalIdx: number;
    capCell: Coord | null;
  }> = [];

  for (let focalIdx = 0; focalIdx < WIN_LENGTH; focalIdx++) {
    const r0 = focal.row - focalIdx * odr;
    const c0 = focal.col - focalIdx * odc;
    const r4 = r0 + 4 * odr;
    const c4 = c0 + 4 * odc;
    if (!isInBounds(r0, c0) || !isInBounds(r4, c4)) continue;

    const cells: Coord[] = [];
    for (let i = 0; i < WIN_LENGTH; i++) {
      cells.push({ row: r0 + i * odr, col: c0 + i * odc });
    }

    // If focal is at an end (0 or 4), cap the opposite end with a player stone so opponent has only 1 winning cell
    let capCell: Coord | null = null;
    if (focalIdx === 0) {
      const far = { row: r0 + 5 * odr, col: c0 + 5 * odc };
      if (isInBounds(far.row, far.col)) capCell = far;
    } else if (focalIdx === 4) {
      const far = { row: r0 - odr, col: c0 - odc };
      if (isInBounds(far.row, far.col)) capCell = far;
    }
    oppOptions.push({ cells, focalIdx, capCell });
  }
  if (oppOptions.length === 0) return null;

  const oppChoice = pickRandom(oppOptions);
  reservedEmpty.add(coordKey(focal.row, focal.col));

  for (let i = 0; i < WIN_LENGTH; i++) {
    if (i === oppChoice.focalIdx) continue;
    const cell = oppChoice.cells[i];
    board[cell.row][cell.col] = opponent;
  }
  if (oppChoice.capCell) {
    board[oppChoice.capCell.row][oppChoice.capCell.col] = player;
  }

  // Now build player's counter-threat through focal on other axis/axes
  const remainingAxes = AXES.filter((_, idx) => idx !== oppAxisIdx);
  const useOpen4 = Math.random() < 0.5;

  if (useOpen4) {
    const [pdr, pdc] = pickRandom(remainingAxes);
    const open4Options: Array<{ r0: number; c0: number; focalIdx: number }> = [];
    for (let focalIdx = 1; focalIdx <= 4; focalIdx++) {
      const r0 = focal.row - focalIdx * pdr;
      const c0 = focal.col - focalIdx * pdc;
      const r5 = r0 + 5 * pdr;
      const c5 = c0 + 5 * pdc;
      if (isInBounds(r0, c0) && isInBounds(r5, c5)) {
        open4Options.push({ r0, c0, focalIdx });
      }
    }
    if (open4Options.length === 0) return null;

    const chosen = pickRandom(open4Options);
    for (let i = 0; i < 6; i++) {
      const r = chosen.r0 + i * pdr;
      const c = chosen.c0 + i * pdc;
      if (i === 0 || i === 5 || i === chosen.focalIdx) {
        if (board[r][c] !== null) return null;
        reservedEmpty.add(coordKey(r, c));
      } else {
        if (board[r][c] === opponent) return null;
        board[r][c] = player;
      }
    }
  } else {
    const idx1 = randInt(0, remainingAxes.length - 1);
    let idx2 = randInt(0, remainingAxes.length - 2);
    if (idx2 >= idx1) idx2++;

    const w1 = pickLineWindowThroughFocal(focal, remainingAxes[idx1], false);
    const w2 = pickLineWindowThroughFocal(focal, remainingAxes[idx2], false);
    if (!w1 || !w2) return null;

    for (const w of [w1, w2]) {
      const replyCell = w.cells[w.replyIdx];
      if (board[replyCell.row][replyCell.col] !== null) return null;
      reservedEmpty.add(coordKey(replyCell.row, replyCell.col));
    }

    for (const w of [w1, w2]) {
      for (let i = 0; i < WIN_LENGTH; i++) {
        if (i === w.focalIdx || i === w.replyIdx) continue;
        const cell = w.cells[i];
        if (
          board[cell.row][cell.col] === opponent ||
          reservedEmpty.has(coordKey(cell.row, cell.col))
        ) {
          return null;
        }
        board[cell.row][cell.col] = player;
      }
    }
  }

  // Confirm opponent has exactly 1 immediate win (at focal) before adding noise
  const oppWins = findImmediateWinningCells(board, opponent);
  if (
    oppWins.length !== 1 ||
    oppWins[0].row !== focal.row ||
    oppWins[0].col !== focal.col
  ) {
    return null;
  }

  addMiddlegameStones(board, reservedEmpty, player, 10, 14, true);
  return { board, title: 'Случайная · Контрудар' };
}

function validateGeneratedBoard(
  board: CellValue[][],
  playerToMove: Player,
  minFalseFours = 0,
): Coord[] | null {
  if (checkWinner(board).winner !== null) {
    return null;
  }
  if (findImmediateWinningCells(board, playerToMove).length > 0) {
    return null;
  }

  const opponent = flipPlayer(playerToMove);
  const validSolutions: Coord[] = [];
  let falseFours = 0;

  for (let r = 0; r < BOARD_SIZE; r++) {
    for (let c = 0; c < BOARD_SIZE; c++) {
      if (board[r][c] !== null) continue;

      board[r][c] = playerToMove;
      const evalResult = evaluatePuzzleFirstMove(board, playerToMove);

      if (evalResult.isMateInTwo) {
        let allRepliesForced = evalResult.winningReplies.length >= 2;
        for (const reply of evalResult.winningReplies) {
          if (board[reply.row][reply.col] !== null) {
            allRepliesForced = false;
            break;
          }
          board[reply.row][reply.col] = opponent;
          const oppWon = checkWinner(board).winner !== null;
          const playerHasWin =
            !oppWon && findImmediateWinningCells(board, playerToMove).length > 0;
          board[reply.row][reply.col] = null;

          if (!playerHasWin) {
            allRepliesForced = false;
            break;
          }
        }

        if (!allRepliesForced) {
          board[r][c] = null;
          return null;
        }

        validSolutions.push({ row: r, col: c });
        if (validSolutions.length > 1) {
          board[r][c] = null;
          return null;
        }
      } else if (evalResult.winningReplies.length >= 1) {
        falseFours++;
      }

      board[r][c] = null;
    }
  }

  if (validSolutions.length !== 1 || falseFours < minFalseFours) {
    return null;
  }

  return validSolutions;
}

function extractInitialStones(
  board: CellValue[][],
): Array<{ coord: Coord; player: Player }> {
  const stones: Array<{ coord: Coord; player: Player }> = [];
  for (let r = 0; r < BOARD_SIZE; r++) {
    for (let c = 0; c < BOARD_SIZE; c++) {
      const cell = board[r][c];
      if (cell !== null) {
        stones.push({ coord: { row: r, col: c }, player: cell });
      }
    }
  }
  return stones;
}

function buildFallbackPuzzle(
  difficulty: PuzzleDifficulty,
  player: Player,
  sequenceNumber: number,
): PuzzleDef {
  const base =
    PUZZLES.find((p) => p.difficulty === difficulty) ?? PUZZLES[0];
  const swapSides = base.playerToMove !== player;
  const initialStones = base.initialStones.map((stone) => ({
    coord: { row: stone.coord.row, col: stone.coord.col },
    player: swapSides ? flipPlayer(stone.player) : stone.player,
  }));

  const fallbackTitle =
    difficulty === 'Лёгкая'
      ? 'Случайная · Открытая четвёрка'
      : difficulty === 'Средняя'
        ? 'Случайная · Вилка 4×4'
        : 'Случайная · Контрудар';

  return {
    id: `random-${Date.now()}-${sequenceNumber}`,
    title: fallbackTitle,
    subtitle: `Ход ${player} · Найдите мат в 2 хода`,
    difficulty,
    playerToMove: player,
    initialStones,
    solutionFirstMoves: base.solutionFirstMoves.map((m) => ({
      row: m.row,
      col: m.col,
    })),
  };
}

export function generateRandomPuzzle(options?: RandomPuzzleOptions): PuzzleDef {
  const difficulty: PuzzleDifficulty =
    !options?.difficulty || options.difficulty === 'any'
      ? pickRandom(ALL_DIFFICULTIES)
      : options.difficulty;
  const player: Player = options?.player ?? (Math.random() < 0.5 ? 'X' : 'O');
  const sequenceNumber = options?.sequenceNumber ?? 1;

  const minFalseFours =
    difficulty === 'Лёгкая' ? 1 : difficulty === 'Средняя' ? 2 : 3;

  const MAX_ATTEMPTS = 140;
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    let candidate: CandidateBoard | null = null;
    if (difficulty === 'Лёгкая') {
      candidate = buildEasyCandidate(player);
    } else if (difficulty === 'Средняя') {
      candidate = buildForkCandidate(player, false);
    } else {
      candidate =
        Math.random() < 0.72
          ? buildForkCandidate(player, true)
          : buildCounterAttackCandidate(player);
    }

    if (!candidate) continue;
    const validSolutions = validateGeneratedBoard(
      candidate.board,
      player,
      minFalseFours,
    );
    if (!validSolutions) continue;

    return {
      id: `random-${Date.now()}-${sequenceNumber}`,
      title: candidate.title,
      subtitle: `Ход ${player} · Найдите мат в 2 хода`,
      difficulty,
      playerToMove: player,
      initialStones: extractInitialStones(candidate.board),
      solutionFirstMoves: validSolutions,
    };
  }

  return buildFallbackPuzzle(difficulty, player, sequenceNumber);
}
