export type Player = 'X' | 'O';
export type CellValue = Player | null;
export type GameMode = 'ai' | 'local';
export type Difficulty = 'novice' | 'amateur' | 'master' | 'grandmaster';
export type QualityPreset = 'ultra' | 'balanced';
export type CameraPreset = '3d' | 'top';

/** Board coordinate: row 0..7 (0=rank 1, 7=rank 8), col 0..7 (0=file a, 7=file h) */
export interface Coord {
  row: number;
  col: number;
}

export interface ThreatInfo {
  player: Player;
  type: 'open3' | 'closed4' | 'open4' | 'five';
  cells: Coord[];
}

export interface MoveRecord {
  index: number;
  player: Player;
  coord: Coord;
  notation: string;
  isSwap?: boolean;
  evalScore?: number;
  threatsCreated?: ThreatInfo[];
}

export interface GameConfig {
  mode: GameMode;
  humanSide: Player | 'random';
  difficulty: Difficulty;
  swapRule: boolean;
}

export interface GameSnapshot {
  board: CellValue[][];
  currentTurn: Player;
  moves: MoveRecord[];
  viewPly: number;
  winner: Player | 'draw' | null;
  winningLine: Coord[] | null;
  lastMove: Coord | null;
  threats: ThreatInfo[];
  canSwap: boolean;
  swapped: boolean;
  humanPlayer: Player;
  config: GameConfig;
}

export interface AIRequest {
  id: number;
  type: 'move' | 'eval' | 'hint';
  board: CellValue[][];
  player: Player;
  difficulty: Difficulty;
}

export interface AIResponse {
  id: number;
  type: 'move' | 'eval' | 'hint';
  bestMove: Coord | null;
  evalScore: number;
  depth: number;
  isForcedWin?: boolean;
}

export interface SceneCallbacks {
  onCellClick: (coord: Coord) => void;
  onCellHover?: (coord: Coord | null) => void;
}
