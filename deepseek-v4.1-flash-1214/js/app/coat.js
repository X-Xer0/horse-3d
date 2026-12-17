/* Coat palettes and procedural vertex painting for the horse body.
   Every colour is authored in sRGB hex and converted to linear working
   space through THREE.Color, matching the renderer's colour management. */

import * as THREE from 'three';
import { HORSE } from '../horse/anatomy.js';
import { axesForDirection } from '../horse/sdf.js';

const lin = (hex) => {
  const c = new THREE.Color(hex);
  return [c.r, c.g, c.b];
};
export const srgbHexToLinear = lin;

export const COATS = [
  {
    id: 'bay',
    name: 'Bay',
    tagline: 'Mahogany coat, black points',
    blurb: 'A classic warmblood bay — deep mahogany body, jet-black lower legs and a dark, glossy mane.',
    swatch: '#6b3a1f',
    swatch2: '#140f0c',
    body: '#522c18',
    light: '#754423',
    dark: '#2e160c',
    belly: '#66371d',
    points: '#110c0a',
    muzzle: '#1d1410',
    hair: '#18120f',
    hairAlt: '#2f2118',
    hairHigh: '#483326',
    sheen: '#e09a68',
    eyeRim: '#241610',
    hoof: '#251d17',
    hoofLight: '#493a2e',
    innerEar: '#5c4538',
    pointsStrength: 1,
    dapple: 0,
    star: 2,
    blaze: 0,
    socks: { hl: 0.48 },
    ribbon: ['#150f0c', '#2c1e16', '#493424'],
  },
  {
    id: 'chestnut',
    name: 'Chestnut',
    tagline: 'Burnished copper, flaxen highlights',
    blurb: 'A glowing liver chestnut with a broad blaze, white socks and a rich auburn mane.',
    swatch: '#8a431e',
    swatch2: '#3e190b',
    body: '#7e3c19',
    light: '#a75628',
    dark: '#59260f',
    belly: '#8e4620',
    points: '#3d1b0d',
    muzzle: '#2a1a12',
    hair: '#34140a',
    hairAlt: '#642b12',
    hairHigh: '#8f451d',
    sheen: '#f0a26c',
    eyeRim: '#241410',
    hoof: '#251c17',
    hoofLight: '#48392e',
    innerEar: '#6b473c',
    pointsStrength: 0.22,
    dapple: 0,
    star: 0,
    blaze: 1,
    socks: { fl: 0.46, fr: 0.50, hr: 0.58 },
    ribbon: ['#341309', '#6b2d12', '#99481f'],
  },
  {
    id: 'black',
    name: 'Midnight',
    tagline: 'Blue-black, liquid sheen',
    blurb: 'A raven-black coat with cool blue undertones, a small star and an obsidian mane.',
    swatch: '#1c1b21',
    swatch2: '#08080a',
    body: '#0e0d12',
    light: '#1b1a23',
    dark: '#060609',
    belly: '#121017',
    points: '#040406',
    muzzle: '#0b0a0e',
    hair: '#070609',
    hairAlt: '#100f16',
    hairHigh: '#201e2c',
    sheen: '#5d6b96',
    eyeRim: '#0a0910',
    hoof: '#191512',
    hoofLight: '#362d27',
    innerEar: '#3f3845',
    pointsStrength: 0.4,
    dapple: 0,
    star: 3,
    blaze: 0,
    socks: {},
    ribbon: ['#050507', '#0c0b12', '#191824'],
  },
  {
    id: 'grey',
    name: 'Dapple Grey',
    tagline: 'Silver dapples, charcoal points',
    blurb: 'A steel-grey coat scattered with silver dapples, fading to charcoal on the face and legs.',
    swatch: '#8b8883',
    swatch2: '#4e4b48',
    body: '#63615d',
    light: '#817e79',
    dark: '#454340',
    belly: '#77746f',
    points: '#2c2a28',
    muzzle: '#211f1d',
    hair: '#4c4945',
    hairAlt: '#85827c',
    hairHigh: '#bab6ae',
    sheen: '#d6dcef',
    eyeRim: '#211d1a',
    hoof: '#241e19',
    hoofLight: '#463a2f',
    innerEar: '#574a45',
    pointsStrength: 0.85,
    dapple: 1,
    dappleLight: '#c9c6bf',
    dappleDark: '#3f3d3a',
    star: 0,
    blaze: 0,
    socks: {},
    ribbon: ['#474440', '#8a8781', '#c7c3ba'],
  },
  {
    id: 'palomino',
    name: 'Palomino',
    tagline: 'Golden coat, ivory mane',
    blurb: 'A luminous gold-dun coat paired with a flowing ivory mane, white stockings and a wide blaze.',
    swatch: '#cf9c57',
    swatch2: '#f1e4c8',
    body: '#b27e38',
    light: '#d4a254',
    dark: '#885c27',
    belly: '#ba8643',
    points: '#a0713c',
    muzzle: '#3a2c22',
    hair: '#d8c5a2',
    hairAlt: '#ebdcbe',
    hairHigh: '#f8eedb',
    sheen: '#ffefd3',
    eyeRim: '#32221a',
    hoof: '#2c2219',
    hoofLight: '#584433',
    innerEar: '#7b5a4a',
    pointsStrength: 0.08,
    dapple: 0,
    star: 0,
    blaze: 1,
    socks: { fl: 0.68, fr: 0.66, hl: 0.70, hr: 0.68 },
    ribbon: ['#b59c75', '#dcc8a4', '#f1e4cc'],
  },
];

export const COAT_BY_ID = Object.fromEntries(COATS.map((c) => [c.id, c]));

/* ----------------------------- noise ---------------------------------- */

function hash3(x, y, z) {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967295;
}
const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);

export function noise3(x, y, z) {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  const fx = fade(x - ix), fy = fade(y - iy), fz = fade(z - iz);
  const c000 = hash3(ix, iy, iz), c100 = hash3(ix + 1, iy, iz);
  const c010 = hash3(ix, iy + 1, iz), c110 = hash3(ix + 1, iy + 1, iz);
  const c001 = hash3(ix, iy, iz + 1), c101 = hash3(ix + 1, iy, iz + 1);
  const c011 = hash3(ix, iy + 1, iz + 1), c111 = hash3(ix + 1, iy + 1, iz + 1);
  const x00 = c000 + (c100 - c000) * fx, x10 = c010 + (c110 - c010) * fx;
  const x01 = c001 + (c101 - c001) * fx, x11 = c011 + (c111 - c011) * fx;
  const y0 = x00 + (x10 - x00) * fy, y1 = x01 + (x11 - x01) * fy;
  return y0 + (y1 - y0) * fz;
}

/* Nearest / second-nearest feature distance in a 3D jittered grid. */
function worley3(x, y, z) {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  let f1 = 9, f2 = 9;
  for (let dz = -1; dz <= 1; dz++) {
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const cx = ix + dx, cy = iy + dy, cz = iz + dz;
        const px = cx + 0.15 + 0.7 * hash3(cx, cy, cz);
        const py = cy + 0.15 + 0.7 * hash3(cx + 101, cy + 37, cz + 11);
        const pz = cz + 0.15 + 0.7 * hash3(cx + 53, cy + 191, cz + 73);
        const d = (px - x) ** 2 + (py - y) ** 2 + (pz - z) ** 2;
        if (d < f1) { f2 = f1; f1 = d; } else if (d < f2) f2 = d;
      }
    }
  }
  return [Math.sqrt(f1), Math.sqrt(f2)];
}

const sstep = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const mix3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/* Prepared palette (linear colours + derived parameters). */
export function prepareCoat(id) {
  const src = COAT_BY_ID[id] || COATS[0];
  const c = {
    ...src,
    C: {
      body: lin(src.body), light: lin(src.light), dark: lin(src.dark), belly: lin(src.belly),
      points: lin(src.points), muzzle: lin(src.muzzle), hair: lin(src.hair), hairAlt: lin(src.hairAlt),
      hairHigh: lin(src.hairHigh), sheen: lin(src.sheen), eyeRim: lin(src.eyeRim),
      hoof: lin(src.hoof), hoofLight: lin(src.hoofLight), innerEar: lin(src.innerEar),
      white: lin(src.id === 'grey' ? '#d8d4cc' : '#ece5d7'),
      dappleLight: lin(src.dappleLight || '#d3d0c9'), dappleDark: lin(src.dappleDark || '#54514d'),
    },
  };
  return c;
}

/* Head frame helpers, identical to the SDF head frame in anatomy.js:
   local X lateral, local Y up/forward, local Z from poll toward nose. */
export function makeHeadFrame() {
  const poll = HORSE.poll, nose = HORSE.nose;
  const dx = nose[0] - poll[0], dy = nose[1] - poll[1], dz = nose[2] - poll[2];
  const len = Math.hypot(dx, dy, dz) || 1;
  const dir = [dx / len, dy / len, dz / len];
  const hm = axesForDirection(dir);
  const local = (lx, ly, lz) => [
    poll[0] + hm[0] * lx + hm[3] * ly + hm[6] * lz,
    poll[1] + hm[1] * lx + hm[4] * ly + hm[7] * lz,
    poll[2] + hm[2] * lx + hm[5] * ly + hm[8] * lz,
  ];
  const toLocal = (x, y, z) => {
    const rx = x - poll[0], ry = y - poll[1], rz = z - poll[2];
    return [
      hm[0] * rx + hm[1] * ry + hm[2] * rz,
      hm[3] * rx + hm[4] * ry + hm[5] * rz,
      hm[6] * rx + hm[7] * ry + hm[8] * rz,
    ];
  };
  return { poll, nose, dir, matrix: hm, len, local, toLocal };
}

/* Paint vertex colours for the body.  Returns Float32Array (linear RGB). */
export function paintCoat(positions, normals, ao, palette, head = makeHeadFrame()) {
  const n = positions.length / 3;
  const colors = new Float32Array(n * 3);
  const C = palette.C;
  const socks = palette.socks || {};
  const hasBlaze = palette.blaze > 0;
  const dappleAmt = palette.dapple;
  const pointAmt = palette.pointsStrength;

  // precompute slope of white marking width along the face
  const blazeWidth = (lz) => {
    if (hasBlaze) {
      const star = (1 - sstep(0.265, 0.30, lz)) * 0.040;
      const stem = 0.013;
      const body = 0.030 + 0.012 * Math.exp(-(((lz - 0.49) / 0.085) ** 2)) - 0.006 * sstep(0.56, 0.665, lz);
      const w = Math.max(star, Math.max(stem, body));
      return w * sstep(0.175, 0.225, lz) * (1 - sstep(0.632, 0.668, lz));
    }
    if (palette.star) {
      const small = palette.star === 3;
      const r = small ? 0.012 : 0.016;
      const halfLen = small ? 0.016 : 0.024;
      return r * Math.pow(Math.max(0, 1 - ((lz - 0.206) / halfLen) ** 2), 0.8);
    }
    return 0;
  };

  for (let v = 0; v < n; v++) {
    const x = positions[v * 3], y = positions[v * 3 + 1], z = positions[v * 3 + 2];
    const ny = normals[v * 3 + 1];
    const [lx, ly, lz] = head.toLocal(x, y, z);

    // broad tonal variation
    const nLow = noise3(x * 2.6 + 5.1, y * 2.6 + 1.3, z * 2.6 + 8.7);
    const nMid = noise3(x * 9.0 + 2.2, y * 6.5, z * 9.0 + 4.4);
    let col = mix3(C.body, C.light, sstep(0.35, 0.95, nLow * 0.65 + nMid * 0.35));
    col = mix3(col, C.dark, (1 - sstep(0.0, 0.55, nLow)) * 0.35);
    // dorsal shading / belly warmth
    const topSide = sstep(0.15, 0.9, ny) * sstep(1.0, 1.45, y) * 0.22;
    col = mix3(col, C.light, topSide);
    const under = sstep(-0.15, -0.8, ny) * sstep(1.08, 0.9, y) * 0.5;
    col = mix3(col, C.belly, under * 0.55);

    // head exclusion from body-only effects
    const inHead = sstep(0.08, -0.02, lz) * sstep(0.20, 0.10, Math.abs(lx)) * sstep(0.25, 0.12, Math.abs(ly + 0.01));
    const headMask = 1 - inHead;

    // dapples (grey): rings of light hair over a darker body
    if (dappleAmt > 0) {
      const sc = 13.5;
      const wx = x * sc + noise3(x * 1.8, y * 1.8, z * 1.8) * 1.1;
      const wy = y * sc * 0.88 + 3.1;
      const wz = z * sc + 7.3;
      const [f1, f2] = worley3(wx, wy, wz);
      const cellEdge = f2 - f1;
      const gate = sstep(0.70, 0.92, y) * headMask * (1 - sstep(1.58, 1.72, Math.abs(x) + y * 0.2)) * sstep(0.22, 0.42, Math.abs(x) + 0.3);
      // main coin-shaped spots plus faint inner ring; a slow patch mask lets
      // some areas of the coat stay plain so the dapples never look printed
      const spot = (1 - sstep(0.26, 0.40, f1)) * sstep(0.07, 0.22, cellEdge);
      const halo = (1 - sstep(0.40, 0.56, f1)) * (1 - spot) * 0.30;
      const mott = 0.72 + 0.28 * noise3(x * 3.3 + 9, y * 3.3, z * 3.3 + 2);
      const patch = sstep(0.30, 0.72, noise3(x * 2.2 + 11.3, y * 2.2 + 4.7, z * 2.2 + 7.9));
      const d = Math.min(1, (spot * 0.80 + halo) * mott) * dappleAmt * gate * (0.30 + 0.70 * patch);
      const baseGrey = mix3(C.dappleDark, C.body, sstep(0.25, 0.85, nLow));
      col = mix3(col, baseGrey, gate * 0.50);
      col = mix3(col, C.dappleLight, d * 0.68);
      // faint dark rim between dapples
      const rim = (1 - sstep(0.0, 0.14, cellEdge)) * gate * 0.22;
      col = mix3(col, C.dappleDark, rim);
    }

    // soft facial shading: darker cheeks, lighter forehead
    const faceTone = sstep(0.06, 0.2, lz) * sstep(-0.02, -0.10, ly) * sstep(0.2, 0.05, Math.abs(lx));
    col = mix3(col, C.dark, faceTone * 0.25);

    // black points on lower legs
    if (pointAmt > 0) {
      const py = y + (nMid - 0.5) * 0.09 + (nLow - 0.5) * 0.03;
      const gate = 1 - sstep(0.50, 0.73, py);
      // pale palettes keep a slightly darker knee/hock band
      col = mix3(col, C.points, gate * pointAmt);
    }

    // white socks / stockings
    const legId = z > 0 ? (x >= 0 ? 'fl' : 'fr') : (x >= 0 ? 'hl' : 'hr');
    const sockH = socks[legId];
    if (sockH) {
      const sockMask = 1 - sstep(sockH - 0.022, sockH + 0.022, y + (nMid - 0.5) * 0.055 + (nLow - 0.5) * 0.03);
      // a touch of darker skin showing through near the coronet
      const white = mix3(C.white, [0.52, 0.44, 0.38], sstep(0.25, 0.08, y) * 0.28);
      col = mix3(col, white, sockMask * 0.96);
    }

    // white face markings
    if (lz > 0.16 && lz < 0.69) {
      const w = blazeWidth(lz);
      if (w > 0.001) {
        const rough = Math.abs(lx) + (noise3(x * 28, y * 28, z * 28) - 0.5) * 0.014 + (nMid - 0.5) * 0.010;
        const dorsal = Math.max(sstep(-0.02, 0.02, ly), sstep(0.60, 0.64, lz));
        // softer edge on a small forehead star so it reads as hair, not paint
        const edge = hasBlaze ? 0.007 : 0.011;
        const mask = (1 - sstep(w - edge, w + edge, rough)) * dorsal;
        col = mix3(col, C.white, mask * 0.93);
      }
    }

    // dark muzzle, lips and nostrils
    if (lz > 0.40) {
      let mz = sstep(0.485, 0.60, lz + (nMid - 0.5) * 0.03) * (1 - sstep(0.045, 0.095, ly));
      const lip = sstep(0.54, 0.61, lz) * (1 - sstep(-0.045, -0.085, ly)) * 0.35;
      mz = Math.min(1, mz + lip);
      col = mix3(col, C.muzzle, mz * 0.94);
      // nostril wells
      for (const sx of [-1, 1]) {
        const [nxw, nyw, nzw] = head.local(sx * 0.064, 0.012, 0.602);
        const nd = (x - nxw) ** 2 + (y - nyw) ** 2 + (z - nzw) ** 2;
        const nm = 1 - sstep(0.00035, 0.0011, nd);
        col = mix3(col, [0.008, 0.006, 0.006], nm * 0.9);
      }
    }

    // dark eye sockets
    for (const sx of [-1, 1]) {
      const d2 = (lx - sx * 0.090) ** 2 + (ly - 0.037) ** 2 + (lz - 0.197) ** 2;
      const m = 1 - sstep(0.020, 0.054, Math.sqrt(d2));
      col = mix3(col, C.eyeRim, m * 0.80);
    }

    // baked ambient occlusion
    const aoN = ao ? ao[v] / 255 : 1;
    const occ = 0.44 + 0.56 * Math.pow(aoN, 1.45);
    const speckle = 0.96 + 0.08 * noise3(x * 46 + 3, y * 46 + 7, z * 46 + 1);
    const k = occ * speckle;
    colors[v * 3] = Math.min(1, col[0] * k);
    colors[v * 3 + 1] = Math.min(1, col[1] * k);
    colors[v * 3 + 2] = Math.min(1, col[2] * k);
  }
  return colors;
}
