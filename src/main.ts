import './ui/styles.css';

import { AIClient } from './ai/aiClient';
import { SoundEngine } from './audio/SoundEngine';
import {
  PUZZLES,
  buildPuzzleSnapshot,
  evaluatePuzzleFirstMove,
  generateRandomPuzzle,
  getPuzzleHintCell,
  type PuzzleDef,
} from './game/puzzles';
import {
  applyMove,
  applySwap,
  createInitialSnapshot,
  getBoardAtPly,
  undoMove,
} from './game/rules';
import { SceneController } from './scene/SceneController';
import type {
  CameraPreset,
  Coord,
  GameConfig,
  GameMode,
  GameSnapshot,
  QualityPreset,
} from './types';
import {
  HudController,
  type ActiveMode,
  type HudState,
  type PuzzleFeedback,
  type PuzzleStep,
  type PuzzleSubMode,
  type RandomDifficultyFilter,
  type RandomPuzzleStats,
} from './ui/HudController';

const MIN_AI_DELAY_MS = 220;
const AI_SWAP_DELAY_MS = 380;
const PUZZLE_SOLVED_STORAGE_KEY = 'marble8x8_puzzles_solved';
const RANDOM_PUZZLE_STATS_STORAGE_KEY = 'marble8x8_random_puzzles_stats';
const PUZZLE_DEFENSE_DELAY_MS = 360;
const PUZZLE_STEP1_ROLLBACK_MS = 650;
const PUZZLE_STEP2_ROLLBACK_MS = 600;

function loadRandomPuzzleStats(): RandomPuzzleStats {
  try {
    const raw = window.localStorage.getItem(RANDOM_PUZZLE_STATS_STORAGE_KEY);
    if (!raw) return { solved: 0, streak: 0, bestStreak: 0 };
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') {
      return { solved: 0, streak: 0, bestStreak: 0 };
    }
    const rec = parsed as Record<string, unknown>;
    const solved = typeof rec.solved === 'number' && Number.isFinite(rec.solved) && rec.solved >= 0 ? Math.floor(rec.solved) : 0;
    const streak = typeof rec.streak === 'number' && Number.isFinite(rec.streak) && rec.streak >= 0 ? Math.floor(rec.streak) : 0;
    const bestStreak = typeof rec.bestStreak === 'number' && Number.isFinite(rec.bestStreak) && rec.bestStreak >= 0 ? Math.floor(rec.bestStreak) : streak;
    return { solved, streak, bestStreak: Math.max(bestStreak, streak) };
  } catch {
    return { solved: 0, streak: 0, bestStreak: 0 };
  }
}

function saveRandomPuzzleStats(stats: RandomPuzzleStats): void {
  try {
    window.localStorage.setItem(RANDOM_PUZZLE_STATS_STORAGE_KEY, JSON.stringify(stats));
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

function loadSolvedPuzzleIds(): Set<string> {
  try {
    const raw = window.localStorage.getItem(PUZZLE_SOLVED_STORAGE_KEY);
    if (!raw) return new Set();
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((item): item is string => typeof item === 'string'));
  } catch {
    return new Set();
  }
}

function saveSolvedPuzzleIds(ids: ReadonlySet<string>): void {
  try {
    window.localStorage.setItem(PUZZLE_SOLVED_STORAGE_KEY, JSON.stringify(Array.from(ids)));
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

function findFirstUnsolvedPuzzleIndex(solved: ReadonlySet<string>): number {
  const idx = PUZZLES.findIndex((p) => !solved.has(p.id));
  return idx >= 0 ? idx : 0;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function detectInitialQuality(): QualityPreset {
  if (typeof window === 'undefined') return 'ultra';
  const coarse = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  const narrow = window.innerWidth <= 768;
  return coarse || narrow ? 'balanced' : 'ultra';
}

function isCenterOpening(coord: Coord | null): boolean {
  if (!coord) return false;
  return coord.row >= 3 && coord.row <= 4 && coord.col >= 3 && coord.col <= 4;
}

const appRoot = document.getElementById('app');
if (!appRoot) {
  throw new Error('Root element #app not found');
}

const sceneContainer = document.createElement('div');
sceneContainer.className = 'scene-container';
appRoot.appendChild(sceneContainer);

const sound = new SoundEngine();
const ai = new AIClient();

// Unlock Web Audio on first user interaction anywhere in the viewport
const unlockAudioOnce = (): void => {
  sound.unlock();
};
window.addEventListener('pointerdown', unlockAudioOnce, { once: true, passive: true });
window.addEventListener('keydown', unlockAudioOnce, { once: true, passive: true });

let lastNormalConfig: GameConfig = {
  mode: 'ai',
  humanSide: 'X',
  difficulty: 'master',
  swapRule: true,
};

let state: GameSnapshot = createInitialSnapshot(lastNormalConfig);

let activeMode: ActiveMode = 'game';
let puzzleSubMode: PuzzleSubMode = 'training';
const solvedPuzzleIds: Set<string> = loadSolvedPuzzleIds();
let puzzleIndex = findFirstUnsolvedPuzzleIndex(solvedPuzzleIds);
let randomDifficulty: RandomDifficultyFilter = 'any';
let randomStats: RandomPuzzleStats = loadRandomPuzzleStats();
let randomSequenceNumber = 0;
let currentRandomPuzzle: PuzzleDef | null = null;
let randomPuzzleHadMistake = false;
let currentRandomSolved = false;
let puzzleStep: PuzzleStep = 1;
let puzzleFeedback: PuzzleFeedback | null = null;
let isPuzzleLocked = false;

let cameraPreset: CameraPreset = '3d';
let qualityPreset: QualityPreset = detectInitialQuality();
let showThreats = true;
let showEval = true;
let cleanView = false;

let isWelcomeVisible = true;
let isIntroPlaying = false;
let isAiThinking = false;
let isHintLoading = false;
let hintCell: Coord | null = null;
let evalScore = 0;
let isForcedWin = false;

// Race-condition protection tokens
let gameSessionId = 0;
let aiRequestSeq = 0;
let hintRequestSeq = 0;
let evalRequestSeq = 0;
let puzzleActionSeq = 0;

function isLiveView(): boolean {
  if (activeMode === 'puzzle') return true;
  return state.viewPly === state.moves.length;
}

function isHumanTurn(): boolean {
  if (state.winner !== null) return false;
  if (activeMode === 'puzzle') return puzzleStep !== 'solved';
  if (state.config.mode === 'local') return true;
  return state.currentTurn === state.humanPlayer;
}

function canHumanInteract(): boolean {
  if (activeMode === 'puzzle') {
    return (
      !isWelcomeVisible &&
      !isIntroPlaying &&
      !isPuzzleLocked &&
      puzzleStep !== 'solved' &&
      state.winner === null
    );
  }
  return !isWelcomeVisible && !isIntroPlaying && isLiveView() && !isAiThinking && isHumanTurn();
}

function canUndoNow(): boolean {
  if (activeMode === 'puzzle') return false;
  if (state.moves.length === 0) return false;
  if (state.config.mode === 'local') return true;
  // In AI mode, if AI opened first as X and human hasn't moved yet, nothing for human to undo
  if (!isAiThinking && state.humanPlayer === 'O' && state.moves.length === 1 && !state.swapped) {
    return false;
  }
  return true;
}

function buildHudState(): HudState {
  return {
    snapshot: state,
    activeMode,
    puzzle: {
      subMode: puzzleSubMode,
      puzzles: PUZZLES,
      currentIndex: puzzleIndex,
      currentRandomPuzzle,
      randomSequenceNumber,
      randomDifficulty,
      randomStats,
      step: puzzleStep,
      solvedIds: solvedPuzzleIds,
      feedback: puzzleFeedback,
      isLocked: isPuzzleLocked,
    },
    isAiThinking,
    isHintLoading,
    evalScore,
    isForcedWin,
    cameraPreset,
    showThreats,
    showEval,
    qualityPreset,
    muted: sound.isMuted(),
    cleanView,
    canUndo: canUndoNow(),
    canHint: canHumanInteract(),
    canHumanSwap: activeMode === 'game' && state.canSwap && canHumanInteract(),
  };
}

function buildViewSnapshot(): GameSnapshot {
  if (isLiveView()) {
    return state;
  }
  const historical = getBoardAtPly(state, state.viewPly);
  return {
    ...state,
    board: historical.board,
    lastMove: historical.lastMove,
    winningLine: historical.winningLine,
    threats: historical.threats,
  };
}

function syncAll(animateLastMove = false): void {
  const viewSnap = buildViewSnapshot();
  scene.syncState(viewSnap, {
    showThreats,
    hintCell: isLiveView() ? hintCell : null,
    interactive: canHumanInteract(),
    animateLastMove: isLiveView() && animateLastMove,
  });

  hud.update(buildHudState());
}

function cancelAsyncWork(): void {
  aiRequestSeq++;
  hintRequestSeq++;
  evalRequestSeq++;
  puzzleActionSeq++;
  ai.cancelPending();
  isAiThinking = false;
  isHintLoading = false;
  isPuzzleLocked = false;
}

function playPostMoveAudio(prevState: GameSnapshot, nextState: GameSnapshot): void {
  const movedPlayer = prevState.currentTurn;
  sound.playMove(movedPlayer);

  if (nextState.winner === 'draw') {
    window.setTimeout(() => sound.playDraw(), 180);
    return;
  }

  if (nextState.winner !== null && nextState.winningLine) {
    scene.triggerVictory(nextState.winningLine, nextState.winner);
    window.setTimeout(() => sound.playVictory(), 180);
    return;
  }

  const lastRecord = nextState.moves[nextState.moves.length - 1];
  if (lastRecord?.threatsCreated && lastRecord.threatsCreated.length > 0) {
    window.setTimeout(() => sound.playThreat(), 140);
  }
}

function updateEvalForCurrentState(): void {
  if (state.winner === 'X') {
    evalScore = 1000;
    isForcedWin = true;
    syncAll(false);
    return;
  }
  if (state.winner === 'O') {
    evalScore = -1000;
    isForcedWin = true;
    syncAll(false);
    return;
  }
  if (state.winner === 'draw' || state.moves.length === 0) {
    evalScore = 0;
    isForcedWin = false;
    syncAll(false);
    return;
  }

  const mySession = gameSessionId;
  const myEvalSeq = ++evalRequestSeq;
  const boardSnapshot = state.board;
  const nextTurn = state.currentTurn;

  void ai
    .evaluatePosition(boardSnapshot, nextTurn)
    .then((res) => {
      if (mySession !== gameSessionId || myEvalSeq !== evalRequestSeq) return;
      evalScore = res.evalScore;
      isForcedWin = Boolean(res.isForcedWin);
      hud.update(buildHudState());
    })
    .catch(() => {
      // Ignore cancelled evaluation requests
    });
}

async function triggerAiTurnIfNeeded(): Promise<void> {
  if (state.config.mode !== 'ai') return;
  if (state.winner !== null) return;
  if (state.currentTurn === state.humanPlayer) return;

  const mySession = gameSessionId;
  const myAiSeq = ++aiRequestSeq;
  isAiThinking = true;
  hintCell = null;
  syncAll(false);

  // Optional AI Swap on master / grandmaster if human opened in the 4 central squares
  const shouldAiSwap =
    state.canSwap &&
    (state.config.difficulty === 'master' || state.config.difficulty === 'grandmaster') &&
    isCenterOpening(state.lastMove);

  if (shouldAiSwap) {
    await sleep(AI_SWAP_DELAY_MS);
    if (mySession !== gameSessionId || myAiSeq !== aiRequestSeq) return;

    isAiThinking = false;
    state = applySwap(state);
    sound.playSwap();
    syncAll(false);
    updateEvalForCurrentState();
    return;
  }

  const startedAt = performance.now();
  try {
    const response = await ai.getBestMove(
      state.board,
      state.currentTurn,
      state.config.difficulty,
    );

    if (mySession !== gameSessionId || myAiSeq !== aiRequestSeq) return;

    const elapsed = performance.now() - startedAt;
    const remaining = Math.max(0, MIN_AI_DELAY_MS - elapsed);
    if (remaining > 0) {
      await sleep(remaining);
    }

    if (mySession !== gameSessionId || myAiSeq !== aiRequestSeq) return;

    isAiThinking = false;
    evalScore = response.evalScore;
    isForcedWin = Boolean(response.isForcedWin);

    let movedPrev: GameSnapshot | null = null;
    let movedNext: GameSnapshot | null = null;
    if (response.bestMove) {
      const prev = state;
      const next = applyMove(state, response.bestMove);
      if (next !== state) {
        state = next;
        movedPrev = prev;
        movedNext = next;
      }
    }

    // Sync scene pieces BEFORE triggering victory so the final winning piece exists in scene.pieces
    syncAll(true);
    if (movedPrev && movedNext) {
      playPostMoveAudio(movedPrev, movedNext);
    }
    if (state.winner !== null) {
      updateEvalForCurrentState();
    }
  } catch {
    if (mySession !== gameSessionId || myAiSeq !== aiRequestSeq) return;
    isAiThinking = false;
    syncAll(false);
  }
}

function getActivePuzzle(): PuzzleDef | null {
  if (puzzleSubMode === 'random') {
    return currentRandomPuzzle;
  }
  return PUZZLES[puzzleIndex] ?? null;
}

function loadPuzzle(index: number): void {
  if (PUZZLES.length === 0) return;
  const wrapped = ((index % PUZZLES.length) + PUZZLES.length) % PUZZLES.length;
  cancelAsyncWork();
  scene.clearVictory();

  activeMode = 'puzzle';
  puzzleSubMode = 'training';
  puzzleIndex = wrapped;
  puzzleStep = 1;
  puzzleFeedback = null;
  isPuzzleLocked = false;
  hintCell = null;
  evalScore = 0;
  isForcedWin = false;
  state = buildPuzzleSnapshot(PUZZLES[wrapped]);
}

function loadRandomPuzzle(generateFresh: boolean): void {
  cancelAsyncWork();
  scene.clearVictory();

  activeMode = 'puzzle';
  puzzleSubMode = 'random';
  if (generateFresh || !currentRandomPuzzle) {
    randomSequenceNumber += 1;
    currentRandomPuzzle = generateRandomPuzzle({
      difficulty: randomDifficulty,
      sequenceNumber: randomSequenceNumber,
    });
    randomPuzzleHadMistake = false;
    currentRandomSolved = false;
  }

  puzzleStep = 1;
  puzzleFeedback = null;
  isPuzzleLocked = false;
  hintCell = null;
  evalScore = 0;
  isForcedWin = false;
  state = buildPuzzleSnapshot(currentRandomPuzzle);
}

function recordActivePuzzleSolved(puzzle: PuzzleDef): void {
  if (puzzleSubMode === 'random') {
    if (!currentRandomSolved) {
      currentRandomSolved = true;
      const nextStreak = randomPuzzleHadMistake ? 0 : randomStats.streak + 1;
      randomStats = {
        solved: randomStats.solved + 1,
        streak: nextStreak,
        bestStreak: Math.max(randomStats.bestStreak, nextStreak),
      };
      saveRandomPuzzleStats(randomStats);
    }
    return;
  }

  solvedPuzzleIds.add(puzzle.id);
  saveSolvedPuzzleIds(solvedPuzzleIds);
}

function recordActivePuzzleMistake(): void {
  if (puzzleSubMode !== 'random') return;
  randomPuzzleHadMistake = true;
  if (randomStats.streak !== 0) {
    randomStats = { ...randomStats, streak: 0 };
    saveRandomPuzzleStats(randomStats);
  }
}

async function handlePuzzleMove(coord: Coord): Promise<void> {
  if (!canHumanInteract()) return;
  if (state.board[coord.row]?.[coord.col] !== null) return;

  const puzzle = getActivePuzzle();
  if (!puzzle) return;

  const next = applyMove(state, coord);
  if (next === state) return;

  hintCell = null;
  state = next;
  sound.playMove(puzzle.playerToMove);

  const mySession = gameSessionId;

  if (puzzleStep === 1) {
    if (next.winner === puzzle.playerToMove) {
      recordActivePuzzleSolved(puzzle);
      puzzleStep = 'solved';
      puzzleFeedback = { type: 'success', text: 'Мат! Задача решена' };
      syncAll(true);
      if (next.winningLine) {
        scene.triggerVictory(next.winningLine, next.winner);
      }
      window.setTimeout(() => sound.playVictory(), 180);
      return;
    }

    const evaluation = evaluatePuzzleFirstMove(next.board, puzzle.playerToMove);
    if (evaluation.isMateInTwo && evaluation.opponentBestDefense) {
      const defenseCoord = evaluation.opponentBestDefense;
      const mySeq = ++puzzleActionSeq;
      puzzleStep = 2;
      puzzleFeedback = { type: 'success', text: 'Отлично! Добейте в 1 ход' };
      isPuzzleLocked = true;
      syncAll(true);

      await sleep(PUZZLE_DEFENSE_DELAY_MS);
      if (mySession !== gameSessionId || mySeq !== puzzleActionSeq) return;

      const afterDefense = applyMove(state, defenseCoord);
      state = afterDefense;
      isPuzzleLocked = false;
      syncAll(true);
      sound.playThreat();
      return;
    }

    recordActivePuzzleMistake();
    const mySeq = ++puzzleActionSeq;
    puzzleFeedback = { type: 'error', text: 'Не тот ход — ищите двойную угрозу' };
    isPuzzleLocked = true;
    syncAll(true);

    await sleep(PUZZLE_STEP1_ROLLBACK_MS);
    if (mySession !== gameSessionId || mySeq !== puzzleActionSeq) return;

    sound.playUndo();
    state = buildPuzzleSnapshot(puzzle);
    puzzleStep = 1;
    isPuzzleLocked = false;
    syncAll(false);
    return;
  }

  if (puzzleStep === 2) {
    if (next.winner === puzzle.playerToMove) {
      recordActivePuzzleSolved(puzzle);
      puzzleStep = 'solved';
      puzzleFeedback = { type: 'success', text: 'Мат! Задача решена' };
      syncAll(true);
      if (next.winningLine) {
        scene.triggerVictory(next.winningLine, next.winner);
      }
      window.setTimeout(() => sound.playVictory(), 180);
      return;
    }

    recordActivePuzzleMistake();
    const mySeq = ++puzzleActionSeq;
    puzzleFeedback = { type: 'error', text: 'Промах — найдите 5 в ряд!' };
    isPuzzleLocked = true;
    syncAll(true);

    await sleep(PUZZLE_STEP2_ROLLBACK_MS);
    if (mySession !== gameSessionId || mySeq !== puzzleActionSeq) return;

    sound.playUndo();
    state = undoMove(state, 1);
    puzzleStep = 2;
    isPuzzleLocked = false;
    syncAll(false);
  }
}

function handleCellClick(coord: Coord): void {
  sound.unlock();
  if (activeMode === 'puzzle') {
    void handlePuzzleMove(coord);
    return;
  }
  if (!canHumanInteract()) return;
  if (state.board[coord.row]?.[coord.col] !== null) return;

  const prev = state;
  const next = applyMove(state, coord);
  if (next === state) return;

  hintRequestSeq++;
  isHintLoading = false;
  hintCell = null;
  state = next;

  // Sync scene pieces BEFORE triggering victory so the final winning piece exists in scene.pieces
  syncAll(true);
  playPostMoveAudio(prev, next);

  if (state.config.mode === 'ai' && state.winner === null && state.currentTurn !== state.humanPlayer) {
    void triggerAiTurnIfNeeded();
  } else {
    updateEvalForCurrentState();
  }
}

function runIntroSequence(sessionId: number, onComplete?: () => void): void {
  isIntroPlaying = true;
  hud.setHudRevealed(false);
  syncAll(false);

  scene.playIntro(
    () => {
      if (sessionId !== gameSessionId) return;
      hud.setHudRevealed(true);
    },
    () => {
      if (sessionId !== gameSessionId) return;
      isIntroPlaying = false;
      syncAll(false);
      onComplete?.();
    },
  );
}

function handleWelcomePlay(mode: GameMode): void {
  if (!isWelcomeVisible) return;

  sound.unlock();
  isWelcomeVisible = false;
  hud.setWelcomeVisible(false);

  gameSessionId++;
  cancelAsyncWork();
  scene.clearVictory();

  activeMode = 'game';
  puzzleFeedback = null;
  cameraPreset = '3d';
  lastNormalConfig = { ...lastNormalConfig, mode };
  if (state.config.mode !== mode) {
    state = createInitialSnapshot(lastNormalConfig);
    hintCell = null;
    evalScore = 0;
    isForcedWin = false;
  }

  const session = gameSessionId;
  runIntroSequence(session, () => {
    void triggerAiTurnIfNeeded();
  });
}

function enterInitialPuzzleTrack(): void {
  if (PUZZLES.length > 0 && solvedPuzzleIds.size >= PUZZLES.length) {
    loadRandomPuzzle(!currentRandomPuzzle || currentRandomSolved);
  } else {
    loadPuzzle(findFirstUnsolvedPuzzleIndex(solvedPuzzleIds));
  }
}

function handleWelcomePuzzles(): void {
  if (!isWelcomeVisible) return;

  sound.unlock();
  isWelcomeVisible = false;
  hud.setWelcomeVisible(false);

  gameSessionId++;
  cameraPreset = '3d';
  enterInitialPuzzleTrack();

  const session = gameSessionId;
  runIntroSequence(session);
}

function handleEnterPuzzles(): void {
  if (isWelcomeVisible) {
    handleWelcomePuzzles();
    return;
  }
  if (activeMode === 'puzzle') return;

  gameSessionId++;
  enterInitialPuzzleTrack();
  syncAll(false);
}

function handleSetPuzzleSubMode(subMode: PuzzleSubMode): void {
  if (activeMode !== 'puzzle') return;
  if (subMode === puzzleSubMode) return;

  if (subMode === 'random') {
    loadRandomPuzzle(!currentRandomPuzzle || currentRandomSolved);
  } else {
    loadPuzzle(puzzleIndex);
  }
  syncAll(false);
}

function handleSetRandomDifficulty(difficulty: RandomDifficultyFilter): void {
  randomDifficulty = difficulty;
  if (activeMode !== 'puzzle') return;
  loadRandomPuzzle(true);
  syncAll(false);
}

function handleNewRandomPuzzle(): void {
  if (activeMode !== 'puzzle') return;
  loadRandomPuzzle(true);
  syncAll(false);
}

function handleExitPuzzles(): void {
  if (activeMode !== 'puzzle') return;

  gameSessionId++;
  cancelAsyncWork();
  scene.clearVictory();

  activeMode = 'game';
  puzzleFeedback = null;
  hintCell = null;
  evalScore = 0;
  isForcedWin = false;
  state = createInitialSnapshot(lastNormalConfig);

  syncAll(false);
  void triggerAiTurnIfNeeded();
}

function handleSelectPuzzle(index: number): void {
  loadPuzzle(index);
  syncAll(false);
}

function handleResetPuzzle(): void {
  if (activeMode !== 'puzzle') return;
  if (puzzleSubMode === 'random') {
    loadRandomPuzzle(false);
  } else {
    loadPuzzle(puzzleIndex);
  }
  syncAll(false);
}

function handlePrevPuzzle(): void {
  if (activeMode !== 'puzzle' || puzzleSubMode !== 'training' || puzzleIndex <= 0) return;
  loadPuzzle(puzzleIndex - 1);
  syncAll(false);
}

function handleNextPuzzle(): void {
  if (activeMode !== 'puzzle') return;
  if (puzzleSubMode === 'random') {
    loadRandomPuzzle(true);
    syncAll(false);
    return;
  }
  if (PUZZLES.length === 0) return;

  const allTrainingSolved = solvedPuzzleIds.size >= PUZZLES.length;
  if (puzzleStep === 'solved' && (puzzleIndex >= PUZZLES.length - 1 || allTrainingSolved)) {
    loadRandomPuzzle(!currentRandomPuzzle || currentRandomSolved);
    syncAll(false);
    return;
  }

  if (PUZZLES.length <= 1) return;
  const nextIdx = (puzzleIndex + 1) % PUZZLES.length;
  loadPuzzle(nextIdx);
  syncAll(false);
}

function handleNewGame(config: GameConfig): void {
  if (isWelcomeVisible) {
    isWelcomeVisible = false;
    hud.setWelcomeVisible(false);
  }

  gameSessionId++;
  cancelAsyncWork();
  scene.clearVictory();

  activeMode = 'game';
  puzzleFeedback = null;
  lastNormalConfig = { ...config };
  cameraPreset = '3d';
  state = createInitialSnapshot(config);
  hintCell = null;
  evalScore = 0;
  isForcedWin = false;

  const session = gameSessionId;
  runIntroSequence(session, () => {
    void triggerAiTurnIfNeeded();
  });
}

function handleUndo(): void {
  if (!canUndoNow()) return;

  const wasAiThinking = isAiThinking;
  cancelAsyncWork();
  scene.clearVictory();
  hintCell = null;

  let steps = 1;
  if (state.config.mode === 'ai') {
    if (wasAiThinking) {
      steps = 1;
    } else if (state.winner !== null) {
      const lastMover = state.moves[state.moves.length - 1]?.player;
      steps = lastMover !== state.humanPlayer && state.moves.length >= 2 ? 2 : 1;
    } else if (state.currentTurn === state.humanPlayer && state.moves.length >= 2) {
      steps = 2;
    }
  }

  state = undoMove(state, steps);
  sound.playUndo();
  syncAll(false);
  updateEvalForCurrentState();

  // If after undoing in AI mode it's AI's turn (e.g. empty board and human is O), let AI open
  if (state.config.mode === 'ai' && state.winner === null && state.currentTurn !== state.humanPlayer) {
    void triggerAiTurnIfNeeded();
  }
}

async function handleHint(): Promise<void> {
  if (activeMode === 'puzzle') {
    if (!canHumanInteract()) return;
    const puzzle = getActivePuzzle();
    if (!puzzle) return;
    const step: 1 | 2 = puzzleStep === 2 ? 2 : 1;
    hintCell = getPuzzleHintCell(puzzle, state.board, step);
    sound.playUiTick();
    syncAll(false);
    return;
  }

  if (!canHumanInteract() || isHintLoading) return;

  const mySession = gameSessionId;
  const myHintSeq = ++hintRequestSeq;
  isHintLoading = true;
  hintCell = null;
  syncAll(false);

  try {
    const res = await ai.getHint(state.board, state.currentTurn);
    if (mySession !== gameSessionId || myHintSeq !== hintRequestSeq) return;
    isHintLoading = false;
    hintCell = res.bestMove;
    evalScore = res.evalScore;
    isForcedWin = Boolean(res.isForcedWin);
    sound.playUiTick();
    syncAll(false);
  } catch {
    if (mySession !== gameSessionId || myHintSeq !== hintRequestSeq) return;
    isHintLoading = false;
    syncAll(false);
  }
}

function handleSwap(): void {
  if (!state.canSwap || !canHumanInteract()) return;

  cancelAsyncWork();
  hintCell = null;
  state = applySwap(state);
  sound.playSwap();
  syncAll(false);

  if (state.config.mode === 'ai' && state.currentTurn !== state.humanPlayer) {
    void triggerAiTurnIfNeeded();
  } else {
    updateEvalForCurrentState();
  }
}

function handleViewPly(ply: number): void {
  const clamped = Math.max(0, Math.min(Math.floor(ply), state.moves.length));
  if (clamped === state.viewPly) return;
  hintCell = null;
  state = { ...state, viewPly: clamped };
  syncAll(false);
}

function handleReturnToLive(): void {
  handleViewPly(state.moves.length);
}

const scene = new SceneController(sceneContainer, {
  onCellClick: handleCellClick,
});
scene.setQuality(qualityPreset);
scene.setIdleShowcase(true);

const hud = new HudController(appRoot, {
  onWelcomePlay: handleWelcomePlay,
  onWelcomePuzzles: handleWelcomePuzzles,
  onEnterPuzzles: handleEnterPuzzles,
  onExitPuzzles: handleExitPuzzles,
  onSetPuzzleSubMode: handleSetPuzzleSubMode,
  onSetRandomDifficulty: handleSetRandomDifficulty,
  onNewRandomPuzzle: handleNewRandomPuzzle,
  onSelectPuzzle: handleSelectPuzzle,
  onResetPuzzle: handleResetPuzzle,
  onPrevPuzzle: handlePrevPuzzle,
  onNextPuzzle: handleNextPuzzle,
  onNewGame: handleNewGame,
  onToggleCamera: () => {
    cameraPreset = cameraPreset === '3d' ? 'top' : '3d';
    scene.setCameraPreset(cameraPreset);
    syncAll(false);
  },
  onToggleThreats: () => {
    showThreats = !showThreats;
    syncAll(false);
  },
  onToggleEval: () => {
    showEval = !showEval;
    syncAll(false);
  },
  onToggleQuality: () => {
    qualityPreset = qualityPreset === 'ultra' ? 'balanced' : 'ultra';
    scene.setQuality(qualityPreset);
    syncAll(false);
  },
  onToggleMute: () => {
    sound.unlock();
    const nextMuted = !sound.isMuted();
    sound.setMuted(nextMuted);
    if (!nextMuted) {
      sound.playUiTick();
    }
    syncAll(false);
  },
  onToggleCleanView: () => {
    cleanView = !cleanView;
    syncAll(false);
  },
  onUndo: handleUndo,
  onHint: () => {
    void handleHint();
  },
  onSwap: handleSwap,
  onViewPly: handleViewPly,
  onReturnToLive: handleReturnToLive,
  onUiInteraction: () => {
    sound.unlock();
    sound.playUiTick();
  },
});

// Keyboard shortcuts for convenience
window.addEventListener('keydown', (ev) => {
  if (ev.key === 'Escape') {
    if (hud.isModalOpen()) {
      hud.closeNewGameModal();
    } else if (hud.isSettingsOpen()) {
      hud.closeSettings();
    } else if (cleanView) {
      cleanView = false;
      syncAll(false);
    }
    return;
  }

  if (hud.isModalOpen() || isWelcomeVisible) return;

  if (ev.key === 'ArrowLeft') {
    if (activeMode === 'puzzle') {
      handlePrevPuzzle();
    } else {
      handleViewPly(state.viewPly - 1);
    }
  } else if (ev.key === 'ArrowRight') {
    if (activeMode === 'puzzle') {
      handleNextPuzzle();
    } else {
      handleViewPly(state.viewPly + 1);
    }
  }
});

window.addEventListener('beforeunload', () => {
  cancelAsyncWork();
  ai.dispose();
  scene.dispose();
  hud.dispose();
});

// Initial render: idle 45° showcase with Welcome overlay until user clicks Play
hud.setHudRevealed(false);
hud.setWelcomeVisible(true);
syncAll(false);
