import * as THREE from 'three';
import type { Coord, Player, ThreatInfo } from '../types';
import { CELL_FLOOR_Y, CELL_SIZE, coordToWorld, type BoardAssembly } from './board';
import { createGhostMesh } from './pieces';

interface DropAnim {
  piece: THREE.Group;
  coord: Coord;
  elapsed: number;
  duration: number;
  startY: number;
}

interface PulseRing {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  elapsed: number;
  duration: number;
}

interface GrooveFlash {
  key: string;
  color: THREE.Color;
  elapsed: number;
  duration: number;
}

interface BokehParticle {
  baseX: number;
  baseY: number;
  baseZ: number;
  speedY: number;
  driftPhase: number;
  driftAmp: number;
  radius: number;
}

const COLOR_LAST_MOVE = new THREE.Color(0xc69b57);
const COLOR_HOVER = new THREE.Color(0xe3b86b);
const COLOR_HINT = new THREE.Color(0x2fb393);
const COLOR_THREAT_OPEN3 = new THREE.Color(0xdba944);
const COLOR_THREAT_CLOSED4 = new THREE.Color(0xe08438);
const COLOR_THREAT_OPEN4 = new THREE.Color(0xe05545);
const COLOR_DROP_X = new THREE.Color(0xcab693);
const COLOR_DROP_O = new THREE.Color(0xebc67a);
const COLOR_VICTORY = new THREE.Color(0xf4c454);
const COLOR_TEMP = new THREE.Color();

function coordKey(c: Coord): string {
  return `${c.row},${c.col}`;
}

function createBokehTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const half = size / 2;
    const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
    grad.addColorStop(0.0, 'rgba(255, 248, 224, 1.0)');
    grad.addColorStop(0.35, 'rgba(255, 234, 178, 0.78)');
    grad.addColorStop(0.7, 'rgba(248, 210, 128, 0.25)');
    grad.addColorStop(1.0, 'rgba(248, 210, 128, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createHaloTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const half = size / 2;
    const grad = ctx.createRadialGradient(half, half, 4, half, half, half);
    grad.addColorStop(0.0, 'rgba(255, 224, 138, 0.65)');
    grad.addColorStop(0.5, 'rgba(244, 196, 84, 0.28)');
    grad.addColorStop(1.0, 'rgba(244, 196, 84, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export class VfxManager {
  private readonly scene: THREE.Scene;
  private readonly board: BoardAssembly;
  private readonly root = new THREE.Group();

  private readonly ghostX: THREE.Group;
  private readonly ghostO: THREE.Group;
  private hoverCoord: Coord | null = null;
  private hoverPlayer: Player = 'X';
  private hoverValid = false;

  private lastMoveKey: string | null = null;
  private hintCoord: Coord | null = null;
  private hintKey: string | null = null;

  private readonly threatMap = new Map<string, ThreatInfo['type']>();
  private showThreats = false;

  private readonly dropAnims: DropAnim[] = [];
  private readonly pulseRings: PulseRing[] = [];
  private readonly grooveFlashes: GrooveFlash[] = [];

  private readonly pulseRingGeo: THREE.RingGeometry;
  private readonly hintRingMesh: THREE.Mesh;
  private readonly hintRingMat: THREE.MeshBasicMaterial;

  // Victory state
  private victoryActive = false;
  private victoryElapsed = 0;
  private victoryLine: Coord[] = [];
  private readonly victoryKeyIndex = new Map<string, number>();
  private victoryPieces: THREE.Group[] = [];
  private readonly victoryHalos: THREE.Mesh[] = [];
  private readonly haloGeo: THREE.PlaneGeometry;
  private readonly haloTex: THREE.CanvasTexture;

  private readonly bokehTex: THREE.CanvasTexture;
  private bokehPoints: THREE.Points | null = null;
  private bokehMat: THREE.PointsMaterial | null = null;
  private bokehParticles: BokehParticle[] = [];

  private elapsed = 0;

  constructor(scene: THREE.Scene, board: BoardAssembly) {
    this.scene = scene;
    this.board = board;
    this.root.name = 'VfxRoot';
    this.scene.add(this.root);

    // Pre-create hover ghosts
    this.ghostX = createGhostMesh('X');
    this.ghostO = createGhostMesh('O');
    this.ghostX.visible = false;
    this.ghostO.visible = false;
    this.root.add(this.ghostX, this.ghostO);

    // Shared geometry for drop-in pulse rings
    this.pulseRingGeo = new THREE.RingGeometry(CELL_SIZE * 0.30, CELL_SIZE * 0.42, 32);
    this.pulseRingGeo.rotateX(-Math.PI / 2);

    // Hint beacon ring
    const hintGeo = new THREE.RingGeometry(CELL_SIZE * 0.34, CELL_SIZE * 0.41, 32);
    hintGeo.rotateX(-Math.PI / 2);
    this.hintRingMat = new THREE.MeshBasicMaterial({
      color: COLOR_HINT,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.hintRingMesh = new THREE.Mesh(hintGeo, this.hintRingMat);
    this.hintRingMesh.visible = false;
    this.hintRingMesh.renderOrder = 3;
    this.root.add(this.hintRingMesh);

    // Victory textures & halo geometry
    this.haloTex = createHaloTexture();
    this.haloGeo = new THREE.PlaneGeometry(CELL_SIZE * 0.92, CELL_SIZE * 0.92);
    this.haloGeo.rotateX(-Math.PI / 2);

    this.bokehTex = createBokehTexture();
  }

  public setHover(coord: Coord | null, player: Player, isEmpty: boolean): void {
    this.hoverCoord = coord;
    this.hoverPlayer = player;
    this.hoverValid = coord !== null && isEmpty;

    this.ghostX.visible = false;
    this.ghostO.visible = false;

    if (this.hoverValid && coord) {
      const activeGhost = player === 'X' ? this.ghostX : this.ghostO;
      const pos = coordToWorld(coord);
      activeGhost.position.set(pos.x, CELL_FLOOR_Y + 0.035, pos.z);
      activeGhost.visible = true;
    }
  }

  public setLastMove(coord: Coord | null): void {
    this.lastMoveKey = coord ? coordKey(coord) : null;
  }

  public setHint(coord: Coord | null): void {
    this.hintCoord = coord;
    this.hintKey = coord ? coordKey(coord) : null;

    if (coord) {
      const pos = coordToWorld(coord);
      this.hintRingMesh.position.set(pos.x, CELL_FLOOR_Y + 0.025, pos.z);
      this.hintRingMesh.visible = true;
    } else {
      this.hintRingMesh.visible = false;
    }
  }

  public setThreats(threats: ThreatInfo[], visible: boolean): void {
    this.showThreats = visible;
    this.threatMap.clear();

    if (!visible) return;

    const rank: Record<ThreatInfo['type'], number> = {
      open3: 1,
      closed4: 2,
      open4: 3,
      five: 4,
    };

    for (const threat of threats) {
      if (threat.type === 'five') continue;
      for (const cell of threat.cells) {
        const key = coordKey(cell);
        const existing = this.threatMap.get(key);
        if (!existing || rank[threat.type] > rank[existing]) {
          this.threatMap.set(key, threat.type);
        }
      }
    }
  }

  public triggerDropIn(piece: THREE.Group, coord: Coord, player: Player): void {
    // Cancel any existing drop animation on this piece
    for (let i = this.dropAnims.length - 1; i >= 0; i--) {
      if (this.dropAnims[i].piece === piece) {
        this.dropAnims.splice(i, 1);
      }
    }

    const key = coordKey(coord);
    const isVictoryPiece = this.victoryActive && this.victoryKeyIndex.has(key);

    if (!isVictoryPiece) {
      const startY = CELL_FLOOR_Y + 0.85;
      piece.position.y = startY;
      piece.scale.set(0.92, 0.92, 0.92);

      this.dropAnims.push({
        piece,
        coord,
        elapsed: 0,
        duration: 0.38,
        startY,
      });
    } else {
      piece.scale.setScalar(1);
    }

    // Spawn expanding fading light ring in cell groove
    const color = player === 'X' ? COLOR_DROP_X : COLOR_DROP_O;
    const mat = new THREE.MeshBasicMaterial({
      color: color.clone(),
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const ring = new THREE.Mesh(this.pulseRingGeo, mat);
    const pos = coordToWorld(coord);
    ring.position.set(pos.x, CELL_FLOOR_Y + 0.014, pos.z);
    ring.scale.setScalar(0.62);
    ring.renderOrder = 4;
    this.root.add(ring);

    this.pulseRings.push({
      mesh: ring,
      mat,
      elapsed: 0,
      duration: 0.56,
    });

    // Brief warm groove flash
    this.grooveFlashes.push({
      key: coordKey(coord),
      color: color.clone(),
      elapsed: 0,
      duration: 0.65,
    });
  }

  public triggerVictory(
    winningLine: Coord[],
    _winner: Player,
    piecesMap: Map<string, { player: Player; mesh: THREE.Group }>,
  ): void {
    this.clearVictory(piecesMap);

    if (winningLine.length === 0) return;

    this.victoryActive = true;
    this.victoryElapsed = 0;
    this.victoryLine = winningLine.map((c) => ({ row: c.row, col: c.col }));
    this.victoryKeyIndex.clear();
    this.victoryPieces = [];

    // Compute world center of winning line for bokeh emitter
    const center = new THREE.Vector3();
    for (let i = 0; i < this.victoryLine.length; i++) {
      const c = this.victoryLine[i];
      const key = coordKey(c);
      this.victoryKeyIndex.set(key, i);

      const entry = piecesMap.get(key);
      if (entry) {
        // Cancel any active drop-in spring on winning pieces so all winning pieces
        // lift cleanly in a synchronized wave from CELL_FLOOR_Y to the exact same height.
        for (let j = this.dropAnims.length - 1; j >= 0; j--) {
          if (this.dropAnims[j].piece === entry.mesh) {
            this.dropAnims.splice(j, 1);
          }
        }
        entry.mesh.position.y = CELL_FLOOR_Y;
        entry.mesh.scale.setScalar(1);
        entry.mesh.rotation.x = 0;
        entry.mesh.rotation.z = 0;
        this.victoryPieces.push(entry.mesh);
      }

      const worldPos = coordToWorld(c);
      center.add(worldPos);

      // Soft golden floor halo under each winning piece
      const haloMat = new THREE.MeshBasicMaterial({
        map: this.haloTex,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const halo = new THREE.Mesh(this.haloGeo, haloMat);
      halo.position.set(worldPos.x, CELL_FLOOR_Y + 0.016, worldPos.z);
      halo.renderOrder = 2;
      this.root.add(halo);
      this.victoryHalos.push(halo);
    }

    center.divideScalar(this.victoryLine.length);
    this.spawnBokehMotes(center);
  }

  public clearVictory(piecesMap?: Map<string, { player: Player; mesh: THREE.Group }>): void {
    // Restore any lifted winning pieces
    for (const mesh of this.victoryPieces) {
      mesh.position.y = CELL_FLOOR_Y;
      mesh.rotation.x = 0;
      mesh.rotation.z = 0;
    }
    if (piecesMap) {
      for (const key of this.victoryKeyIndex.keys()) {
        const entry = piecesMap.get(key);
        if (entry) {
          entry.mesh.position.y = CELL_FLOOR_Y;
          entry.mesh.rotation.x = 0;
          entry.mesh.rotation.z = 0;
        }
      }
    }

    this.victoryActive = false;
    this.victoryElapsed = 0;
    this.victoryLine = [];
    this.victoryKeyIndex.clear();
    this.victoryPieces = [];

    for (const halo of this.victoryHalos) {
      this.root.remove(halo);
      (halo.material as THREE.Material).dispose();
    }
    this.victoryHalos.length = 0;

    if (this.bokehPoints) {
      this.root.remove(this.bokehPoints);
      this.bokehPoints.geometry.dispose();
      this.bokehMat?.dispose();
      this.bokehPoints = null;
      this.bokehMat = null;
      this.bokehParticles = [];
    }
  }

  private spawnBokehMotes(center: THREE.Vector3): void {
    const count = 84;
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    this.bokehParticles = [];

    const palette = [
      new THREE.Color(0xfff4d6),
      new THREE.Color(0xf6cf74),
      new THREE.Color(0xffffff),
      new THREE.Color(0xebd29b),
    ];

    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const dist = Math.random() * 4.4;
      const bx = center.x + Math.cos(angle) * dist;
      const bz = center.z + Math.sin(angle) * dist;
      const by = CELL_FLOOR_Y + 0.15 + Math.random() * 3.2;

      positions[i * 3] = bx;
      positions[i * 3 + 1] = by;
      positions[i * 3 + 2] = bz;

      const col = palette[i % palette.length];
      colors[i * 3] = col.r;
      colors[i * 3 + 1] = col.g;
      colors[i * 3 + 2] = col.b;

      this.bokehParticles.push({
        baseX: bx,
        baseY: by,
        baseZ: bz,
        speedY: 0.18 + Math.random() * 0.28,
        driftPhase: Math.random() * Math.PI * 2,
        driftAmp: 0.14 + Math.random() * 0.25,
        radius: 3.4,
      });
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    this.bokehMat = new THREE.PointsMaterial({
      size: 0.24,
      map: this.bokehTex,
      vertexColors: true,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
    });

    this.bokehPoints = new THREE.Points(geo, this.bokehMat);
    this.bokehPoints.renderOrder = 5;
    this.root.add(this.bokehPoints);
  }

  public update(dt: number): void {
    const clampedDt = Math.min(dt, 0.05);
    this.elapsed += clampedDt;

    // 1. Hover ghost subtle bob
    if (this.hoverValid && this.hoverCoord) {
      const activeGhost = this.hoverPlayer === 'X' ? this.ghostX : this.ghostO;
      activeGhost.position.y = CELL_FLOOR_Y + 0.038 + Math.sin(this.elapsed * 3.4) * 0.015;
    }

    // 2. Drop-in spring animations
    for (let i = this.dropAnims.length - 1; i >= 0; i--) {
      const anim = this.dropAnims[i];
      anim.elapsed += clampedDt;
      const t = Math.min(anim.elapsed / anim.duration, 1);

      // Physical drop with crisp damped micro-rebound
      let yOffset: number;
      if (t < 0.52) {
        // Gravity fall (easeInQuad)
        const fallT = t / 0.52;
        yOffset = (1 - fallT * fallT) * (anim.startY - CELL_FLOOR_Y);
      } else {
        // Micro-bounce settle
        const bounceT = (t - 0.52) / 0.48;
        const decay = Math.exp(-5.2 * bounceT);
        yOffset = Math.abs(Math.sin(bounceT * Math.PI * 1.6)) * 0.065 * decay;
      }

      anim.piece.position.y = CELL_FLOOR_Y + yOffset;
      const scaleT = Math.min(t * 2.2, 1);
      const scale = 0.92 + 0.08 * (1 - Math.pow(1 - scaleT, 3));
      anim.piece.scale.setScalar(scale);

      if (t >= 1) {
        anim.piece.position.y = CELL_FLOOR_Y;
        anim.piece.scale.setScalar(1);
        this.dropAnims.splice(i, 1);
      }
    }

    // 3. Expanding fading light pulse rings
    for (let i = this.pulseRings.length - 1; i >= 0; i--) {
      const pr = this.pulseRings[i];
      pr.elapsed += clampedDt;
      const t = Math.min(pr.elapsed / pr.duration, 1);
      const eased = 1 - Math.pow(1 - t, 3);
      pr.mesh.scale.setScalar(0.62 + eased * 0.55);
      pr.mat.opacity = 0.82 * (1 - t) * (1 - t);

      if (t >= 1) {
        this.root.remove(pr.mesh);
        pr.mat.dispose();
        this.pulseRings.splice(i, 1);
      }
    }

    // 4. Groove flashes decay
    for (let i = this.grooveFlashes.length - 1; i >= 0; i--) {
      this.grooveFlashes[i].elapsed += clampedDt;
      if (this.grooveFlashes[i].elapsed >= this.grooveFlashes[i].duration) {
        this.grooveFlashes.splice(i, 1);
      }
    }

    // 5. Hint beacon ring animation
    if (this.hintCoord && this.hintRingMesh.visible) {
      const pulse = 0.5 + 0.5 * Math.sin(this.elapsed * 4.2);
      this.hintRingMesh.position.y = CELL_FLOOR_Y + 0.022 + pulse * 0.018;
      this.hintRingMesh.scale.setScalar(0.94 + pulse * 0.1);
      this.hintRingMat.opacity = 0.48 + pulse * 0.36;
    }

    // 6. Victory wave-lift, golden halos & studio bokeh motes
    if (this.victoryActive) {
      this.victoryElapsed += clampedDt;

      for (let i = 0; i < this.victoryPieces.length; i++) {
        const piece = this.victoryPieces[i];
        const delay = i * 0.095;
        const localT = Math.max(0, this.victoryElapsed - delay);
        const liftProgress = Math.min(localT / 0.55, 1);
        const easedLift = 1 - Math.pow(1 - liftProgress, 3);
        const hoverBob = liftProgress >= 0.4 ? Math.sin(this.victoryElapsed * 2.5 - i * 0.65) * 0.038 * easedLift : 0;

        piece.position.y = CELL_FLOOR_Y + easedLift * 0.25 + hoverBob;
        piece.rotation.x = Math.sin(this.victoryElapsed * 1.9 + i * 0.8) * 0.045 * easedLift;
        piece.rotation.z = Math.cos(this.victoryElapsed * 1.6 + i * 0.8) * 0.045 * easedLift;
      }

      for (let i = 0; i < this.victoryHalos.length; i++) {
        const halo = this.victoryHalos[i];
        const wave = 0.5 + 0.5 * Math.sin(this.victoryElapsed * 3.4 - i * 0.72);
        const fadeIn = Math.min(this.victoryElapsed / 0.6, 1);
        const mat = halo.material as THREE.MeshBasicMaterial;
        mat.opacity = (0.35 + wave * 0.45) * fadeIn;
        halo.scale.setScalar(0.92 + wave * 0.14);
      }

      if (this.bokehPoints && this.bokehMat) {
        const fadeIn = Math.min(this.victoryElapsed / 0.9, 1);
        this.bokehMat.opacity = 0.78 * fadeIn;

        const posAttr = this.bokehPoints.geometry.getAttribute('position') as THREE.BufferAttribute;
        const arr = posAttr.array as Float32Array;
        for (let i = 0; i < this.bokehParticles.length; i++) {
          const p = this.bokehParticles[i];
          const yCycle = ((p.baseY + this.victoryElapsed * p.speedY) % p.radius) + CELL_FLOOR_Y + 0.12;
          const x = p.baseX + Math.sin(this.victoryElapsed * 0.9 + p.driftPhase) * p.driftAmp;
          const z = p.baseZ + Math.cos(this.victoryElapsed * 0.75 + p.driftPhase) * p.driftAmp;
          arr[i * 3] = x;
          arr[i * 3 + 1] = yCycle;
          arr[i * 3 + 2] = z;
        }
        posAttr.needsUpdate = true;
      }
    }

    // 7. Update all 64 cell groove inlays cleanly by priority
    this.updateGrooveInlays(clampedDt);
  }

  private updateGrooveInlays(dt: number): void {
    const hoverKey = this.hoverValid && this.hoverCoord ? coordKey(this.hoverCoord) : null;
    const flashByKey = new Map<string, GrooveFlash>();
    for (const fl of this.grooveFlashes) {
      flashByKey.set(fl.key, fl);
    }

    const lerpRate = Math.min(1, dt * 14);

    for (let row = 0; row < this.board.cells.length; row++) {
      const rowCells = this.board.cells[row];
      if (!rowCells) continue;

      for (let col = 0; col < rowCells.length; col++) {
        const slot = rowCells[col];
        if (!slot) continue;

        const key = `${row},${col}`;
        let targetOpacity = 0;
        let hasColor = false;

        // Priority 1 (lowest): Last move subtle persistent highlight
        if (this.lastMoveKey === key) {
          COLOR_TEMP.copy(COLOR_LAST_MOVE);
          targetOpacity = 0.42;
          hasColor = true;
        }

        // Priority 2: Threat highlight (when enabled)
        if (this.showThreats) {
          const threatType = this.threatMap.get(key);
          if (threatType) {
            const pulse = 0.5 + 0.5 * Math.sin(this.elapsed * 3.8);
            if (threatType === 'open4') {
              COLOR_TEMP.copy(COLOR_THREAT_OPEN4);
              targetOpacity = 0.48 + pulse * 0.36;
            } else if (threatType === 'closed4') {
              COLOR_TEMP.copy(COLOR_THREAT_CLOSED4);
              targetOpacity = 0.38 + pulse * 0.28;
            } else {
              COLOR_TEMP.copy(COLOR_THREAT_OPEN3);
              targetOpacity = 0.28 + pulse * 0.22;
            }
            hasColor = true;
          }
        }

        // Priority 3: Hover warm inlaid groove glow
        if (hoverKey === key) {
          const hoverPulse = 0.5 + 0.5 * Math.sin(this.elapsed * 3.2);
          COLOR_TEMP.copy(COLOR_HOVER);
          targetOpacity = 0.56 + hoverPulse * 0.18;
          hasColor = true;
        }

        // Priority 4: Hint cell pulse
        if (this.hintKey === key) {
          const hintPulse = 0.5 + 0.5 * Math.sin(this.elapsed * 4.2);
          COLOR_TEMP.copy(COLOR_HINT);
          targetOpacity = 0.52 + hintPulse * 0.34;
          hasColor = true;
        }

        // Priority 5: Drop-in groove flash
        const flash = flashByKey.get(key);
        if (flash) {
          const t = 1 - flash.elapsed / flash.duration;
          const flashOpacity = 0.85 * t * t;
          if (flashOpacity > targetOpacity) {
            COLOR_TEMP.copy(flash.color);
            targetOpacity = flashOpacity;
            hasColor = true;
          }
        }

        // Priority 6 (highest): Victory golden traveling light pulse
        if (this.victoryActive) {
          const idx = this.victoryKeyIndex.get(key);
          if (idx !== undefined) {
            const wave = 0.5 + 0.5 * Math.sin(this.victoryElapsed * 4.2 - idx * 0.78);
            COLOR_TEMP.copy(COLOR_VICTORY);
            targetOpacity = 0.52 + wave * 0.44;
            hasColor = true;
          }
        }

        if (hasColor) {
          slot.grooveMat.color.copy(COLOR_TEMP);
        }
        slot.grooveMat.opacity += (targetOpacity - slot.grooveMat.opacity) * lerpRate;
        if (slot.grooveMat.opacity < 0.005 && targetOpacity === 0) {
          slot.grooveMat.opacity = 0;
        }
        slot.grooveRing.visible = slot.grooveMat.opacity > 0.005;
      }
    }
  }

  public dispose(): void {
    this.clearVictory();

    for (const pr of this.pulseRings) {
      this.root.remove(pr.mesh);
      pr.mat.dispose();
    }
    this.pulseRings.length = 0;
    this.dropAnims.length = 0;
    this.grooveFlashes.length = 0;

    this.pulseRingGeo.dispose();
    this.hintRingMesh.geometry.dispose();
    this.hintRingMat.dispose();
    this.haloGeo.dispose();
    this.haloTex.dispose();
    this.bokehTex.dispose();

    this.scene.remove(this.root);
  }
}
