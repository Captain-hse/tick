import { describe, expect, it } from 'vitest';
import type { GameConfig } from '../types';
import {
  BOARD_SIZE,
  WIN_LENGTH,
  applyMove,
  applySwap,
  checkWinner,
  cloneBoard,
  coordToNotation,
  createEmptyBoard,
  createInitialSnapshot,
  detectThreats,
  getBoardAtPly,
  notationToCoord,
  undoMove,
} from './rules';

const baseConfig: GameConfig = {
  mode: 'ai',
  humanSide: 'X',
  difficulty: 'master',
  swapRule: true,
};

describe('notation helpers', () => {
  it('converts coordinates to algebraic notation and back', () => {
    expect(BOARD_SIZE).toBe(8);
    expect(WIN_LENGTH).toBe(5);
    expect(coordToNotation({ row: 0, col: 0 })).toBe('a1');
    expect(coordToNotation({ row: 3, col: 4 })).toBe('e4');
    expect(coordToNotation({ row: 7, col: 7 })).toBe('h8');

    expect(notationToCoord('a1')).toEqual({ row: 0, col: 0 });
    expect(notationToCoord('e4')).toEqual({ row: 3, col: 4 });
    expect(notationToCoord('H8')).toEqual({ row: 7, col: 7 });
    expect(notationToCoord('  c5 ')).toEqual({ row: 4, col: 2 });
  });

  it('rejects invalid notation strings and out-of-bounds coords', () => {
    expect(notationToCoord('')).toBeNull();
    expect(notationToCoord('a0')).toBeNull();
    expect(notationToCoord('a9')).toBeNull();
    expect(notationToCoord('i4')).toBeNull();
    expect(notationToCoord('e44')).toBeNull();
    expect(notationToCoord('Swap')).toBeNull();
    expect(() => coordToNotation({ row: -1, col: 0 })).toThrow(RangeError);
    expect(() => coordToNotation({ row: 8, col: 0 })).toThrow(RangeError);
  });
});

describe('board helpers & win detection', () => {
  it('creates and clones empty 8x8 boards independently', () => {
    const b = createEmptyBoard();
    expect(b).toHaveLength(8);
    expect(b.every((r) => r.length === 8 && r.every((c) => c === null))).toBe(true);

    const copy = cloneBoard(b);
    copy[2][3] = 'X';
    expect(b[2][3]).toBeNull();
    expect(copy[2][3]).toBe('X');
  });

  it('detects 5-in-a-row horizontally', () => {
    const b = createEmptyBoard();
    for (let c = 1; c <= 5; c++) b[4][c] = 'X';
    const res = checkWinner(b);
    expect(res.winner).toBe('X');
    expect(res.winningLine).toEqual([
      { row: 4, col: 1 },
      { row: 4, col: 2 },
      { row: 4, col: 3 },
      { row: 4, col: 4 },
      { row: 4, col: 5 },
    ]);
  });

  it('detects 5-in-a-row vertically', () => {
    const b = createEmptyBoard();
    for (let r = 2; r <= 6; r++) b[r][0] = 'O';
    const res = checkWinner(b);
    expect(res.winner).toBe('O');
    expect(res.winningLine).toHaveLength(5);
    expect(res.winningLine?.[0]).toEqual({ row: 2, col: 0 });
    expect(res.winningLine?.[4]).toEqual({ row: 6, col: 0 });
  });

  it('detects 5-in-a-row on main diagonal (dr=1, dc=1)', () => {
    const b = createEmptyBoard();
    for (let i = 0; i < 5; i++) b[1 + i][2 + i] = 'X';
    const res = checkWinner(b);
    expect(res.winner).toBe('X');
    expect(res.winningLine).toEqual([
      { row: 1, col: 2 },
      { row: 2, col: 3 },
      { row: 3, col: 4 },
      { row: 4, col: 5 },
      { row: 5, col: 6 },
    ]);
  });

  it('detects 5-in-a-row on anti-diagonal (dr=1, dc=-1)', () => {
    const b = createEmptyBoard();
    for (let i = 0; i < 5; i++) b[2 + i][6 - i] = 'O';
    const res = checkWinner(b);
    expect(res.winner).toBe('O');
    expect(res.winningLine).toEqual([
      { row: 2, col: 6 },
      { row: 3, col: 5 },
      { row: 4, col: 4 },
      { row: 5, col: 3 },
      { row: 6, col: 2 },
    ]);
  });

  it('returns exact 6+ winning coords for an overline', () => {
    const b = createEmptyBoard();
    for (let c = 0; c < 6; c++) b[0][c] = 'X';
    const res = checkWinner(b);
    expect(res.winner).toBe('X');
    expect(res.winningLine).toHaveLength(6);
  });

  it('does not declare win for 4-in-a-row', () => {
    const b = createEmptyBoard();
    for (let c = 0; c < 4; c++) b[3][c] = 'X';
    expect(checkWinner(b)).toEqual({ winner: null, winningLine: null });
  });

  it('detects a draw on a completely full board with no 5-in-a-row', () => {
    const b = createEmptyBoard();
    // (Math.floor(c / 2) + r) % 2 guarantees max run <= 2 on all 4 axes
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        b[r][c] = (Math.floor(c / 2) + r) % 2 === 0 ? 'X' : 'O';
      }
    }
    expect(checkWinner(b)).toEqual({ winner: 'draw', winningLine: null });
  });
});

describe('threat detection', () => {
  it('detects open3 (contiguous and split) without false positives on dead 3s', () => {
    const b = createEmptyBoard();
    // Contiguous open3: .XXX..
    b[2][2] = 'X';
    b[2][3] = 'X';
    b[2][4] = 'X';
    const threats1 = detectThreats(b);
    expect(threats1).toHaveLength(1);
    expect(threats1[0].type).toBe('open3');
    expect(threats1[0].player).toBe('X');
    expect(threats1[0].cells).toHaveLength(3);

    // Split open3: .O.OO.
    const b2 = createEmptyBoard();
    b2[5][1] = 'O';
    b2[5][3] = 'O';
    b2[5][4] = 'O';
    const threats2 = detectThreats(b2);
    expect(threats2.some((t) => t.player === 'O' && t.type === 'open3')).toBe(true);

    // Dead 3: O.XXX.O (cannot become open4 in 1 move)
    const b3 = createEmptyBoard();
    b3[4][0] = 'O';
    b3[4][2] = 'X';
    b3[4][3] = 'X';
    b3[4][4] = 'X';
    b3[4][6] = 'O';
    expect(detectThreats(b3).filter((t) => t.player === 'X')).toHaveLength(0);
  });

  it('detects open4 vs closed4 (blocked and split) and avoids duplicate lower threats', () => {
    // Open 4: .XXXX.
    const bOpen = createEmptyBoard();
    for (let c = 2; c <= 5; c++) bOpen[3][c] = 'X';
    const openThreats = detectThreats(bOpen);
    expect(openThreats).toHaveLength(1);
    expect(openThreats[0].type).toBe('open4');
    expect(openThreats[0].cells).toHaveLength(4);

    // Closed 4 at board edge: |XXXX.
    const bEdge = createEmptyBoard();
    for (let c = 0; c <= 3; c++) bEdge[0][c] = 'O';
    const edgeThreats = detectThreats(bEdge);
    expect(edgeThreats).toHaveLength(1);
    expect(edgeThreats[0].type).toBe('closed4');
    expect(edgeThreats[0].player).toBe('O');

    // Closed 4 blocked by opponent: OXXXX.
    const bBlocked = createEmptyBoard();
    bBlocked[4][1] = 'O';
    for (let c = 2; c <= 5; c++) bBlocked[4][c] = 'X';
    const blockedThreats = detectThreats(bBlocked);
    expect(blockedThreats.filter((t) => t.player === 'X')).toHaveLength(1);
    expect(blockedThreats[0].type).toBe('closed4');

    // Split closed 4: XX.XX
    const bSplit = createEmptyBoard();
    bSplit[6][1] = 'X';
    bSplit[6][2] = 'X';
    bSplit[6][4] = 'X';
    bSplit[6][5] = 'X';
    const splitThreats = detectThreats(bSplit);
    expect(splitThreats).toHaveLength(1);
    expect(splitThreats[0].type).toBe('closed4');

    // Completely blocked 4: OXXXXO -> no threat
    const bDead = createEmptyBoard();
    bDead[1][1] = 'O';
    for (let c = 2; c <= 5; c++) bDead[1][c] = 'X';
    bDead[1][6] = 'O';
    expect(detectThreats(bDead).filter((t) => t.player === 'X')).toHaveLength(0);
  });

  it('detects diagonal five threat and does not emit open4/closed4 for those stones', () => {
    const b = createEmptyBoard();
    for (let i = 0; i < 5; i++) b[1 + i][1 + i] = 'X';
    const threats = detectThreats(b);
    expect(threats).toHaveLength(1);
    expect(threats[0].type).toBe('five');
    expect(threats[0].cells).toHaveLength(5);
  });
});

describe('game state transitions, Swap Pie rule, undo, and history scrubbing', () => {
  it('initializes snapshot and resolves random humanSide', () => {
    const s = createInitialSnapshot({ ...baseConfig, humanSide: 'random' });
    expect(['X', 'O']).toContain(s.humanPlayer);
    expect(s.currentTurn).toBe('X');
    expect(s.moves).toHaveLength(0);
    expect(s.canSwap).toBe(false);
  });

  it('applies valid moves, rejects invalid/occupied/finished moves, and tracks threatsCreated', () => {
    let s = createInitialSnapshot({ ...baseConfig, swapRule: false });
    // Invalid out of bounds
    expect(applyMove(s, { row: -1, col: 0 })).toBe(s);

    s = applyMove(s, { row: 3, col: 3 });
    expect(s.board[3][3]).toBe('X');
    expect(s.currentTurn).toBe('O');
    expect(s.canSwap).toBe(false);
    expect(s.moves[0].notation).toBe('d4');

    // Occupied cell rejected
    expect(applyMove(s, { row: 3, col: 3 })).toBe(s);

    // Play out to an X win on row 3
    s = applyMove(s, { row: 0, col: 0 }); // O
    s = applyMove(s, { row: 3, col: 4 }); // X
    s = applyMove(s, { row: 0, col: 1 }); // O
    s = applyMove(s, { row: 3, col: 5 }); // X -> creates open3
    expect(s.moves[s.moves.length - 1].threatsCreated?.some((t) => t.type === 'open3')).toBe(true);

    s = applyMove(s, { row: 0, col: 2 }); // O
    s = applyMove(s, { row: 3, col: 6 }); // X -> creates open4
    expect(s.moves[s.moves.length - 1].threatsCreated?.some((t) => t.type === 'open4')).toBe(true);

    s = applyMove(s, { row: 0, col: 3 }); // O
    s = applyMove(s, { row: 3, col: 7 }); // X -> wins with 5!
    expect(s.winner).toBe('X');
    expect(s.winningLine).toHaveLength(5);

    // Further moves rejected once finished
    expect(applyMove(s, { row: 7, col: 7 })).toBe(s);
  });

  it('supports Pie (Swap) rule after move 1 and handles undo across Swap properly', () => {
    let s = createInitialSnapshot({ ...baseConfig, mode: 'ai', humanSide: 'O', swapRule: true });
    expect(s.canSwap).toBe(false);
    expect(applySwap(s)).toBe(s);

    // Move 1: X plays d4
    s = applyMove(s, { row: 3, col: 3 });
    expect(s.canSwap).toBe(true);
    expect(s.currentTurn).toBe('O');
    expect(s.humanPlayer).toBe('O');

    // Human (O) invokes Swap -> human becomes X, AI becomes O, O still to move!
    const swappedState = applySwap(s);
    expect(swappedState.swapped).toBe(true);
    expect(swappedState.canSwap).toBe(false);
    expect(swappedState.humanPlayer).toBe('X');
    expect(swappedState.currentTurn).toBe('O');
    expect(swappedState.board[3][3]).toBe('X');
    expect(swappedState.moves).toHaveLength(2);
    expect(swappedState.moves[1].isSwap).toBe(true);
    expect(swappedState.moves[1].notation).toBe('Swap');

    // Cannot swap twice
    expect(applySwap(swappedState)).toBe(swappedState);

    // Newly-assigned O now moves at e5
    const afterO = applyMove(swappedState, { row: 4, col: 4 });
    expect(afterO.board[4][4]).toBe('O');
    expect(afterO.currentTurn).toBe('X');
    expect(afterO.moves).toHaveLength(3);

    // Undo 1 step removes O's move at e5, preserving swap
    const undo1 = undoMove(afterO, 1);
    expect(undo1.moves).toHaveLength(2);
    expect(undo1.swapped).toBe(true);
    expect(undo1.canSwap).toBe(false);
    expect(undo1.humanPlayer).toBe('X');
    expect(undo1.currentTurn).toBe('O');
    expect(undo1.board[4][4]).toBeNull();
    expect(undo1.board[3][3]).toBe('X');

    // Undo 1 more step removes Swap record -> restores humanPlayer='O' and canSwap=true
    const undo2 = undoMove(undo1, 1);
    expect(undo2.moves).toHaveLength(1);
    expect(undo2.swapped).toBe(false);
    expect(undo2.canSwap).toBe(true);
    expect(undo2.humanPlayer).toBe('O');
    expect(undo2.currentTurn).toBe('O');
    expect(undo2.board[3][3]).toBe('X');

    // Undo 2 steps directly from afterO removes e5 + Swap in one call
    const undoBoth = undoMove(afterO, 2);
    expect(undoBoth.moves).toHaveLength(1);
    expect(undoBoth.swapped).toBe(false);
    expect(undoBoth.canSwap).toBe(true);
    expect(undoBoth.humanPlayer).toBe('O');
    expect(undoBoth.currentTurn).toBe('O');

    // Undo all returns empty initial board
    const undoAll = undoMove(afterO, 10);
    expect(undoAll.moves).toHaveLength(0);
    expect(undoAll.currentTurn).toBe('X');
    expect(undoAll.lastMove).toBeNull();
    expect(undoAll.board[3][3]).toBeNull();
  });

  it('reconstructs historical boards accurately via getBoardAtPly including swap records', () => {
    let s = createInitialSnapshot({ ...baseConfig, swapRule: true });
    s = applyMove(s, { row: 3, col: 3 }); // ply 1: X d4
    s = applySwap(s); // ply 2: Swap
    s = applyMove(s, { row: 4, col: 4 }); // ply 3: O e5
    s = applyMove(s, { row: 3, col: 4 }); // ply 4: X e4

    const p0 = getBoardAtPly(s, 0);
    expect(p0.board[3][3]).toBeNull();
    expect(p0.lastMove).toBeNull();

    const p1 = getBoardAtPly(s, 1);
    expect(p1.board[3][3]).toBe('X');
    expect(p1.board[4][4]).toBeNull();
    expect(p1.lastMove).toEqual({ row: 3, col: 3 });

    // Ply 2 is the Swap record: board still has only X at d4
    const p2 = getBoardAtPly(s, 2);
    expect(p2.board[3][3]).toBe('X');
    expect(p2.board[4][4]).toBeNull();
    expect(p2.lastMove).toEqual({ row: 3, col: 3 });

    const p3 = getBoardAtPly(s, 3);
    expect(p3.board[3][3]).toBe('X');
    expect(p3.board[4][4]).toBe('O');
    expect(p3.board[3][4]).toBeNull();
    expect(p3.lastMove).toEqual({ row: 4, col: 4 });

    // Out-of-range ply clamps cleanly
    const pMax = getBoardAtPly(s, 99);
    expect(pMax.board[3][4]).toBe('X');
    expect(pMax.lastMove).toEqual({ row: 3, col: 4 });
  });
});
