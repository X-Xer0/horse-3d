/* ------------------------------------------------------------------
   Anatomy of the horse.  Landmarks are in metres; +Z is forward,
   +Y up, +X toward the horse's left.  Torso, neck and head are lofted
   implicit surfaces, legs are tapered capsules; the union is blended
   with smooth minima and meshed with surface nets.
   ------------------------------------------------------------------ */

import {
  smin, sdEllipsoid, sdRoundCone, axesForDirection, normalize,
  makeAxialLoft, makeCurveLoft,
} from './sdf.js';

export const HORSE = {
  withers: 1.632,
  poll: [0, 1.80, 0.90],
  nose: [0, 1.37, 1.40],
  eyeLocal: [0.102, 0.036, 0.198],
  eyeL: [0.102, 1.698, 1.073],
  eyeR: [-0.102, 1.698, 1.073],
  ears: [
    { base: [0.054, 1.838, 0.928], dir: [0.25, 0.94, 0.23], length: 0.185 },
    { base: [-0.054, 1.838, 0.928], dir: [-0.25, 0.94, 0.23], length: 0.185 },
  ],
  hoofTops: {
    fl: [0.122, 0.145, 0.420],
    fr: [-0.122, 0.145, 0.420],
    hl: [0.158, 0.145, -0.650],
    hr: [-0.158, 0.145, -0.650],
  },
  legChains: {
    fl: [[0.175, 1.20, 0.420], [0.150, 0.92, 0.315], [0.130, 0.595, 0.405], [0.122, 0.27, 0.405], [0.122, 0.145, 0.420]],
    fr: [[-0.175, 1.20, 0.420], [-0.150, 0.92, 0.315], [-0.130, 0.595, 0.405], [-0.122, 0.27, 0.405], [-0.122, 0.145, 0.420]],
    hl: [[0.200, 1.17, -0.66], [0.195, 0.94, -0.43], [0.170, 0.53, -0.725], [0.158, 0.255, -0.665], [0.158, 0.145, -0.650]],
    hr: [[-0.200, 1.17, -0.66], [-0.195, 0.94, -0.43], [-0.170, 0.53, -0.725], [-0.158, 0.255, -0.665], [-0.158, 0.145, -0.650]],
  },
  /* approximate crest line (poll -> withers), refined against the SDF */
  crest: [
    [0, 1.882, 0.90],
    [0, 1.872, 0.82],
    [0, 1.845, 0.72],
    [0, 1.802, 0.61],
    [0, 1.750, 0.50],
    [0, 1.700, 0.40],
    [0, 1.648, 0.31],
    [0, 1.610, 0.24],
  ],
  tailChain: [
    [0, 1.315, -0.96],
    [0, 1.165, -1.07],
    [0, 0.93, -1.11],
    [0, 0.65, -1.08],
    [0, 0.37, -1.01],
  ],
  tailLength: 0.95,
};

/* Side silhouette: z, top y, bottom y, half width. */
const TORSO = [
  [-1.068, 1.392, 1.332, 0.035],
  [-1.050, 1.435, 1.285, 0.100],
  [-1.010, 1.490, 1.175, 0.175],
  [-0.960, 1.530, 1.105, 0.235],
  [-0.900, 1.560, 1.066, 0.278],
  [-0.820, 1.584, 1.050, 0.294],
  [-0.720, 1.600, 1.026, 0.294],
  [-0.600, 1.598, 1.000, 0.285],
  [-0.500, 1.590, 0.984, 0.276],
  [-0.400, 1.582, 0.972, 0.268],
  [-0.300, 1.578, 0.964, 0.262],
  [-0.200, 1.582, 0.958, 0.258],
  [-0.100, 1.590, 0.955, 0.256],
  [0.000, 1.600, 0.952, 0.254],
  [0.100, 1.614, 0.952, 0.250],
  [0.180, 1.630, 0.955, 0.244],
  [0.280, 1.632, 0.962, 0.238],
  [0.380, 1.608, 0.978, 0.230],
  [0.480, 1.568, 0.998, 0.220],
  [0.560, 1.522, 1.022, 0.202],
  [0.640, 1.462, 1.057, 0.175],
  [0.700, 1.398, 1.092, 0.140],
];

/* Neck centreline: z, centre y, half width, half depth. */
const NECK = [
  [0.16, 1.130, 0.128, 0.190],
  [0.22, 1.198, 0.152, 0.218],
  [0.28, 1.255, 0.172, 0.243],
  [0.33, 1.298, 0.184, 0.262],
  [0.385, 1.343, 0.194, 0.278],
  [0.44, 1.385, 0.198, 0.284],
  [0.48, 1.425, 0.192, 0.274],
  [0.53, 1.475, 0.184, 0.256],
  [0.58, 1.525, 0.174, 0.236],
  [0.63, 1.575, 0.163, 0.214],
  [0.68, 1.625, 0.150, 0.190],
  [0.73, 1.670, 0.138, 0.168],
  [0.78, 1.710, 0.125, 0.149],
  [0.83, 1.742, 0.112, 0.134],
  [0.875, 1.768, 0.098, 0.118],
  [0.91, 1.785, 0.082, 0.102],
];

/* Head slices along poll->nose: t, half width, half height, vertical offset. */
const HEAD = [
  [0.000, 0.070, 0.098, 0.000],
  [0.070, 0.086, 0.120, -0.010],
  [0.150, 0.098, 0.138, -0.020],
  [0.250, 0.110, 0.150, -0.030],
  [0.350, 0.104, 0.140, -0.032],
  [0.450, 0.090, 0.122, -0.028],
  [0.550, 0.078, 0.102, -0.022],
  [0.650, 0.073, 0.089, -0.018],
  [0.750, 0.078, 0.086, -0.014],
  [0.840, 0.086, 0.090, -0.012],
  [0.920, 0.080, 0.082, -0.010],
  [1.000, 0.058, 0.058, -0.006],
];

export function buildHorseSDF() {
  const muscles = [];
  const headExtras = [];
  const legs = [];

  const pushEll = (list, c, r, dir = null) => {
    list.push({ c, r, m: dir ? axesForDirection(dir) : null });
  };

  /* hindquarter mass: one smooth rounded croup / buttock blend */
  pushEll(muscles, [0, 1.085, -0.715], [0.277, 0.238, 0.212]);
  /* shoulder blades sloping from withers toward the point of shoulder */
  pushEll(muscles, [0.166, 1.360, 0.475], [0.068, 0.118, 0.255], [0.12, -0.78, 0.40]);
  pushEll(muscles, [-0.166, 1.360, 0.475], [0.068, 0.118, 0.255], [-0.12, -0.78, 0.40]);
  /* breast / pectoral mass smoothing the neck base into the chest */
  pushEll(muscles, [0, 1.245, 0.575], [0.150, 0.148, 0.138]);

  /* neck loft */
  const neckLoft = makeCurveLoft(
    NECK.map((r) => [0, r[1], r[0]]),
    NECK.map((r) => r[2]),
    NECK.map((r) => r[3]),
    { cap0: 0.05, cap1: 0.07 },
  );

  /* head loft */
  const poll = HORSE.poll;
  const nose = HORSE.nose;
  const headDir = normalize([nose[0] - poll[0], nose[1] - poll[1], nose[2] - poll[2]]);
  const headLen = Math.hypot(nose[0] - poll[0], nose[1] - poll[1], nose[2] - poll[2]);
  const hm = axesForDirection(headDir);
  const headLocal = (lx, ly, lz) => [
    poll[0] + hm[0] * lx + hm[3] * ly + hm[6] * lz,
    poll[1] + hm[1] * lx + hm[4] * ly + hm[7] * lz,
    poll[2] + hm[2] * lx + hm[5] * ly + hm[8] * lz,
  ];
  const headLoft = makeCurveLoft(
    HEAD.map((r) => headLocal(0, r[3], r[0] * headLen)),
    HEAD.map((r) => r[1]),
    HEAD.map((r) => r[2]),
    { cap0: 0.03, cap1: 0.075 },
  );

  /* jowls, chin, muzzle pad, nostril flares */
  pushEll(headExtras, headLocal(0.092, -0.060, 0.16), [0.052, 0.078, 0.108], headDir);
  pushEll(headExtras, headLocal(-0.092, -0.060, 0.16), [0.052, 0.078, 0.108], headDir);
  pushEll(headExtras, headLocal(0, -0.080, 0.30), [0.062, 0.052, 0.125], headDir);
  pushEll(headExtras, headLocal(0, -0.070, 0.45), [0.052, 0.046, 0.075], headDir);
  pushEll(headExtras, headLocal(0, -0.014, 0.590), [0.072, 0.066, 0.050], headDir);
  /* upper lip lobes, lower lip and nose tip for a blockier muzzle */
  pushEll(headExtras, headLocal(0.030, -0.018, 0.642), [0.034, 0.038, 0.028], headDir);
  pushEll(headExtras, headLocal(-0.030, -0.018, 0.642), [0.034, 0.038, 0.028], headDir);
  pushEll(headExtras, headLocal(0, -0.054, 0.625), [0.040, 0.028, 0.030], headDir);
  pushEll(headExtras, headLocal(0, 0.018, 0.618), [0.052, 0.036, 0.030], headDir);
  /* nostril wings */
  pushEll(headExtras, headLocal(0.054, 0.008, 0.565), [0.028, 0.034, 0.030], headDir);
  pushEll(headExtras, headLocal(-0.054, 0.008, 0.565), [0.028, 0.034, 0.030], headDir);
  /* (no separate brow ellipsoids: the lofted head already gives a clean brow
     line, and extra bumps read as pimples at grazing angles) */

  /* legs: tapered capsules + joint masses */
  const L = HORSE.legChains;
  const addFrontLeg = (chain) => {
    legs.push({ a: chain[0], b: chain[1], r1: 0.100, r2: 0.078 });
    legs.push({ a: chain[1], b: chain[2], r1: 0.078, r2: 0.050 });
    legs.push({ a: chain[2], b: chain[3], r1: 0.037, r2: 0.036 });
    // pastern continues down inside the hoof capsule so the hoof wall wraps
    // a full-width pastern instead of a narrowing ball
    legs.push({ a: chain[3], b: [chain[4][0], 0.060, chain[4][2]], r1: 0.041, r2: 0.040 });
    // forearm muscle belly along the upper third
    const f = normalize([chain[2][0] - chain[1][0], chain[2][1] - chain[1][1], chain[2][2] - chain[1][2]]);
    const mid = [chain[1][0] + (chain[2][0] - chain[1][0]) * 0.36, chain[1][1] + (chain[2][1] - chain[1][1]) * 0.36 + 0.015, chain[1][2] + (chain[2][2] - chain[1][2]) * 0.36 + 0.004];
    pushEll(legs, mid, [0.052, 0.068, 0.145], f);
    // carpus (knee): flat-fronted oval rather than a ball
    pushEll(legs, chain[2], [0.043, 0.050, 0.046]);
    // fetlock
    pushEll(legs, chain[3], [0.042, 0.046, 0.050]);
  };
  const addHindLeg = (chain) => {
    legs.push({ a: chain[0], b: chain[1], r1: 0.125, r2: 0.078 });
    legs.push({ a: chain[1], b: chain[2], r1: 0.082, r2: 0.047 });
    legs.push({ a: chain[2], b: chain[3], r1: 0.036, r2: 0.035 });
    legs.push({ a: chain[3], b: [chain[4][0], 0.060, chain[4][2]], r1: 0.040, r2: 0.039 });
    // thigh mass and gaskin muscle belly
    pushEll(legs, [0.172, 1.030, -0.575], [0.074, 0.120, 0.205], [0.0, -0.70, 0.70]);
    const f = normalize([chain[2][0] - chain[1][0], chain[2][1] - chain[1][1], chain[2][2] - chain[1][2]]);
    const mid = [chain[1][0] + (chain[2][0] - chain[1][0]) * 0.42, chain[1][1] + (chain[2][1] - chain[1][1]) * 0.42 + 0.015, chain[1][2] + (chain[2][2] - chain[1][2]) * 0.42 - 0.008];
    pushEll(legs, mid, [0.058, 0.072, 0.140], f);
    pushEll(legs, chain[1], [0.056, 0.072, 0.066]);
    // hock: compact joint with a modest point of hock behind
    pushEll(legs, chain[2], [0.042, 0.056, 0.054]);
    pushEll(legs, [chain[2][0], chain[2][1] + 0.028, chain[2][2] - 0.022], [0.026, 0.042, 0.038]);
    pushEll(legs, chain[3], [0.042, 0.046, 0.050]);
  };
  addFrontLeg(L.fl);
  addFrontLeg(L.fr);
  addHindLeg(L.hl);
  addHindLeg(L.hr);

  const torsoRows = TORSO.map(([z, top, bottom, w]) => [z, (top + bottom) / 2, w, (top - bottom) / 2]);
  const torsoLoft = makeAxialLoft(torsoRows, 0.015, 0.11);

  const evalSDF = (x, y, z) => {
    let d = torsoLoft(x, y, z);
    for (let i = 0; i < muscles.length; i++) {
      const e = muscles[i];
      d = smin(d, sdEllipsoid(x, y, z, e.c[0], e.c[1], e.c[2], e.r[0], e.r[1], e.r[2], e.m), 0.13);
    }
    let hd = headLoft(x, y, z);
    for (let i = 0; i < headExtras.length; i++) {
      const e = headExtras[i];
      hd = smin(hd, sdEllipsoid(x, y, z, e.c[0], e.c[1], e.c[2], e.r[0], e.r[1], e.r[2], e.m), 0.05);
    }
    d = smin(d, neckLoft(x, y, z), 0.17);
    d = smin(d, hd, 0.055);

    let ld = 1e9;
    for (let i = 0; i < legs.length; i++) {
      const c = legs[i];
      if (c.a) {
        ld = smin(ld, sdRoundCone(x, y, z, c.a[0], c.a[1], c.a[2], c.b[0], c.b[1], c.b[2], c.r1, c.r2), 0.04);
      } else {
        ld = smin(ld, sdEllipsoid(x, y, z, c.c[0], c.c[1], c.c[2], c.r[0], c.r[1], c.r[2], c.m), 0.04);
      }
    }
    d = smin(d, ld, 0.055);
    return d;
  };

  return {
    evalSDF,
    headDir,
    headLen,
    headMatrix: hm,
    headLocal,
    neckLoft,
    headLoft,
    groups: { muscles, headExtras, legs },
  };
}
