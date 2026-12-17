/* Tileable procedural coat maps: a hair-flow normal map and a matching
   roughness map.  They break up the smooth implicit surface so skin reads
   as short horse hair under moving studio light instead of moulded clay. */

import * as THREE from 'three';

const N = 512;

function hash2(x, y, seed) {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(seed | 0, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967295;
}

const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);

/* Value noise on a lattice that wraps at (fx, fy) cells — tileable. */
function tileNoise(u, v, fx, fy, seed) {
  const x = u * fx, y = v * fy;
  const ix = Math.floor(x), iy = Math.floor(y);
  const tx = fade(x - ix), ty = fade(y - iy);
  const x0 = ((ix % fx) + fx) % fx, x1 = (x0 + 1) % fx;
  const y0 = ((iy % fy) + fy) % fy, y1 = (y0 + 1) % fy;
  const a = hash2(x0, y0, seed), b = hash2(x1, y0, seed);
  const c = hash2(x0, y1, seed), d = hash2(x1, y1, seed);
  const top = a + (b - a) * tx, bot = c + (d - c) * tx;
  return top + (bot - top) * ty;
}

export function makeCoatMaps(maxAnisotropy = 4) {
  const height = new Float32Array(N * N);
  const rough = new Float32Array(N * N);
  // [cellsX, cellsY, amplitude, seed]
  const octaves = [
    [9, 9, 0.10, 11],
    [22, 4, 0.30, 23],
    [46, 7, 0.25, 37],
    [86, 13, 0.19, 51],
    [14, 14, 0.16, 67],
  ];
  const roughOct = [
    [7, 5, 0.55, 81],
    [18, 12, 0.30, 93],
    [40, 9, 0.15, 107],
  ];
  for (let y = 0; y < N; y++) {
    const v = y / N;
    for (let x = 0; x < N; x++) {
      const u = x / N;
      let h = 0, r = 0;
      for (const [fx, fy, a, sd] of octaves) h += tileNoise(u, v, fx, fy, sd) * a;
      for (const [fx, fy, a, sd] of roughOct) r += tileNoise(u, v, fx, fy, sd) * a;
      height[y * N + x] = h;
      rough[y * N + x] = r;
    }
  }

  // ---- normal map from height gradient ----
  const nc = document.createElement('canvas');
  nc.width = nc.height = N;
  const ng = nc.getContext('2d');
  const nImg = ng.createImageData(N, N);
  const nData = nImg.data;
  const strength = 4.6;
  for (let y = 0; y < N; y++) {
    const ym = (y + N - 1) % N, yp = (y + 1) % N;
    for (let x = 0; x < N; x++) {
      const xm = (x + N - 1) % N, xp = (x + 1) % N;
      const dx = (height[y * N + xp] - height[y * N + xm]) * strength;
      const dy = (height[yp * N + x] - height[ym * N + x]) * strength;
      const nx = -dx, ny = -dy, nz = 1;
      const l = Math.hypot(nx, ny, nz) || 1;
      const i = (y * N + x) * 4;
      nData[i] = Math.round((nx / l * 0.5 + 0.5) * 255);
      nData[i + 1] = Math.round((ny / l * 0.5 + 0.5) * 255);
      nData[i + 2] = Math.round((nz / l * 0.5 + 0.5) * 255);
      nData[i + 3] = 255;
    }
  }
  ng.putImageData(nImg, 0, 0);
  const normalMap = new THREE.CanvasTexture(nc);
  normalMap.wrapS = normalMap.wrapT = THREE.RepeatWrapping;
  normalMap.anisotropy = maxAnisotropy;
  normalMap.generateMipmaps = true;
  normalMap.minFilter = THREE.LinearMipmapLinearFilter;
  normalMap.magFilter = THREE.LinearFilter;

  // ---- roughness map (grey) ----
  const rc = document.createElement('canvas');
  rc.width = rc.height = 256;
  const rg = rc.getContext('2d');
  const rImg = rg.createImageData(256, 256);
  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 256; x++) {
      const r = clamp01(0.70 + (rough[(y * 2) * N + x * 2] - 0.5) * 1.15);
      const v = Math.round(r * 255);
      const i = (y * 256 + x) * 4;
      rImg.data[i] = rImg.data[i + 1] = rImg.data[i + 2] = v;
      rImg.data[i + 3] = 255;
    }
  }
  rg.putImageData(rImg, 0, 0);
  const roughnessMap = new THREE.CanvasTexture(rc);
  roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.anisotropy = maxAnisotropy;
  roughnessMap.generateMipmaps = true;
  roughnessMap.minFilter = THREE.LinearMipmapLinearFilter;
  roughnessMap.magFilter = THREE.LinearFilter;

  return { normalMap, roughnessMap, uvScale: 2.35 };
}

function clamp01(x) { return x < 0 ? 0 : x > 1 ? 1 : x; }

/* Triplanar-style UVs: each vertex projects along its dominant normal
   axis, so the hair-streak grain wraps limbs and barrel without stretching.
   `mask` marks how far a vertex sits from the 45-degree chart contour; the
   body material fades its normal map out there (see horse.js) so the chart
   switch never draws a visible seam.  Returns { uv, mask }. */
export function projectCoatUVs(positions, normals, scale = 2.35) {
  const n = positions.length / 3;
  const uv = new Float32Array(n * 2);
  const mask = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = positions[i * 3], y = positions[i * 3 + 1], z = positions[i * 3 + 2];
    const ax = Math.abs(normals[i * 3]), ay = Math.abs(normals[i * 3 + 1]), az = Math.abs(normals[i * 3 + 2]);
    let u, v;
    if (ax >= ay && ax >= az) { u = z; v = y; }
    else if (ay >= az) { u = x; v = z; }
    else { u = x; v = y; }
    uv[i * 2] = u * scale;
    uv[i * 2 + 1] = v * scale;
    const hi = Math.max(ax, ay, az);
    const mid = ax + ay + az - hi - Math.min(ax, ay, az);
    const t = Math.min(1, Math.max(0, (hi - mid - 0.015) / 0.105));
    mask[i] = t * t * (3 - 2 * t);
  }
  return { uv, mask };
}
