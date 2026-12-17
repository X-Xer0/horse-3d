/* ------------------------------------------------------------------
   Skeleton and automatic skin weights for the horse.
   All bone rest rotations are identity, so local X is the animal's
   lateral axis at rest — convenient for swing / flex rotations.
   ------------------------------------------------------------------ */

import * as THREE from 'three';
import { HORSE } from './anatomy.js';
import { smoothstep, clamp } from './sdf.js';

const V3 = (a) => new THREE.Vector3(a[0], a[1], a[2]);

function segDist2(px, py, pz, ax, ay, az, bx, by, bz) {
  const abx = bx - ax, aby = by - ay, abz = bz - az;
  const l2 = abx * abx + aby * aby + abz * abz || 1e-9;
  let t = ((px - ax) * abx + (py - ay) * aby + (pz - az) * abz) / l2;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const dx = px - (ax + abx * t), dy = py - (ay + aby * t), dz = pz - (az + abz * t);
  return dx * dx + dy * dy + dz * dz;
}

export function buildRig() {
  const L = HORSE.legChains;
  const T = HORSE.tailChain;

  // name, parent, world pivot, weight segment [a, b] (null for root bones)
  const defs = [
    ['pelvis', null, [0, 1.18, -0.70], [[0, 1.20, -0.95], [0, 1.21, -0.45]]],
    ['spine', 'pelvis', [0, 1.22, -0.32], [[0, 1.22, -0.45], [0, 1.25, 0.0]]],
    ['chest', 'spine', [0, 1.29, 0.12], [[0, 1.25, 0.0], [0, 1.31, 0.44]]],
    ['neck1', 'chest', [0, 1.38, 0.47], [[0, 1.35, 0.46], [0, 1.50, 0.58]]],
    ['neck2', 'neck1', [0, 1.55, 0.62], [[0, 1.50, 0.58], [0, 1.71, 0.77]]],
    ['head', 'neck2', HORSE.poll, [HORSE.poll, HORSE.nose]],

    ['tail1', 'pelvis', T[0], [T[0], T[1]]],
    ['tail2', 'tail1', T[1], [T[1], T[2]]],
    ['tail3', 'tail2', T[2], [T[2], T[3]]],
    ['tail4', 'tail3', T[3], [T[3], T[4]]],
    ['tail5', 'tail4', T[4], [T[4], [T[4][0], T[4][1] - 0.25, T[4][2] + 0.04]]],

    ['fl_upper', 'chest', L.fl[0], [L.fl[0], L.fl[1]]],
    ['fl_lower', 'fl_upper', L.fl[1], [L.fl[1], L.fl[2]]],
    ['fl_cannon', 'fl_lower', L.fl[2], [L.fl[2], L.fl[3]]],
    ['fl_hoof', 'fl_cannon', L.fl[3], [L.fl[3], L.fl[4]]],
    ['fr_upper', 'chest', L.fr[0], [L.fr[0], L.fr[1]]],
    ['fr_lower', 'fr_upper', L.fr[1], [L.fr[1], L.fr[2]]],
    ['fr_cannon', 'fr_lower', L.fr[2], [L.fr[2], L.fr[3]]],
    ['fr_hoof', 'fr_cannon', L.fr[3], [L.fr[3], L.fr[4]]],

    ['hl_upper', 'pelvis', L.hl[0], [L.hl[0], L.hl[1]]],
    ['hl_lower', 'hl_upper', L.hl[1], [L.hl[1], L.hl[2]]],
    ['hl_cannon', 'hl_lower', L.hl[2], [L.hl[2], L.hl[3]]],
    ['hl_hoof', 'hl_cannon', L.hl[3], [L.hl[3], L.hl[4]]],
    ['hr_upper', 'pelvis', L.hr[0], [L.hr[0], L.hr[1]]],
    ['hr_lower', 'hr_upper', L.hr[1], [L.hr[1], L.hr[2]]],
    ['hr_cannon', 'hr_lower', L.hr[2], [L.hr[2], L.hr[3]]],
    ['hr_hoof', 'hr_cannon', L.hr[3], [L.hr[3], L.hr[4]]],
  ];

  const root = new THREE.Group();
  root.name = 'horse-rig';
  const bones = [];
  const byName = {};
  const pivot = {};
  for (const [name, parent, p] of defs) {
    const bone = new THREE.Bone();
    bone.name = name;
    bone.position.set(p[0], p[1], p[2]);
    if (parent) {
      bone.position.sub(V3(pivot[parent]));
      byName[parent].add(bone);
    } else {
      root.add(bone);
    }
    pivot[name] = p;
    byName[name] = bone;
    bones.push(bone);
  }
  root.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(bones);

  const index = {};
  bones.forEach((b, i) => { index[b.name] = i; });

  const bodyBones = defs.slice(0, 6).map(([name, , , seg]) => ({
    index: index[name], a: seg[0], b: seg[1],
  }));

  const makeChain = (names, chain) => ({
    names,
    indices: names.map((n) => index[n]),
    segs: [0, 1, 2, 3].map((i) => [chain[i], chain[i + 1]]),
  });
  const legChains = {
    fl: makeChain(['fl_upper', 'fl_lower', 'fl_cannon', 'fl_hoof'], L.fl),
    fr: makeChain(['fr_upper', 'fr_lower', 'fr_cannon', 'fr_hoof'], L.fr),
    hl: makeChain(['hl_upper', 'hl_lower', 'hl_cannon', 'hl_hoof'], L.hl),
    hr: makeChain(['hr_upper', 'hr_lower', 'hr_cannon', 'hr_hoof'], L.hr),
  };

  const tailBones = ['tail1', 'tail2', 'tail3', 'tail4', 'tail5'].map((name, i) => ({
    index: index[name],
    a: defs[6 + i][3][0], b: defs[6 + i][3][1],
  }));

  /* ---------------- weight helpers -------------------------------- */

  const bodyWeights = (x, y, z, outI, outW, offset = 0) => {
    let total = 0;
    for (let i = 0; i < bodyBones.length; i++) {
      const b = bodyBones[i];
      const d2 = segDist2(x, y, z, b.a[0], b.a[1], b.a[2], b.b[0], b.b[1], b.b[2]);
      const w = 1 / ((d2 + 0.0022) * (d2 + 0.0022));
      outI[offset + i] = b.index;
      outW[offset + i] = w;
      total += w;
    }
    return total;
  };

  /* Skin weights for the body + legs of the main mesh. */
  const computeMainWeights = (positions) => {
    const n = positions.length / 3;
    const skinIndex = new Uint16Array(n * 4);
    const skinWeight = new Float32Array(n * 4);

    const bi = new Uint16Array(6), bw = new Float64Array(6);
    const li = new Uint16Array(4), lw = new Float64Array(4);
    const candidates = [];

    for (let v = 0; v < n; v++) {
      const x = positions[v * 3], y = positions[v * 3 + 1], z = positions[v * 3 + 2];

      let bodyTotal = 0;
      for (let i = 0; i < 6; i++) {
        const b = bodyBones[i];
        const d2 = segDist2(x, y, z, b.a[0], b.a[1], b.a[2], b.b[0], b.b[1], b.b[2]);
        const w = 1 / ((d2 + 0.0022) * (d2 + 0.0022));
        bi[i] = b.index; bw[i] = w; bodyTotal += w;
      }
      candidates.length = 0;
      for (let i = 0; i < 6; i++) candidates.push([bi[i], bw[i] / bodyTotal]);

      // leg influence
      const ax = Math.abs(x);
      const sideGate = smoothstep(0.015, 0.075, ax);
      if (sideGate > 0 && y < 1.32) {
        const suffix = x >= 0 ? 'l' : 'r';
        const cf = legChains['f' + suffix], ch = legChains['h' + suffix];
        // nearest chain by distance to its segments
        let df = 1e9, dh = 1e9;
        const dLeg = (chain) => {
          let best = 1e9;
          for (let s = 0; s < 4; s++) {
            const seg = chain.segs[s];
            const d2 = segDist2(x, y, z, seg[0][0], seg[0][1], seg[0][2], seg[1][0], seg[1][1], seg[1][2]);
            if (d2 < best) best = d2;
          }
          return best;
        };
        df = dLeg(cf); dh = dLeg(ch);
        const chain = df <= dh ? cf : ch;
        const dChain = Math.sqrt(Math.min(df, dh));
        const distGate = smoothstep(0.29, 0.17, dChain);
        const yGate = smoothstep(1.25, 0.97, y);
        const legGate = sideGate * distGate * yGate;
        if (legGate > 0.001) {
          let lt = 0;
          for (let s = 0; s < 4; s++) {
            const seg = chain.segs[s];
            const d2 = segDist2(x, y, z, seg[0][0], seg[0][1], seg[0][2], seg[1][0], seg[1][1], seg[1][2]);
            const w = 1 / ((d2 + 0.0009) * (d2 + 0.0009));
            li[s] = chain.indices[s]; lw[s] = w; lt += w;
          }
          for (let s = 0; s < 4; s++) {
            candidates.push([li[s], (lw[s] / lt) * legGate]);
          }
          // scale body down by remaining share
          for (let i = 0; i < 6; i++) candidates[i][1] *= (1 - legGate);
        }
      }

      // keep the four largest, normalise
      candidates.sort((a, b) => b[1] - a[1]);
      let sum = 0;
      for (let k = 0; k < 4; k++) sum += candidates[k][1];
      for (let k = 0; k < 4; k++) {
        skinIndex[v * 4 + k] = candidates[k][0];
        skinWeight[v * 4 + k] = candidates[k][1] / sum;
      }
    }
    return { skinIndex, skinWeight };
  };

  /* Body-only weights (for a single point): used by mane roots. */
  const bodyPointWeights = (x, y, z) => {
    const w = [];
    let total = 0;
    for (let i = 0; i < 6; i++) {
      const b = bodyBones[i];
      const d2 = segDist2(x, y, z, b.a[0], b.a[1], b.a[2], b.b[0], b.b[1], b.b[2]);
      const ww = 1 / ((d2 + 0.0018) * (d2 + 0.0018));
      w.push([b.index, ww]); total += ww;
    }
    w.sort((p, q) => q[1] - p[1]);
    const out = w.slice(0, 4);
    const s = out.reduce((acc, p) => acc + p[1], 0);
    return out.map(([i, ww]) => [i, ww / s]);
  };

  /* Weights along the tail chain (for tail hair). */
  const tailPointWeights = (x, y, z) => {
    const w = [];
    let total = 0;
    for (let i = 0; i < tailBones.length; i++) {
      const b = tailBones[i];
      const d2 = segDist2(x, y, z, b.a[0], b.a[1], b.a[2], b.b[0], b.b[1], b.b[2]);
      const ww = 1 / ((d2 + 0.002) * (d2 + 0.002));
      w.push([b.index, ww]); total += ww;
    }
    w.sort((p, q) => q[1] - p[1]);
    const out = w.slice(0, 4);
    const s = out.reduce((acc, p) => acc + p[1], 0);
    return out.map(([i, ww]) => [i, ww / s]);
  };

  return {
    root, bones, skeleton, byName, index, pivot, bodyBones, legChains, tailBones,
    computeMainWeights, bodyPointWeights, tailPointWeights,
  };
}
