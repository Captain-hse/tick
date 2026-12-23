import * as THREE from 'three';

export interface MarbleTextureSet {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  dispose: () => void;
}

export interface TitaniumTextureSet {
  roughnessMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  dispose: () => void;
}

/** Deterministic PRNG (Mulberry32) so procedural textures look consistent across runs. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Fast 2D smooth value noise with permutation table. */
function createNoise2D(seed: number): (x: number, y: number) => number {
  const rand = mulberry32(seed);
  const perm = new Uint8Array(512);
  const vals = new Float32Array(256);
  for (let i = 0; i < 256; i++) {
    perm[i] = i;
    vals[i] = rand();
  }
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const tmp = perm[i];
    perm[i] = perm[j];
    perm[j] = tmp;
  }
  for (let i = 0; i < 256; i++) {
    perm[i + 256] = perm[i];
  }

  return (x: number, y: number): number => {
    const xi = Math.floor(x) & 255;
    const yi = Math.floor(y) & 255;
    const xf = x - Math.floor(x);
    const yf = y - Math.floor(y);
    const u = xf * xf * (3 - 2 * xf);
    const v = yf * yf * (3 - 2 * yf);

    const aa = vals[perm[perm[xi] + yi]];
    const ba = vals[perm[perm[xi + 1] + yi]];
    const ab = vals[perm[perm[xi] + yi + 1]];
    const bb = vals[perm[perm[xi + 1] + yi + 1]];

    const x1 = aa + u * (ba - aa);
    const x2 = ab + u * (bb - ab);
    return x1 + v * (x2 - x1);
  };
}

function fbm2D(
  noise: (x: number, y: number) => number,
  x: number,
  y: number,
  octaves: number
): number {
  let value = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    value += amp * noise(x * freq, y * freq);
    norm += amp;
    freq *= 2.03;
    amp *= 0.5;
  }
  return value / norm;
}

/** Fast deterministic 2D integer hash in [0, 1) for crisp mineral flecks. */
function hash2D(x: number, y: number, seed: number): number {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/**
 * Generates procedural PBR textures for tactile medium warm-grey honed architectural stone
 * (limestone-basalt base ~#bdb7ad): soft sedimentary tonal clouds, multi-scale mineral grain,
 * subtle dark/pale stone flecks, higher micro-bump relief, and natural matte roughness (0.72–0.86).
 */
export function createCarraraMarbleTextures(size = 512): MarbleTextureSet {
  const diffuseCanvas = document.createElement('canvas');
  diffuseCanvas.width = size;
  diffuseCanvas.height = size;
  const dCtx = diffuseCanvas.getContext('2d')!;
  const dImg = dCtx.createImageData(size, size);

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d')!;
  const rImg = rCtx.createImageData(size, size);

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext('2d')!;
  const bImg = bCtx.createImageData(size, size);

  const n1 = createNoise2D(104729);
  const n2 = createNoise2D(224737);
  const n3 = createNoise2D(350377);
  const n4 = createNoise2D(499979);

  const dData = dImg.data;
  const rData = rImg.data;
  const bData = bImg.data;

  for (let y = 0; y < size; y++) {
    const ny = y / size;
    for (let x = 0; x < size; x++) {
      const nx = x / size;

      // Gentle low-frequency warp for organic sedimentary bedding
      const warpX = (fbm2D(n1, nx * 2.4, ny * 2.4, 3) - 0.5) * 0.55;
      const warpY = (fbm2D(n2, nx * 2.4 + 5.1, ny * 2.4 + 3.4, 3) - 0.5) * 0.55;

      // Soft sedimentary tonal clouds (calm, no loud veins)
      const cloud = fbm2D(n1, nx * 3.1 + warpX * 0.45, ny * 2.7 + warpY * 0.45, 4);
      const strata = fbm2D(n2, nx * 6.2 + warpX * 0.35, ny * 4.8 + warpY * 0.35, 3);

      // Multi-scale natural mineral grain (medium aggregate + fine grit)
      const medGrain = fbm2D(n3, nx * 22, ny * 22, 3);
      const fineGrain = n4(nx * 88, ny * 88);

      // Subtle mineral pores and speckled stone flecks (dark mica/basalt + pale calcite)
      const fleckH = hash2D(x, y, 17);
      const fleckStrength = hash2D(x, y, 53);
      let fleckTone = 0;
      let fleckRough = 0;
      let fleckBump = 0;
      if (fleckH < 0.048) {
        // Dark mineral fleck
        const s = 0.45 + fleckStrength * 0.55;
        fleckTone = -17 * s;
        fleckRough = 0.04 * s;
        fleckBump = -0.14 * s;
      } else if (fleckH > 0.974) {
        // Pale quartz/calcite micro-speck
        const s = 0.4 + fleckStrength * 0.6;
        fleckTone = 12 * s;
        fleckRough = -0.05 * s;
        fleckBump = 0.09 * s;
      }

      // Micro-pitting in honed limestone
      const poreNoise = n3(nx * 54 + 11.3, ny * 54 + 7.9);
      const microPore = poreNoise < 0.16 ? (0.16 - poreNoise) * 3.2 : 0;

      // Medium warm-grey honed limestone-basalt base (~#bdb7ad = 189, 183, 173)
      const tonalShift =
        (cloud - 0.5) * 18 +
        (strata - 0.5) * 10 +
        (medGrain - 0.5) * 9 +
        (fineGrain - 0.5) * 7 +
        fleckTone -
        microPore * 12;

      const r = Math.min(255, Math.max(0, Math.round(189 + tonalShift)));
      const g = Math.min(255, Math.max(0, Math.round(183 + tonalShift * 0.97)));
      const b = Math.min(255, Math.max(0, Math.round(173 + tonalShift * 0.92)));

      // Natural matte-honed stone roughness strictly within ~0.72..0.86
      const rough = Math.min(
        0.86,
        Math.max(
          0.72,
          0.785 +
            (0.5 - cloud) * 0.045 +
            (medGrain - 0.5) * 0.045 +
            (fineGrain - 0.5) * 0.03 +
            microPore * 0.05 +
            fleckRough
        )
      );
      const roughVal = Math.round(rough * 255);

      // Tactile multi-scale stone relief for higher bumpScale
      const bump = Math.min(
        1,
        Math.max(
          0,
          0.5 +
            (strata - 0.5) * 0.12 +
            (medGrain - 0.5) * 0.24 +
            (fineGrain - 0.5) * 0.22 -
            microPore * 0.32 +
            fleckBump
        )
      );
      const bumpVal = Math.round(bump * 255);

      const idx = (y * size + x) * 4;
      dData[idx] = r;
      dData[idx + 1] = g;
      dData[idx + 2] = b;
      dData[idx + 3] = 255;

      rData[idx] = roughVal;
      rData[idx + 1] = roughVal;
      rData[idx + 2] = roughVal;
      rData[idx + 3] = 255;

      bData[idx] = bumpVal;
      bData[idx + 1] = bumpVal;
      bData[idx + 2] = bumpVal;
      bData[idx + 3] = 255;
    }
  }

  dCtx.putImageData(dImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);

  const map = new THREE.CanvasTexture(diffuseCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.ClampToEdgeWrapping;
  map.wrapT = THREE.ClampToEdgeWrapping;
  map.anisotropy = 8;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.ClampToEdgeWrapping;
  roughnessMap.wrapT = THREE.ClampToEdgeWrapping;
  roughnessMap.anisotropy = 4;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.ClampToEdgeWrapping;
  bumpMap.wrapT = THREE.ClampToEdgeWrapping;
  bumpMap.anisotropy = 4;

  return {
    map,
    roughnessMap,
    bumpMap,
    dispose: () => {
      map.dispose();
      roughnessMap.dispose();
      bumpMap.dispose();
    },
  };
}

/**
 * Generates procedural micro-brushed dark titanium roughness & bump textures.
 */
export function createTitaniumTextures(size = 256): TitaniumTextureSet {
  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d')!;
  const rImg = rCtx.createImageData(size, size);

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext('2d')!;
  const bImg = bCtx.createImageData(size, size);

  const rand = mulberry32(99173);
  const rData = rImg.data;
  const bData = bImg.data;

  // Fine anisotropic horizontal brushed streaks
  for (let y = 0; y < size; y++) {
    const rowStreak = (rand() - 0.5) * 0.1;
    let drift = 0;
    for (let x = 0; x < size; x++) {
      drift = drift * 0.88 + (rand() - 0.5) * 0.08;
      const micro = (rand() - 0.5) * 0.03;

      const rough = Math.min(1, Math.max(0.24, 0.38 + rowStreak + drift + micro));
      const bump = Math.min(1, Math.max(0, 0.5 + rowStreak * 1.8 + drift * 2.2 + micro));

      const rByte = Math.round(rough * 255);
      const bByte = Math.round(bump * 255);
      const idx = (y * size + x) * 4;

      rData[idx] = rByte;
      rData[idx + 1] = rByte;
      rData[idx + 2] = rByte;
      rData[idx + 3] = 255;

      bData[idx] = bByte;
      bData[idx + 1] = bByte;
      bData[idx + 2] = bByte;
      bData[idx + 3] = 255;
    }
  }

  rCtx.putImageData(rImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(2, 2);

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(2, 2);

  return {
    roughnessMap,
    bumpMap,
    dispose: () => {
      roughnessMap.dispose();
      bumpMap.dispose();
    },
  };
}

/**
 * Generates a clean, grounded ring-shaped contact shadow texture for the ivory-porcelain O piece
 * so it separates luminously from the matte warm-grey stone floor.
 */
export function createRingContactShadowTexture(size = 128): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const half = size / 2;

  // Crisp yet soft radial ring shadow concentrated under the porcelain base footprint
  const grad = ctx.createRadialGradient(half, half, size * 0.08, half, half, size * 0.5);
  grad.addColorStop(0.0, 'rgba(26, 24, 22, 0.05)');
  grad.addColorStop(0.28, 'rgba(26, 24, 22, 0.22)');
  grad.addColorStop(0.47, 'rgba(22, 20, 18, 0.58)');
  grad.addColorStop(0.68, 'rgba(22, 20, 18, 0.46)');
  grad.addColorStop(0.84, 'rgba(26, 24, 22, 0.14)');
  grad.addColorStop(1.0, 'rgba(26, 24, 22, 0.0)');

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Generates a subtle baked ambient-occlusion & inner-wall crease texture for each milled cell pocket.
 * Darkens the perimeter where the recessed floor meets the vertical milled marble walls so every
 * square has unmistakable architectural depth from any viewing angle.
 */
export function createCellRecessAoTexture(size = 128): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const data = img.data;

  const half = size / 2;
  const cornerR = size * 0.12;
  const innerHalf = half - cornerR;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // Signed distance from rounded-square boundary (0 at wall, positive inward)
      const px = Math.abs(x + 0.5 - half) - innerHalf;
      const py = Math.abs(y + 0.5 - half) - innerHalf;
      const outsideDist = Math.hypot(Math.max(px, 0), Math.max(py, 0));
      const insideDist = Math.min(Math.max(px, py), 0);
      const distToWall = Math.max(0, cornerR - (outsideDist + insideDist));
      const normDist = distToWall / half;

      // Crisp ambient-occlusion trough near the walls + gentle interior depth tint
      const wallAo = Math.exp(-normDist * 7.8) * 0.34;
      const cornerBoost = Math.exp(-normDist * 18.0) * 0.16;
      const floorTint = 0.05;
      const alpha = Math.min(0.56, wallAo + cornerBoost + floorTint);

      const idx = (y * size + x) * 4;
      // Warm stone shadow tone
      data[idx] = 56;
      data[idx + 1] = 50;
      data[idx + 2] = 43;
      data[idx + 3] = Math.round(alpha * 255);
    }
  }

  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Renders a crisp minimalist recessed coordinate character (a-h or 1-8) in dark charcoal (#48443e)
 * with a subtle pale-etched catch-light so it reads cleanly on medium warm-grey stone.
 */
export function createEngravedLabelTexture(label: string, size = 128): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.clearRect(0, 0, size, size);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `500 ${Math.round(size * 0.46)}px "Inter", "Helvetica Neue", "SF Pro Display", -apple-system, sans-serif`;

  const cx = size / 2;
  const cy = size / 2 + size * 0.015;

  // Subtle pale-etched stone highlight along lower-right engraved bevel edge
  ctx.fillStyle = 'rgba(232, 227, 218, 0.42)';
  ctx.fillText(label, cx + 1.0, cy + 1.0);

  // Clean recessed dark-charcoal (#48443e) engraving
  ctx.fillStyle = 'rgba(72, 68, 62, 0.94)';
  ctx.fillText(label, cx, cy);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}
