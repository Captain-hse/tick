import './ui/styles.css';

import { AIClient } from './ai/aiClient';
import { SoundEngine } from './audio/SoundEngine';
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
import { HudController } from './ui/HudController';

const MIN_AI_DELAY_MS = 220;
const AI_SWAP_DELAY_MS = 380;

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

let state: GameSnapshot = createInitialSnapshot({
  mode: 'ai',
  humanSide: 'X',
  difficulty: 'master',
  swapRule: true,
});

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

function isLiveView(): boolean {
  return state.viewPly === state.moves.length;
}

function isHumanTurn(): boolean {
  if (state.winner !== null) return false;
  if (state.config.mode === 'local') return true;
  return state.currentTurn === state.humanPlayer;
}

function canHumanInteract(): boolean {
  return !isWelcomeVisible && !isIntroPlaying && isLiveView() && !isAiThinking && isHumanTurn();
}

function canUndoNow(): boolean {
  if (state.moves.length === 0) return false;
  if (state.config.mode === 'local') return true;
  // In AI mode, if AI opened first as X and human hasn't moved yet, nothing for human to undo
  if (!isAiThinking && state.humanPlayer === 'O' && state.moves.length === 1 && !state.swapped) {
    return false;
  }
  return true;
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

  hud.update({
    snapshot: state,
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
    canHumanSwap: state.canSwap && canHumanInteract(),
  });
}

function cancelAsyncWork(): void {
  aiRequestSeq++;
  hintRequestSeq++;
  evalRequestSeq++;
  ai.cancelPending();
  isAiThinking = false;
  isHintLoading = false;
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
      hud.update({
        snapshot: state,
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
        canHumanSwap: state.canSwap && canHumanInteract(),
      });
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

function handleCellClick(coord: Coord): void {
  sound.unlock();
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

  cameraPreset = '3d';
  if (state.config.mode !== mode) {
    state = createInitialSnapshot({ ...state.config, mode });
    hintCell = null;
    evalScore = 0;
    isForcedWin = false;
  }

  const session = gameSessionId;
  runIntroSequence(session, () => {
    void triggerAiTurnIfNeeded();
  });
}

function handleNewGame(config: GameConfig): void {
  if (isWelcomeVisible) {
    isWelcomeVisible = false;
    hud.setWelcomeVisible(false);
  }

  gameSessionId++;
  cancelAsyncWork();
  scene.clearVictory();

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
    handleViewPly(state.viewPly - 1);
  } else if (ev.key === 'ArrowRight') {
    handleViewPly(state.viewPly + 1);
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
