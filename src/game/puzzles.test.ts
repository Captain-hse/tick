import { describe, expect, it } from 'vitest';
import {
  PUZZLES,
  buildPuzzleSnapshot,
  evaluatePuzzleFirstMove,
  generateRandomPuzzle,
  getPuzzleHintCell,
  type PuzzleDef,
  type PuzzleDifficulty,
} from './puzzles';
import { BOARD_SIZE, checkWinner, cloneBoard } from './rules';
import type { Player } from '../types';

function flip(player: Player): Player {
  return player === 'X' ? 'O' : 'X';
}

describe('puzzles collection', () => {
  it('contains at least 8 varied puzzles with unique ids, both sides, and difficulty progression', () => {
    expect(PUZZLES.length).toBeGreaterThanOrEqual(8);

    const ids = new Set(PUZZLES.map((p) => p.id));
    expect(ids.size).toBe(PUZZLES.length);

    const players = new Set(PUZZLES.map((p) => p.playerToMove));
    expect(players.has('X')).toBe(true);
    expect(players.has('O')).toBe(true);

    const difficulties = new Set(PUZZLES.map((p) => p.difficulty));
    expect(difficulties.has('Лёгкая')).toBe(true);
    expect(difficulties.has('Средняя')).toBe(true);
    expect(difficulties.has('Сложная')).toBe(true);

    const order: Record<string, number> = {
      Лёгкая: 0,
      Средняя: 1,
      Сложная: 2,
    };
    for (let i = 1; i < PUZZLES.length; i++) {
      expect(order[PUZZLES[i].difficulty]).toBeGreaterThanOrEqual(
        order[PUZZLES[i - 1].difficulty],
      );
    }
  });

  for (const puzzle of PUZZLES) {
    describe(`puzzle "${puzzle.id}" (${puzzle.difficulty}, ${puzzle.playerToMove} to move)`, () => {
      it('has all initial stones in bounds with no duplicates', () => {
        const seen = new Set<string>();
        for (const stone of puzzle.initialStones) {
          expect(stone.coord.row).toBeGreaterThanOrEqual(0);
          expect(stone.coord.row).toBeLessThan(BOARD_SIZE);
          expect(stone.coord.col).toBeGreaterThanOrEqual(0);
          expect(stone.coord.col).toBeLessThan(BOARD_SIZE);
          const key = `${stone.coord.row},${stone.coord.col}`;
          expect(seen.has(key)).toBe(false);
          seen.add(key);
        }
      });

      it('builds a valid initial snapshot with no winner and no immediate mate-in-1', () => {
        const snapshot = buildPuzzleSnapshot(puzzle);
        expect(snapshot.currentTurn).toBe(puzzle.playerToMove);
        expect(snapshot.humanPlayer).toBe(puzzle.playerToMove);
        expect(snapshot.moves).toEqual([]);
        expect(snapshot.viewPly).toBe(0);
        expect(snapshot.winner).toBeNull();
        expect(snapshot.winningLine).toBeNull();
        expect(snapshot.lastMove).toBeNull();
        expect(snapshot.canSwap).toBe(false);
        expect(snapshot.swapped).toBe(false);
        expect(snapshot.config).toEqual({
          mode: 'ai',
          humanSide: puzzle.playerToMove,
          difficulty: 'grandmaster',
          swapRule: false,
        });

        expect(checkWinner(snapshot.board).winner).toBeNull();

        // playerToMove must NOT have an immediate mate-in-1 win
        for (let r = 0; r < BOARD_SIZE; r++) {
          for (let c = 0; c < BOARD_SIZE; c++) {
            if (snapshot.board[r][c] !== null) continue;
            const next = cloneBoard(snapshot.board);
            next[r][c] = puzzle.playerToMove;
            expect(checkWinner(next).winner).not.toBe(puzzle.playerToMove);
          }
        }
      });

      it('verifies every solutionFirstMove is a genuine mate-in-2 against ALL opponent defenses', () => {
        expect(puzzle.solutionFirstMoves.length).toBeGreaterThanOrEqual(1);
        const snapshot = buildPuzzleSnapshot(puzzle);
        const opponent = flip(puzzle.playerToMove);

        for (const firstMove of puzzle.solutionFirstMoves) {
          expect(firstMove.row).toBeGreaterThanOrEqual(0);
          expect(firstMove.row).toBeLessThan(BOARD_SIZE);
          expect(firstMove.col).toBeGreaterThanOrEqual(0);
          expect(firstMove.col).toBeLessThan(BOARD_SIZE);
          expect(snapshot.board[firstMove.row][firstMove.col]).toBeNull();

          const boardAfterFirst = cloneBoard(snapshot.board);
          boardAfterFirst[firstMove.row][firstMove.col] = puzzle.playerToMove;

          // Must not immediately win in 1
          expect(checkWinner(boardAfterFirst).winner).toBeNull();

          const evalResult = evaluatePuzzleFirstMove(
            boardAfterFirst,
            puzzle.playerToMove,
          );
          expect(evalResult.isMateInTwo).toBe(true);
          expect(evalResult.winningReplies.length).toBeGreaterThanOrEqual(2);
          expect(evalResult.opponentBestDefense).not.toBeNull();

          // After opponent blocks ANY cell in winningReplies, playerToMove still has an immediate win
          for (const defense of evalResult.winningReplies) {
            const boardAfterDefense = cloneBoard(boardAfterFirst);
            expect(boardAfterDefense[defense.row][defense.col]).toBeNull();
            boardAfterDefense[defense.row][defense.col] = opponent;

            // Opponent defense must not win for opponent
            expect(checkWinner(boardAfterDefense).winner).toBeNull();

            let hasWinningReply = false;
            for (let r = 0; r < BOARD_SIZE; r++) {
              for (let c = 0; c < BOARD_SIZE; c++) {
                if (boardAfterDefense[r][c] !== null) continue;
                const boardAfterSecond = cloneBoard(boardAfterDefense);
                boardAfterSecond[r][c] = puzzle.playerToMove;
                if (checkWinner(boardAfterSecond).winner === puzzle.playerToMove) {
                  hasWinningReply = true;
                  break;
                }
              }
              if (hasWinningReply) break;
            }
            expect(hasWinningReply).toBe(true);
          }
        }
        // Also verify every mate-in-2 move on the board is accounted for in solutionFirstMoves
        const allMateInTwoMoves: string[] = [];
        for (let r = 0; r < BOARD_SIZE; r++) {
          for (let c = 0; c < BOARD_SIZE; c++) {
            if (snapshot.board[r][c] !== null) continue;
            const next = cloneBoard(snapshot.board);
            next[r][c] = puzzle.playerToMove;
            if (evaluatePuzzleFirstMove(next, puzzle.playerToMove).isMateInTwo) {
              allMateInTwoMoves.push(`${r},${c}`);
            }
          }
        }
        const declared = puzzle.solutionFirstMoves
          .map((m) => `${m.row},${m.col}`)
          .sort();
        expect(allMateInTwoMoves.sort()).toEqual(declared);
      });

      it('provides valid hints for both step 1 and step 2', () => {
        const snapshot = buildPuzzleSnapshot(puzzle);
        const opponent = flip(puzzle.playerToMove);

        const hint1 = getPuzzleHintCell(puzzle, snapshot.board, 1);
        expect(hint1).not.toBeNull();
        expect(
          puzzle.solutionFirstMoves.some(
            (m) => m.row === hint1!.row && m.col === hint1!.col,
          ),
        ).toBe(true);
        expect(snapshot.board[hint1!.row][hint1!.col]).toBeNull();

        const boardAfterFirst = cloneBoard(snapshot.board);
        boardAfterFirst[hint1!.row][hint1!.col] = puzzle.playerToMove;
        const evalResult = evaluatePuzzleFirstMove(
          boardAfterFirst,
          puzzle.playerToMove,
        );
        expect(evalResult.opponentBestDefense).not.toBeNull();

        const boardAfterDefense = cloneBoard(boardAfterFirst);
        const def = evalResult.opponentBestDefense!;
        boardAfterDefense[def.row][def.col] = opponent;

        const hint2 = getPuzzleHintCell(puzzle, boardAfterDefense, 2);
        expect(hint2).not.toBeNull();
        expect(boardAfterDefense[hint2!.row][hint2!.col]).toBeNull();

        const finalBoard = cloneBoard(boardAfterDefense);
        finalBoard[hint2!.row][hint2!.col] = puzzle.playerToMove;
        expect(checkWinner(finalBoard).winner).toBe(puzzle.playerToMove);
      });
    });
  }
});

describe('evaluatePuzzleFirstMove edge cases', () => {
  it('returns isMateInTwo=false when board already has a 5-in-a-row winner', () => {
    const snapshot = buildPuzzleSnapshot(PUZZLES[0]);
    for (let c = 0; c < 5; c++) {
      snapshot.board[0][c] = 'X';
    }
    const res = evaluatePuzzleFirstMove(snapshot.board, 'X');
    expect(res.isMateInTwo).toBe(false);
    expect(res.winningReplies).toEqual([]);
    expect(res.opponentBestDefense).toBeNull();
  });

  it('returns isMateInTwo=false when opponent has an immediate winning threat', () => {
    // In counter-attack-x, O has an immediate win at (4,3). Playing elsewhere fails.
    const counterPuzzle = PUZZLES.find((p) => p.id === 'counter-attack-x')!;
    const snapshot = buildPuzzleSnapshot(counterPuzzle);
    // Play a non-blocking move at (0,0)
    snapshot.board[0][0] = 'X';
    const res = evaluatePuzzleFirstMove(snapshot.board, 'X');
    expect(res.isMateInTwo).toBe(false);
  });
});

function verifyValidMateInTwoPuzzle(puzzle: PuzzleDef): void {
  expect(puzzle.id).toMatch(/^random-\d+-\d+$/);
  expect(puzzle.title.startsWith('Случайная · ')).toBe(true);
  expect(puzzle.subtitle).toBe(
    `Ход ${puzzle.playerToMove} · Найдите мат в 2 хода`,
  );
  expect(['Лёгкая', 'Средняя', 'Сложная']).toContain(puzzle.difficulty);
  expect(['X', 'O']).toContain(puzzle.playerToMove);

  // All initial stones in bounds with no duplicates
  const seen = new Set<string>();
  for (const stone of puzzle.initialStones) {
    expect(stone.coord.row).toBeGreaterThanOrEqual(0);
    expect(stone.coord.row).toBeLessThan(BOARD_SIZE);
    expect(stone.coord.col).toBeGreaterThanOrEqual(0);
    expect(stone.coord.col).toBeLessThan(BOARD_SIZE);
    const key = `${stone.coord.row},${stone.coord.col}`;
    expect(seen.has(key)).toBe(false);
    seen.add(key);
  }

  const snapshot = buildPuzzleSnapshot(puzzle);
  const opponent = flip(puzzle.playerToMove);

  // No initial winner
  expect(checkWinner(snapshot.board).winner).toBeNull();

  // No immediate mate-in-1 for playerToMove
  for (let r = 0; r < BOARD_SIZE; r++) {
    for (let c = 0; c < BOARD_SIZE; c++) {
      if (snapshot.board[r][c] !== null) continue;
      const next = cloneBoard(snapshot.board);
      next[r][c] = puzzle.playerToMove;
      expect(checkWinner(next).winner).not.toBe(puzzle.playerToMove);
    }
  }

  // Focused tactical puzzle: 1..2 valid mate-in-2 first moves
  expect(puzzle.solutionFirstMoves.length).toBeGreaterThanOrEqual(1);
  expect(puzzle.solutionFirstMoves.length).toBeLessThanOrEqual(2);

  // Compute all mate-in-2 first moves on the board and verify exact match
  const allMateInTwoMoves: string[] = [];
  for (let r = 0; r < BOARD_SIZE; r++) {
    for (let c = 0; c < BOARD_SIZE; c++) {
      if (snapshot.board[r][c] !== null) continue;
      const next = cloneBoard(snapshot.board);
      next[r][c] = puzzle.playerToMove;
      if (evaluatePuzzleFirstMove(next, puzzle.playerToMove).isMateInTwo) {
        allMateInTwoMoves.push(`${r},${c}`);
      }
    }
  }
  const declared = puzzle.solutionFirstMoves
    .map((m) => `${m.row},${m.col}`)
    .sort();
  expect(allMateInTwoMoves.sort()).toEqual(declared);

  // Verify forced mate against ALL opponent defenses for every solution move
  for (const firstMove of puzzle.solutionFirstMoves) {
    expect(snapshot.board[firstMove.row][firstMove.col]).toBeNull();
    const boardAfterFirst = cloneBoard(snapshot.board);
    boardAfterFirst[firstMove.row][firstMove.col] = puzzle.playerToMove;
    expect(checkWinner(boardAfterFirst).winner).toBeNull();

    const evalResult = evaluatePuzzleFirstMove(
      boardAfterFirst,
      puzzle.playerToMove,
    );
    expect(evalResult.isMateInTwo).toBe(true);
    expect(evalResult.winningReplies.length).toBeGreaterThanOrEqual(2);
    expect(evalResult.opponentBestDefense).not.toBeNull();

    for (const defense of evalResult.winningReplies) {
      const boardAfterDefense = cloneBoard(boardAfterFirst);
      expect(boardAfterDefense[defense.row][defense.col]).toBeNull();
      boardAfterDefense[defense.row][defense.col] = opponent;
      expect(checkWinner(boardAfterDefense).winner).toBeNull();

      let hasWinningReply = false;
      for (let r = 0; r < BOARD_SIZE; r++) {
        for (let c = 0; c < BOARD_SIZE; c++) {
          if (boardAfterDefense[r][c] !== null) continue;
          const boardAfterSecond = cloneBoard(boardAfterDefense);
          boardAfterSecond[r][c] = puzzle.playerToMove;
          if (checkWinner(boardAfterSecond).winner === puzzle.playerToMove) {
            hasWinningReply = true;
            break;
          }
        }
        if (hasWinningReply) break;
      }
      expect(hasWinningReply).toBe(true);
    }
  }

  // Verify valid step 1 and step 2 hints
  const hint1 = getPuzzleHintCell(puzzle, snapshot.board, 1);
  expect(hint1).not.toBeNull();
  expect(
    puzzle.solutionFirstMoves.some(
      (m) => m.row === hint1!.row && m.col === hint1!.col,
    ),
  ).toBe(true);
  expect(snapshot.board[hint1!.row][hint1!.col]).toBeNull();

  const boardAfterHint1 = cloneBoard(snapshot.board);
  boardAfterHint1[hint1!.row][hint1!.col] = puzzle.playerToMove;
  const evalAfterHint1 = evaluatePuzzleFirstMove(
    boardAfterHint1,
    puzzle.playerToMove,
  );
  expect(evalAfterHint1.opponentBestDefense).not.toBeNull();

  const boardAfterOpp = cloneBoard(boardAfterHint1);
  const def = evalAfterHint1.opponentBestDefense!;
  boardAfterOpp[def.row][def.col] = opponent;

  const hint2 = getPuzzleHintCell(puzzle, boardAfterOpp, 2);
  expect(hint2).not.toBeNull();
  expect(boardAfterOpp[hint2!.row][hint2!.col]).toBeNull();

  const finalBoard = cloneBoard(boardAfterOpp);
  finalBoard[hint2!.row][hint2!.col] = puzzle.playerToMove;
  expect(checkWinner(finalBoard).winner).toBe(puzzle.playerToMove);
}

describe('generateRandomPuzzle', () => {
  it('generates 24 mathematically valid puzzles across all difficulties within 1000ms', () => {
    const modes: Array<PuzzleDifficulty | 'any'> = [
      'Лёгкая',
      'Средняя',
      'Сложная',
      'any',
    ];
    const generated: PuzzleDef[] = [];

    const startMs = performance.now();
    let seq = 1;
    for (const mode of modes) {
      for (let i = 0; i < 6; i++) {
        const puzzle = generateRandomPuzzle({
          difficulty: mode,
          sequenceNumber: seq,
        });
        if (mode !== 'any') {
          expect(puzzle.difficulty).toBe(mode);
        }
        expect(puzzle.id.endsWith(`-${seq}`)).toBe(true);
        generated.push(puzzle);
        seq++;
      }
    }
    const elapsedMs = performance.now() - startMs;

    expect(generated.length).toBe(24);
    expect(elapsedMs).toBeLessThan(1000);

    for (const puzzle of generated) {
      verifyValidMateInTwoPuzzle(puzzle);
    }
  });

  it('respects explicit player option for both X and O', () => {
    const puzzleX = generateRandomPuzzle({
      difficulty: 'Средняя',
      player: 'X',
      sequenceNumber: 101,
    });
    expect(puzzleX.playerToMove).toBe('X');
    expect(puzzleX.difficulty).toBe('Средняя');
    expect(puzzleX.id.endsWith('-101')).toBe(true);
    verifyValidMateInTwoPuzzle(puzzleX);

    const puzzleO = generateRandomPuzzle({
      difficulty: 'Сложная',
      player: 'O',
      sequenceNumber: 102,
    });
    expect(puzzleO.playerToMove).toBe('O');
    expect(puzzleO.difficulty).toBe('Сложная');
    expect(puzzleO.id.endsWith('-102')).toBe(true);
    verifyValidMateInTwoPuzzle(puzzleO);
  });
});
