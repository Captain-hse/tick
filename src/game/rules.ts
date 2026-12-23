import type {
  CellValue,
  Coord,
  GameConfig,
  GameSnapshot,
  MoveRecord,
  Player,
  ThreatInfo,
} from '../types';

export const BOARD_SIZE = 8;
export const WIN_LENGTH = 5;

const AXES: ReadonlyArray<readonly [number, number]> = [
  [0, 1], // horizontal
  [1, 0], // vertical
  [1, 1], // main diagonal
  [1, -1], // anti-diagonal
];

function isInBounds(row: number, col: number): boolean {
  return row >= 0 && row < BOARD_SIZE && col >= 0 && col < BOARD_SIZE;
}

function flipPlayer(player: Player): Player {
  return player === 'X' ? 'O' : 'X';
}

export function coordToNotation(c: Coord): string {
  if (!isInBounds(c.row, c.col)) {
    throw new RangeError(`Coordinate out of bounds: (${c.row}, ${c.col})`);
  }
  const file = String.fromCharCode(97 + c.col);
  const rank = String(c.row + 1);
  return `${file}${rank}`;
}

export function notationToCoord(s: string): Coord | null {
  const normalized = s.trim().toLowerCase();
  if (!/^[a-h][1-8]$/.test(normalized)) {
    return null;
  }
  const col = normalized.charCodeAt(0) - 97;
  const row = normalized.charCodeAt(1) - 49;
  return { row, col };
}

export function createEmptyBoard(): CellValue[][] {
  return Array.from({ length: BOARD_SIZE }, () =>
    Array.from<CellValue>({ length: BOARD_SIZE }).fill(null),
  );
}

export function cloneBoard(b: CellValue[][]): CellValue[][] {
  return b.map((row) => [...row]);
}

export function checkWinner(board: CellValue[][]): {
  winner: Player | 'draw' | null;
  winningLine: Coord[] | null;
} {
  let hasEmpty = false;

  for (let r = 0; r < BOARD_SIZE; r++) {
    for (let c = 0; c < BOARD_SIZE; c++) {
      const cell = board[r][c];
      if (cell === null) {
        hasEmpty = true;
        continue;
      }

      for (const [dr, dc] of AXES) {
        const prevR = r - dr;
        const prevC = c - dc;
        if (isInBounds(prevR, prevC) && board[prevR][prevC] === cell) {
          continue;
        }

        const line: Coord[] = [{ row: r, col: c }];
        let nr = r + dr;
        let nc = c + dc;
        while (isInBounds(nr, nc) && board[nr][nc] === cell) {
          line.push({ row: nr, col: nc });
          nr += dr;
          nc += dc;
        }

        if (line.length >= WIN_LENGTH) {
          return { winner: cell, winningLine: line };
        }
      }
    }
  }

  if (!hasEmpty) {
    return { winner: 'draw', winningLine: null };
  }

  return { winner: null, winningLine: null };
}

function getAllLines(): Coord[][] {
  const lines: Coord[][] = [];

  // Rows
  for (let r = 0; r < BOARD_SIZE; r++) {
    const line: Coord[] = [];
    for (let c = 0; c < BOARD_SIZE; c++) {
      line.push({ row: r, col: c });
    }
    lines.push(line);
  }

  // Columns
  for (let c = 0; c < BOARD_SIZE; c++) {
    const line: Coord[] = [];
    for (let r = 0; r < BOARD_SIZE; r++) {
      line.push({ row: r, col: c });
    }
    lines.push(line);
  }

  // Main diagonals (dr=1, dc=1) with length >= WIN_LENGTH
  for (let startR = 0; startR < BOARD_SIZE; startR++) {
    const line: Coord[] = [];
    for (let r = startR, c = 0; r < BOARD_SIZE && c < BOARD_SIZE; r++, c++) {
      line.push({ row: r, col: c });
    }
    if (line.length >= WIN_LENGTH) lines.push(line);
  }
  for (let startC = 1; startC < BOARD_SIZE; startC++) {
    const line: Coord[] = [];
    for (let r = 0, c = startC; r < BOARD_SIZE && c < BOARD_SIZE; r++, c++) {
      line.push({ row: r, col: c });
    }
    if (line.length >= WIN_LENGTH) lines.push(line);
  }

  // Anti-diagonals (dr=1, dc=-1) with length >= WIN_LENGTH
  for (let startC = 0; startC < BOARD_SIZE; startC++) {
    const line: Coord[] = [];
    for (let r = 0, c = startC; r < BOARD_SIZE && c >= 0; r++, c--) {
      line.push({ row: r, col: c });
    }
    if (line.length >= WIN_LENGTH) lines.push(line);
  }
  for (let startR = 1; startR < BOARD_SIZE; startR++) {
    const line: Coord[] = [];
    for (let r = startR, c = BOARD_SIZE - 1; r < BOARD_SIZE && c >= 0; r++, c--) {
      line.push({ row: r, col: c });
    }
    if (line.length >= WIN_LENGTH) lines.push(line);
  }

  return lines;
}

const ALL_LINES: ReadonlyArray<ReadonlyArray<Coord>> = getAllLines();

function threatKey(player: Player, type: ThreatInfo['type'], cells: Coord[]): string {
  const sorted = [...cells]
    .sort((a, b) => (a.row !== b.row ? a.row - b.row : a.col - b.col))
    .map((c) => `${c.row},${c.col}`)
    .join(';');
  return `${player}|${type}|${sorted}`;
}

export function detectThreats(board: CellValue[][]): ThreatInfo[] {
  const threats: ThreatInfo[] = [];
  const seen = new Set<string>();

  const addThreat = (threat: ThreatInfo): void => {
    const key = threatKey(threat.player, threat.type, threat.cells);
    if (!seen.has(key)) {
      seen.add(key);
      threats.push(threat);
    }
  };

  const players: readonly Player[] = ['X', 'O'];

  for (const line of ALL_LINES) {
    const len = line.length;
    const values: CellValue[] = line.map((c) => board[c.row][c.col]);

    for (const player of players) {
      const inFive = new Set<number>();
      const inOpen4 = new Set<number>();
      const inClosed4 = new Set<number>();

      // 1. Contiguous runs for five and open4
      let idx = 0;
      while (idx < len) {
        if (values[idx] !== player) {
          idx++;
          continue;
        }
        const start = idx;
        while (idx < len && values[idx] === player) {
          idx++;
        }
        const end = idx - 1;
        const runLen = end - start + 1;

        if (runLen >= WIN_LENGTH) {
          const cells: Coord[] = [];
          for (let k = start; k <= end; k++) {
            inFive.add(k);
            cells.push(line[k]);
          }
          addThreat({ player, type: 'five', cells });
        } else if (runLen === 4) {
          const leftOpen = start > 0 && values[start - 1] === null;
          const rightOpen = end < len - 1 && values[end + 1] === null;
          if (leftOpen && rightOpen) {
            const cells: Coord[] = [];
            for (let k = start; k <= end; k++) {
              inOpen4.add(k);
              cells.push(line[k]);
            }
            addThreat({ player, type: 'open4', cells });
          }
        }
      }

      // 2. Sliding 5-cell window for closed4 (contiguous blocked 4 or split 4 like XX.XX / X.XXX)
      const closed4Gaps = new Set<number>();
      for (let i = 0; i <= len - 5; i++) {
        const stoneIndices: number[] = [];
        let gapIdx = -1;
        let blocked = false;

        for (let j = i; j < i + 5; j++) {
          const v = values[j];
          if (v === player) {
            stoneIndices.push(j);
          } else if (v === null) {
            if (gapIdx !== -1) {
              blocked = true;
              break;
            }
            gapIdx = j;
          } else {
            blocked = true;
            break;
          }
        }

        if (blocked || stoneIndices.length !== 4 || gapIdx === -1) {
          continue;
        }

        if (stoneIndices.some((k) => inFive.has(k))) {
          continue;
        }
        if (stoneIndices.every((k) => inOpen4.has(k))) {
          continue;
        }
        if (closed4Gaps.has(gapIdx)) {
          continue;
        }

        closed4Gaps.add(gapIdx);
        for (const k of stoneIndices) {
          inClosed4.add(k);
        }
        addThreat({
          player,
          type: 'closed4',
          cells: stoneIndices.map((k) => line[k]),
        });
      }

      // 3. Sliding 6-cell window for open3 (.XXX.. / ..XXX. / .X.XX. / .XX.X.)
      for (let i = 0; i <= len - 6; i++) {
        if (values[i] !== null || values[i + 5] !== null) {
          continue;
        }

        const stoneIndices: number[] = [];
        let emptyCount = 0;
        let blocked = false;

        for (let j = i + 1; j <= i + 4; j++) {
          const v = values[j];
          if (v === player) {
            stoneIndices.push(j);
          } else if (v === null) {
            emptyCount++;
          } else {
            blocked = true;
            break;
          }
        }

        if (blocked || stoneIndices.length !== 3 || emptyCount !== 1) {
          continue;
        }

        // Skip if already part of a stronger threat on this line
        if (
          stoneIndices.some((k) => inFive.has(k)) ||
          stoneIndices.every((k) => inOpen4.has(k)) ||
          stoneIndices.every((k) => inClosed4.has(k))
        ) {
          continue;
        }

        addThreat({
          player,
          type: 'open3',
          cells: stoneIndices.map((k) => line[k]),
        });
      }
    }
  }

  return threats;
}

export function createInitialSnapshot(config: GameConfig): GameSnapshot {
  const humanPlayer: Player =
    config.humanSide === 'random'
      ? Math.random() < 0.5
        ? 'X'
        : 'O'
      : config.humanSide;

  return {
    board: createEmptyBoard(),
    currentTurn: 'X',
    moves: [],
    viewPly: 0,
    winner: null,
    winningLine: null,
    lastMove: null,
    threats: [],
    canSwap: false,
    swapped: false,
    humanPlayer,
    config: { ...config },
  };
}

export function applyMove(state: GameSnapshot, coord: Coord): GameSnapshot {
  if (state.winner !== null) {
    return state;
  }
  if (!isInBounds(coord.row, coord.col)) {
    return state;
  }
  if (state.board[coord.row][coord.col] !== null) {
    return state;
  }

  const player = state.currentTurn;
  const nextBoard = cloneBoard(state.board);
  nextBoard[coord.row][coord.col] = player;

  const { winner, winningLine } = checkWinner(nextBoard);
  const threats = detectThreats(nextBoard);
  const threatsCreated = threats.filter(
    (t) =>
      t.player === player &&
      t.cells.some((c) => c.row === coord.row && c.col === coord.col),
  );

  const moveRecord: MoveRecord = {
    index: state.moves.length + 1,
    player,
    coord: { row: coord.row, col: coord.col },
    notation: coordToNotation(coord),
    threatsCreated,
  };

  const nextMoves = [...state.moves, moveRecord];
  const nextTurn = flipPlayer(player);
  const canSwap =
    state.config.swapRule &&
    nextMoves.length === 1 &&
    !state.swapped &&
    winner === null;

  return {
    board: nextBoard,
    currentTurn: nextTurn,
    moves: nextMoves,
    viewPly: nextMoves.length,
    winner,
    winningLine,
    lastMove: { row: coord.row, col: coord.col },
    threats,
    canSwap,
    swapped: state.swapped,
    humanPlayer: state.humanPlayer,
    config: state.config,
  };
}

export function applySwap(state: GameSnapshot): GameSnapshot {
  if (!state.canSwap || state.winner !== null) {
    return state;
  }

  const nextHumanPlayer =
    state.config.mode === 'ai' ? flipPlayer(state.humanPlayer) : state.humanPlayer;

  const swapRecord: MoveRecord = {
    index: state.moves.length + 1,
    player: state.currentTurn,
    coord: state.lastMove ? { ...state.lastMove } : { row: -1, col: -1 },
    notation: 'Swap',
    isSwap: true,
  };

  const nextMoves = [...state.moves, swapRecord];

  return {
    board: cloneBoard(state.board),
    currentTurn: 'O',
    moves: nextMoves,
    viewPly: nextMoves.length,
    winner: state.winner,
    winningLine: state.winningLine,
    lastMove: state.lastMove ? { ...state.lastMove } : null,
    threats: state.threats,
    canSwap: false,
    swapped: true,
    humanPlayer: nextHumanPlayer,
    config: state.config,
  };
}

export function undoMove(state: GameSnapshot, steps = 1): GameSnapshot {
  const count = Math.floor(steps);
  if (count <= 0 || state.moves.length === 0) {
    return state;
  }

  const targetLen = Math.max(0, state.moves.length - count);
  const keptMoves = state.moves.slice(0, targetLen);
  const removedMoves = state.moves.slice(targetLen);

  const removedSwap = removedMoves.some((m) => m.isSwap);
  const swapped = keptMoves.some((m) => m.isSwap);
  const humanPlayer =
    removedSwap && state.config.mode === 'ai'
      ? flipPlayer(state.humanPlayer)
      : state.humanPlayer;

  const board = createEmptyBoard();
  let lastMove: Coord | null = null;
  let stoneCount = 0;

  for (const m of keptMoves) {
    if (m.isSwap) {
      continue;
    }
    board[m.coord.row][m.coord.col] = m.player;
    lastMove = { row: m.coord.row, col: m.coord.col };
    stoneCount++;
  }

  const currentTurn: Player = stoneCount % 2 === 0 ? 'X' : 'O';
  const { winner, winningLine } = checkWinner(board);
  const threats = detectThreats(board);
  const canSwap =
    state.config.swapRule && stoneCount === 1 && !swapped && winner === null;

  return {
    board,
    currentTurn,
    moves: keptMoves,
    viewPly: keptMoves.length,
    winner,
    winningLine,
    lastMove,
    threats,
    canSwap,
    swapped,
    humanPlayer,
    config: state.config,
  };
}

export function getBoardAtPly(
  state: GameSnapshot,
  ply: number,
): {
  board: CellValue[][];
  lastMove: Coord | null;
  winningLine: Coord[] | null;
  threats: ThreatInfo[];
} {
  const clamped = Math.max(0, Math.min(Math.floor(ply), state.moves.length));
  const board = createEmptyBoard();
  let lastMove: Coord | null = null;

  for (let i = 0; i < clamped; i++) {
    const m = state.moves[i];
    if (m.isSwap) {
      continue;
    }
    board[m.coord.row][m.coord.col] = m.player;
    lastMove = { row: m.coord.row, col: m.coord.col };
  }

  const { winningLine } = checkWinner(board);
  const threats = detectThreats(board);

  return {
    board,
    lastMove,
    winningLine,
    threats,
  };
}
