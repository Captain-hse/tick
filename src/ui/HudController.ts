import type { PuzzleDef, PuzzleDifficulty } from '../game/puzzles';
import type {
  CameraPreset,
  Difficulty,
  GameConfig,
  GameMode,
  GameSnapshot,
  MoveRecord,
  Player,
  QualityPreset,
} from '../types';

export type ActiveMode = 'game' | 'puzzle';
export type PuzzleSubMode = 'training' | 'random';
export type RandomDifficultyFilter = PuzzleDifficulty | 'any';
export type PuzzleStep = 1 | 2 | 'solved';

export interface RandomPuzzleStats {
  solved: number;
  streak: number;
  bestStreak: number;
}

export interface PuzzleFeedback {
  type: 'neutral' | 'error' | 'success';
  text: string;
}

export interface PuzzleHudInfo {
  subMode: PuzzleSubMode;
  puzzles: readonly PuzzleDef[];
  currentIndex: number;
  currentRandomPuzzle: PuzzleDef | null;
  randomSequenceNumber: number;
  randomDifficulty: RandomDifficultyFilter;
  randomStats: RandomPuzzleStats;
  step: PuzzleStep;
  solvedIds: ReadonlySet<string>;
  feedback: PuzzleFeedback | null;
  isLocked: boolean;
}

export interface HudState {
  snapshot: GameSnapshot;
  activeMode: ActiveMode;
  puzzle: PuzzleHudInfo;
  isAiThinking: boolean;
  isHintLoading: boolean;
  evalScore: number;
  isForcedWin?: boolean;
  cameraPreset: CameraPreset;
  showThreats: boolean;
  showEval: boolean;
  qualityPreset: QualityPreset;
  muted: boolean;
  cleanView: boolean;
  canUndo: boolean;
  canHint: boolean;
  canHumanSwap: boolean;
}

export interface HudCallbacks {
  onWelcomePlay: (mode: GameMode) => void;
  onWelcomePuzzles: () => void;
  onEnterPuzzles: () => void;
  onExitPuzzles: () => void;
  onSetPuzzleSubMode: (subMode: PuzzleSubMode) => void;
  onSetRandomDifficulty: (difficulty: RandomDifficultyFilter) => void;
  onNewRandomPuzzle: () => void;
  onSelectPuzzle: (index: number) => void;
  onResetPuzzle: () => void;
  onPrevPuzzle: () => void;
  onNextPuzzle: () => void;
  onNewGame: (config: GameConfig) => void;
  onToggleCamera: () => void;
  onToggleThreats: () => void;
  onToggleEval: () => void;
  onToggleQuality: () => void;
  onToggleMute: () => void;
  onToggleCleanView: () => void;
  onUndo: () => void;
  onHint: () => void;
  onSwap: () => void;
  onViewPly: (ply: number) => void;
  onReturnToLive: () => void;
  onUiInteraction?: () => void;
}

const DIFFICULTY_LABELS: Record<Difficulty, string> = {
  novice: 'Новичок',
  amateur: 'Любитель',
  master: 'Мастер',
  grandmaster: 'Гроссмейстер',
};

function formatEvalLabel(score: number, winner: Player | 'draw' | null, isForcedWin?: boolean): string {
  if (winner === 'X') return 'X#';
  if (winner === 'O') return 'O#';
  if (winner === 'draw') return '0.0';
  if (isForcedWin || Math.abs(score) >= 990) {
    return score >= 0 ? '+M' : '-M';
  }
  const pawns = score / 100;
  if (Math.abs(pawns) < 0.05) return '0.0';
  return `${pawns > 0 ? '+' : ''}${pawns.toFixed(1)}`;
}

function evalScoreToPercent(score: number, winner: Player | 'draw' | null): number {
  if (winner === 'X') return 100;
  if (winner === 'O') return 0;
  if (winner === 'draw') return 50;
  if (score >= 990) return 100;
  if (score <= -990) return 0;
  const norm = Math.min(1, Math.abs(score) / 1000);
  const offset = 50 * Math.pow(norm, 0.9);
  const pct = score >= 0 ? 50 + offset : 50 - offset;
  return Math.max(0, Math.min(100, pct));
}

export class HudController {
  private readonly callbacks: HudCallbacks;
  private readonly hudRoot: HTMLDivElement;

  // Top bar elements
  private readonly pieceDot: HTMLSpanElement;
  private readonly statusText: HTMLSpanElement;
  private readonly thinkingDot: HTMLSpanElement;
  private readonly btnNewGame: HTMLButtonElement;
  private readonly btnSettings: HTMLButtonElement;
  private readonly btnCleanRestore: HTMLButtonElement;

  // Settings popover elements
  private readonly settingsPopover: HTMLDivElement;
  private readonly settingsCloseBtn: HTMLButtonElement;
  private readonly cameraButtons: HTMLButtonElement[];
  private readonly qualityButtons: HTMLButtonElement[];
  private readonly toggleThreats: HTMLInputElement;
  private readonly toggleEval: HTMLInputElement;
  private readonly toggleSound: HTMLInputElement;
  private readonly btnSettingsPuzzles: HTMLButtonElement;
  private readonly settingsPuzzlesBadge: HTMLSpanElement;
  private readonly btnClean: HTMLButtonElement;

  // Eval bar elements
  private readonly evalWrap: HTMLDivElement;
  private readonly evalTopLabel: HTMLSpanElement;
  private readonly evalBottomLabel: HTMLSpanElement;
  private readonly evalFillX: HTMLDivElement;

  // Side panel elements
  private readonly sidePanel: HTMLElement;
  private readonly panelMeta: HTMLSpanElement;
  private readonly btnCollapse: HTMLButtonElement;
  private readonly historyBanner: HTMLDivElement;
  private readonly historyBannerText: HTMLSpanElement;
  private readonly btnReturnLive: HTMLButtonElement;
  private readonly swapBar: HTMLDivElement;
  private readonly btnSwap: HTMLButtonElement;
  private readonly movesList: HTMLDivElement;
  private readonly btnNavFirst: HTMLButtonElement;
  private readonly btnNavPrev: HTMLButtonElement;
  private readonly btnNavNext: HTMLButtonElement;
  private readonly btnNavLast: HTMLButtonElement;
  private readonly btnUndo: HTMLButtonElement;
  private readonly btnHint: HTMLButtonElement;
  private readonly btnMobileHistory: HTMLButtonElement;
  private readonly mobileHistoryLabel: HTMLSpanElement;

  // Puzzle panel elements
  private readonly puzzleTabTraining: HTMLButtonElement;
  private readonly puzzleTabRandom: HTMLButtonElement;
  private readonly puzzleTitle: HTMLSpanElement;
  private readonly puzzleDifficulty: HTMLSpanElement;
  private readonly puzzleSolvedCounter: HTMLSpanElement;
  private readonly puzzleSubtitle: HTMLParagraphElement;
  private readonly puzzleFeedbackBanner: HTMLDivElement;
  private readonly randomStatsSolved: HTMLSpanElement;
  private readonly randomStatsStreak: HTMLSpanElement;
  private readonly randomDiffButtons: HTMLButtonElement[];
  private readonly btnPuzzlePrev: HTMLButtonElement;
  private readonly puzzleSwitcherLabel: HTMLSpanElement;
  private readonly btnPuzzleNextNav: HTMLButtonElement;
  private readonly puzzleList: HTMLDivElement;
  private readonly btnPuzzleExit: HTMLButtonElement;
  private readonly btnPuzzleReset: HTMLButtonElement;
  private readonly btnPuzzleHint: HTMLButtonElement;
  private readonly btnPuzzleNext: HTMLButtonElement;
  private readonly puzzleNextLabelDesktop: HTMLSpanElement;
  private readonly puzzleNextLabelMobile: HTMLSpanElement;
  private readonly btnMobilePuzzles: HTMLButtonElement;
  private readonly mobilePuzzlesLabel: HTMLSpanElement;

  // Welcome overlay elements
  private readonly welcomeOverlay: HTMLElement;
  private readonly welcomeModeButtons: HTMLButtonElement[];
  private readonly btnWelcomePlay: HTMLButtonElement;
  private readonly btnWelcomePuzzles: HTMLButtonElement;
  private readonly welcomePuzzlesBadge: HTMLSpanElement;
  private readonly btnWelcomeConfig: HTMLButtonElement;

  // Modal elements
  private readonly modalBackdrop: HTMLDivElement;
  private readonly modalCloseBtn: HTMLButtonElement;
  private readonly modalCancelBtn: HTMLButtonElement;
  private readonly modalStartBtn: HTMLButtonElement;
  private readonly diffField: HTMLDivElement;
  private readonly sideField: HTMLDivElement;
  private readonly swapCheckbox: HTMLInputElement;
  private readonly modeButtons: HTMLButtonElement[];
  private readonly diffButtons: HTMLButtonElement[];
  private readonly sideButtons: HTMLButtonElement[];

  private draftConfig: GameConfig = {
    mode: 'ai',
    difficulty: 'master',
    humanSide: 'X',
    swapRule: true,
  };
  private lastState: HudState | null = null;
  private lastMovesSignature = '';
  private lastPuzzleListSignature = '';
  private welcomeVisible = true;
  private welcomeMode: GameMode = 'ai';
  private modalOpen = false;
  private settingsOpen = false;
  private panelCollapsed = false;
  private readonly handleDocumentPointerDown = (ev: PointerEvent): void => {
    if (!this.settingsOpen) return;
    const target = ev.target as Node | null;
    if (!target) return;
    if (this.settingsPopover.contains(target) || this.btnSettings.contains(target)) {
      return;
    }
    this.closeSettings();
  };

  constructor(container: HTMLElement, callbacks: HudCallbacks) {
    this.callbacks = callbacks;
    this.panelCollapsed = typeof window !== 'undefined' && window.innerWidth <= 768;

    this.hudRoot = document.createElement('div');
    this.hudRoot.className = 'hud-root hud-intro-hidden';
    this.hudRoot.innerHTML = `
      <header class="hud-topbar hud-glass" role="toolbar" aria-label="Управление партией">
        <div class="hud-status">
          <span class="hud-piece-dot is-x" data-ref="pieceDot">X</span>
          <span class="hud-status-text" data-ref="statusText">Ход X</span>
          <span class="hud-thinking-dot" data-ref="thinkingDot" aria-hidden="true"></span>
        </div>
        <div class="hud-toolbar">
          <button type="button" class="hud-btn is-primary hud-btn-newgame" data-ref="btnNewGame" title="Начать новую партию" aria-label="Новая игра">
            <span class="hud-btn-icon" aria-hidden="true">+</span>
            <span class="hud-btn-label-desktop">Новая игра</span>
          </button>
          <button
            type="button"
            class="hud-btn hud-btn-settings"
            data-ref="btnSettings"
            aria-haspopup="true"
            aria-expanded="false"
            aria-controls="hud-settings-popover"
            title="Настройки"
            aria-label="Настройки"
          >
            <span class="hud-btn-icon" aria-hidden="true">⚙</span>
            <span class="hud-btn-label-desktop">Настройки</span>
          </button>
        </div>
      </header>

      <div
        class="hud-settings-popover hud-glass"
        id="hud-settings-popover"
        data-ref="settingsPopover"
        role="dialog"
        aria-label="Настройки"
      >
        <div class="hud-settings-header">
          <span class="hud-settings-title">Настройки</span>
          <button type="button" class="hud-settings-close" data-ref="settingsCloseBtn" aria-label="Закрыть настройки">×</button>
        </div>

        <div class="hud-settings-section">
          <span class="hud-settings-label">Ракурс камеры</span>
          <div class="hud-segmented">
            <button type="button" class="hud-seg-btn" data-camera="3d">3D</button>
            <button type="button" class="hud-seg-btn" data-camera="top">Сверху</button>
          </div>
        </div>

        <div class="hud-settings-section">
          <span class="hud-settings-label">Качество графики</span>
          <div class="hud-segmented">
            <button type="button" class="hud-seg-btn" data-quality="ultra">Ultra</button>
            <button type="button" class="hud-seg-btn" data-quality="balanced">Balanced</button>
          </div>
        </div>

        <div class="hud-settings-section">
          <span class="hud-settings-label">Интерфейс</span>
          <div class="hud-settings-toggles">
            <label class="hud-settings-toggle-row">
              <span class="hud-settings-toggle-label">Подсветка угроз</span>
              <input type="checkbox" class="hud-switch-input" data-ref="toggleThreats" />
            </label>
            <label class="hud-settings-toggle-row">
              <span class="hud-settings-toggle-label">Шкала оценки (Eval)</span>
              <input type="checkbox" class="hud-switch-input" data-ref="toggleEval" />
            </label>
            <label class="hud-settings-toggle-row">
              <span class="hud-settings-toggle-label">Звук</span>
              <input type="checkbox" class="hud-switch-input" data-ref="toggleSound" />
            </label>
          </div>
        </div>

        <div class="hud-settings-divider"></div>

        <div class="hud-settings-section">
          <span class="hud-settings-label">Тренировка</span>
          <button type="button" class="hud-btn hud-settings-puzzle-btn" data-ref="btnSettingsPuzzles">
            <span>Задачи · Мат в 2</span>
            <span class="hud-puzzle-badge" data-ref="settingsPuzzlesBadge">0/8</span>
          </button>
        </div>

        <div class="hud-settings-divider"></div>

        <div class="hud-settings-section">
          <span class="hud-settings-label">Режим просмотра</span>
          <button type="button" class="hud-btn hud-settings-clean-btn" data-ref="btnClean">Чистый вид</button>
        </div>

        <div class="hud-settings-divider"></div>

        <div class="hud-brand-footer">
          <a class="hud-brand-link" href="https://apriamov.tech/" target="_blank" rel="noopener noreferrer" aria-label="Apriamov.Tech">
            APRIAMOV<span class="hud-brand-dot">.TECH</span>
          </a>
        </div>
      </div>

      <button type="button" class="hud-clean-restore hud-glass" data-ref="btnCleanRestore">
        Вернуть панель
      </button>

      <aside class="hud-eval hud-glass" data-ref="evalWrap" aria-label="Оценка позиции">
        <span class="hud-eval-label" data-ref="evalTopLabel">0.0</span>
        <div class="hud-eval-track">
          <div class="hud-eval-fill-x" data-ref="evalFillX"></div>
          <div class="hud-eval-midline"></div>
        </div>
        <span class="hud-eval-label" data-ref="evalBottomLabel">X</span>
      </aside>

      <aside class="hud-sidepanel hud-glass" data-ref="sidePanel" aria-label="История ходов">
        <div class="hud-panel-header">
          <div class="hud-panel-title-wrap">
            <span class="hud-panel-title">Мраморные 8×8</span>
            <span class="hud-panel-meta" data-ref="panelMeta">Против ИИ · Мастер</span>
          </div>
          <button type="button" class="hud-panel-collapse-btn" data-ref="btnCollapse" aria-label="Свернуть или развернуть панель">▾</button>
        </div>
        <div class="hud-panel-body">
          <div class="hud-history-banner" data-ref="historyBanner">
            <span data-ref="historyBannerText">Просмотр истории</span>
            <button type="button" data-ref="btnReturnLive">Вернуться к партии</button>
          </div>
          <div class="hud-history-drawer" data-ref="historyDrawer">
            <div class="hud-moves" data-ref="movesList" role="list">
              <div class="hud-moves-empty">Сделайте первый ход на мраморной доске</div>
            </div>
            <div class="hud-nav" aria-label="Навигация по истории">
              <button type="button" class="hud-btn" data-ref="btnNavFirst" title="В начало">|&lt;</button>
              <button type="button" class="hud-btn" data-ref="btnNavPrev" title="Предыдущий ход">&lt;</button>
              <button type="button" class="hud-btn" data-ref="btnNavNext" title="Следующий ход">&gt;</button>
              <button type="button" class="hud-btn" data-ref="btnNavLast" title="К последнему ходу">&gt;|</button>
            </div>
          </div>
          <div class="hud-dock-row">
            <div class="hud-swap-bar" data-ref="swapBar">
              <button type="button" class="hud-btn is-accent" data-ref="btnSwap">
                <span class="hud-swap-label-desktop">Поменяться (Swap)</span>
                <span class="hud-swap-label-mobile">Swap</span>
              </button>
            </div>
            <div class="hud-actions">
              <button type="button" class="hud-btn" data-ref="btnUndo">Отмена</button>
              <button type="button" class="hud-btn" data-ref="btnHint">Подсказка</button>
            </div>
            <button
              type="button"
              class="hud-btn hud-dock-history-btn"
              data-ref="btnMobileHistory"
              aria-expanded="false"
              aria-label="Показать или скрыть историю ходов"
            >
              <span data-ref="mobileHistoryLabel">Ходы (0)</span>
              <span class="hud-dock-chevron" aria-hidden="true">▴</span>
            </button>
          </div>

          <div class="hud-puzzle-drawer" data-ref="puzzleDrawer">
            <div class="hud-puzzle-tabs-wrap">
              <div class="hud-segmented hud-puzzle-tabs" role="tablist" aria-label="Режим задач">
                <button type="button" class="hud-seg-btn is-selected" data-ref="puzzleTabTraining" data-puzzle-tab="training" role="tab" aria-selected="true">Обучение (0/9)</button>
                <button type="button" class="hud-seg-btn" data-ref="puzzleTabRandom" data-puzzle-tab="random" role="tab" aria-selected="false">Случайные</button>
              </div>
            </div>

            <div class="hud-puzzle-header">
              <div class="hud-puzzle-meta-row">
                <span class="hud-puzzle-diff" data-ref="puzzleDifficulty">Лёгкая</span>
                <span class="hud-puzzle-solved-count" data-ref="puzzleSolvedCounter">Решено 0 / 9</span>
              </div>
              <span class="hud-puzzle-title" data-ref="puzzleTitle">Задача 1</span>
              <p class="hud-puzzle-subtitle" data-ref="puzzleSubtitle">Найдите двойную угрозу за 2 хода</p>
            </div>

            <div class="hud-puzzle-feedback" data-ref="puzzleFeedbackBanner" role="status" aria-live="polite"></div>

            <div class="hud-puzzle-random-section" data-ref="puzzleRandomSection">
              <div class="hud-random-stats" aria-label="Статистика случайных задач">
                <div class="hud-random-stat">
                  <span class="hud-random-stat-label">Решено</span>
                  <span class="hud-random-stat-value" data-ref="randomStatsSolved">0</span>
                </div>
                <div class="hud-random-stat">
                  <span class="hud-random-stat-label">Серия</span>
                  <span class="hud-random-stat-value is-streak" data-ref="randomStatsStreak">0</span>
                </div>
              </div>

              <div class="hud-random-filter-wrap">
                <span class="hud-random-filter-label">Сложность</span>
                <div class="hud-random-filter" role="group" aria-label="Фильтр сложности">
                  <button type="button" class="hud-filter-pill is-selected" data-random-diff="any">Все</button>
                  <button type="button" class="hud-filter-pill" data-random-diff="Лёгкая">Лёгкая</button>
                  <button type="button" class="hud-filter-pill" data-random-diff="Средняя">Средняя</button>
                  <button type="button" class="hud-filter-pill" data-random-diff="Сложная">Сложная</button>
                </div>
              </div>
            </div>

            <div class="hud-puzzle-training-section" data-ref="puzzleTrainingSection">
              <div class="hud-puzzle-switcher" aria-label="Переключение задач">
                <button type="button" class="hud-btn hud-puzzle-nav-btn" data-ref="btnPuzzlePrev" title="Предыдущая задача" aria-label="Предыдущая задача">←</button>
                <span class="hud-puzzle-switcher-label" data-ref="puzzleSwitcherLabel">Задача 1 / 9</span>
                <button type="button" class="hud-btn hud-puzzle-nav-btn" data-ref="btnPuzzleNextNav" title="Следующая задача" aria-label="Следующая задача">→</button>
              </div>

              <div class="hud-puzzle-list" data-ref="puzzleList" role="list" aria-label="Список задач"></div>
            </div>

            <div class="hud-puzzle-exit-wrap">
              <button type="button" class="hud-btn hud-puzzle-exit-btn" data-ref="btnPuzzleExit">Обычная игра</button>
            </div>
          </div>

          <div class="hud-puzzle-dock">
            <div class="hud-puzzle-actions">
              <button type="button" class="hud-btn" data-ref="btnPuzzleReset">Заново</button>
              <button type="button" class="hud-btn" data-ref="btnPuzzleHint">Подсказка</button>
              <button type="button" class="hud-btn hud-puzzle-next-btn" data-ref="btnPuzzleNext">
                <span class="hud-puzzle-next-label-desktop" data-ref="puzzleNextLabelDesktop">Следующая →</span>
                <span class="hud-puzzle-next-label-mobile" data-ref="puzzleNextLabelMobile">След. →</span>
              </button>
            </div>
            <button
              type="button"
              class="hud-btn hud-dock-puzzles-btn"
              data-ref="btnMobilePuzzles"
              aria-expanded="false"
              aria-label="Показать или скрыть список задач"
            >
              <span data-ref="mobilePuzzlesLabel">Задачи (1/9)</span>
              <span class="hud-dock-chevron" aria-hidden="true">▴</span>
            </button>
          </div>
        </div>
      </aside>

      <section class="hud-welcome" data-ref="welcomeOverlay" aria-label="Добро пожаловать">
        <div class="hud-welcome-card hud-glass">
          <div class="hud-welcome-head">
            <span class="hud-welcome-kicker">Пять в ряд</span>
            <h1 class="hud-welcome-title">Мраморные 8×8</h1>
          </div>
          <div class="hud-segmented hud-welcome-mode" role="group" aria-label="Режим игры">
            <button type="button" class="hud-seg-btn is-selected" data-welcome-mode="ai">Против ИИ</button>
            <button type="button" class="hud-seg-btn" data-welcome-mode="local">Вдвоём</button>
          </div>
          <div class="hud-welcome-actions">
            <button type="button" class="hud-welcome-play" data-ref="btnWelcomePlay">Играть</button>
            <button type="button" class="hud-welcome-puzzles" data-ref="btnWelcomePuzzles">
              <span class="hud-welcome-puzzles-label">Задачи · Мат в 2 хода</span>
              <span class="hud-welcome-puzzles-badge" data-ref="welcomePuzzlesBadge">0/8</span>
            </button>
            <button type="button" class="hud-welcome-config" data-ref="btnWelcomeConfig">Настроить партию</button>
          </div>
          <div class="hud-welcome-brand">
            <a class="hud-brand-link" href="https://apriamov.tech/" target="_blank" rel="noopener noreferrer" aria-label="Apriamov.Tech">
              APRIAMOV<span class="hud-brand-dot">.TECH</span>
            </a>
          </div>
        </div>
      </section>

      <div class="hud-modal-backdrop" data-ref="modalBackdrop" role="dialog" aria-modal="true" aria-labelledby="hud-modal-title">
        <div class="hud-modal hud-glass">
          <div class="hud-modal-header">
            <h2 class="hud-modal-title" id="hud-modal-title">Новая партия</h2>
            <button type="button" class="hud-modal-close" data-ref="modalCloseBtn" aria-label="Закрыть">×</button>
          </div>

          <div class="hud-field">
            <span class="hud-field-label">Режим игры</span>
            <div class="hud-segmented">
              <button type="button" class="hud-seg-btn" data-mode="ai">Против ИИ</button>
              <button type="button" class="hud-seg-btn" data-mode="local">Вдвоём</button>
            </div>
          </div>

          <div class="hud-field" data-ref="diffField">
            <span class="hud-field-label">Сложность ИИ</span>
            <div class="hud-segmented cols-2">
              <button type="button" class="hud-seg-btn" data-diff="novice">Новичок</button>
              <button type="button" class="hud-seg-btn" data-diff="amateur">Любитель</button>
              <button type="button" class="hud-seg-btn" data-diff="master">Мастер</button>
              <button type="button" class="hud-seg-btn" data-diff="grandmaster">Гроссмейстер</button>
            </div>
          </div>

          <div class="hud-field" data-ref="sideField">
            <span class="hud-field-label">Ваша сторона</span>
            <div class="hud-segmented">
              <button type="button" class="hud-seg-btn" data-side="X">X (первый)</button>
              <button type="button" class="hud-seg-btn" data-side="O">O (второй)</button>
              <button type="button" class="hud-seg-btn" data-side="random">Случайно</button>
            </div>
          </div>

          <div class="hud-field">
            <label class="hud-switch-row">
              <span class="hud-switch-text">
                <span class="hud-switch-title">Правило Swap</span>
                <span class="hud-switch-desc">После 1-го хода X второй игрок может забрать его сторону вместо ответного хода</span>
              </span>
              <input type="checkbox" class="hud-switch-input" data-ref="swapCheckbox" />
            </label>
          </div>

          <div class="hud-modal-footer">
            <button type="button" class="hud-btn" data-ref="modalCancelBtn">Отмена</button>
            <button type="button" class="hud-btn is-primary" data-ref="modalStartBtn">Начать партию</button>
          </div>
        </div>
      </div>
    `;

    container.appendChild(this.hudRoot);

    const ref = <T extends HTMLElement>(name: string): T => {
      const el = this.hudRoot.querySelector<T>(`[data-ref="${name}"]`);
      if (!el) throw new Error(`Missing HUD element: ${name}`);
      return el;
    };

    this.pieceDot = ref('pieceDot');
    this.statusText = ref('statusText');
    this.thinkingDot = ref('thinkingDot');
    this.btnNewGame = ref('btnNewGame');
    this.btnSettings = ref('btnSettings');
    this.btnCleanRestore = ref('btnCleanRestore');

    this.settingsPopover = ref('settingsPopover');
    this.settingsCloseBtn = ref('settingsCloseBtn');
    this.cameraButtons = Array.from(
      this.hudRoot.querySelectorAll<HTMLButtonElement>('[data-camera]'),
    );
    this.qualityButtons = Array.from(
      this.hudRoot.querySelectorAll<HTMLButtonElement>('[data-quality]'),
    );
    this.toggleThreats = ref('toggleThreats');
    this.toggleEval = ref('toggleEval');
    this.toggleSound = ref('toggleSound');
    this.btnSettingsPuzzles = ref('btnSettingsPuzzles');
    this.settingsPuzzlesBadge = ref('settingsPuzzlesBadge');
    this.btnClean = ref('btnClean');

    this.evalWrap = ref('evalWrap');
    this.evalTopLabel = ref('evalTopLabel');
    this.evalBottomLabel = ref('evalBottomLabel');
    this.evalFillX = ref('evalFillX');

    this.sidePanel = ref('sidePanel');
    this.panelMeta = ref('panelMeta');
    this.btnCollapse = ref('btnCollapse');
    this.historyBanner = ref('historyBanner');
    this.historyBannerText = ref('historyBannerText');
    this.btnReturnLive = ref('btnReturnLive');
    this.swapBar = ref('swapBar');
    this.btnSwap = ref('btnSwap');
    this.movesList = ref('movesList');
    this.btnNavFirst = ref('btnNavFirst');
    this.btnNavPrev = ref('btnNavPrev');
    this.btnNavNext = ref('btnNavNext');
    this.btnNavLast = ref('btnNavLast');
    this.btnUndo = ref('btnUndo');
    this.btnHint = ref('btnHint');
    this.btnMobileHistory = ref('btnMobileHistory');
    this.mobileHistoryLabel = ref('mobileHistoryLabel');

    this.puzzleTabTraining = ref('puzzleTabTraining');
    this.puzzleTabRandom = ref('puzzleTabRandom');
    this.puzzleTitle = ref('puzzleTitle');
    this.puzzleDifficulty = ref('puzzleDifficulty');
    this.puzzleSolvedCounter = ref('puzzleSolvedCounter');
    this.puzzleSubtitle = ref('puzzleSubtitle');
    this.puzzleFeedbackBanner = ref('puzzleFeedbackBanner');
    this.randomStatsSolved = ref('randomStatsSolved');
    this.randomStatsStreak = ref('randomStatsStreak');
    this.randomDiffButtons = Array.from(
      this.hudRoot.querySelectorAll<HTMLButtonElement>('[data-random-diff]'),
    );
    this.btnPuzzlePrev = ref('btnPuzzlePrev');
    this.puzzleSwitcherLabel = ref('puzzleSwitcherLabel');
    this.btnPuzzleNextNav = ref('btnPuzzleNextNav');
    this.puzzleList = ref('puzzleList');
    this.btnPuzzleExit = ref('btnPuzzleExit');
    this.btnPuzzleReset = ref('btnPuzzleReset');
    this.btnPuzzleHint = ref('btnPuzzleHint');
    this.btnPuzzleNext = ref('btnPuzzleNext');
    this.puzzleNextLabelDesktop = ref('puzzleNextLabelDesktop');
    this.puzzleNextLabelMobile = ref('puzzleNextLabelMobile');
    this.btnMobilePuzzles = ref('btnMobilePuzzles');
    this.mobilePuzzlesLabel = ref('mobilePuzzlesLabel');

    this.welcomeOverlay = ref('welcomeOverlay');
    this.welcomeModeButtons = Array.from(
      this.hudRoot.querySelectorAll<HTMLButtonElement>('[data-welcome-mode]'),
    );
    this.btnWelcomePlay = ref('btnWelcomePlay');
    this.btnWelcomePuzzles = ref('btnWelcomePuzzles');
    this.welcomePuzzlesBadge = ref('welcomePuzzlesBadge');
    this.btnWelcomeConfig = ref('btnWelcomeConfig');

    this.modalBackdrop = ref('modalBackdrop');
    this.modalCloseBtn = ref('modalCloseBtn');
    this.modalCancelBtn = ref('modalCancelBtn');
    this.modalStartBtn = ref('modalStartBtn');
    this.diffField = ref('diffField');
    this.sideField = ref('sideField');
    this.swapCheckbox = ref('swapCheckbox');
    this.modeButtons = Array.from(this.hudRoot.querySelectorAll<HTMLButtonElement>('[data-mode]'));
    this.diffButtons = Array.from(this.hudRoot.querySelectorAll<HTMLButtonElement>('[data-diff]'));
    this.sideButtons = Array.from(this.hudRoot.querySelectorAll<HTMLButtonElement>('[data-side]'));

    this.applyCollapseState();
    this.bindEvents();
  }

  public update(state: HudState): void {
    this.lastState = state;
    const { snapshot } = state;
    const isPuzzleMode = state.activeMode === 'puzzle';
    const totalPlies = snapshot.moves.length;
    const isHistoryView = !isPuzzleMode && snapshot.viewPly < totalPlies;

    // Mode & Clean View classes
    this.hudRoot.classList.toggle('hud-puzzle-mode', isPuzzleMode);
    this.hudRoot.classList.toggle(
      'hud-puzzle-random',
      isPuzzleMode && state.puzzle.subMode === 'random',
    );
    this.hudRoot.classList.toggle('is-clean', state.cleanView);
    if (state.cleanView && this.settingsOpen) {
      this.closeSettings();
    }

    // Update puzzle badges on Welcome & Settings even in normal mode
    const totalPuzzles = state.puzzle.puzzles.length;
    const solvedCount = state.puzzle.solvedIds.size;
    const randomSolved = state.puzzle.randomStats.solved;
    const allTrainingDone = totalPuzzles > 0 && solvedCount >= totalPuzzles;

    if (allTrainingDone) {
      this.welcomePuzzlesBadge.textContent =
        randomSolved > 0 ? `${solvedCount}/${totalPuzzles} · Случ: ${randomSolved}` : `${solvedCount}/${totalPuzzles} · Случайные`;
      this.settingsPuzzlesBadge.textContent =
        randomSolved > 0 ? `${solvedCount}/${totalPuzzles} · ${randomSolved}` : `${solvedCount}/${totalPuzzles}`;
    } else {
      this.welcomePuzzlesBadge.textContent =
        solvedCount > 0 ? `Обучение ${solvedCount}/${totalPuzzles}` : `0/${totalPuzzles}`;
      this.settingsPuzzlesBadge.textContent = `${solvedCount}/${totalPuzzles}`;
    }

    // Top bar status
    this.updateStatus(state, isHistoryView);

    // Settings popover controls
    for (const btn of this.cameraButtons) {
      btn.classList.toggle('is-selected', btn.dataset.camera === state.cameraPreset);
    }
    for (const btn of this.qualityButtons) {
      btn.classList.toggle('is-selected', btn.dataset.quality === state.qualityPreset);
    }
    this.toggleThreats.checked = state.showThreats;
    this.toggleEval.checked = state.showEval;
    this.toggleSound.checked = !state.muted;

    // Eval bar (always hidden in puzzle mode)
    this.evalWrap.classList.toggle('is-hidden', isPuzzleMode || !state.showEval);
    const pctX = evalScoreToPercent(state.evalScore, snapshot.winner);
    const pctStr = `${pctX.toFixed(1)}%`;
    this.evalWrap.style.setProperty('--eval-pct', pctStr);
    this.evalFillX.style.setProperty('--eval-pct', pctStr);
    this.evalTopLabel.textContent = formatEvalLabel(
      state.evalScore,
      snapshot.winner,
      state.isForcedWin,
    );
    this.evalBottomLabel.textContent = snapshot.winner === 'O' ? 'O' : 'X';

    if (isPuzzleMode) {
      this.updatePuzzleUi(state);
      return;
    }

    // Side panel meta
    if (snapshot.config.mode === 'ai') {
      const diffName = DIFFICULTY_LABELS[snapshot.config.difficulty];
      this.panelMeta.textContent = `Против ИИ · ${diffName} · Вы: ${snapshot.humanPlayer}`;
    } else {
      this.panelMeta.textContent = `Вдвоём${snapshot.config.swapRule ? ' · Swap' : ''}`;
    }

    // History banner
    this.historyBanner.classList.toggle('is-visible', isHistoryView);
    if (isHistoryView) {
      this.historyBannerText.textContent = `Ход ${snapshot.viewPly} из ${totalPlies}`;
    }

    // Contextual Swap button
    this.swapBar.classList.toggle('is-visible', state.canHumanSwap && !isHistoryView);

    // Move list (re-render only when moves or active viewPly changed)
    const sig = `${totalPlies}:${snapshot.viewPly}:${snapshot.moves[totalPlies - 1]?.notation ?? ''}`;
    if (sig !== this.lastMovesSignature) {
      this.lastMovesSignature = sig;
      this.renderMoves(snapshot.moves, snapshot.viewPly);
    }

    // History navigation buttons
    this.btnNavFirst.disabled = snapshot.viewPly <= 0;
    this.btnNavPrev.disabled = snapshot.viewPly <= 0;
    this.btnNavNext.disabled = snapshot.viewPly >= totalPlies;
    this.btnNavLast.disabled = snapshot.viewPly >= totalPlies;

    // Action buttons
    this.btnUndo.disabled = !state.canUndo;
    this.btnHint.disabled = !state.canHint || state.isHintLoading;
    this.btnHint.textContent = state.isHintLoading ? 'Поиск…' : 'Подсказка';
    this.mobileHistoryLabel.textContent = `Ходы (${totalPlies})`;
  }

  public setWelcomeVisible(visible: boolean): void {
    this.welcomeVisible = visible;
    this.welcomeOverlay.classList.toggle('is-hidden', !visible);
    this.welcomeOverlay.setAttribute('aria-hidden', String(!visible));
  }

  public isWelcomeVisible(): boolean {
    return this.welcomeVisible;
  }

  public setHudRevealed(revealed: boolean): void {
    this.hudRoot.classList.toggle('hud-intro-hidden', !revealed);
    if (!revealed && this.settingsOpen) {
      this.closeSettings();
    }
  }

  public openSettings(): void {
    if (this.settingsOpen) return;
    this.settingsOpen = true;
    this.settingsPopover.classList.add('is-open');
    this.btnSettings.setAttribute('aria-expanded', 'true');
  }

  public closeSettings(): void {
    if (!this.settingsOpen) return;
    this.settingsOpen = false;
    this.settingsPopover.classList.remove('is-open');
    this.btnSettings.setAttribute('aria-expanded', 'false');
  }

  public isSettingsOpen(): boolean {
    return this.settingsOpen;
  }

  public openNewGameModal(currentConfig: GameConfig): void {
    this.closeSettings();
    this.draftConfig = { ...currentConfig };
    this.syncModalControls();
    this.modalOpen = true;
    this.modalBackdrop.classList.add('is-open');
  }

  public closeNewGameModal(): void {
    this.modalOpen = false;
    this.modalBackdrop.classList.remove('is-open');
  }

  public isModalOpen(): boolean {
    return this.modalOpen;
  }

  public dispose(): void {
    document.removeEventListener('pointerdown', this.handleDocumentPointerDown);
    this.hudRoot.remove();
  }

  private updateStatus(state: HudState, isHistoryView: boolean): void {
    const { snapshot, isAiThinking } = state;

    this.pieceDot.className = 'hud-piece-dot';
    this.statusText.classList.remove('is-feedback-error', 'is-feedback-success');

    if (state.activeMode === 'puzzle') {
      const {
        subMode,
        puzzles,
        currentIndex,
        currentRandomPuzzle,
        randomSequenceNumber,
        step,
        feedback,
      } = state.puzzle;
      const isRandom = subMode === 'random';
      const current = isRandom ? currentRandomPuzzle : puzzles[currentIndex];
      const num = currentIndex + 1;
      const total = puzzles.length;
      const player = current?.playerToMove ?? snapshot.currentTurn;

      this.thinkingDot.classList.toggle('is-visible', state.puzzle.isLocked);
      this.pieceDot.classList.add(player === 'X' ? 'is-x' : 'is-o');
      this.pieceDot.textContent = player;

      if (feedback) {
        this.statusText.textContent = feedback.text;
        if (feedback.type === 'error') {
          this.statusText.classList.add('is-feedback-error');
        } else if (feedback.type === 'success') {
          this.statusText.classList.add('is-feedback-success');
        }
      } else if (step === 'solved') {
        this.statusText.textContent = 'Мат! Задача решена';
        this.statusText.classList.add('is-feedback-success');
      } else if (isRandom) {
        const mateLabel = step === 2 ? 'Мат в 1 ход' : 'Мат в 2 хода';
        this.statusText.textContent = `Случайная #${randomSequenceNumber} · Ход ${player} · ${mateLabel}`;
      } else if (step === 2) {
        this.statusText.textContent = `Задача ${num}/${total} · Ход ${player} · Мат в 1 ход`;
      } else {
        this.statusText.textContent = `Задача ${num}/${total} · Ход ${player} · Мат в 2 хода`;
      }
      return;
    }

    this.thinkingDot.classList.toggle('is-visible', isAiThinking && !isHistoryView);

    if (isHistoryView) {
      const plyMove = snapshot.viewPly > 0 ? snapshot.moves[snapshot.viewPly - 1] : null;
      const badge = plyMove ? plyMove.player : 'X';
      this.pieceDot.classList.add(badge === 'X' ? 'is-x' : 'is-o');
      this.pieceDot.textContent = badge;
      this.statusText.textContent = `Просмотр: ход ${snapshot.viewPly} / ${snapshot.moves.length}`;
      return;
    }

    if (snapshot.winner === 'draw') {
      this.pieceDot.classList.add('is-draw');
      this.pieceDot.textContent = '=';
      this.statusText.textContent = 'Ничья';
      return;
    }

    if (snapshot.winner === 'X' || snapshot.winner === 'O') {
      this.pieceDot.classList.add(snapshot.winner === 'X' ? 'is-x' : 'is-o');
      this.pieceDot.textContent = snapshot.winner;
      if (snapshot.config.mode === 'ai') {
        this.statusText.textContent =
          snapshot.winner === snapshot.humanPlayer ? `Победа ${snapshot.winner} — вы выиграли!` : `Победа ${snapshot.winner} (ИИ)`;
      } else {
        this.statusText.textContent = `Победа ${snapshot.winner}!`;
      }
      return;
    }

    const turn = snapshot.currentTurn;
    this.pieceDot.classList.add(turn === 'X' ? 'is-x' : 'is-o');
    this.pieceDot.textContent = turn;

    if (isAiThinking) {
      this.statusText.textContent = `ИИ думает (${turn})…`;
    } else if (snapshot.config.mode === 'ai') {
      this.statusText.textContent =
        turn === snapshot.humanPlayer ? `Ваш ход (${turn})` : `Ход ИИ (${turn})`;
    } else {
      this.statusText.textContent = `Ход ${turn}`;
    }
  }

  private renderMoves(moves: MoveRecord[], viewPly: number): void {
    if (moves.length === 0) {
      this.movesList.innerHTML = `<div class="hud-moves-empty">Сделайте первый ход на мраморной доске</div>`;
      return;
    }

    const frag = document.createDocumentFragment();
    for (let i = 0; i < moves.length; i += 2) {
      const moveNum = Math.floor(i / 2) + 1;
      const m1 = moves[i];
      const m2 = moves[i + 1];

      const row = document.createElement('div');
      row.className = 'hud-move-row';
      row.setAttribute('role', 'listitem');

      const numEl = document.createElement('span');
      numEl.className = 'hud-move-num';
      numEl.textContent = `${moveNum}.`;
      row.appendChild(numEl);

      row.appendChild(this.createMoveCell(m1, viewPly === m1.index));
      if (m2) {
        row.appendChild(this.createMoveCell(m2, viewPly === m2.index));
      } else {
        const spacer = document.createElement('span');
        row.appendChild(spacer);
      }

      frag.appendChild(row);
    }

    this.movesList.innerHTML = '';
    this.movesList.appendChild(frag);

    const activeEl = this.movesList.querySelector<HTMLElement>('.hud-move-cell.is-current');
    if (activeEl) {
      activeEl.scrollIntoView({ block: 'nearest' });
    } else {
      this.movesList.scrollTop = this.movesList.scrollHeight;
    }
  }

  private createMoveCell(move: MoveRecord, isCurrent: boolean): HTMLButtonElement {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'hud-move-cell';
    if (isCurrent) btn.classList.add('is-current');
    if (move.isSwap) btn.classList.add('is-swap');
    btn.dataset.ply = String(move.index);

    const label = document.createElement('span');
    label.textContent = move.notation;
    btn.appendChild(label);

    if (move.threatsCreated && move.threatsCreated.length > 0) {
      const dot = document.createElement('span');
      dot.className = 'hud-threat-badge';
      dot.title = 'Создана угроза';
      btn.appendChild(dot);
    }

    return btn;
  }

  private syncModalControls(): void {
    const isAi = this.draftConfig.mode === 'ai';
    this.diffField.classList.toggle('is-disabled', !isAi);
    this.sideField.classList.toggle('is-disabled', !isAi);
    this.swapCheckbox.checked = this.draftConfig.swapRule;

    for (const btn of this.modeButtons) {
      btn.classList.toggle('is-selected', btn.dataset.mode === this.draftConfig.mode);
    }
    for (const btn of this.diffButtons) {
      btn.classList.toggle('is-selected', btn.dataset.diff === this.draftConfig.difficulty);
    }
    for (const btn of this.sideButtons) {
      btn.classList.toggle('is-selected', btn.dataset.side === this.draftConfig.humanSide);
    }
  }

  private updatePuzzleUi(state: HudState): void {
    const {
      subMode,
      puzzles,
      currentIndex,
      currentRandomPuzzle,
      randomSequenceNumber,
      randomDifficulty,
      randomStats,
      step,
      solvedIds,
      feedback,
      isLocked,
    } = state.puzzle;
    const isRandom = subMode === 'random';
    const total = puzzles.length;
    const solvedCount = solvedIds.size;
    const isSolved = step === 'solved';

    // Tab buttons
    this.puzzleTabTraining.textContent = `Обучение (${solvedCount}/${total})`;
    this.puzzleTabTraining.classList.toggle('is-selected', !isRandom);
    this.puzzleTabTraining.setAttribute('aria-selected', String(!isRandom));
    this.puzzleTabRandom.classList.toggle('is-selected', isRandom);
    this.puzzleTabRandom.setAttribute('aria-selected', String(isRandom));

    const puzzle = isRandom ? currentRandomPuzzle : puzzles[currentIndex];
    if (!puzzle) return;

    this.puzzleTitle.textContent = puzzle.title;
    this.puzzleSubtitle.textContent = puzzle.subtitle;

    this.puzzleDifficulty.textContent = puzzle.difficulty;
    this.puzzleDifficulty.className = 'hud-puzzle-diff';
    if (puzzle.difficulty === 'Лёгкая') {
      this.puzzleDifficulty.classList.add('is-easy');
    } else if (puzzle.difficulty === 'Средняя') {
      this.puzzleDifficulty.classList.add('is-medium');
    } else {
      this.puzzleDifficulty.classList.add('is-hard');
    }

    if (feedback) {
      this.puzzleFeedbackBanner.textContent = feedback.text;
      this.puzzleFeedbackBanner.className = `hud-puzzle-feedback is-visible is-${feedback.type}`;
    } else if (isSolved) {
      this.puzzleFeedbackBanner.textContent = 'Мат! Задача решена';
      this.puzzleFeedbackBanner.className = 'hud-puzzle-feedback is-visible is-success';
    } else {
      this.puzzleFeedbackBanner.textContent = '';
      this.puzzleFeedbackBanner.className = 'hud-puzzle-feedback';
    }

    this.btnPuzzleReset.disabled = isLocked;
    this.btnPuzzleHint.disabled = isLocked || isSolved;

    if (isRandom) {
      this.panelMeta.textContent = `Случайные · Решено ${randomStats.solved}`;
      this.puzzleSolvedCounter.textContent = `Случайная #${randomSequenceNumber}`;
      this.mobilePuzzlesLabel.textContent = 'Задачи';

      this.randomStatsSolved.textContent = String(randomStats.solved);
      this.randomStatsStreak.textContent = String(randomStats.streak);
      for (const btn of this.randomDiffButtons) {
        btn.classList.toggle('is-selected', btn.dataset.randomDiff === randomDifficulty);
      }

      this.btnPuzzleNext.disabled = isLocked;
      this.btnPuzzleNext.classList.toggle('is-primary', isSolved);
      this.btnPuzzleNext.classList.toggle('is-solved-cta', isSolved);
      this.puzzleNextLabelDesktop.textContent = isSolved ? 'Следующая случайная →' : 'Новая →';
      this.puzzleNextLabelMobile.textContent = isSolved ? 'След. →' : 'Новая →';
      return;
    }

    const num = currentIndex + 1;
    const allTrainingSolved = total > 0 && solvedCount >= total;
    const shouldOfferRandom = isSolved && (currentIndex >= total - 1 || allTrainingSolved);

    this.panelMeta.textContent = `Обучение · Мат в 2 хода (${solvedCount}/${total})`;
    this.puzzleSolvedCounter.textContent = `Решено ${solvedCount} / ${total}`;
    this.puzzleSwitcherLabel.textContent = `Задача ${num} / ${total}`;
    this.mobilePuzzlesLabel.textContent = `Задачи (${num}/${total})`;

    this.btnPuzzlePrev.disabled = currentIndex <= 0;
    this.btnPuzzleNextNav.disabled = currentIndex >= total - 1;

    this.btnPuzzleNext.disabled = total <= 1 && !shouldOfferRandom;
    this.btnPuzzleNext.classList.toggle('is-primary', isSolved);
    this.btnPuzzleNext.classList.toggle('is-solved-cta', isSolved);
    if (shouldOfferRandom) {
      this.puzzleNextLabelDesktop.textContent = 'Случайные задачи →';
      this.puzzleNextLabelMobile.textContent = 'Случайные →';
    } else {
      this.puzzleNextLabelDesktop.textContent = 'Следующая →';
      this.puzzleNextLabelMobile.textContent = 'След. →';
    }

    const listSig = `${currentIndex}:${Array.from(solvedIds).sort().join(',')}:${total}`;
    if (listSig !== this.lastPuzzleListSignature) {
      this.lastPuzzleListSignature = listSig;
      this.renderPuzzleList(puzzles, currentIndex, solvedIds);
    }
  }

  private renderPuzzleList(
    puzzles: readonly PuzzleDef[],
    currentIndex: number,
    solvedIds: ReadonlySet<string>,
  ): void {
    const frag = document.createDocumentFragment();
    puzzles.forEach((p, idx) => {
      const isCurrent = idx === currentIndex;
      const isSolved = solvedIds.has(p.id);

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'hud-puzzle-item';
      if (isCurrent) btn.classList.add('is-current');
      if (isSolved) btn.classList.add('is-solved');
      btn.dataset.puzzleIndex = String(idx);
      btn.setAttribute('role', 'listitem');

      const numSpan = document.createElement('span');
      numSpan.className = 'hud-puzzle-item-num';
      numSpan.textContent = String(idx + 1);

      const nameSpan = document.createElement('span');
      nameSpan.className = 'hud-puzzle-item-title';
      nameSpan.textContent = p.title;

      const statusSpan = document.createElement('span');
      statusSpan.className = 'hud-puzzle-item-check';
      statusSpan.textContent = isSolved ? '✓' : '';
      statusSpan.setAttribute('aria-label', isSolved ? 'Решена' : 'Не решена');

      btn.appendChild(numSpan);
      btn.appendChild(nameSpan);
      btn.appendChild(statusSpan);
      frag.appendChild(btn);
    });

    this.puzzleList.innerHTML = '';
    this.puzzleList.appendChild(frag);

    const activeEl = this.puzzleList.querySelector<HTMLElement>('.hud-puzzle-item.is-current');
    if (activeEl) {
      activeEl.scrollIntoView({ block: 'nearest' });
    }
  }

  private applyCollapseState(): void {
    this.sidePanel.classList.toggle('is-collapsed', this.panelCollapsed);
    this.btnCollapse.textContent = this.panelCollapsed ? '▴' : '▾';
    this.btnMobileHistory.setAttribute('aria-expanded', String(!this.panelCollapsed));
    this.btnMobileHistory.classList.toggle('is-active', !this.panelCollapsed);
    this.btnMobilePuzzles.setAttribute('aria-expanded', String(!this.panelCollapsed));
    this.btnMobilePuzzles.classList.toggle('is-active', !this.panelCollapsed);
  }

  private notifyUi(): void {
    this.callbacks.onUiInteraction?.();
  }

  private bindEvents(): void {
    this.btnNewGame.addEventListener('click', () => {
      this.notifyUi();
      const cfg = this.lastState?.snapshot.config ?? this.draftConfig;
      this.openNewGameModal(cfg);
    });

    this.btnSettings.addEventListener('click', () => {
      this.notifyUi();
      if (this.settingsOpen) {
        this.closeSettings();
      } else {
        this.openSettings();
      }
    });

    this.settingsCloseBtn.addEventListener('click', () => {
      this.notifyUi();
      this.closeSettings();
    });

    document.addEventListener('pointerdown', this.handleDocumentPointerDown);

    for (const btn of this.cameraButtons) {
      btn.addEventListener('click', () => {
        const target = btn.dataset.camera as CameraPreset;
        if (this.lastState && this.lastState.cameraPreset === target) return;
        this.notifyUi();
        this.callbacks.onToggleCamera();
      });
    }

    for (const btn of this.qualityButtons) {
      btn.addEventListener('click', () => {
        const target = btn.dataset.quality as QualityPreset;
        if (this.lastState && this.lastState.qualityPreset === target) return;
        this.notifyUi();
        this.callbacks.onToggleQuality();
      });
    }

    this.toggleThreats.addEventListener('change', () => {
      this.notifyUi();
      this.callbacks.onToggleThreats();
    });

    this.toggleEval.addEventListener('change', () => {
      this.notifyUi();
      this.callbacks.onToggleEval();
    });

    this.toggleSound.addEventListener('change', () => {
      this.callbacks.onToggleMute();
    });

    this.btnSettingsPuzzles.addEventListener('click', () => {
      this.notifyUi();
      this.closeSettings();
      this.callbacks.onEnterPuzzles();
    });

    this.btnClean.addEventListener('click', () => {
      this.notifyUi();
      this.closeSettings();
      this.callbacks.onToggleCleanView();
    });

    this.btnCleanRestore.addEventListener('click', () => {
      this.notifyUi();
      this.callbacks.onToggleCleanView();
    });

    this.btnCollapse.addEventListener('click', () => {
      this.notifyUi();
      this.panelCollapsed = !this.panelCollapsed;
      this.applyCollapseState();
    });

    this.btnMobileHistory.addEventListener('click', () => {
      this.notifyUi();
      this.panelCollapsed = !this.panelCollapsed;
      this.applyCollapseState();
    });

    this.btnMobilePuzzles.addEventListener('click', () => {
      this.notifyUi();
      this.panelCollapsed = !this.panelCollapsed;
      this.applyCollapseState();
    });

    this.puzzleTabTraining.addEventListener('click', () => {
      if (this.lastState?.puzzle.subMode === 'training') return;
      this.notifyUi();
      this.callbacks.onSetPuzzleSubMode('training');
    });

    this.puzzleTabRandom.addEventListener('click', () => {
      if (this.lastState?.puzzle.subMode === 'random') return;
      this.notifyUi();
      this.callbacks.onSetPuzzleSubMode('random');
    });

    for (const btn of this.randomDiffButtons) {
      btn.addEventListener('click', () => {
        const diff = btn.dataset.randomDiff as RandomDifficultyFilter;
        if (!diff) return;
        this.notifyUi();
        this.callbacks.onSetRandomDifficulty(diff);
      });
    }

    this.btnPuzzlePrev.addEventListener('click', () => {
      this.notifyUi();
      this.callbacks.onPrevPuzzle();
    });

    this.btnPuzzleNextNav.addEventListener('click', () => {
      this.notifyUi();
      this.callbacks.onNextPuzzle();
    });

    this.btnPuzzleNext.addEventListener('click', () => {
      this.notifyUi();
      if (this.lastState?.puzzle.subMode === 'random') {
        this.callbacks.onNewRandomPuzzle();
      } else {
        this.callbacks.onNextPuzzle();
      }
    });

    this.btnPuzzleReset.addEventListener('click', () => {
      this.notifyUi();
      this.callbacks.onResetPuzzle();
    });

    this.btnPuzzleHint.addEventListener('click', () => {
      this.notifyUi();
      this.callbacks.onHint();
    });

    this.btnPuzzleExit.addEventListener('click', () => {
      this.notifyUi();
      this.callbacks.onExitPuzzles();
    });

    this.puzzleList.addEventListener('click', (ev) => {
      const target = (ev.target as HTMLElement | null)?.closest<HTMLButtonElement>('[data-puzzle-index]');
      if (!target) return;
      const idx = Number(target.dataset.puzzleIndex);
      if (Number.isFinite(idx)) {
        this.notifyUi();
        this.callbacks.onSelectPuzzle(idx);
      }
    });

    this.btnReturnLive.addEventListener('click', () => {
      this.notifyUi();
      this.callbacks.onReturnToLive();
    });

    this.btnSwap.addEventListener('click', () => {
      this.notifyUi();
      this.callbacks.onSwap();
    });

    this.movesList.addEventListener('click', (ev) => {
      const target = (ev.target as HTMLElement | null)?.closest<HTMLButtonElement>('[data-ply]');
      if (!target) return;
      const ply = Number(target.dataset.ply);
      if (Number.isFinite(ply)) {
        this.notifyUi();
        this.callbacks.onViewPly(ply);
      }
    });

    this.btnNavFirst.addEventListener('click', () => {
      this.notifyUi();
      this.callbacks.onViewPly(0);
    });

    this.btnNavPrev.addEventListener('click', () => {
      if (!this.lastState) return;
      this.notifyUi();
      this.callbacks.onViewPly(this.lastState.snapshot.viewPly - 1);
    });

    this.btnNavNext.addEventListener('click', () => {
      if (!this.lastState) return;
      this.notifyUi();
      this.callbacks.onViewPly(this.lastState.snapshot.viewPly + 1);
    });

    this.btnNavLast.addEventListener('click', () => {
      if (!this.lastState) return;
      this.notifyUi();
      this.callbacks.onViewPly(this.lastState.snapshot.moves.length);
    });

    this.btnUndo.addEventListener('click', () => {
      this.notifyUi();
      this.callbacks.onUndo();
    });

    this.btnHint.addEventListener('click', () => {
      this.notifyUi();
      this.callbacks.onHint();
    });

    // Welcome overlay controls
    for (const btn of this.welcomeModeButtons) {
      btn.addEventListener('click', () => {
        const mode = btn.dataset.welcomeMode as GameMode;
        if (this.welcomeMode === mode) return;
        this.notifyUi();
        this.welcomeMode = mode;
        this.draftConfig.mode = mode;
        for (const item of this.welcomeModeButtons) {
          item.classList.toggle('is-selected', item.dataset.welcomeMode === mode);
        }
      });
    }

    this.btnWelcomePlay.addEventListener('click', () => {
      this.notifyUi();
      this.callbacks.onWelcomePlay(this.welcomeMode);
    });

    this.btnWelcomePuzzles.addEventListener('click', () => {
      this.notifyUi();
      this.callbacks.onWelcomePuzzles();
    });

    this.btnWelcomeConfig.addEventListener('click', () => {
      this.notifyUi();
      const base = this.lastState?.snapshot.config ?? this.draftConfig;
      this.openNewGameModal({ ...base, mode: this.welcomeMode });
    });

    // Modal controls
    for (const btn of this.modeButtons) {
      btn.addEventListener('click', () => {
        this.notifyUi();
        this.draftConfig.mode = btn.dataset.mode as GameMode;
        this.syncModalControls();
      });
    }

    for (const btn of this.diffButtons) {
      btn.addEventListener('click', () => {
        this.notifyUi();
        this.draftConfig.difficulty = btn.dataset.diff as Difficulty;
        this.syncModalControls();
      });
    }

    for (const btn of this.sideButtons) {
      btn.addEventListener('click', () => {
        this.notifyUi();
        this.draftConfig.humanSide = btn.dataset.side as Player | 'random';
        this.syncModalControls();
      });
    }

    this.swapCheckbox.addEventListener('change', () => {
      this.notifyUi();
      this.draftConfig.swapRule = this.swapCheckbox.checked;
    });

    this.modalCloseBtn.addEventListener('click', () => {
      this.notifyUi();
      this.closeNewGameModal();
    });

    this.modalCancelBtn.addEventListener('click', () => {
      this.notifyUi();
      this.closeNewGameModal();
    });

    this.modalBackdrop.addEventListener('click', (ev) => {
      if (ev.target === this.modalBackdrop) {
        this.notifyUi();
        this.closeNewGameModal();
      }
    });

    this.modalStartBtn.addEventListener('click', () => {
      this.notifyUi();
      this.closeNewGameModal();
      this.callbacks.onNewGame({ ...this.draftConfig });
    });
  }
}
