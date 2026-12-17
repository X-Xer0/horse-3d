/* Procedural mane, forelock and tail.
   Hair is built as overlapping tapered ribbons (plus a dark solid tail
   core) in world-rest coordinates, then skinned to the rig so every
   strand follows neck / head / tail motion.

   Mane and forelock strands are draped against the actual implicit
   surface: their centrelines climb over the crest, wrap onto the neck
   and hug the side of the neck / forehead using SDF surface queries, so
   no strand can float, stretch to the ground or leave the body.

   Each hair vertex stores four colour parameters [a, b, k, warm] instead
   of a final RGB triple.  The actual colour is derived from the active
   coat's three-stop hair gradient, so switching coats is an instant
   arithmetic pass over the buffers rather than a geometry rebuild. */

import * as THREE from 'three';
import { clamp } from '../horse/sdf.js';

const TAU = Math.PI * 2;
const lerp = (a, b, t) => a + (b - a) * t;
const sstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13; s >>>= 0;
    s ^= s >> 17;
    s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
}

/* ----------------------------- SDF queries --------------------------- */

/* Highest surface point of the SDF at a given (x, z), found by marching
   up from inside or down from above and refining with bisection. */
function topY(sdf, x, z, yStart = 2.04, yMin = 0.0) {
  let y = yStart;
  if (sdf(x, y, z) <= 0) return y;
  while (y > yMin) {
    const yn = Math.max(yMin, y - 0.014);
    if (sdf(x, yn, z) <= 0) {
      let a = y, b = yn; // a outside, b inside
      for (let i = 0; i < 20; i++) {
        const m = 0.5 * (a + b);
        if (sdf(x, m, z) > 0) a = m; else b = m;
      }
      return 0.5 * (a + b);
    }
    y = yn;
  }
  return yMin;
}

/* Outermost lateral surface |x| of the body at height y and depth z.
   Returns null when the centre line (x = 0) is outside the body there. */
function sideSurfaceX(sdf, y, z, side, xMax = 0.5) {
  if (sdf(0, y, z) > 0.0008) return null;
  let lo = 0;
  let hi = -1;
  for (let x = 0.02; x <= xMax; x += 0.016) {
    if (sdf(side * x, y, z) > 0) { hi = x; break; }
    lo = x;
  }
  if (hi < 0) return xMax;
  for (let i = 0; i < 16; i++) {
    const m = 0.5 * (lo + hi);
    if (sdf(side * m, y, z) > 0) hi = m; else lo = m;
  }
  return 0.5 * (lo + hi);
}

/* ------------------------- colour parameters ------------------------- */

function hairRGB(ribbon) {
  return ribbon.map((hex) => {
    const c = new THREE.Color(hex);
    return [c.r, c.g, c.b];
  });
}

/* Recompute the linear-RGB vertex colours from hairParams + palette stops. */
function recolorGeometry(geo, ribbon) {
  const cp = geo.getAttribute('hairParams');
  if (!cp) return;
  const [c0, c1, c2] = hairRGB(ribbon);
  const col = geo.getAttribute('color');
  const n = col.count;
  const out = col.array;
  for (let i = 0; i < n; i++) {
    const a = cp.getX(i), b = cp.getY(i), k = cp.getZ(i), warm = cp.getW(i);
    for (let ch = 0; ch < 3; ch++) {
      const base = c0[ch] + (c1[ch] - c0[ch]) * a;
      let v = (base + (c2[ch] - base) * b) * k;
      if (ch === 0) v *= warm; else if (ch === 2) v /= warm;
      out[i * 3 + ch] = v > 1 ? 1 : v < 0 ? 0 : v;
    }
  }
  col.needsUpdate = true;
}

/* ------------------------- geometry builder -------------------------- */

class RibbonBuilder {
  constructor() {
    this.pos = []; this.params = []; this.idx = [];
    this.si = []; this.sw = [];
    this.count = 0;
  }
  addVert(p, prm, w) {
    this.pos.push(p[0], p[1], p[2]);
    this.params.push(prm[0], prm[1], prm[2], prm[3]);
    for (let i = 0; i < 4; i++) {
      this.si.push(w[i] ? w[i][0] : 0);
      this.sw.push(w[i] ? w[i][1] : 0);
    }
    return this.count++;
  }
  finish() {
    const n = this.count;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(n * 3), 3));
    geo.setAttribute('hairParams', new THREE.Float32BufferAttribute(this.params, 4));
    geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(this.si, 4));
    geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(this.sw, 4));
    geo.setIndex(this.idx);
    geo.computeVertexNormals();
    return geo;
  }
}

function padWeights(w) {
  const out = [];
  for (let i = 0; i < 4; i++) out.push(w[i] ? [w[i][0], w[i][1]] : [0, 0]);
  const s = out.reduce((a, b) => a + b[1], 0) || 1;
  return out.map(([i, ww]) => [i, ww / s]);
}

const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0],
];
const norm3 = (v) => {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};

/* Push a tapered ribbon strip through rows of { p, wv, n }.
   widthProfile(s) -> half width; paramProfile(s, row) -> [a,b,k,warm]. */
function addRibbon(builder, rows, widthProfile, paramProfile, weightFn, bulge = 0.003) {
  const cols = [];
  for (let i = 0; i < rows.length; i++) {
    const s = i / (rows.length - 1);
    const r = rows[i];
    const hw = widthProfile(s);
    const prm = paramProfile(s, r);
    const p = r.p, wv = r.wv, n = r.n;
    const w = padWeights(weightFn(p, s));
    const bl = bulge * (0.3 + 0.7 * Math.sin(Math.PI * s));
    const a = [p[0] - wv[0] * hw, p[1] - wv[1] * hw, p[2] - wv[2] * hw];
    const m = [p[0] + n[0] * bl, p[1] + n[1] * bl, p[2] + n[2] * bl];
    const b = [p[0] + wv[0] * hw, p[1] + wv[1] * hw, p[2] + wv[2] * hw];
    const ia = builder.addVert(a, [prm[0], prm[1], prm[2] * 0.80, prm[3]], w);
    const im = builder.addVert(m, prm, w);
    const ib = builder.addVert(b, [prm[0], prm[1], prm[2] * 0.86, prm[3]], w);
    cols.push([ia, im, ib]);
  }
  for (let i = 0; i < cols.length - 1; i++) {
    const a = cols[i], b = cols[i + 1];
    builder.idx.push(a[0], b[0], b[1], a[0], b[1], a[1]);
    builder.idx.push(a[1], b[1], b[2], a[1], b[2], a[2]);
  }
}

/* Ribbon gradient parameters for a position s along the strand. */
function ribbonParams(s, tone, streak, warm) {
  const a = sstep(0.02, 0.46, s) * 0.80;
  const b = sstep(0.56, 1.0, s) * 0.72;
  const k = tone * (0.80 + 0.26 * streak) * (0.82 + 0.18 * sstep(0, 0.22, s));
  return [a, b, k, warm];
}

/* Build {p, wv, n} rows from a centreline + per-row outward normal. */
function frameFromPath(points, normals, sideFallback = 1) {
  const n = points.length;
  const rows = [];
  for (let i = 0; i < n; i++) {
    const a = points[Math.max(0, i - 1)];
    const b = points[Math.min(n - 1, i + 1)];
    const t = norm3([b[0] - a[0], b[1] - a[1], b[2] - a[2]]);
    const nn = norm3(normals[i]);
    let wv = cross(nn, t);
    const wl = Math.hypot(wv[0], wv[1], wv[2]);
    if (wl < 0.05) wv = [0, 0, sideFallback];
    else wv = [wv[0] / wl, wv[1] / wl, wv[2] / wl];
    if (i > 0) {
      const prev = rows[i - 1].wv;
      if (wv[0] * prev[0] + wv[1] * prev[1] + wv[2] * prev[2] < 0) {
        wv = [-wv[0], -wv[1], -wv[2]];
      }
    }
    rows.push({ p: points[i], wv, n: nn });
  }
  return rows;
}

/* ------------------------------- mane -------------------------------- */

/* Width profile: slim tapered lock, widest in its upper third. */
function lockWidth(w0) {
  return (s) => {
    const base = 0.62 + 0.38 * Math.sin(Math.PI * Math.pow(clamp(s, 0, 1), 0.72));
    const tip = Math.max(0.025, 1 - 0.975 * Math.pow(sstep(0.34, 1.0, s), 1.15));
    return w0 * base * tip;
  };
}

/* One draped strand.  It starts on top of the crest, rolls over to the
   chosen side and falls hugging the lateral neck surface. */
function addManeStrand(builder, rig, sdf, o) {
  const { z0, side, len, xA, drift, waveZ, waveF, phase, off0, off1, curl, lift } = o;
  const rows = 17;
  const jWrap = 4;                     // rows used to roll over the crest
  const points = [];
  const normals = [];
  let yA = 0, zA = z0;
  const crestY = topY(sdf, 0, z0);
  for (let i = 0; i <= rows; i++) {
    let x, y, z;
    if (i <= jWrap) {
      const u = i / jWrap;
      const e = 1 - Math.cos(u * Math.PI / 2);
      x = side * (0.004 + xA * e);
      z = z0 + drift * 0.12 * e;
      y = topY(sdf, Math.abs(x), z) + 0.0035 + 0.002 * e;
      if (crestY < 1.2) y = crestY; // safety, should never trigger
      if (i === jWrap) { yA = y; zA = z; }
      normals.push(norm3([side * 0.55 * e, 1 - 0.25 * e, 0.02]));
    } else {
      const b = (i - jWrap) / (rows - jWrap);
      // descend slowly at first, then accelerate: a lock hanging under gravity
      y = yA - len * (0.34 * b + 0.66 * b * b);
      z = zA + drift * b
        + waveZ * Math.sin(b * Math.PI * waveF + phase) * sstep(0.0, 0.35, b)
        + 0.010 * curl * b * b * Math.cos(phase * 1.3 + b * 3.1);
      const xs = sideSurfaceX(sdf, y, z, side);
      if (xs !== null) {
        const off = off0 + (off1 - off0) * b + lift * (0.4 + 0.6 * b)
          + 0.0035 * Math.sin(b * 5.2 + phase) * b;
        x = side * (xs + off);
      } else {
        const prev = points[i - 1];
        x = prev[0] + side * (0.002 + 0.001 * Math.sin(phase + b * 4));
      }
      normals.push(norm3([
        side * 0.94,
        0.22 * (1 - b) + 0.04 * Math.sin(phase + b * 5),
        0.05 * Math.sin(phase * 0.7 + b * 3.6) + 0.05 * curl * b,
      ]));
    }
    points.push([x, y, z]);
  }
  const fr = frameFromPath(points, normals, side);
  for (const r of fr) {
    r.tone = o.tone; r.streak = o.streak; r.warm = o.warm;
  }
  addRibbon(
    builder, fr, lockWidth(o.w0),
    (s, r) => ribbonParams(s, r.tone, r.streak, r.warm),
    (p) => rig.bodyPointWeights(p[0], p[1], p[2]),
    0.0028,
  );
}

function buildManeLayer(rig, sdf, rnd, count, opts = {}) {
  const builder = new RibbonBuilder();
  const {
    zStart = 0.225, zEnd = 0.9,
    lengthMin = 0.20, lengthMax = 0.38,
    widthMin = 0.0075, widthMax = 0.0125,
    lift = 0.004, sideOnly = 0.86, xAMax = 0.045, k0 = 0,
    off0Min = 0.004, off0Max = 0.009, off1Min = 0.009, off1Max = 0.018,
    driftAmp = 0.13, waveAmp = 0.055, flyaway = 0,
  } = opts;

  let made = 0;
  let guard = 0;
  while (made < count && guard++ < count * 6) {
    const t = (made + rnd() * 0.85) / count;
    const z0 = lerp(zStart, zEnd, t) + (rnd() - 0.5) * 0.016;
    const crest = topY(sdf, 0, z0);
    if (crest < 1.45) continue;
    const side = rnd() < sideOnly ? 1 : -1;
    // long flowing locks mid-neck, tapered toward withers and poll
    const lenShape = 0.58 + 0.42 * Math.sin(Math.PI * Math.pow(clamp(t * 0.94 + 0.03, 0, 1), 0.85));
    const len = clamp(lerp(lengthMin, lengthMax, lenShape) * (0.82 + rnd() * 0.34), 0.05, 0.46);
    const w0 = lerp(widthMin, widthMax, rnd());
    const ox = rnd();
    addManeStrand(builder, rig, sdf, {
      z0, side, len, k: k0 + made,
      xA: 0.026 + rnd() * (xAMax - 0.026),
      drift: (rnd() - 0.45) * driftAmp,
      waveZ: (rnd() - 0.5) * 2 * waveAmp,
      waveF: 0.8 + rnd() * 1.4,
      phase: rnd() * TAU,
      off0: lerp(off0Min, off0Max, rnd()),
      off1: lerp(off1Min, off1Max, rnd()) + flyaway * (0.5 + rnd()),
      curl: 0.35 + rnd() * 1.1,
      lift,
      w0,
      tone: 0.82 + rnd() * 0.26,
      streak: rnd(),
      warm: 0.94 + rnd() * 0.12,
    });
    made++;
  }
  return builder.finish();
}

/* ------------------------------ forelock ----------------------------- */

function buildForelock(rig, sdf, head, rnd, count = 86) {
  const builder = new RibbonBuilder();
  const headIdx = rig.index.head;
  const weightFn = () => [[headIdx, 1]];

  // Top surface of the head in head-local coordinates for a local (lx, lz).
  const headTopLy = (lx, lz) => {
    let lo = 0.0, hi = 0.30;
    if (sdf(...head.local(lx, lo, lz)) > 0) return null;
    for (let i = 0; i < 26; i++) {
      const m = 0.5 * (lo + hi);
      if (sdf(...head.local(lx, m, lz)) <= 0) lo = m; else hi = m;
    }
    return 0.5 * (lo + hi);
  };

  const upLocal = head.local(0, 1, 0);
  const poll = head.poll;
  const upWorld = norm3([upLocal[0] - poll[0], upLocal[1] - poll[1], upLocal[2] - poll[2]]);
  const fwdLocal = head.local(0, 0, 1);
  const fwdWorld = norm3([fwdLocal[0] - poll[0], fwdLocal[1] - poll[1], fwdLocal[2] - poll[2]]);

  let made = 0, guard = 0;
  while (made < count && guard++ < count * 6) {
    const lx0 = (rnd() - 0.5) * 0.062;
    const lz0 = -0.016 + rnd() * 0.050;
    const len = 0.090 + rnd() * 0.078 + 0.020 * (1 - Math.abs(lx0) / 0.03);
    const sidePart = lx0 >= 0 ? 1 : -1;
    const spread = lx0 * 0.42 + (rnd() - 0.5) * 0.016 + sidePart * 0.008 * rnd();
    const phase = rnd() * TAU;
    const w0 = 0.0084 + rnd() * 0.0050;
    const tone = 0.84 + rnd() * 0.24;
    const streak = rnd();
    const warm = 0.94 + rnd() * 0.12;
    const rows = 12;
    const pts = [];
    const nrms = [];
    let ok = true;
    for (let i = 0; i <= rows; i++) {
      const s = i / rows;
      const bend = 0.5 * s + 0.5 * s * s;
      const lx = clamp(lx0 + spread * bend + 0.0034 * Math.sin(s * 4.0 + phase) * s, -0.072, 0.072);
      const lz = lz0 + len * (0.42 * s + 0.58 * s * s);
      const top = headTopLy(lx, lz);
      if (top === null) { ok = false; break; }
      const arch = 0.0020 + 0.0028 * Math.sin(Math.PI * s) + 0.0026 * Math.pow(s, 2.2);
      const ly = top + arch;
      pts.push(head.local(lx, ly, lz));
      const upw = 1 - 0.22 * s;
      nrms.push([
        upWorld[0] * upw + fwdWorld[0] * (0.24 * s) + sidePart * 0.10 * Math.sin(s * 3 + phase),
        upWorld[1] * upw + fwdWorld[1] * (0.24 * s),
        upWorld[2] * upw + fwdWorld[2] * (0.24 * s),
      ]);
    }
    if (!ok || pts.length < 5) continue;
    const fr = frameFromPath(pts, nrms, sidePart);
    for (const r of fr) { r.tone = tone; r.streak = streak; r.warm = warm; }
    addRibbon(builder, fr, lockWidth(w0), (s, r) => ribbonParams(s, r.tone, r.streak, r.warm), weightFn, 0.0022);
    made++;
  }
  return builder.finish();
}

/* ------------------------------- tail -------------------------------- */

/* Root sits inside the croup just behind the tail head, rises through the
   top line and drapes over the rounded rump so no ribbon start or cut end
   is ever left exposed on the buttock. */
const TAIL_GUIDE = [
  [0, 1.500, -0.855], [0, 1.560, -0.925], [0, 1.530, -1.005], [0, 1.435, -1.075],
  [0, 1.295, -1.122], [0, 1.130, -1.155], [0, 0.935, -1.158], [0, 0.745, -1.118],
  [0, 0.565, -1.062], [0, 0.405, -1.000], [0, 0.275, -0.940],
];
const CORE_R = [
  [0.00, 0.020], [0.05, 0.038], [0.14, 0.054], [0.28, 0.064], [0.44, 0.070],
  [0.60, 0.069], [0.74, 0.060], [0.86, 0.044], [0.95, 0.025], [1.0, 0.006],
];

function evaluateGuide(points, s, out) {
  const n = points.length - 1;
  const f = clamp(s, 0, 1) * n;
  const i = Math.min(n - 1, Math.floor(f));
  const t = f - i;
  const p0 = points[Math.max(0, i - 1)], p1 = points[i], p2 = points[i + 1], p3 = points[Math.min(n, i + 2)];
  const cr = (a, b, c, d) => 0.5 * ((2 * b) + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (-a + 3 * b - 3 * c + d) * t * t * t);
  out[0] = cr(p0[0], p1[0], p2[0], p3[0]);
  out[1] = cr(p0[1], p1[1], p2[1], p3[1]);
  out[2] = cr(p0[2], p1[2], p2[2], p3[2]);
  return out;
}
function coreRadius(s) {
  for (let i = 0; i < CORE_R.length - 1; i++) {
    const a = CORE_R[i], b = CORE_R[i + 1];
    if (s <= b[0]) {
      const t = clamp((s - a[0]) / (b[0] - a[0]), 0, 1);
      return lerp(a[1], b[1], t * t * (3 - 2 * t));
    }
  }
  return CORE_R[CORE_R.length - 1][1];
}
function tailFrame(s, p, tan, lat, bin) {
  const p1 = evaluateGuide(TAIL_GUIDE, s - 0.01, [0, 0, 0]);
  const p2 = evaluateGuide(TAIL_GUIDE, s + 0.01, [0, 0, 0]);
  const tx = p2[0] - p1[0], ty = p2[1] - p1[1], tz = p2[2] - p1[2];
  const tl = Math.hypot(tx, ty, tz) || 1;
  tan[0] = tx / tl; tan[1] = ty / tl; tan[2] = tz / tl;
  lat[0] = 1; lat[1] = 0; lat[2] = 0;
  // binormal = tangent x lateral = (0, tz, -ty)
  bin[0] = 0;
  bin[1] = tan[2];
  bin[2] = -tan[1];
  const bl = Math.hypot(bin[0], bin[1], bin[2]) || 1;
  bin[0] /= bl; bin[1] /= bl; bin[2] /= bl;
  evaluateGuide(TAIL_GUIDE, s, p);
}

function buildTailCore(rig, rnd) {
  const rings = 40, radial = 18;
  const positions = [], params = [], si = [], sw = [], indices = [];
  const p = [0, 0, 0], tan = [0, 0, 0], lat = [0, 0, 0], bin = [0, 0, 0];
  for (let j = 0; j <= rings; j++) {
    const s = j / rings;
    tailFrame(s, p, tan, lat, bin);
    const r = coreRadius(s) * 0.80;
    for (let i = 0; i < radial; i++) {
      const a = (i / radial) * TAU;
      const ca = Math.cos(a), sa = Math.sin(a);
      const rough = 1 + 0.06 * Math.sin(a * 5 + s * 22);
      const x = p[0] + (ca * lat[0] + sa * bin[0]) * r * rough;
      const y = p[1] + (ca * lat[1] + sa * bin[1]) * r * rough;
      const z = p[2] + (ca * lat[2] + sa * bin[2]) * r * rough;
      positions.push(x, y, z);
      const w = padWeights(rig.tailPointWeights(x, y, z));
      for (let k = 0; k < 4; k++) { si.push(w[k][0]); sw.push(w[k][1]); }
      const m1 = sstep(0.02, 0.45, s) * 0.65;
      const m2 = sstep(0.55, 1.0, s) * 0.25;
      const streak = Math.max(0.15, 0.50 + 0.24 * Math.sin(a * 7 + s * 9) + 0.10 * Math.sin(a * 13 - s * 17));
      params.push(m1, m2, streak, 1);
    }
  }
  for (let j = 0; j < rings; j++) {
    for (let i = 0; i < radial; i++) {
      const a = j * radial + i, b = j * radial + (i + 1) % radial;
      const c = (j + 1) * radial + i, d = (j + 1) * radial + (i + 1) % radial;
      indices.push(a, b, d, a, d, c);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(positions.length), 3));
  geo.setAttribute('hairParams', new THREE.Float32BufferAttribute(params, 4));
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function addTailStrand(builder, rig, rnd, o) {
  const { theta0, twist, s0, sEnd, outer, w0, phase, curl, tone, streak, warm, splay, rows } = o;
  const gp = [0, 0, 0], tan = [0, 0, 0], lat = [0, 0, 0], bin = [0, 0, 0];
  const pts = [];
  const nrms = [];
  for (let i = 0; i <= rows; i++) {
    const f = i / rows;
    const s = lerp(s0, sEnd, f);
    tailFrame(s, gp, tan, lat, bin);
    const ang = theta0 + twist * s + 0.22 * Math.sin(s * 5.2 + phase) * s;
    const ca = Math.cos(ang), sa = Math.sin(ang);
    const rx = ca * lat[0] + sa * bin[0], ry = ca * lat[1] + sa * bin[1], rz = ca * lat[2] + sa * bin[2];
    const rBase = coreRadius(clamp(s, 0, 1)) * 0.80;
    const grow = Math.pow(Math.sin(Math.PI * clamp(f * 0.94 + 0.03, 0, 1)), 0.65);
    // Strands pointing up at the root would stand proud of the croup as a
    // ragged fin, so tuck them close to the guide until they have cleared it.
    const upness = Math.max(0, -ry);
    const rootTuck = 1 - 0.88 * sstep(0.12, 0.72, upness) * (1 - sstep(0.08, 0.38, s));
    const r = rBase + 0.004 + outer * grow * rootTuck;
    const ff = f * f;
    // Splay in the sagittal (YZ) plane gives flowing separated locks in profile
    const splayZ = sa * splay * Math.pow(s, 1.35) + 0.016 * Math.sin(s * 6.3 + phase) * f * (0.4 + 0.6 * Math.abs(sa));
    const splayY = ca * splay * 0.45 * Math.pow(s, 1.35);
    const swayX = 0.020 * Math.sin(s * 5.6 + phase * 1.1) * f * (0.55 + 0.45 * curl)
      + 0.018 * ff * (curl - 0.7);
    const drift = 0.030 * ff * (0.4 + 0.6 * Math.max(0, sa + 0.35)) + 0.014 * Math.sin(s * 5.0 + phase) * f;
    const x = gp[0] + rx * r + splayY + swayX;
    const y = gp[1] + ry * r - 0.030 * ff * (0.4 + 0.6 * Math.max(0, -ry + 0.15)) + ca * splay * 0.15 * Math.pow(s, 1.4);
    const z = gp[2] + rz * r + splayZ + drift;
    pts.push([x, y, z]);
    nrms.push([rx, ry, rz]);
  }
  const fr = frameFromPath(pts, nrms, 1);
  for (let i = 0; i < fr.length; i++) {
    fr[i].gs = lerp(s0, sEnd, i / rows);
    fr[i].tone = tone; fr[i].streak = streak; fr[i].warm = warm;
  }
  const widthProfile = (f) => {
    const base = 0.55 + 0.45 * Math.sin(Math.PI * Math.pow(clamp(f, 0, 1), 0.72));
    const tip = Math.max(0.025, 1 - 0.975 * Math.pow(sstep(0.48, 1.0, f), 1.18));
    return w0 * base * tip;
  };
  addRibbon(
    builder, fr, widthProfile,
    (f, r) => ribbonParams(r.gs, r.tone, r.streak, r.warm),
    (pt) => rig.tailPointWeights(pt[0], pt[1], pt[2]),
    0.0032,
  );
}

function buildTailRibbons(rig, rnd) {
  const builder = new RibbonBuilder();
  // Deep under-layer: slightly wider, short, dark locks that fill the body.
  for (let k = 0; k < 56; k++) {
    addTailStrand(builder, rig, rnd, {
      theta0: (k / 56) * TAU + (rnd() - 0.5) * 0.3,
      twist: (rnd() - 0.5) * 0.9 + (k % 2 ? 0.22 : -0.22),
      s0: 0.02 + rnd() * 0.04,
      sEnd: 0.56 + rnd() * 0.34,
      outer: rnd() * 0.008,
      w0: 0.014 + rnd() * 0.007,
      phase: rnd() * TAU,
      curl: 0.4 + rnd() * 0.8,
      tone: 0.66 + rnd() * 0.16,
      streak: rnd() * 0.6,
      warm: 0.95 + rnd() * 0.1,
      splay: 0.008 + rnd() * 0.014,
      rows: 12,
    });
  }
  // Outer flowing locks; lengths are spread through the lower half so the
  // ends feather out instead of finishing on one straight cut.
  for (let k = 0; k < 190; k++) {
    const long = rnd();
    addTailStrand(builder, rig, rnd, {
      theta0: (k / 190) * TAU * 2.0 + (rnd() - 0.5) * 0.4,
      twist: (rnd() - 0.5) * 1.1 + (k % 3 === 0 ? 0.25 : -0.18),
      s0: rnd() * 0.045,
      sEnd: 0.58 + 0.42 * long,
      outer: 0.004 + rnd() * 0.024,
      w0: 0.0085 + rnd() * 0.0055,
      phase: rnd() * TAU,
      curl: 0.45 + rnd() * 1.05,
      tone: 0.82 + rnd() * 0.26,
      streak: rnd(),
      warm: 0.93 + rnd() * 0.14,
      splay: 0.022 + rnd() * 0.042,
      rows: 16,
    });
  }
  // Root tuft wraps the dock and hides the join with the croup.
  for (let k = 0; k < 68; k++) {
    const a = (k / 68) * TAU + (rnd() - 0.5) * 0.3;
    addTailStrand(builder, rig, rnd, {
      theta0: a,
      twist: (rnd() - 0.5) * 0.45,
      s0: 0.0,
      sEnd: 0.14 + rnd() * 0.16,
      outer: 0.010 + rnd() * 0.016,
      w0: 0.011 + rnd() * 0.006,
      phase: rnd() * TAU,
      curl: 0.4 + rnd() * 0.6,
      tone: 0.74 + rnd() * 0.22,
      streak: rnd(),
      warm: 0.94 + rnd() * 0.12,
      splay: 0.012 + rnd() * 0.022,
      rows: 10,
    });
  }
  return builder.finish();
}

/* ------------------------------ assembly ----------------------------- */

export function buildHair(rig, palette, sdf, head) {
  const rnd = rng(0x51f15e);

  const matHair = new THREE.MeshPhysicalMaterial({
    vertexColors: true,
    roughness: 0.68,
    metalness: 0.0,
    sheen: 0.26,
    sheenRoughness: 0.58,
    sheenColor: new THREE.Color(palette.sheen).multiplyScalar(0.30),
    specularIntensity: 0.40,
    clearcoat: 0.0,
    envMapIntensity: 0.25,
    side: THREE.DoubleSide,
  });
  const matCore = new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.86, metalness: 0, color: 0xffffff,
    envMapIntensity: 0.16,
  });

  // Crest layer: short dense locks that roll over both sides and hide roots.
  const maneTop = buildManeLayer(rig, sdf, rnd, 58, {
    zStart: 0.232, zEnd: 0.905, lengthMin: 0.055, lengthMax: 0.135,
    widthMin: 0.0080, widthMax: 0.0120, lift: 0.002, sideOnly: 0.62,
    xAMax: 0.040, k0: 0,
    off0Min: 0.003, off0Max: 0.007, off1Min: 0.005, off1Max: 0.012,
    driftAmp: 0.08, waveAmp: 0.03,
  });
  // Main drape on the hero (+X) side.
  const maneMain = buildManeLayer(rig, sdf, rnd, 96, {
    zStart: 0.222, zEnd: 0.900, lengthMin: 0.16, lengthMax: 0.35,
    widthMin: 0.0075, widthMax: 0.0125, lift: 0.003, sideOnly: 0.94,
    xAMax: 0.046, k0: 100,
    off0Min: 0.004, off0Max: 0.010, off1Min: 0.010, off1Max: 0.022,
    driftAmp: 0.12, waveAmp: 0.050,
  });
  // Shorter drape on the far side.
  const maneRight = buildManeLayer(rig, sdf, rnd, 30, {
    zStart: 0.232, zEnd: 0.895, lengthMin: 0.10, lengthMax: 0.24,
    widthMin: 0.0075, widthMax: 0.0115, lift: 0.002, sideOnly: 0.0,
    xAMax: 0.040, k0: 200,
    off0Min: 0.003, off0Max: 0.007, off1Min: 0.007, off1Max: 0.015,
    driftAmp: 0.10, waveAmp: 0.040,
  });
  // A few airy flyaway locks lift the silhouette.
  const maneFly = buildManeLayer(rig, sdf, rnd, 24, {
    zStart: 0.26, zEnd: 0.88, lengthMin: 0.14, lengthMax: 0.28,
    widthMin: 0.0060, widthMax: 0.0095, lift: 0.008, sideOnly: 1.0,
    xAMax: 0.048, k0: 300,
    off0Min: 0.008, off0Max: 0.015, off1Min: 0.022, off1Max: 0.036,
    driftAmp: 0.17, waveAmp: 0.075, flyaway: 0.012,
  });
  const mane = mergeRibbonGeos([maneTop, maneMain, maneRight, maneFly]);
  maneTop.dispose(); maneMain.dispose(); maneRight.dispose(); maneFly.dispose();
  const forelock = buildForelock(rig, sdf, head, rnd, 86);
  const core = buildTailCore(rig, rnd);
  const tailRibbons = buildTailRibbons(rig, rnd);

  const geos = [mane, forelock, core, tailRibbons];
  for (const g of geos) recolorGeometry(g, palette.ribbon);

  return {
    layers: [
      { name: 'mane', geo: mane, mat: matHair, cast: true },
      { name: 'forelock', geo: forelock, mat: matHair, cast: true },
      { name: 'tail-core', geo: core, mat: matCore, cast: true, receive: true },
      { name: 'tail-hair', geo: tailRibbons, mat: matHair, cast: true },
    ],
    materials: { hair: matHair, core: matCore },
    recolor(p) {
      for (const g of geos) recolorGeometry(g, p.ribbon);
      matHair.sheenColor.set(p.sheen).multiplyScalar(0.30);
    },
  };
}

/* Concatenate ribbon geometries (same attribute set: position, color,
   hairParams, skinIndex, skinWeight, index). */
function mergeRibbonGeos(geos) {
  const out = new THREE.BufferGeometry();
  const specs = [
    ['position', 3, Float32Array],
    ['color', 3, Float32Array],
    ['hairParams', 4, Float32Array],
    ['skinIndex', 4, Uint16Array],
    ['skinWeight', 4, Float32Array],
  ];
  let base = 0;
  for (const [name, item, TypedArray] of specs) {
    const arrays = geos.map((g) => g.getAttribute(name).array);
    const total = arrays.reduce((s, a) => s + a.length, 0);
    const merged = new TypedArray(total);
    let o = 0;
    for (const a of arrays) { merged.set(a, o); o += a.length; }
    out.setAttribute(name, new THREE.BufferAttribute(merged, item));
  }
  const idx = [];
  for (const g of geos) {
    const gi = g.getIndex().array, n = g.getAttribute('position').count;
    for (let i = 0; i < gi.length; i++) idx.push(gi[i] + base);
    base += n;
  }
  out.setIndex(idx);
  out.computeVertexNormals();
  return out;
}
