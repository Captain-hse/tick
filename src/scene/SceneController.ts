import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  BloomEffect,
  EffectComposer,
  EffectPass,
  RenderPass,
  ToneMappingEffect,
  ToneMappingMode,
  VignetteEffect,
} from 'postprocessing';
import type {
  CameraPreset,
  CellValue,
  Coord,
  GameSnapshot,
  Player,
  QualityPreset,
  SceneCallbacks,
} from '../types';
import { BOARD_SPAN, CELL_SIZE, coordToWorld, createMarbleBoard, type BoardAssembly } from './board';
import { createPieceMesh, disposePieceAssets } from './pieces';
import { VfxManager } from './vfx';

interface CameraTransition {
  startPos: THREE.Vector3;
  endPos: THREE.Vector3;
  startTarget: THREE.Vector3;
  endTarget: THREE.Vector3;
  elapsed: number;
  duration: number;
}

interface QualityTransition {
  startBlend: number;
  targetBlend: number;
  elapsed: number;
  duration: number;
}

interface IntroAnimation {
  startPos: THREE.Vector3;
  startTarget: THREE.Vector3;
  elapsed: number;
  holdDuration: number;
  glideDuration: number;
  hudRevealed: boolean;
  onHudReveal?: () => void;
  onComplete?: () => void;
}

interface SyncOptions {
  showThreats: boolean;
  hintCell: Coord | null;
  interactive: boolean;
  animateLastMove?: boolean;
}

const STUDIO_BG_HEX = 0xd6d0c5;
const DRAG_THRESHOLD_PX = 8;

const TONE_MAPPING_EXPOSURE = 1.02;
const ULTRA_BLOOM_INTENSITY = 0.22;
const ULTRA_VIGNETTE_DARKNESS = 0.26;
const QUALITY_TRANSITION_DURATION = 0.5;

const INTRO_START_POS = new THREE.Vector3(11.8, 10.6, 11.8);
const INTRO_START_TARGET = new THREE.Vector3(0, 0, 0);
const INTRO_HOLD_DURATION = 0.25;
const INTRO_FROM_IDLE_HOLD_DURATION = 0.05;
const INTRO_GLIDE_DURATION = 1.5;
const INTRO_HUD_REVEAL_PROGRESS = 0.65;

const IDLE_SHOWCASE_RADIUS = Math.hypot(INTRO_START_POS.x, INTRO_START_POS.z);
const IDLE_SHOWCASE_BASE_ANGLE = Math.atan2(INTRO_START_POS.x, INTRO_START_POS.z);
const IDLE_SHOWCASE_MAX_DRIFT_RAD = THREE.MathUtils.degToRad(3);
const IDLE_SHOWCASE_ANGLE_SPEED = 0.22;
const IDLE_SHOWCASE_BREATHE_SPEED = 0.17;
const IDLE_SHOWCASE_BREATHE_AMPLITUDE = 0.14;

const PRESET_3D_POS = new THREE.Vector3(0, 14.4, 13.0);
const PRESET_3D_TARGET = new THREE.Vector3(0, 0, 0.1);
const PRESET_TOP_POS = new THREE.Vector3(0, 19.8, 0.85);
const PRESET_TOP_TARGET = new THREE.Vector3(0, 0, 0);

const PRESET_3D_BASE_DISTANCE = PRESET_3D_POS.distanceTo(PRESET_3D_TARGET);
const BASE_MAX_DISTANCE = 30.0;
const BASE_FOG_NEAR = 28;
const BASE_FOG_FAR = 62;
const PORTRAIT_FIT_BOARD_SPAN = 10.2;
const PORTRAIT_HORIZONTAL_MARGIN = 0.14;
const PORTRAIT_FRONT_DEPTH_PAD = 1.8;
const MAX_PORTRAIT_DISTANCE_SCALE = 2.2;

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function coordKey(c: Coord): string {
  return `${c.row},${c.col}`;
}

function createCycloramaTexture(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const half = size / 2;
    const grad = ctx.createRadialGradient(half, half, 12, half, half, half);
    grad.addColorStop(0.0, '#e2ddd4');
    grad.addColorStop(0.45, '#d7d1c6');
    grad.addColorStop(0.82, '#cbc4b8');
    grad.addColorStop(1.0, '#d6d0c5');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, size, size);

    // Layered soft ambient occlusion shadow under the square marble slab
    const drawSoftRect = (inset: number, blur: number, alpha: number) => {
      ctx.save();
      ctx.filter = `blur(${blur}px)`;
      ctx.fillStyle = `rgba(26, 22, 18, ${alpha})`;
      const s = size - inset * 2;
      const r = 18;
      ctx.beginPath();
      ctx.roundRect(inset, inset, s, s, r);
      ctx.fill();
      ctx.restore();
    };

    drawSoftRect(70, 32, 0.28);
    drawSoftRect(82, 15, 0.36);
    drawSoftRect(90, 6, 0.44);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export class SceneController {
  private readonly container: HTMLElement;
  private readonly callbacks: SceneCallbacks;

  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly controls: OrbitControls;
  private readonly envRT: THREE.WebGLRenderTarget;

  private readonly keyLight: THREE.DirectionalLight;
  private readonly board: BoardAssembly;
  private readonly piecesGroup = new THREE.Group();
  private readonly pieces = new Map<string, { player: Player; mesh: THREE.Group }>();
  private readonly vfx: VfxManager;

  private readonly studioDisposables: Array<{ dispose: () => void }> = [];

  private composer: EffectComposer | null = null;
  private bloomEffect: BloomEffect | null = null;
  private vignetteEffect: VignetteEffect | null = null;
  private quality: QualityPreset = 'ultra';
  private qualityBlend = 1;
  private qualityTransition: QualityTransition | null = null;
  private idleShowcase = false;
  private idleShowcaseTime = 0;
  private introAnimation: IntroAnimation | null = null;
  private cameraTransition: CameraTransition | null = null;
  private currentPreset: CameraPreset = '3d';
  private lastAspectScale = 1;
  private isControlsDragging = false;
  private readonly introEndPos = new THREE.Vector3();

  private readonly raycaster = new THREE.Raycaster();
  private readonly pointerNdc = new THREE.Vector2();

  private currentTurn: Player = 'X';
  private interactive = true;
  private boardState: CellValue[][] | null = null;
  private hoveredCoord: Coord | null = null;
  private victoryActive = false;

  // Pointer drag-vs-tap tracking
  private activePointerId: number | null = null;
  private pointerDownX = 0;
  private pointerDownY = 0;
  private pointerMovedBeyondThreshold = false;
  private multiTouchDetected = false;

  private resizeObserver: ResizeObserver | null = null;
  private rafId = 0;
  private lastFrameTime = 0;
  private disposed = false;

  // Bound event listeners
  private readonly onPointerDownBound: (e: PointerEvent) => void;
  private readonly onPointerMoveBound: (e: PointerEvent) => void;
  private readonly onPointerUpBound: (e: PointerEvent) => void;
  private readonly onPointerCancelBound: (e: PointerEvent) => void;
  private readonly onPointerLeaveBound: () => void;
  private readonly onWindowResizeBound: () => void;
  private readonly onControlsStartBound: () => void;
  private readonly onControlsEndBound: () => void;

  constructor(container: HTMLElement, callbacks: SceneCallbacks) {
    this.container = container;
    this.callbacks = callbacks;

    const width = Math.max(container.clientWidth, 1);
    const height = Math.max(container.clientHeight, 1);

    // 1. Renderer
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
      alpha: false,
    });
    this.renderer.setSize(width, height);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = TONE_MAPPING_EXPOSURE;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const canvas = this.renderer.domElement;
    canvas.style.display = 'block';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.touchAction = 'none';
    canvas.style.cursor = 'grab';
    container.appendChild(canvas);

    // 2. Scene & Studio Cyclorama
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(STUDIO_BG_HEX);
    this.scene.fog = new THREE.Fog(STUDIO_BG_HEX, 28, 62);

    // 3. Studio PMREM Environment
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const roomEnv = new RoomEnvironment();
    this.envRT = pmrem.fromScene(roomEnv, 0.04);
    this.scene.environment = this.envRT.texture;
    this.scene.environmentIntensity = 0.34;
    roomEnv.dispose();
    pmrem.dispose();

    // 4. Camera & OrbitControls (start at 45° intro angle so frame 0 never flashes final view)
    this.camera = new THREE.PerspectiveCamera(36, width / height, 0.1, 160);
    const initialScale = this.getAspectDistanceScale(width / height);
    this.lastAspectScale = initialScale;
    this.camera.position.copy(
      this.getScaledPosition(INTRO_START_POS, INTRO_START_TARGET, initialScale),
    );

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.target.copy(INTRO_START_TARGET);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.075;
    this.controls.enablePan = false;
    this.controls.minDistance = 7.5;
    this.controls.maxDistance = BASE_MAX_DISTANCE * initialScale;
    this.controls.minPolarAngle = 0.04;
    this.controls.maxPolarAngle = Math.PI * 0.43; // Cannot go under board
    this.applyAspectCameraLimits(initialScale);
    this.controls.update();

    this.onControlsStartBound = () => {
      this.isControlsDragging = true;
      this.cameraTransition = null;
    };
    this.onControlsEndBound = () => {
      this.isControlsDragging = false;
    };
    this.controls.addEventListener('start', this.onControlsStartBound);
    this.controls.addEventListener('end', this.onControlsEndBound);

    // 5. Studio 3-point Lighting (crisp raking key light + controlled fill for strong shadow definition)
    const hemiLight = new THREE.HemisphereLight(0xfffcf5, 0x9b9286, 0.28);
    this.scene.add(hemiLight);

    this.keyLight = new THREE.DirectionalLight(0xfff8ec, 2.15);
    this.keyLight.position.set(9.8, 9.6, 7.6);
    this.keyLight.castShadow = true;
    this.keyLight.shadow.mapSize.set(2048, 2048);
    this.keyLight.shadow.camera.near = 4;
    this.keyLight.shadow.camera.far = 30;
    const shadowBound = 6.2;
    this.keyLight.shadow.camera.left = -shadowBound;
    this.keyLight.shadow.camera.right = shadowBound;
    this.keyLight.shadow.camera.top = shadowBound;
    this.keyLight.shadow.camera.bottom = -shadowBound;
    this.keyLight.shadow.bias = -0.00025;
    this.keyLight.shadow.normalBias = 0.006;
    this.keyLight.shadow.radius = 1.8;
    this.scene.add(this.keyLight);

    const fillLight = new THREE.DirectionalLight(0xe6edf7, 0.26);
    fillLight.position.set(-9.5, 6.5, -5.0);
    this.scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight(0xfff1dc, 0.32);
    rimLight.position.set(-2.5, 5.5, -10.5);
    this.scene.add(rimLight);

    // 6. Marble Board & Studio Floor / Contact Shadow
    this.board = createMarbleBoard();
    this.scene.add(this.board.group);

    this.piecesGroup.name = 'PiecesGroup';
    this.scene.add(this.piecesGroup);

    // Measure exact bottom of marble board so studio floor & contact shadow sit flush
    const boardBox = new THREE.Box3().setFromObject(this.board.group);
    const boardBottomY = Number.isFinite(boardBox.min.y) ? boardBox.min.y : -0.46;
    const boardWidth = Number.isFinite(boardBox.max.x - boardBox.min.x)
      ? boardBox.max.x - boardBox.min.x
      : BOARD_SPAN * CELL_SIZE + 1.2;

    this.buildStudioStage(boardBottomY, boardWidth);

    // 7. VFX Manager
    this.vfx = new VfxManager(this.scene, this.board);

    // 8. Default quality (ultra) immediately without initial transition
    this.initializeQuality('ultra');

    // 9. Pointer & Resize events
    this.onPointerDownBound = this.handlePointerDown.bind(this);
    this.onPointerMoveBound = this.handlePointerMove.bind(this);
    this.onPointerUpBound = this.handlePointerUp.bind(this);
    this.onPointerCancelBound = this.handlePointerCancel.bind(this);
    this.onPointerLeaveBound = this.handlePointerLeave.bind(this);
    this.onWindowResizeBound = this.handleResize.bind(this);

    canvas.addEventListener('pointerdown', this.onPointerDownBound);
    canvas.addEventListener('pointermove', this.onPointerMoveBound);
    canvas.addEventListener('pointerup', this.onPointerUpBound);
    canvas.addEventListener('pointercancel', this.onPointerCancelBound);
    canvas.addEventListener('pointerleave', this.onPointerLeaveBound);

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.handleResize());
      this.resizeObserver.observe(container);
    } else {
      window.addEventListener('resize', this.onWindowResizeBound);
    }

    // 10. Start render loop
    this.lastFrameTime = performance.now();
    this.animate(this.lastFrameTime);
  }

  private buildStudioStage(boardBottomY: number, boardWidth: number): void {
    // Bright studio cyclorama floor
    const floorGeo = new THREE.CircleGeometry(36, 64);
    floorGeo.rotateX(-Math.PI / 2);
    const floorTex = createCycloramaTexture();
    const floorMat = new THREE.MeshBasicMaterial({
      map: floorTex,
      depthWrite: true,
    });
    const floorMesh = new THREE.Mesh(floorGeo, floorMat);
    floorMesh.position.y = boardBottomY - 0.006;
    this.scene.add(floorMesh);

    // Real soft cast shadow catcher
    const shadowCatchGeo = new THREE.PlaneGeometry(24, 24);
    shadowCatchGeo.rotateX(-Math.PI / 2);
    const shadowCatchMat = new THREE.ShadowMaterial({
      color: 0x1e1a15,
      opacity: 0.34,
    });
    const shadowCatchMesh = new THREE.Mesh(shadowCatchGeo, shadowCatchMat);
    shadowCatchMesh.position.y = boardBottomY - 0.003;
    shadowCatchMesh.receiveShadow = true;
    this.scene.add(shadowCatchMesh);

    // Grounded contact shadow plane right beneath the marble slab
    const contactSpan = boardWidth * 1.36;
    const contactGeo = new THREE.PlaneGeometry(contactSpan, contactSpan);
    contactGeo.rotateX(-Math.PI / 2);
    const contactTex = createContactShadowTexture();
    const contactMat = new THREE.MeshBasicMaterial({
      map: contactTex,
      transparent: true,
      opacity: 0.96,
      depthWrite: false,
    });
    const contactMesh = new THREE.Mesh(contactGeo, contactMat);
    contactMesh.position.y = boardBottomY - 0.001;
    this.scene.add(contactMesh);

    this.studioDisposables.push(
      floorGeo,
      floorTex,
      floorMat,
      shadowCatchGeo,
      shadowCatchMat,
      contactGeo,
      contactTex,
      contactMat,
    );
  }

  public syncState(snapshot: GameSnapshot, options: SyncOptions): void {
    if (this.disposed) return;

    this.boardState = snapshot.board;
    this.currentTurn = snapshot.currentTurn;
    this.interactive = options.interactive && snapshot.winner === null;

    // Diff pieces on the 8x8 board
    const activeKeys = new Set<string>();
    const lastMoveKey = snapshot.lastMove ? coordKey(snapshot.lastMove) : null;

    for (let row = 0; row < snapshot.board.length; row++) {
      const rowData = snapshot.board[row];
      for (let col = 0; col < rowData.length; col++) {
        const cell = rowData[col];
        const key = `${row},${col}`;

        if (cell === null) continue;
        activeKeys.add(key);

        const existing = this.pieces.get(key);
        if (existing && existing.player === cell) {
          continue;
        }

        // Remove mismatched piece if player changed on this cell
        if (existing) {
          this.piecesGroup.remove(existing.mesh);
          this.pieces.delete(key);
        }

        const coord: Coord = { row, col };
        const mesh = createPieceMesh(cell);
        const pos = coordToWorld(coord);
        mesh.position.copy(pos);
        this.piecesGroup.add(mesh);
        this.pieces.set(key, { player: cell, mesh });

        if (options.animateLastMove && lastMoveKey === key) {
          this.vfx.triggerDropIn(mesh, coord, cell);
        }
      }
    }

    // Remove pieces that are no longer on the board (e.g. undo / history rewind / new game)
    for (const [key, entry] of this.pieces.entries()) {
      if (!activeKeys.has(key)) {
        this.piecesGroup.remove(entry.mesh);
        this.pieces.delete(key);
      }
    }

    // Update VFX state
    this.vfx.setLastMove(snapshot.lastMove);
    this.vfx.setThreats(snapshot.threats, options.showThreats);
    this.vfx.setHint(options.hintCell);

    if (snapshot.winner === null || snapshot.winner === 'draw') {
      if (this.victoryActive) {
        this.clearVictory();
      }
    }

    // Refresh hover preview against new board / interactivity state
    this.refreshHoverVfx();
  }

  public setIdleShowcase(active: boolean): void {
    if (this.disposed) return;

    if (active) {
      this.cancelIntro(false);
      this.cameraTransition = null;
      this.idleShowcase = true;
      this.idleShowcaseTime = 0;
      this.controls.enabled = false;
      this.camera.position.copy(this.getScaledPosition(INTRO_START_POS, INTRO_START_TARGET));
      this.controls.target.copy(INTRO_START_TARGET);
      this.camera.lookAt(INTRO_START_TARGET);
      this.renderer.domElement.style.cursor = 'default';
    } else {
      this.idleShowcase = false;
      if (!this.introAnimation) {
        this.controls.enabled = true;
      }
      this.refreshHoverVfx();
    }
  }

  public playIntro(onHudReveal?: () => void, onComplete?: () => void): void {
    if (this.disposed) return;

    const fromIdle = this.idleShowcase;
    this.idleShowcase = false;
    this.cancelIntro(false);
    this.cameraTransition = null;

    const startPos = fromIdle
      ? this.camera.position.clone()
      : this.getScaledPosition(INTRO_START_POS, INTRO_START_TARGET);
    const startTarget = fromIdle ? this.controls.target.clone() : INTRO_START_TARGET.clone();

    this.camera.position.copy(startPos);
    this.controls.target.copy(startTarget);
    this.controls.enabled = false;
    this.camera.lookAt(startTarget);

    this.introAnimation = {
      startPos,
      startTarget,
      elapsed: 0,
      holdDuration: fromIdle ? INTRO_FROM_IDLE_HOLD_DURATION : INTRO_HOLD_DURATION,
      glideDuration: INTRO_GLIDE_DURATION,
      hudRevealed: false,
      onHudReveal,
      onComplete,
    };
  }

  private cancelIntro(revealHudIfPending = false): void {
    if (!this.introAnimation) return;
    const pendingReveal =
      revealHudIfPending && !this.introAnimation.hudRevealed
        ? this.introAnimation.onHudReveal
        : undefined;
    this.introAnimation = null;
    this.controls.enabled = true;
    pendingReveal?.();
  }

  public setCameraPreset(preset: CameraPreset): void {
    if (this.disposed) return;

    this.currentPreset = preset;
    this.idleShowcase = false;
    this.cancelIntro(true);
    this.controls.enabled = true;

    const endTarget = preset === 'top' ? PRESET_TOP_TARGET.clone() : PRESET_3D_TARGET.clone();
    const baseEndPos = preset === 'top' ? PRESET_TOP_POS : PRESET_3D_POS;
    const endPos = this.getScaledPosition(baseEndPos, endTarget);

    this.cameraTransition = {
      startPos: this.camera.position.clone(),
      endPos,
      startTarget: this.controls.target.clone(),
      endTarget,
      elapsed: 0,
      duration: 0.65,
    };
  }

  private initializeQuality(preset: QualityPreset): void {
    this.quality = preset;
    this.qualityTransition = null;

    const width = Math.max(this.container.clientWidth, 1);
    const height = Math.max(this.container.clientHeight, 1);

    if (preset === 'ultra') {
      this.qualityBlend = 1;
      this.applyQualityHardwareSettings('ultra', width, height);
      this.setupComposer(width, height, 1);
      // ToneMappingEffect applies ACES filmic using renderer.toneMappingExposure inside EffectComposer
      this.renderer.toneMapping = THREE.NoToneMapping;
      this.renderer.toneMappingExposure = TONE_MAPPING_EXPOSURE;
    } else {
      this.qualityBlend = 0;
      this.disposeComposer();
      this.applyQualityHardwareSettings('balanced', width, height);
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      this.renderer.toneMappingExposure = TONE_MAPPING_EXPOSURE;
    }
  }

  public setQuality(preset: QualityPreset): void {
    if (this.disposed) return;

    const targetBlend = preset === 'ultra' ? 1 : 0;
    this.quality = preset;

    if (this.qualityBlend === targetBlend && !this.qualityTransition) {
      return;
    }

    const width = Math.max(this.container.clientWidth, 1);
    const height = Math.max(this.container.clientHeight, 1);

    // Entering ultra from direct balanced rendering: bring up composer at blend=0
    // and upgrade DPR/shadows at the quiet start before effects ramp up.
    if (targetBlend === 1 && !this.composer) {
      this.applyQualityHardwareSettings('ultra', width, height);
      this.setupComposer(width, height, this.qualityBlend);
      this.renderer.toneMapping = THREE.NoToneMapping;
      this.renderer.toneMappingExposure = TONE_MAPPING_EXPOSURE;
    }

    const delta = Math.abs(targetBlend - this.qualityBlend);
    const duration = Math.max(QUALITY_TRANSITION_DURATION * delta, 0.05);

    this.qualityTransition = {
      startBlend: this.qualityBlend,
      targetBlend,
      elapsed: 0,
      duration,
    };
  }

  private applyQualityHardwareSettings(
    preset: QualityPreset,
    width: number,
    height: number,
  ): void {
    const dprCap = preset === 'ultra' ? 2 : 1.5;
    const shadowSize = preset === 'ultra' ? 2048 : 1024;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, dprCap));
    this.updateShadowMapSize(shadowSize);
    this.renderer.setSize(width, height);
    if (this.composer) {
      this.composer.setSize(width, height);
    }
  }

  private applyQualityBlend(blend: number): void {
    this.qualityBlend = blend;
    if (this.bloomEffect) {
      this.bloomEffect.intensity = ULTRA_BLOOM_INTENSITY * blend;
    }
    if (this.vignetteEffect) {
      this.vignetteEffect.darkness = ULTRA_VIGNETTE_DARKNESS * blend;
    }
  }

  public triggerVictory(winningLine: Coord[], winner: Player): void {
    if (this.disposed || winningLine.length === 0) return;

    this.idleShowcase = false;
    this.cancelIntro(true);

    this.victoryActive = true;
    this.interactive = false;
    this.vfx.setHover(null, this.currentTurn, false);
    this.vfx.triggerVictory(winningLine, winner, this.pieces);

    // Smooth cinematic camera dolly toward the winning line center
    const center = new THREE.Vector3();
    for (const c of winningLine) {
      center.add(coordToWorld(c));
    }
    center.divideScalar(winningLine.length);

    const endTarget = new THREE.Vector3(center.x * 0.72, 0.12, center.z * 0.72);
    const baseEndPos = new THREE.Vector3(
      center.x * 0.58 + (center.x >= 0 ? -1.4 : 1.4),
      9.2,
      center.z * 0.58 + 8.8,
    );
    const endPos = this.getScaledPosition(baseEndPos, endTarget);

    this.cameraTransition = {
      startPos: this.camera.position.clone(),
      endPos,
      startTarget: this.controls.target.clone(),
      endTarget,
      elapsed: 0,
      duration: 1.15,
    };
  }

  public clearVictory(): void {
    if (this.disposed) return;
    this.victoryActive = false;
    this.vfx.clearVictory(this.pieces);
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    this.cancelIntro(false);
    this.qualityTransition = null;
    this.cameraTransition = null;

    cancelAnimationFrame(this.rafId);

    if (this.resizeObserver) {
      this.resizeObserver.disconnect();
      this.resizeObserver = null;
    }
    window.removeEventListener('resize', this.onWindowResizeBound);

    const canvas = this.renderer.domElement;
    canvas.removeEventListener('pointerdown', this.onPointerDownBound);
    canvas.removeEventListener('pointermove', this.onPointerMoveBound);
    canvas.removeEventListener('pointerup', this.onPointerUpBound);
    canvas.removeEventListener('pointercancel', this.onPointerCancelBound);
    canvas.removeEventListener('pointerleave', this.onPointerLeaveBound);

    this.controls.removeEventListener('start', this.onControlsStartBound);
    this.controls.removeEventListener('end', this.onControlsEndBound);
    this.controls.dispose();

    this.vfx.dispose();
    this.disposeComposer();

    this.pieces.clear();
    this.scene.remove(this.piecesGroup);
    disposePieceAssets();

    this.scene.remove(this.board.group);
    this.board.dispose();

    for (const item of this.studioDisposables) {
      item.dispose();
    }
    this.studioDisposables.length = 0;

    this.envRT.dispose();
    this.renderer.dispose();

    if (canvas.parentElement === this.container) {
      this.container.removeChild(canvas);
    }
  }

  private setupComposer(width: number, height: number, initialBlend = 1): void {
    this.disposeComposer();

    // HalfFloatType preserves linear HDR values before ToneMappingEffect so
    // composer output at blend=0 matches direct WebGLRenderer ACESFilmicToneMapping.
    const composer = new EffectComposer(this.renderer, {
      multisampling: 4,
      frameBufferType: THREE.HalfFloatType,
    });
    composer.setSize(width, height);

    const renderPass = new RenderPass(this.scene, this.camera);
    const bloomEffect = new BloomEffect({
      mipmapBlur: true,
      luminanceThreshold: 0.96,
      intensity: ULTRA_BLOOM_INTENSITY * initialBlend,
      radius: 0.52,
    });
    const vignetteEffect = new VignetteEffect({
      eskil: false,
      offset: 0.28,
      darkness: ULTRA_VIGNETTE_DARKNESS * initialBlend,
    });
    const toneMappingEffect = new ToneMappingEffect({
      mode: ToneMappingMode.ACES_FILMIC,
    });

    const effectPass = new EffectPass(
      this.camera,
      bloomEffect,
      vignetteEffect,
      toneMappingEffect,
    );

    composer.addPass(renderPass);
    composer.addPass(effectPass);
    this.bloomEffect = bloomEffect;
    this.vignetteEffect = vignetteEffect;
    this.composer = composer;
  }

  private disposeComposer(): void {
    if (this.composer) {
      this.composer.dispose();
      this.composer = null;
    }
    this.bloomEffect = null;
    this.vignetteEffect = null;
  }

  private updateShadowMapSize(size: number): void {
    if (this.keyLight.shadow.mapSize.width === size) return;
    this.keyLight.shadow.mapSize.set(size, size);
    if (this.keyLight.shadow.map) {
      this.keyLight.shadow.map.dispose();
      this.keyLight.shadow.map = null;
    }
  }

  private getAspectDistanceScale(aspect = this.camera.aspect): number {
    if (!Number.isFinite(aspect) || aspect >= 1.0) {
      return 1.0;
    }

    const safeAspect = Math.max(aspect, 0.35);
    const tanHalfVFov = Math.tan(THREE.MathUtils.degToRad(this.camera.fov * 0.5));
    const tanHalfHFov = tanHalfVFov * safeAspect;
    const targetHalfWidth = (PORTRAIT_FIT_BOARD_SPAN * 0.5) / (1 - PORTRAIT_HORIZONTAL_MARGIN);
    const requiredDistance = targetHalfWidth / tanHalfHFov + PORTRAIT_FRONT_DEPTH_PAD;
    const rawScale = Math.max(1.0, requiredDistance / PRESET_3D_BASE_DISTANCE);

    // Smoothly blend from 1.0 as aspect drops below 1.0 so there is no step at square viewports
    const blend = THREE.MathUtils.smoothstep(1.0 - safeAspect, 0, 0.12);
    const scaled = THREE.MathUtils.lerp(1.0, rawScale, blend);
    return THREE.MathUtils.clamp(scaled, 1.0, MAX_PORTRAIT_DISTANCE_SCALE);
  }

  private getScaledPosition(
    basePos: THREE.Vector3,
    target: THREE.Vector3,
    scale = this.getAspectDistanceScale(),
    out = new THREE.Vector3(),
  ): THREE.Vector3 {
    return out.copy(basePos).sub(target).multiplyScalar(scale).add(target);
  }

  private applyAspectCameraLimits(scale: number): void {
    this.controls.maxDistance = BASE_MAX_DISTANCE * scale;
    if (this.scene.fog instanceof THREE.Fog) {
      this.scene.fog.near = BASE_FOG_NEAR * scale;
      this.scene.fog.far = BASE_FOG_FAR * scale;
    }
  }

  private handleResize(): void {
    if (this.disposed) return;
    const width = Math.max(this.container.clientWidth, 1);
    const height = Math.max(this.container.clientHeight, 1);
    const nextAspect = width / height;

    this.camera.aspect = nextAspect;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
    if (this.composer) {
      this.composer.setSize(width, height);
    }

    const prevScale = this.lastAspectScale;
    const nextScale = this.getAspectDistanceScale(nextAspect);
    this.lastAspectScale = nextScale;
    this.applyAspectCameraLimits(nextScale);

    if (
      Math.abs(nextScale - prevScale) > 0.01 &&
      !this.isControlsDragging &&
      this.activePointerId === null &&
      !this.idleShowcase &&
      !this.introAnimation &&
      !this.victoryActive
    ) {
      const endTarget =
        this.currentPreset === 'top' ? PRESET_TOP_TARGET.clone() : PRESET_3D_TARGET.clone();
      const baseEndPos = this.currentPreset === 'top' ? PRESET_TOP_POS : PRESET_3D_POS;
      const endPos = this.getScaledPosition(baseEndPos, endTarget, nextScale);

      this.cameraTransition = {
        startPos: this.camera.position.clone(),
        endPos,
        startTarget: this.controls.target.clone(),
        endTarget,
        elapsed: 0,
        duration: 0.35,
      };
    }
  }

  private raycastCell(clientX: number, clientY: number): Coord | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;

    this.pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;

    this.raycaster.setFromCamera(this.pointerNdc, this.camera);
    const hits = this.raycaster.intersectObjects(this.board.hitMeshes, false);
    if (hits.length === 0) return null;

    const coord = hits[0].object.userData?.coord as Coord | undefined;
    if (!coord || typeof coord.row !== 'number' || typeof coord.col !== 'number') {
      return null;
    }
    return { row: coord.row, col: coord.col };
  }

  private isCellEmpty(coord: Coord): boolean {
    if (!this.boardState) return false;
    return this.boardState[coord.row]?.[coord.col] === null;
  }

  private refreshHoverVfx(): void {
    if (this.idleShowcase) {
      this.vfx.setHover(null, this.currentTurn, false);
      this.renderer.domElement.style.cursor = 'default';
      return;
    }

    if (!this.interactive || !this.hoveredCoord) {
      this.vfx.setHover(null, this.currentTurn, false);
      this.renderer.domElement.style.cursor = 'grab';
      return;
    }

    const empty = this.isCellEmpty(this.hoveredCoord);
    this.vfx.setHover(this.hoveredCoord, this.currentTurn, empty);
    this.renderer.domElement.style.cursor = empty ? 'pointer' : 'grab';
  }

  private handlePointerDown(e: PointerEvent): void {
    if (this.activePointerId !== null && this.activePointerId !== e.pointerId) {
      // Multi-touch gesture (pinch-zoom): cancel tap eligibility
      this.multiTouchDetected = true;
      this.pointerMovedBeyondThreshold = true;
      return;
    }
    if (e.pointerType === 'mouse' && e.button !== 0) return;

    this.activePointerId = e.pointerId;
    this.pointerDownX = e.clientX;
    this.pointerDownY = e.clientY;
    this.pointerMovedBeyondThreshold = false;
    this.multiTouchDetected = false;
  }

  private handlePointerMove(e: PointerEvent): void {
    if (this.activePointerId === e.pointerId && !this.pointerMovedBeyondThreshold) {
      const dx = e.clientX - this.pointerDownX;
      const dy = e.clientY - this.pointerDownY;
      if (Math.hypot(dx, dy) >= DRAG_THRESHOLD_PX) {
        this.pointerMovedBeyondThreshold = true;
      }
    }

    // Hover preview on pointer devices (skip touch drag)
    if (e.pointerType === 'touch') return;

    const coord = this.raycastCell(e.clientX, e.clientY);
    const changed =
      (coord === null) !== (this.hoveredCoord === null) ||
      (coord !== null &&
        this.hoveredCoord !== null &&
        (coord.row !== this.hoveredCoord.row || coord.col !== this.hoveredCoord.col));

    if (changed) {
      this.hoveredCoord = coord;
      this.refreshHoverVfx();
      this.callbacks.onCellHover?.(coord);
    }
  }

  private handlePointerUp(e: PointerEvent): void {
    if (this.activePointerId !== e.pointerId) return;

    const dx = e.clientX - this.pointerDownX;
    const dy = e.clientY - this.pointerDownY;
    const moved = Math.hypot(dx, dy);
    const wasTap =
      !this.pointerMovedBeyondThreshold &&
      !this.multiTouchDetected &&
      moved < DRAG_THRESHOLD_PX;

    this.activePointerId = null;

    if (!wasTap || !this.interactive) return;

    const coord = this.raycastCell(e.clientX, e.clientY);
    if (coord && this.isCellEmpty(coord)) {
      this.callbacks.onCellClick(coord);
    }
  }

  private handlePointerCancel(e: PointerEvent): void {
    if (this.activePointerId === e.pointerId) {
      this.activePointerId = null;
      this.pointerMovedBeyondThreshold = true;
    }
  }

  private handlePointerLeave(): void {
    if (this.hoveredCoord !== null) {
      this.hoveredCoord = null;
      this.refreshHoverVfx();
      this.callbacks.onCellHover?.(null);
    }
  }

  private animate(now: number): void {
    if (this.disposed) return;
    this.rafId = requestAnimationFrame((t) => this.animate(t));

    const dt = Math.min((now - this.lastFrameTime) / 1000, 0.05);
    this.lastFrameTime = now;

    // Smooth quality blend transition (ultra <-> balanced)
    if (this.qualityTransition) {
      const qt = this.qualityTransition;
      qt.elapsed += dt;
      const t = Math.min(qt.elapsed / qt.duration, 1);
      const eased = easeInOutCubic(t);
      const nextBlend = THREE.MathUtils.lerp(qt.startBlend, qt.targetBlend, eased);
      this.applyQualityBlend(nextBlend);

      if (t >= 1) {
        this.applyQualityBlend(qt.targetBlend);
        this.qualityTransition = null;

        // Only bypass EffectComposer once qualityBlend === 0 for a seamless switchover
        if (this.qualityBlend === 0) {
          this.disposeComposer();
          this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
          this.renderer.toneMappingExposure = TONE_MAPPING_EXPOSURE;
          const width = Math.max(this.container.clientWidth, 1);
          const height = Math.max(this.container.clientHeight, 1);
          this.applyQualityHardwareSettings('balanced', width, height);
        }
      }
    }

    // Cinematic 45° game-start intro animation
    if (this.introAnimation) {
      const intro = this.introAnimation;
      intro.elapsed += dt;

      if (intro.elapsed <= intro.holdDuration) {
        this.camera.position.copy(intro.startPos);
        this.controls.target.copy(intro.startTarget);
        this.camera.lookAt(intro.startTarget);
      } else {
        const glideElapsed = intro.elapsed - intro.holdDuration;
        const t = Math.min(glideElapsed / intro.glideDuration, 1);
        const eased = easeInOutCubic(t);
        const targetEndPos = this.getScaledPosition(
          PRESET_3D_POS,
          PRESET_3D_TARGET,
          this.getAspectDistanceScale(),
          this.introEndPos,
        );

        this.camera.position.lerpVectors(intro.startPos, targetEndPos, eased);
        this.controls.target.lerpVectors(intro.startTarget, PRESET_3D_TARGET, eased);
        this.camera.lookAt(this.controls.target);

        if (!intro.hudRevealed && t >= INTRO_HUD_REVEAL_PROGRESS) {
          intro.hudRevealed = true;
          intro.onHudReveal?.();
        }

        if (t >= 1) {
          const onComplete = intro.onComplete;
          this.introAnimation = null;
          this.currentPreset = '3d';
          this.camera.position.copy(targetEndPos);
          this.controls.target.copy(PRESET_3D_TARGET);
          this.controls.enabled = true;
          this.controls.update();
          onComplete?.();
        }
      }
    } else if (this.idleShowcase) {
      this.idleShowcaseTime += dt;
      const angle =
        IDLE_SHOWCASE_BASE_ANGLE +
        Math.sin(this.idleShowcaseTime * IDLE_SHOWCASE_ANGLE_SPEED) * IDLE_SHOWCASE_MAX_DRIFT_RAD;
      const yOffset =
        Math.sin(this.idleShowcaseTime * IDLE_SHOWCASE_BREATHE_SPEED) *
        IDLE_SHOWCASE_BREATHE_AMPLITUDE;
      const scale = this.getAspectDistanceScale();
      const scaledRadius = IDLE_SHOWCASE_RADIUS * scale;

      this.camera.position.set(
        Math.sin(angle) * scaledRadius,
        INTRO_START_POS.y * scale + yOffset,
        Math.cos(angle) * scaledRadius,
      );
      this.controls.target.copy(INTRO_START_TARGET);
      this.camera.lookAt(INTRO_START_TARGET);
    } else {
      // Smooth camera preset / victory dolly transition
      if (this.cameraTransition) {
        const tr = this.cameraTransition;
        tr.elapsed += dt;
        const t = Math.min(tr.elapsed / tr.duration, 1);
        const eased = easeInOutCubic(t);

        this.camera.position.lerpVectors(tr.startPos, tr.endPos, eased);
        this.controls.target.lerpVectors(tr.startTarget, tr.endTarget, eased);

        if (t >= 1) {
          this.cameraTransition = null;
        }
      }

      this.controls.update();
    }

    this.vfx.update(dt);

    if (this.composer && (this.qualityBlend > 0 || this.qualityTransition !== null)) {
      this.composer.render(dt);
    } else {
      this.renderer.render(this.scene, this.camera);
    }
  }
}
