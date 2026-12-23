import * as THREE from 'three';
import type { Player } from '../types';
import {
  createRingContactShadowTexture,
  createTitaniumTextures,
  type TitaniumTextureSet,
} from './textures';

interface PieceAssetCache {
  xGeometry: THREE.BufferGeometry;
  oGeometry: THREE.BufferGeometry;
  shadowPlaneGeometry: THREE.PlaneGeometry;
  xMaterial: THREE.MeshStandardMaterial;
  oMaterial: THREE.MeshPhysicalMaterial;
  xGhostMaterial: THREE.MeshStandardMaterial;
  oGhostMaterial: THREE.MeshPhysicalMaterial;
  shadowMaterial: THREE.MeshBasicMaterial;
  titaniumTextures: TitaniumTextureSet;
  shadowTexture: THREE.CanvasTexture;
}

let cache: PieceAssetCache | null = null;

const noopRaycast = (): void => {
  // Intentionally non-raycasted
};

/**
 * Builds the sculpted dark matte titanium X geometry:
 * symmetric rounded cross with concave inner fillets and smooth bevels,
 * resting precisely on y = 0 (~0.64 wide, ~0.18 tall).
 */
function buildXGeometry(): THREE.BufferGeometry {
  const L = 0.34; // arm reach from center
  const w = 0.08; // arm half-width
  const f = 0.042; // concave inner fillet radius

  const shape = new THREE.Shape();
  shape.moveTo(w, w + f);

  // +Y arm
  shape.lineTo(w, L - w);
  shape.absarc(0, L - w, w, 0, Math.PI, false);
  shape.lineTo(-w, w + f);

  // Top-left concave fillet
  shape.absarc(-w - f, w + f, f, 0, -Math.PI / 2, true);

  // -X arm
  shape.lineTo(-L + w, w);
  shape.absarc(-L + w, 0, w, Math.PI / 2, (3 * Math.PI) / 2, false);
  shape.lineTo(-w - f, -w);

  // Bottom-left concave fillet
  shape.absarc(-w - f, -w - f, f, Math.PI / 2, 0, true);

  // -Y arm
  shape.lineTo(-w, -L + w);
  shape.absarc(0, -L + w, w, Math.PI, Math.PI * 2, false);
  shape.lineTo(w, -w - f);

  // Bottom-right concave fillet
  shape.absarc(w + f, -w - f, f, Math.PI, Math.PI / 2, true);

  // +X arm
  shape.lineTo(L - w, -w);
  shape.absarc(L - w, 0, w, -Math.PI / 2, Math.PI / 2, false);
  shape.lineTo(w + f, w);

  // Top-right concave fillet
  shape.absarc(w + f, w + f, f, -Math.PI / 2, -Math.PI, true);
  shape.closePath();

  const geom = new THREE.ExtrudeGeometry(shape, {
    depth: 0.128,
    bevelEnabled: true,
    bevelThickness: 0.026,
    bevelSize: 0.022,
    bevelSegments: 5,
    curveSegments: 16,
  });

  // Lay flat with extrusion along +Y, rotated 45° into an X
  geom.rotateX(-Math.PI / 2);
  geom.rotateY(Math.PI / 4);
  geom.computeBoundingBox();

  if (geom.boundingBox) {
    geom.translate(0, -geom.boundingBox.min.y, 0);
  }
  geom.computeVertexNormals();
  return geom;
}

/**
 * Builds the warm glazed porcelain O ring using LatheGeometry:
 * outer radius ~0.33, inner radius ~0.165, height ~0.17, resting on y = 0,
 * with a softly crowned beveled profile that catches studio clearcoat highlights.
 */
function buildOGeometry(): THREE.BufferGeometry {
  const profile: THREE.Vector2[] = [
    new THREE.Vector2(0.18, 0.0),
    new THREE.Vector2(0.312, 0.0),
    new THREE.Vector2(0.324, 0.008),
    new THREE.Vector2(0.33, 0.028),
    new THREE.Vector2(0.331, 0.072),
    new THREE.Vector2(0.324, 0.118),
    new THREE.Vector2(0.308, 0.148),
    new THREE.Vector2(0.282, 0.165),
    new THREE.Vector2(0.248, 0.171),
    new THREE.Vector2(0.214, 0.165),
    new THREE.Vector2(0.188, 0.148),
    new THREE.Vector2(0.172, 0.118),
    new THREE.Vector2(0.165, 0.072),
    new THREE.Vector2(0.166, 0.028),
    new THREE.Vector2(0.172, 0.008),
    new THREE.Vector2(0.18, 0.0),
  ];

  const geom = new THREE.LatheGeometry(profile, 64);
  geom.computeVertexNormals();
  return geom;
}

function getAssets(): PieceAssetCache {
  if (cache) return cache;

  const titaniumTextures = createTitaniumTextures(256);
  const shadowTexture = createRingContactShadowTexture(128);

  const xGeometry = buildXGeometry();
  const oGeometry = buildOGeometry();

  const shadowPlaneGeometry = new THREE.PlaneGeometry(0.76, 0.76);
  shadowPlaneGeometry.rotateX(-Math.PI / 2);

  // Dark matte titanium (#22252a) with micro-brushed roughness & subtle specular edge sheen
  const xMaterial = new THREE.MeshStandardMaterial({
    color: 0x22252a,
    metalness: 0.84,
    roughness: 0.34,
    roughnessMap: titaniumTextures.roughnessMap,
    bumpMap: titaniumTextures.bumpMap,
    bumpScale: 0.0022,
    envMapIntensity: 1.32,
  });

  // Crisp warm ivory-white glazed porcelain (#faf7f0) with luminous studio clearcoat
  const oMaterial = new THREE.MeshPhysicalMaterial({
    color: 0xfaf7f0,
    roughness: 0.13,
    metalness: 0.01,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
    reflectivity: 0.72,
    envMapIntensity: 1.22,
  });

  const xGhostMaterial = new THREE.MeshStandardMaterial({
    color: 0x2e343d,
    metalness: 0.48,
    roughness: 0.36,
    transparent: true,
    opacity: 0.38,
    depthWrite: false,
  });

  const oGhostMaterial = new THREE.MeshPhysicalMaterial({
    color: 0xf4efe4,
    roughness: 0.18,
    metalness: 0.0,
    clearcoat: 0.6,
    transparent: true,
    opacity: 0.48,
    depthWrite: false,
  });

  const shadowMaterial = new THREE.MeshBasicMaterial({
    map: shadowTexture,
    transparent: true,
    opacity: 0.56,
    depthWrite: false,
  });

  cache = {
    xGeometry,
    oGeometry,
    shadowPlaneGeometry,
    xMaterial,
    oMaterial,
    xGhostMaterial,
    oGhostMaterial,
    shadowMaterial,
    titaniumTextures,
    shadowTexture,
  };

  return cache;
}

/**
 * Creates a full-detail 3D piece mesh for the given player, resting on y = 0.
 * - X: dark matte titanium sculpted cross with bevels
 * - O: warm glazed porcelain ring with clearcoat + subtle contact shadow disc at y = 0.004
 */
export function createPieceMesh(player: Player): THREE.Group {
  const assets = getAssets();
  const group = new THREE.Group();
  group.name = `piece-${player}`;

  if (player === 'X') {
    const mesh = new THREE.Mesh(assets.xGeometry, assets.xMaterial);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.name = 'piece-X-body';
    group.add(mesh);
  } else {
    const mesh = new THREE.Mesh(assets.oGeometry, assets.oMaterial);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.name = 'piece-O-body';
    group.add(mesh);

    // Subtle contact shadow disc so warm porcelain separates cleanly from bright Carrara marble
    const shadowDisc = new THREE.Mesh(assets.shadowPlaneGeometry, assets.shadowMaterial);
    shadowDisc.position.y = 0.004;
    shadowDisc.renderOrder = 1;
    shadowDisc.castShadow = false;
    shadowDisc.receiveShadow = false;
    shadowDisc.raycast = noopRaycast;
    shadowDisc.name = 'piece-O-contact-shadow';
    group.add(shadowDisc);
  }

  return group;
}

/**
 * Creates a semi-transparent, non-raycasted hover silhouette for the given player.
 */
export function createGhostMesh(player: Player): THREE.Group {
  const assets = getAssets();
  const group = new THREE.Group();
  group.name = `ghost-${player}`;
  group.raycast = noopRaycast;

  const mesh = new THREE.Mesh(
    player === 'X' ? assets.xGeometry : assets.oGeometry,
    player === 'X' ? assets.xGhostMaterial : assets.oGhostMaterial
  );
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.raycast = noopRaycast;
  mesh.renderOrder = 3;
  group.add(mesh);

  return group;
}

/**
 * Disposes all shared piece geometries, materials, and procedural textures.
 */
export function disposePieceAssets(): void {
  if (!cache) return;
  cache.xGeometry.dispose();
  cache.oGeometry.dispose();
  cache.shadowPlaneGeometry.dispose();
  cache.xMaterial.dispose();
  cache.oMaterial.dispose();
  cache.xGhostMaterial.dispose();
  cache.oGhostMaterial.dispose();
  cache.shadowMaterial.dispose();
  cache.titaniumTextures.dispose();
  cache.shadowTexture.dispose();
  cache = null;
}
