import * as THREE from 'three';
import type { Coord } from '../types';
import {
  createCarraraMarbleTextures,
  createEngravedLabelTexture,
} from './textures';

export const CELL_SIZE = 1.0;
export const BOARD_SPAN = 8;
export const CELL_FLOOR_Y = 0.0;

export interface CellSlot {
  coord: Coord;
  hitMesh: THREE.Mesh;
  grooveRing: THREE.Mesh;
  grooveMat: THREE.MeshBasicMaterial;
}

export interface BoardAssembly {
  group: THREE.Group;
  cells: CellSlot[][];
  hitMeshes: THREE.Mesh[];
  dispose: () => void;
}

const RIM_WIDTH = 0.56;
const OUTER_HALF = (BOARD_SPAN * CELL_SIZE) / 2 + RIM_WIDTH; // 4.56
const OUTER_CORNER_RADIUS = 0.14;
const MILL_DEPTH = 0.036; // refined shallow architectural recess
const MILL_BEVEL = 0.016;
const SLAB_THICKNESS = 0.42;

const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'] as const;
const RANKS = ['1', '2', '3', '4', '5', '6', '7', '8'] as const;

const noopRaycast = (): void => {
  // Intentionally non-raycasted
};

/**
 * Converts a board coordinate to world-space position at the recessed cell floor.
 * - col 0..7 => x = (col - 3.5) * CELL_SIZE (a = -X, h = +X)
 * - row 0..7 => z = (3.5 - row) * CELL_SIZE (rank 1 = +Z near viewer, rank 8 = -Z far)
 * - y = CELL_FLOOR_Y (0.0)
 * So a1 is bottom-left and h8 is top-right.
 */
export function coordToWorld(coord: Coord): THREE.Vector3 {
  return new THREE.Vector3(
    (coord.col - 3.5) * CELL_SIZE,
    CELL_FLOOR_Y,
    (3.5 - coord.row) * CELL_SIZE
  );
}

/** Creates a counter-clockwise rounded rectangle Shape centered at (0, 0). */
function createRoundedRectShape(halfW: number, halfH: number, r: number): THREE.Shape {
  const s = new THREE.Shape();
  s.moveTo(-halfW + r, -halfH);
  s.lineTo(halfW - r, -halfH);
  s.quadraticCurveTo(halfW, -halfH, halfW, -halfH + r);
  s.lineTo(halfW, halfH - r);
  s.quadraticCurveTo(halfW, halfH, halfW - r, halfH);
  s.lineTo(-halfW + r, halfH);
  s.quadraticCurveTo(-halfW, halfH, -halfW, halfH - r);
  s.lineTo(-halfW, -halfH + r);
  s.quadraticCurveTo(-halfW, -halfH, -halfW + r, -halfH);
  return s;
}

/** Creates a clockwise rounded rectangle Path for ExtrudeGeometry holes. */
function createRoundedRectHoleCW(
  cx: number,
  cy: number,
  halfW: number,
  halfH: number,
  r: number
): THREE.Path {
  const p = new THREE.Path();
  p.moveTo(cx - halfW + r, cy - halfH);
  p.quadraticCurveTo(cx - halfW, cy - halfH, cx - halfW, cy - halfH + r);
  p.lineTo(cx - halfW, cy + halfH - r);
  p.quadraticCurveTo(cx - halfW, cy + halfH, cx - halfW + r, cy + halfH);
  p.lineTo(cx + halfW - r, cy + halfH);
  p.quadraticCurveTo(cx + halfW, cy + halfH, cx + halfW, cy + halfH - r);
  p.lineTo(cx + halfW, cy - halfH + r);
  p.quadraticCurveTo(cx + halfW, cy - halfH, cx + halfW - r, cy - halfH);
  p.lineTo(cx - halfW + r, cy - halfH);
  return p;
}

/**
 * Applies continuous world-space planar UV projection across a marble geometry
 * so Carrara veining flows seamlessly across the slab, ribs, bevels, and recessed floors.
 */
function applyPlanarMarbleUVs(geom: THREE.BufferGeometry, span: number): void {
  const pos = geom.getAttribute('position');
  const uv = new Float32Array(pos.count * 2);
  const invSpan = 1 / span;

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);

    // Slight Y contribution prevents vertical texture streaking on beveled edges & slab sides
    const u = Math.min(1, Math.max(0, 0.5 + (x + y * 0.28) * invSpan));
    const v = Math.min(1, Math.max(0, 0.5 + (z + y * 0.28) * invSpan));
    uv[i * 2] = u;
    uv[i * 2 + 1] = v;
  }

  geom.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}

/** Creates a thin rounded-square luminous groove ring lying flat on XZ at y = 0. */
function createGrooveRingGeometry(): THREE.BufferGeometry {
  const outerHalf = 0.412;
  const innerHalf = 0.382;
  const outerR = 0.05;
  const innerR = 0.035;

  const shape = createRoundedRectShape(outerHalf, outerHalf, outerR);
  shape.holes.push(createRoundedRectHoleCW(0, 0, innerHalf, innerHalf, innerR));

  const geom = new THREE.ShapeGeometry(shape, 8);
  geom.rotateX(-Math.PI / 2);
  return geom;
}

/**
 * Builds the serene, monolithic matte honed alabaster-stone 8x8 board with:
 * - Single pure chamfered stone slab (no heavy metal frames, collars, or visual clutter)
 * - Shallow milled 8x8 cell recesses with unified stone tone and hairline architectural grooves
 * - Understated warm-graphite micro-engraved a-h / 1-8 coordinates on the rim
 * - Per-cell inlaid grooveRing (initially opacity 0) and raycastable hitMesh
 */
export function createMarbleBoard(): BoardAssembly {
  const group = new THREE.Group();
  group.name = 'carrara-marble-board';

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const textures: THREE.Texture[] = [];

  const marbleTextures = createCarraraMarbleTextures(512);
  const marbleSpan = OUTER_HALF * 2 + 0.35;

  // Primary tactile matte-honed warm-grey architectural stone top (~#bdb7ad via texture)
  const topMarbleMaterial = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: marbleTextures.map,
    roughnessMap: marbleTextures.roughnessMap,
    bumpMap: marbleTextures.bumpMap,
    bumpScale: 0.0085,
    roughness: 1.0, // modulated by roughnessMap (0.72..0.86 matte honed stone)
    metalness: 0.0,
    envMapIntensity: 0.44,
  });
  materials.push(topMarbleMaterial);

  // Deeper milled stone bevel walls & slab perimeter for crisp architectural shadow relief
  const wallMarbleMaterial = new THREE.MeshStandardMaterial({
    color: 0xe6e2dc,
    map: marbleTextures.map,
    roughnessMap: marbleTextures.roughnessMap,
    bumpMap: marbleTextures.bumpMap,
    bumpScale: 0.0095,
    roughness: 1.0,
    metalness: 0.0,
    envMapIntensity: 0.38,
  });
  materials.push(wallMarbleMaterial);

  // Recessed cell floor (~#b0a99e) for effortless contrast with both ivory O and dark titanium X
  const floorMarbleMaterial = new THREE.MeshStandardMaterial({
    color: 0xedeae6,
    map: marbleTextures.map,
    roughnessMap: marbleTextures.roughnessMap,
    bumpMap: marbleTextures.bumpMap,
    bumpScale: 0.008,
    roughness: 1.0,
    metalness: 0.0,
    envMapIntensity: 0.4,
  });
  materials.push(floorMarbleMaterial);

  // 1. Solid monolithic lower stone slab (extends from y = -SLAB_THICKNESS up to y = CELL_FLOOR_Y = 0)
  const baseShape = createRoundedRectShape(OUTER_HALF, OUTER_HALF, OUTER_CORNER_RADIUS);
  const baseGeom = new THREE.ExtrudeGeometry(baseShape, {
    depth: SLAB_THICKNESS - 0.022,
    bevelEnabled: true,
    bevelThickness: 0.022,
    bevelSize: 0.022,
    bevelSegments: 3,
    curveSegments: 16,
  });
  baseGeom.rotateX(-Math.PI / 2);
  baseGeom.computeBoundingBox();
  if (baseGeom.boundingBox) {
    // Align top of base slab precisely to CELL_FLOOR_Y (0.0)
    baseGeom.translate(0, CELL_FLOOR_Y - baseGeom.boundingBox.max.y, 0);
  }
  applyPlanarMarbleUVs(baseGeom, marbleSpan);
  baseGeom.computeVertexNormals();
  geometries.push(baseGeom);

  const baseMesh = new THREE.Mesh(baseGeom, [floorMarbleMaterial, wallMarbleMaterial]);
  baseMesh.castShadow = true;
  baseMesh.receiveShadow = true;
  baseMesh.name = 'marble-slab-base';
  group.add(baseMesh);

  // 2. Monolithic shallow-milled top layer & chamfered rim (64 subtle recessed pockets)
  const topShape = createRoundedRectShape(
    OUTER_HALF - MILL_BEVEL,
    OUTER_HALF - MILL_BEVEL,
    OUTER_CORNER_RADIUS - 0.012
  );

  // Carve 64 crisp rounded-square shallow recesses
  const holeHalf = 0.438;
  const holeRadius = 0.044;
  for (let row = 0; row < BOARD_SPAN; row++) {
    for (let col = 0; col < BOARD_SPAN; col++) {
      // In 2D shape space before rotateX(-PI/2): (cx, cy) -> (cx, y, -cy)
      const cx = (col - 3.5) * CELL_SIZE;
      const cy = (row - 3.5) * CELL_SIZE;
      topShape.holes.push(createRoundedRectHoleCW(cx, cy, holeHalf, holeHalf, holeRadius));
    }
  }

  const topGeom = new THREE.ExtrudeGeometry(topShape, {
    depth: MILL_DEPTH - MILL_BEVEL,
    bevelEnabled: true,
    bevelThickness: MILL_BEVEL,
    bevelSize: MILL_BEVEL,
    bevelSegments: 3,
    curveSegments: 10,
  });
  topGeom.rotateX(-Math.PI / 2);
  topGeom.computeBoundingBox();
  let topSurfaceY = MILL_DEPTH;
  if (topGeom.boundingBox) {
    // Seat bottom of milled layer slightly into base slab (-0.003) to eliminate any seam gap
    const yShift = CELL_FLOOR_Y - 0.003 - topGeom.boundingBox.min.y;
    topGeom.translate(0, yShift, 0);
    topSurfaceY = topGeom.boundingBox.max.y + yShift;
  }
  applyPlanarMarbleUVs(topGeom, marbleSpan);
  topGeom.computeVertexNormals();
  geometries.push(topGeom);

  // Material group 0 = raised caps/bevels, group 1 = shallow milled cell walls & outer chamfer
  const topMesh = new THREE.Mesh(topGeom, [topMarbleMaterial, wallMarbleMaterial]);
  topMesh.castShadow = true;
  topMesh.receiveShadow = true;
  topMesh.name = 'marble-milled-top';
  group.add(topMesh);

  // 2b. Ultra-clean hairline architectural stone-grey grooves defining the 8x8 grid
  const grooveLineMat = new THREE.MeshStandardMaterial({
    color: 0x888278,
    roughness: 0.88,
    metalness: 0.0,
    envMapIntensity: 0.28,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  });
  materials.push(grooveLineMat);

  const gridSpan = BOARD_SPAN * CELL_SIZE;
  const grooveWidth = 0.018;
  const grooveY = topSurfaceY + 0.0008;

  const hGrooveGeom = new THREE.PlaneGeometry(gridSpan + grooveWidth, grooveWidth);
  hGrooveGeom.rotateX(-Math.PI / 2);
  const vGrooveGeom = new THREE.PlaneGeometry(grooveWidth, gridSpan + grooveWidth);
  vGrooveGeom.rotateX(-Math.PI / 2);
  geometries.push(hGrooveGeom, vGrooveGeom);

  for (let i = 0; i <= BOARD_SPAN; i++) {
    const offset = (i - BOARD_SPAN / 2) * CELL_SIZE;

    const hLine = new THREE.Mesh(hGrooveGeom, grooveLineMat);
    hLine.position.set(0, grooveY, offset);
    hLine.receiveShadow = true;
    hLine.raycast = noopRaycast;
    hLine.name = `grid-groove-h-${i}`;
    group.add(hLine);

    const vLine = new THREE.Mesh(vGrooveGeom, grooveLineMat);
    vLine.position.set(offset, grooveY, 0);
    vLine.receiveShadow = true;
    vLine.raycast = noopRaycast;
    vLine.name = `grid-groove-v-${i}`;
    group.add(vLine);
  }

  // 3. Minimalist micro-engraved coordinates a-h (front +Z rim) and 1-8 (left -X rim)
  const labelGeom = new THREE.PlaneGeometry(0.28, 0.28);
  labelGeom.rotateX(-Math.PI / 2);
  geometries.push(labelGeom);

  const labelY = topSurfaceY + 0.0014;
  const rimCenterOffset = (BOARD_SPAN * CELL_SIZE) / 2 + RIM_WIDTH * 0.52;

  for (let col = 0; col < BOARD_SPAN; col++) {
    const tex = createEngravedLabelTexture(FILES[col], 128);
    textures.push(tex);
    const mat = new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    materials.push(mat);

    const mesh = new THREE.Mesh(labelGeom, mat);
    mesh.position.set((col - 3.5) * CELL_SIZE, labelY, rimCenterOffset);
    mesh.raycast = noopRaycast;
    mesh.name = `label-file-${FILES[col]}`;
    group.add(mesh);
  }

  for (let row = 0; row < BOARD_SPAN; row++) {
    const tex = createEngravedLabelTexture(RANKS[row], 128);
    textures.push(tex);
    const mat = new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    materials.push(mat);

    const mesh = new THREE.Mesh(labelGeom, mat);
    mesh.position.set(-rimCenterOffset, labelY, (3.5 - row) * CELL_SIZE);
    mesh.raycast = noopRaycast;
    mesh.name = `label-rank-${RANKS[row]}`;
    group.add(mesh);
  }

  // 4. Per-cell raycastable hitMeshes and inlaid luminous grooveRings
  const hitGeom = new THREE.PlaneGeometry(CELL_SIZE * 0.96, CELL_SIZE * 0.96);
  hitGeom.rotateX(-Math.PI / 2);
  geometries.push(hitGeom);

  const hitMat = new THREE.MeshBasicMaterial({
    transparent: true,
    opacity: 0,
    depthWrite: false,
    colorWrite: false,
  });
  materials.push(hitMat);

  const grooveGeom = createGrooveRingGeometry();
  geometries.push(grooveGeom);

  const cells: CellSlot[][] = [];
  const hitMeshes: THREE.Mesh[] = [];

  for (let row = 0; row < BOARD_SPAN; row++) {
    const rowSlots: CellSlot[] = [];
    for (let col = 0; col < BOARD_SPAN; col++) {
      const coord: Coord = { row, col };
      const pos = coordToWorld(coord);

      const hitMesh = new THREE.Mesh(hitGeom, hitMat);
      hitMesh.position.set(pos.x, CELL_FLOOR_Y + 0.002, pos.z);
      hitMesh.userData.coord = coord;
      hitMesh.name = `cell-hit-${row}-${col}`;
      group.add(hitMesh);
      hitMeshes.push(hitMesh);

      const grooveMat = new THREE.MeshBasicMaterial({
        color: 0xd9a85b,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        toneMapped: false,
      });
      materials.push(grooveMat);

      const grooveRing = new THREE.Mesh(grooveGeom, grooveMat);
      grooveRing.position.set(pos.x, CELL_FLOOR_Y + 0.003, pos.z);
      grooveRing.renderOrder = 2;
      grooveRing.raycast = noopRaycast;
      grooveRing.name = `cell-groove-${row}-${col}`;
      group.add(grooveRing);

      rowSlots.push({
        coord,
        hitMesh,
        grooveRing,
        grooveMat,
      });
    }
    cells.push(rowSlots);
  }

  const dispose = (): void => {
    for (const g of geometries) g.dispose();
    for (const m of materials) m.dispose();
    for (const t of textures) t.dispose();
    marbleTextures.dispose();
  };

  return {
    group,
    cells,
    hitMeshes,
    dispose,
  };
}
