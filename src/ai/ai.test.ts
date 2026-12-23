import { describe, expect, it } from 'vitest';
import { createEmptyBoard, notationToCoord } from '../game/rules';
import type { CellValue, Difficulty, Player } from '../types';
import { AIClient } from './aiClient';
import { computeBestMove, computeEval } from './search';
import { findVCF } from './vcf';

function placeStones(
  board: CellValue[][],
  player: Player,
  notations: string[],
): CellValue[][] {
  for (const n of notations) {
    const c = notationToCoord(n);
    if (!c) throw new Error(`Invalid notation: ${n}`);
    board[c.row][c.col] = player;
  }
  return board;
}

describe('AI Engine (search, VCF, eval, AIClient)', () => {
  it('opens in the center (d4, e4, d5, or e5) on an empty board', () => {
    const board = createEmptyBoard();
    const validCenters = new Set(['3,3', '3,4', '4,3', '4,4']);

    for (const difficulty of ['novice', 'amateur', 'master', 'grandmaster'] as Difficulty[]) {
      const res = computeBestMove(board, 'X', difficulty);
      expect(res.bestMove).not.toBeNull();
      const key = `${res.bestMove!.row},${res.bestMove!.col}`;
      expect(validCenters.has(key)).toBe(true);
      expect(res.evalScore).toBe(0);
    }
  });

  it('finds immediate win in 1 across all difficulties (including novice)', () => {
    const board = createEmptyBoard();
    // X has 4 in a row on rank 4: b4, c4, d4, e4 -> a4 or f4 wins immediately
    placeStones(board, 'X', ['b4', 'c4', 'd4', 'e4']);
    placeStones(board, 'O', ['b5', 'c5', 'd5']);

    const winKeys = new Set(['3,0', '3,5']); // a4 or f4
    for (const difficulty of ['novice', 'amateur', 'master', 'grandmaster'] as Difficulty[]) {
      const res = computeBestMove(board, 'X', difficulty);
      expect(res.bestMove).not.toBeNull();
      expect(winKeys.has(`${res.bestMove!.row},${res.bestMove!.col}`)).toBe(true);
      expect(res.evalScore).toBe(1000);
      expect(res.isForcedWin).toBe(true);
    }
  });

  it('blocks opponent 4-in-a-row threat', () => {
    const board = createEmptyBoard();
    // O threatens immediate win at f4 (blocked on left by X at a4)
    placeStones(board, 'X', ['a4', 'c2', 'd2']);
    placeStones(board, 'O', ['b4', 'c4', 'd4', 'e4']);

    const mustBlock = notationToCoord('f4')!;
    for (const difficulty of ['amateur', 'master', 'grandmaster'] as Difficulty[]) {
      const res = computeBestMove(board, 'X', difficulty);
      expect(res.bestMove).toEqual(mustBlock);
    }
  });

  it('blocks opponent split 4-in-a-row threat (XX.XX)', () => {
    const board = createEmptyBoard();
    // O has b3, c3, e3, f3 -> d3 completes 5
    placeStones(board, 'O', ['b3', 'c3', 'e3', 'f3']);
    placeStones(board, 'X', ['b6', 'c6', 'd6']);

    const mustBlock = notationToCoord('d3')!;
    for (const difficulty of ['amateur', 'master', 'grandmaster'] as Difficulty[]) {
      const res = computeBestMove(board, 'X', difficulty);
      expect(res.bestMove).toEqual(mustBlock);
    }
  });

  it('blocks opponent open 3 threat', () => {
    const board = createEmptyBoard();
    // O has an open 3 at c4, d4, e4; X must block at b4 or f4
    placeStones(board, 'O', ['c4', 'd4', 'e4']);
    placeStones(board, 'X', ['c2', 'f2']);

    const validBlocks = new Set(['3,1', '3,5']); // b4 or f4
    for (const difficulty of ['amateur', 'master', 'grandmaster'] as Difficulty[]) {
      const res = computeBestMove(board, 'X', difficulty);
      expect(res.bestMove).not.toBeNull();
      expect(validBlocks.has(`${res.bestMove!.row},${res.bestMove!.col}`)).toBe(true);
    }
  });

  it('finds a 4+3 fork via VCF and grandmaster search', () => {
    const board = createEmptyBoard();
    // Playing e5 creates:
    // - horizontal closed 4 on rank 5: a5(O) b5(X) c5(X) d5(X) e5(X) f5(.)
    // - vertical open 3 on file e: e3(X) e4(X) e5(X) with e2(.) and e6(.) open
    placeStones(board, 'O', ['a5', 'a1', 'b1', 'h8']);
    placeStones(board, 'X', ['b5', 'c5', 'd5', 'e3', 'e4']);

    const forkCell = notationToCoord('e5')!;
    const vcfMove = findVCF(board, 'X', 8, Date.now() + 200);
    expect(vcfMove).toEqual(forkCell);

    const gmRes = computeBestMove(board, 'X', 'grandmaster');
    expect(gmRes.bestMove).toEqual(forkCell);
    expect(gmRes.evalScore).toBe(1000);
    expect(gmRes.isForcedWin).toBe(true);
  });

  it('reports evalScore always from X perspective in [-1000, 1000]', () => {
    // Empty board -> 0
    const empty = createEmptyBoard();
    expect(computeEval(empty, 'X').evalScore).toBe(0);

    // X winning position -> positive
    const xAhead = createEmptyBoard();
    placeStones(xAhead, 'X', ['c4', 'd4', 'e4', 'd5']);
    placeStones(xAhead, 'O', ['a1', 'h8']);
    const xEval = computeEval(xAhead, 'X').evalScore;
    expect(xEval).toBeGreaterThan(0);
    expect(xEval).toBeLessThanOrEqual(1000);

    // O winning position -> negative (even when it's O's turn)
    const oAhead = createEmptyBoard();
    placeStones(oAhead, 'O', ['c4', 'd4', 'e4', 'd5']);
    placeStones(oAhead, 'X', ['a1', 'h8']);
    const oEval = computeEval(oAhead, 'O').evalScore;
    expect(oEval).toBeLessThan(0);
    expect(oEval).toBeGreaterThanOrEqual(-1000);

    // X already has 5 in a row -> +1000
    const xWon = createEmptyBoard();
    placeStones(xWon, 'X', ['b4', 'c4', 'd4', 'e4', 'f4']);
    expect(computeEval(xWon, 'O').evalScore).toBe(1000);

    // O already has 5 in a row -> -1000
    const oWon = createEmptyBoard();
    placeStones(oWon, 'O', ['b4', 'c4', 'd4', 'e4', 'f4']);
    expect(computeEval(oWon, 'X').evalScore).toBe(-1000);
  });

  it('produces distinct, graduated intermediate evalScore values across game phases', () => {
    // 1. Opening / minor positional edge (X controls center d4, O off in corner a1, O to move)
    const opening = createEmptyBoard();
    placeStones(opening, 'X', ['d4']);
    placeStones(opening, 'O', ['a1']);
    const openingEval = computeEval(opening, 'O').evalScore;
    expect(openingEval).toBeGreaterThan(0);
    expect(openingEval).toBeLessThan(350);

    // 2. Strong tactical advantage (X has a blockable closed 4 + open 2, O must block -> not saturated to ±1000)
    const strong = createEmptyBoard();
    placeStones(strong, 'X', ['b4', 'c4', 'd4', 'e4', 'd5']);
    placeStones(strong, 'O', ['a4', 'a1', 'h8', 'a8']);
    const strongEval = computeEval(strong, 'O').evalScore;
    expect(strongEval).toBeGreaterThan(350);
    expect(strongEval).toBeLessThan(950);
    expect(strongEval).toBeGreaterThan(openingEval);

    // 3. Terminal 5-in-a-row win -> exact ±1000
    const xWin = createEmptyBoard();
    placeStones(xWin, 'X', ['b4', 'c4', 'd4', 'e4', 'f4']);
    expect(computeEval(xWin, 'O').evalScore).toBe(1000);

    const oWin = createEmptyBoard();
    placeStones(oWin, 'O', ['b4', 'c4', 'd4', 'e4', 'f4']);
    expect(computeEval(oWin, 'X').evalScore).toBe(-1000);
  });

  it('grandmaster computes a complex midgame move in under 800ms', () => {
    // Balanced midgame without an immediate VCF so iterative deepening runs fully
    const board = createEmptyBoard();
    placeStones(board, 'X', ['d4', 'e5', 'c6', 'f3', 'b4', 'g5']);
    placeStones(board, 'O', ['e4', 'd5', 'f6', 'c3', 'g4', 'b5']);

    const t0 = performance.now();
    const res = computeBestMove(board, 'X', 'grandmaster');
    const elapsed = performance.now() - t0;

    expect(res.bestMove).not.toBeNull();
    expect(res.depth).toBeGreaterThanOrEqual(4);
    expect(res.evalScore).toBeGreaterThanOrEqual(-1000);
    expect(res.evalScore).toBeLessThanOrEqual(1000);
    expect(elapsed).toBeLessThan(800);
  });

  it('AIClient works via fallback in Node/Vitest environment', async () => {
    const client = new AIClient();
    const board = createEmptyBoard();
    placeStones(board, 'X', ['b4', 'c4', 'd4', 'e4']);
    placeStones(board, 'O', ['b5', 'c5']);

    const moveRes = await client.getBestMove(board, 'X', 'master');
    expect(moveRes.type).toBe('move');
    expect(moveRes.bestMove).not.toBeNull();
    expect(moveRes.evalScore).toBe(1000);

    const hintRes = await client.getHint(board, 'X');
    expect(hintRes.type).toBe('hint');
    expect(hintRes.bestMove).not.toBeNull();

    const evalRes = await client.evaluatePosition(board, 'X');
    expect(evalRes.type).toBe('eval');
    expect(evalRes.bestMove).toBeNull();
    expect(evalRes.evalScore).toBe(1000);

    // Cancellation rejects pending promise cleanly
    const pendingPromise = client.getBestMove(board, 'O', 'amateur');
    client.cancelPending();
    await expect(pendingPromise).rejects.toThrow('AI request cancelled');

    client.dispose();
  });
});
