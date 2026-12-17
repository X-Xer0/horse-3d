/* Procedural gaits for the horse rig.
   The body is driven by cycle-based pose functions (bob, pitch, neck,
   tail, ears) while each leg is posed by an analytic two-link IK: the
   carpus / hock fold is prescribed during the swing and the shoulder /
   elbow (front) or hip / stifle (hind) are solved in closed form so the
   fetlock follows a planted stance line and a lifted swing arc.
   Ground contact is therefore exact in the sagittal plane. */

import * as THREE from 'three';
import { HORSE } from '../horse/anatomy.js';

const TAU = Math.PI * 2;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const wrapAngle = (a) => {
  a = (a + Math.PI) % TAU;
  if (a < 0) a += TAU;
  return a - Math.PI;
};
const rotYZ = (y, z, th) => {
  const c = Math.cos(th), s = Math.sin(th);
  return [y * c - z * s, y * s + z * c];
};
const sstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const mod1 = (x) => ((x % 1) + 1) % 1;

/* ------------------------------------------------------------------ */
/*  Gait definitions                                                   */
/* ------------------------------------------------------------------ */

const LEG_KEYS = ['fl', 'fr', 'hl', 'hr'];

const GAITS = {
  idle: {
    id: 'idle', label: 'Idle', icon: 'idle', cycle: 1,
    speedKmh: 0, blurb: 'Standing, breathing and swishing flies',
  },
  walk: {
    id: 'walk', label: 'Walk', icon: 'walk', cycle: 1.18,
    speedKmh: 1.6, blurb: 'Four-beat lateral walk',
    duty: 0.64,
    stride: { fl: 0.46, fr: 0.46, hl: 0.50, hr: 0.50 },
    lift: { fl: 0.115, fr: 0.115, hl: 0.082, hr: 0.082 },
    offsets: { hl: 0.0, fl: 0.25, hr: 0.5, fr: 0.75 },
    fold: { fl: 0.95, fr: 0.95, hl: 0.85, hr: 0.85 },
    hoofTilt: { fl: 0.34, fr: 0.34, hl: 0.24, hr: 0.24 },
  },
  trot: {
    id: 'trot', label: 'Trot', icon: 'trot', cycle: 0.64,
    speedKmh: 3.6, blurb: 'Two-beat diagonal trot with a moment of suspension',
    duty: 0.43,
    stride: { fl: 0.60, fr: 0.60, hl: 0.66, hr: 0.66 },
    lift: { fl: 0.200, fr: 0.200, hl: 0.140, hr: 0.140 },
    offsets: { fl: 0.0, fr: 0.5, hl: 0.5, hr: 0.0 },
    fold: { fl: 1.02, fr: 1.02, hl: 0.92, hr: 0.92 },
    hoofTilt: { fl: 0.42, fr: 0.42, hl: 0.28, hr: 0.28 },
  },
  gallop: {
    id: 'gallop', label: 'Gallop', icon: 'gallop', cycle: 0.48,
    speedKmh: 10.5, blurb: 'Right-lead transverse gallop with a long suspension',
    duty: 0.30,
    stride: { fl: 0.78, fr: 0.78, hl: 0.86, hr: 0.86 },
    lift: { fl: 0.260, fr: 0.260, hl: 0.200, hr: 0.200 },
    offsets: { hl: 0.0, hr: 0.11, fl: 0.36, fr: 0.47 },
    fold: { fl: 1.18, fr: 1.18, hl: 1.02, hr: 1.02 },
    hoofTilt: { fl: 0.50, fr: 0.50, hl: 0.34, hr: 0.34 },
  },
};

export const GAIT_LIST = ['idle', 'walk', 'trot', 'gallop'];

/* ------------------------------------------------------------------ */
/*  Foot trajectory                                                    */
/* ------------------------------------------------------------------ */

function footState(gait, key, phase) {
  const off = gait.offsets[key];
  const ph = mod1(phase + off);
  const duty = gait.duty;
  const stride = gait.stride[key];
  const half = stride * 0.5;
  if (ph < duty) {
    const s = ph / duty;
    return {
      dz: half - stride * s, lift: 0, norm: 0, stance: true,
      z: s, ph,
    };
  }
  const u = (ph - duty) / (1 - duty);
  const ease = u * u * (3 - 2 * u);
  // lift-off is quicker than touch-down; peak is reached around u ~ 0.44
  const arc = Math.pow(Math.sin(Math.PI * Math.pow(u, 0.9)), 0.95);
  return {
    dz: -half + stride * ease,
    lift: gait.lift[key] * arc,
    norm: arc, stance: false, z: u, ph,
  };
}

/* ------------------------------------------------------------------ */
/*  Analytic planar leg IK                                             */
/* ------------------------------------------------------------------ */

class LegIK {
  constructor(rig, key) {
    this.key = key;
    this.front = key[0] === 'f';
    this.chain = rig.legChains[key];
    this.bones = this.chain.names.map((n) => rig.byName[n]);
    const L = HORSE.legChains[key];
    this.v = [0, 1, 2].map((i) => [L[i + 1][1] - L[i][1], L[i + 1][2] - L[i][2]]);
    this.L1 = Math.hypot(this.v[0][0], this.v[0][1]);
    this.sign = this.front ? 1 : -1;
    this.phi1 = Math.atan2(this.v[0][1], this.v[0][0]);
    this.restFetY = L[3][1];
    this.restFetZ = L[3][2];
    this.reach = this.v.reduce((s, v) => s + Math.hypot(v[0], v[1]), 0);
    this.lastAngles = [0, 0, 0];
    this.lastError = 0;
    this._p = new THREE.Vector3();
  }

  solve(targetY, targetZ, anc, fold) {
    const upper = this.bones[0];
    this._p.setFromMatrixPosition(upper.matrixWorld);
    const py = this._p.y, pz = this._p.z;
    const [ty0, tz0] = rotYZ(targetY - py, targetZ - pz, -anc);
    const v = this.v;
    const [v3y, v3z] = rotYZ(v[2][0], v[2][1], fold);
    const w2y = v[1][0] + v3y, w2z = v[1][1] + v3z;
    const L1 = this.L1, L2 = Math.hypot(w2y, w2z);
    const D = Math.hypot(ty0, tz0) || 1e-6;
    const Dc = clamp(D, Math.abs(L1 - L2) + 1e-4, L1 + L2 - 1e-4);
    const k = Dc / D;
    const ty = ty0 * k, tz = tz0 * k;
    const alpha = Math.atan2(tz, ty);
    const cosB = clamp((L1 * L1 + Dc * Dc - L2 * L2) / (2 * L1 * Dc), -1, 1);
    const beta = Math.acos(cosB);
    let u = wrapAngle(alpha + this.sign * beta - this.phi1);
    // keep the shoulder / hip inside a generous anatomical envelope
    u = clamp(u, this.front ? -1.15 : -1.1, this.front ? 0.95 : 0.8);
    const j1 = rotYZ(v[0][0], v[0][1], u);
    const wy = ty - j1[0], wz = tz - j1[1];
    const A2 = Math.atan2(wz, wy);
    const phi2 = Math.atan2(w2z, w2y);
    let l = wrapAngle(A2 - phi2 - u);
    l = clamp(l, this.front ? -1.85 : -0.45, this.front ? 0.85 : 1.35);
    // forward-kinematics check (for diagnostics)
    const e1 = rotYZ(v[0][0], v[0][1], u);
    const e2 = rotYZ(w2y, w2z, u + l);
    this.lastError = Math.hypot(e1[0] + e2[0] - ty, e1[1] + e2[1] - tz);
    this.lastAngles[0] = u; this.lastAngles[1] = l; this.lastAngles[2] = fold;
    return this.lastAngles;
  }
}

/* ------------------------------------------------------------------ */
/*  Controller                                                         */
/* ------------------------------------------------------------------ */

export function createGaitController(rig, ears = []) {
  const B = rig.byName;
  const iks = {};
  for (const k of LEG_KEYS) iks[k] = new LegIK(rig, k);

  const state = {
    gait: 'idle',
    playing: true,
    tempo: 1.0,
    clock: 0,          // seconds of motion (scaled by tempo)
    phase: 0,          // 0..1 within the current stride
    strideCount: 0,
  };

  const _q = new THREE.Quaternion();
  const _e = new THREE.Euler();

  function resetLegs() {
    for (const k of LEG_KEYS) {
      const ik = iks[k];
      ik.bones[0].rotation.x = 0;
      ik.bones[1].rotation.x = 0;
      ik.bones[2].rotation.x = 0;
      ik.bones[3].rotation.x = 0;
    }
  }

  function setGait(name) {
    if (!GAITS[name]) return;
    if (state.gait === name) return;
    state.gait = name;
    state.clock = 0;
    state.phase = 0;
    state.strideCount = 0;
  }

  function setPlaying(v) { state.playing = !!v; }
  function setTempo(v) { state.tempo = clamp(v, 0.4, 1.8); }
  function reset() { state.clock = 0; state.phase = 0; state.strideCount = 0; }

  /* ---------------- idle pose -------------------------------------- */
  function idlePose(t, legs) {
    const breath = Math.sin(t * 1.35);
    const sway = Math.sin(t * 0.52);
    const rootY = 0.0045 * breath;
    const pelvisX = 0.004 * Math.sin(t * 0.61 + 0.7);
    const spineX = 0.006 * breath;
    const chestX = -0.005 * breath;

    // relaxed neck with a slow look-around
    const look = Math.sin(t * 0.27 + 0.4) + 0.45 * Math.sin(t * 0.43 + 1.7);
    B.neck1.rotation.x = 0.022 + 0.016 * Math.sin(t * 0.33 + 0.9) + 0.006 * breath;
    B.neck2.rotation.x = 0.016 * Math.sin(t * 0.33 - 0.3);
    B.head.rotation.x = -0.028 - 0.04 * look * 0.45 + 0.01 * breath;
    B.neck1.rotation.y = 0.035 * look * 0.5;
    B.neck2.rotation.y = 0.03 * look * 0.5;
    B.head.rotation.y = 0.06 * look;

    // tail: gentle pendulum plus occasional fly-swish bursts
    const burst = Math.pow(Math.max(0, Math.sin(t * 0.42 - 0.8)), 5);
    const burst2 = Math.pow(Math.max(0, Math.sin(t * 0.63 + 1.9)), 6);
    for (let i = 0; i < 5; i++) {
      const b = B['tail' + (i + 1)];
      b.rotation.x = (i === 0 ? 0.05 : 0.015 * i) + 0.018 * Math.sin(t * 0.8 - i * 0.6);
      b.rotation.z = (0.35 + 0.42 * i) * 0.10 * Math.sin(t * 0.9 - i * 0.55)
        + (0.45 + 0.55 * i) * (0.5 * burst * Math.sin(t * 7.2 - i * 0.5) + 0.35 * burst2 * Math.sin(t * 8.4 + 1.0 - i * 0.45));
    }

    // legs planted; tiny weight shifts come from the root bob
    for (const k of LEG_KEYS) {
      legs[k] = { dz: 0, lift: 0, norm: 0, stance: true };
    }
    return { rootY, pelvisX, spineX, chestX };
  }

  /* ---------------- moving gaits ----------------------------------- */
  function gaitPose(gait, p, t, legs) {
    let rootY, pelvisX = 0, spineX = 0, chestX = 0;
    for (const k of LEG_KEYS) legs[k] = footState(gait, k, p);

    if (gait.id === 'walk') {
      rootY = -0.030 + 0.008 * Math.cos(TAU * 2 * (p - 0.12));
      pelvisX = 0.006 * Math.sin(TAU * 2 * (p - 0.10));
      spineX = 0.004 * Math.sin(TAU * 2 * (p - 0.18));
      const nod = Math.sin(TAU * 2 * (p - 0.06));
      B.neck1.rotation.x = 0.035 + 0.036 * nod;
      B.neck2.rotation.x = 0.008 + 0.018 * Math.sin(TAU * 2 * (p - 0.13));
      B.head.rotation.x = -0.045 - 0.050 * Math.sin(TAU * 2 * (p - 0.10));
      B.neck1.rotation.y = 0.018 * Math.sin(TAU * (p - 0.1));
      B.neck2.rotation.y = 0.012 * Math.sin(TAU * (p - 0.2));
      B.head.rotation.y = 0.018 * Math.sin(TAU * (p - 0.25));
      tailWave(B, p, 2, 0.20, 0.085, 0.10, 0.55);
    } else if (gait.id === 'trot') {
      // highest in the two suspension moments, lowest at mid-stance
      rootY = -0.048 - 0.020 * Math.cos(TAU * 2 * (p - 0.215));
      pelvisX = 0.013 * Math.sin(TAU * 2 * (p - 0.07));
      spineX = 0.008 * Math.sin(TAU * 2 * (p - 0.14));
      const nod = Math.sin(TAU * 2 * (p - 0.07));
      B.neck1.rotation.x = -0.020 + 0.040 * nod;
      B.neck2.rotation.x = -0.010 + 0.018 * Math.sin(TAU * 2 * (p - 0.14));
      B.head.rotation.x = 0.040 - 0.052 * Math.sin(TAU * 2 * (p - 0.10));
      B.neck1.rotation.y = 0.012 * Math.sin(TAU * (p - 0.1));
      B.neck2.rotation.y = 0.008 * Math.sin(TAU * (p - 0.2));
      B.head.rotation.y = 0.010 * Math.sin(TAU * (p - 0.2));
      tailWave(B, p, 2, 0.24, 0.10, 0.12, 0.62);
    } else if (gait.id === 'gallop') {
      rootY = -0.080 + 0.030 * Math.cos(TAU * (p - 0.88));
      pelvisX = 0.052 * Math.sin(TAU * (p - 0.32));
      spineX = 0.030 * Math.sin(TAU * (p - 0.44));
      chestX = 0.018 * Math.sin(TAU * (p - 0.5));
      B.neck1.rotation.x = 0.150 + 0.055 * Math.sin(TAU * (p - 0.33));
      B.neck2.rotation.x = 0.095 + 0.045 * Math.sin(TAU * (p - 0.41));
      B.head.rotation.x = -0.165 + 0.070 * Math.sin(TAU * (p - 0.26));
      B.neck1.rotation.y = 0.02 * Math.sin(TAU * (p - 0.2));
      B.neck2.rotation.y = 0;
      B.head.rotation.y = 0;
      // tail streams out behind and ripples with the stride
      const stream = [0.50, 0.26, 0.16, 0.09, 0.05];
      const ripple = [0.11, 0.10, 0.09, 0.08, 0.07];
      for (let i = 0; i < 5; i++) {
        const b = B['tail' + (i + 1)];
        const ph = TAU * (p - 0.20 - i * 0.075);
        b.rotation.x = stream[i] + ripple[i] * Math.sin(ph);
        b.rotation.z = (0.035 + 0.02 * i) * Math.sin(ph + 0.9) + 0.015 * Math.sin(TAU * 2 * p - i * 0.5);
      }
    }
    return { rootY, pelvisX, spineX, chestX };
  }

  /* Traveling side-to-side wave for the tail in walk / trot. */
  function tailWave(B, p, harmonic, baseLift, rise, ampZ, lag) {
    const lifts = [baseLift, rise, rise * 0.8, rise * 0.55, rise * 0.35];
    for (let i = 0; i < 5; i++) {
      const b = B['tail' + (i + 1)];
      b.rotation.x = lifts[i] + 0.035 * Math.sin(TAU * harmonic * p - i * 0.55);
      b.rotation.z = (ampZ * (0.55 + 0.42 * i)) * Math.sin(TAU * harmonic * p - i * lag);
    }
  }

  /* ---------------- main update ------------------------------------ */
  function update(dt) {
    const d = Math.min(Math.max(dt, 0), 0.05);
    const gait = GAITS[state.gait];
    if (state.playing) {
      state.clock += d * state.tempo;
      if (gait.id !== 'idle') {
        const prev = Math.floor(state.clock / gait.cycle);
        state.phase = mod1(state.clock / gait.cycle);
        if (prev !== state.strideCount) state.strideCount = prev;
      }
    }
    const t = state.clock;
    const legs = {};
    let pose;

    if (gait.id === 'idle') {
      pose = idlePose(t, legs);
    } else {
      pose = gaitPose(gait, state.phase, t, legs);
    }

    // body transforms
    rig.root.position.set(0, pose.rootY, 0);
    B.pelvis.position.x = 0;
    B.pelvis.rotation.x = pose.pelvisX || 0;
    B.pelvis.rotation.z = 0;
    B.spine.rotation.x = pose.spineX || 0;
    B.chest.rotation.x = pose.chestX || 0;
    // zero any leftover neck yaw from idle when another gait drives the neck
    if (gait.id !== 'idle') {
      // (yaw values are explicitly assigned in gaitPose)
    }
    // reset roll/yaw on body bones
    B.spine.rotation.y = 0; B.spine.rotation.z = 0;
    B.chest.rotation.y = 0; B.chest.rotation.z = 0;
    B.pelvis.rotation.y = 0;

    // update skeleton parents so upper-bone world positions are current
    rig.root.updateMatrixWorld(true);

    const ancFront = (pose.pelvisX || 0) + (pose.spineX || 0) + (pose.chestX || 0);
    const ancHind = (pose.pelvisX || 0);

    for (const k of LEG_KEYS) {
      const ik = iks[k];
      const st = legs[k];
      const foldDir = ik.front ? 1 : -1;
      const fold = foldDir * (gait.id === 'idle' ? 0 : gait.fold[k] * Math.pow(st.norm, 0.82));
      const targetY = ik.restFetY + st.lift;
      const targetZ = ik.restFetZ + st.dz;
      const anc = ik.front ? ancFront : ancHind;
      const [u, l, c] = ik.solve(targetY, targetZ, anc, fold);
      const tilt = gait.id === 'idle' ? 0 : gait.hoofTilt[k] * Math.pow(st.norm, 1.15);
      const [b0, b1, b2, hoof] = ik.bones;
      b0.rotation.x = u;
      b1.rotation.x = l;
      b2.rotation.x = c;
      // keep the sole level in stance and tip the toe during the swing
      hoof.rotation.x = tilt - (anc + u + l + c);
      // keep leg bones strictly planar
      b0.rotation.y = b0.rotation.z = 0;
      b1.rotation.y = b1.rotation.z = 0;
      b2.rotation.y = b2.rotation.z = 0;
      hoof.rotation.y = hoof.rotation.z = 0;
    }

    // ears: gentle idle flicks, pinned back at speed
    if (ears.length) {
      const speedPose = gait.id === 'walk' ? -0.04 : gait.id === 'trot' ? -0.12 : gait.id === 'gallop' ? -0.34 : 0;
      for (let i = 0; i < ears.length; i++) {
        const ear = ears[i];
        const side = ear.userData.side || 1;
        let dx = speedPose, dz = 0, dy = 0;
        if (gait.id === 'idle') {
          const ph = i === 0 ? 0.0 : 2.3;
          const flick = Math.pow(Math.max(0, Math.sin(t * 0.83 + ph)), 10);
          const flick2 = Math.pow(Math.max(0, Math.sin(t * 0.47 + ph + 1.4)), 12);
          dz = side * 0.42 * flick + side * 0.30 * flick2;
          dx = -0.10 * flick + 0.05 * Math.sin(t * 0.5 + i);
          dy = side * 0.12 * Math.sin(t * 0.4 + i * 1.7) * 0.4;
        } else {
          const bob = gait.id === 'gallop'
            ? 0.07 * Math.sin(TAU * (state.phase - 0.1) + i * 0.5)
            : 0.035 * Math.sin(TAU * (gait.id === 'walk' ? 2 : 2) * state.phase + i * 0.8);
          dx += bob;
          dz = side * 0.03 * Math.sin(TAU * state.phase + i * 1.2);
        }
        _e.set(dx, dy, dz);
        _q.setFromEuler(_e);
        ear.quaternion.copy(ear.userData.restQuat).multiply(_q);
      }
    }
  }

  /* Pose exactly at rest (used before first update / when loading). */
  function applyRest() {
    rig.root.position.set(0, 0, 0);
    B.pelvis.rotation.set(0, 0, 0);
    B.spine.rotation.set(0, 0, 0);
    B.chest.rotation.set(0, 0, 0);
    B.neck1.rotation.set(0, 0, 0);
    B.neck2.rotation.set(0, 0, 0);
    B.head.rotation.set(0, 0, 0);
    for (let i = 1; i <= 5; i++) B['tail' + i].rotation.set(0, 0, 0);
    for (const k of LEG_KEYS) {
      const b = iks[k].bones;
      for (const bone of b) bone.rotation.set(0, 0, 0);
    }
    for (const ear of ears) ear.quaternion.copy(ear.userData.restQuat);
  }

  return {
    state, iks, gaits: GAITS,
    setGait, setPlaying, setTempo, reset, update, applyRest,
    get gait() { return state.gait; },
    get playing() { return state.playing; },
    get tempo() { return state.tempo; },
  };
}
