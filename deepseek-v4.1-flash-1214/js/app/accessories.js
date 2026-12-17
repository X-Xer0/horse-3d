/* Procedural accessories: hooves, eyes with lids, ears and whiskers.
   Everything is parented to the relevant rig bone so it follows the pose. */

import * as THREE from 'three';
import { HORSE } from '../horse/anatomy.js';
import { clamp } from '../horse/sdf.js';

const V3 = (a) => new THREE.Vector3(a[0], a[1], a[2]);
const HEX = (h) => new THREE.Color(h);

/* ------------------------------------------------------------------ */
/*  Hooves                                                             */
/* ------------------------------------------------------------------ */

/* Hoof wall profile: [t from ground(0) to coronet(1), rx, rz].
   The wall flares gently toward the bearing edge and tucks inward at the
   top so the hoof grows out of the pastern instead of sitting on it like
   a cup.  A smaller "roll" ring underneath rounds the ground edge. */
const HOOF_PROFILE = [
  [0.00, 0.0500, 0.0605],
  [0.07, 0.0522, 0.0635],
  [0.35, 0.0510, 0.0620],
  [0.65, 0.0488, 0.0590],
  [0.86, 0.0458, 0.0548],
  [0.96, 0.0430, 0.0505],
  [1.00, 0.0406, 0.0472],
];
function hoofProfile(t) {
  const K = HOOF_PROFILE;
  if (t <= 0) return [K[0][1], K[0][2]];
  for (let i = 0; i < K.length - 1; i++) {
    if (t <= K[i + 1][0]) {
      const u = (t - K[i][0]) / (K[i + 1][0] - K[i][0]);
      const e = u * u * (3 - 2 * u);
      return [K[i][1] + (K[i + 1][1] - K[i][1]) * e, K[i][2] + (K[i + 1][2] - K[i][2]) * e];
    }
  }
  return [K[K.length - 1][1], K[K.length - 1][2]];
}

function buildHoofGeometry(palette, height = 0.124, radial = 44, rows = 18) {
  const pos = [], col = [], idx = [];
  const hornDark = HEX(palette.hoof).multiplyScalar(0.48);
  const hornMid = HEX(palette.hoof).lerp(HEX(palette.hoofLight), 0.22);
  const hornLight = HEX(palette.hoofLight);
  const c = new THREE.Color();

  for (let j = 0; j <= rows; j++) {
    const t = j / rows;                         // 0 = ground, 1 = coronet
    const y = 0.004 + t * height;
    const [rx, rz] = hoofProfile(t);
    for (let i = 0; i < radial; i++) {
      const a = (i / radial) * Math.PI * 2;
      const ca = Math.cos(a), sa = Math.sin(a);
      // squarer, longer toe (+Z); narrower, tucked heel (-Z)
      const toe = Math.max(0, sa);
      const heel = Math.max(0, -sa);
      const xShape = 1 + 0.075 * Math.pow(toe, 1.8) - 0.13 * Math.pow(heel, 1.9);
      const zShape = 1 + 0.10 * Math.pow(toe, 1.9) - 0.11 * Math.pow(heel, 2.0);
      const zc = 0.002 + 0.004 * (1 - t);
      const x = ca * rx * xShape;
      const z = zc + sa * rz * zShape;
      pos.push(x, y, z);

      // dark warm horn: growth streaks running down the wall, a slightly
      // paler periople band just under the coronet, and a dirt-darkened
      // bearing edge near the ground
      const streak = 0.5 + 0.5 * Math.sin(a * 11 + Math.sin(a * 3.0) * 1.7 + t * 1.4);
      const fine = 0.5 + 0.5 * Math.sin(a * 27 - t * 2.0 + Math.sin(a * 5.0));
      const wallBand = Math.sin(Math.PI * clamp(t * 0.88 + 0.08, 0, 1));
      const periople = Math.exp(-(((t - 0.955) / 0.055) ** 2));
      c.copy(hornMid).lerp(hornLight, (0.10 + 0.28 * streak + 0.07 * fine) * (0.42 + 0.58 * wallBand) + 0.30 * periople);
      c.lerp(hornDark, 0.46 * Math.pow(1 - t, 1.6) + 0.08 * streak);
      col.push(c.r, c.g, c.b);
    }
  }
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < radial; i++) {
      const a = j * radial + i, b = j * radial + (i + 1) % radial;
      const cc = (j + 1) * radial + i, d = (j + 1) * radial + (i + 1) % radial;
      idx.push(a, d, b, a, cc, d);
    }
  }
  // sole cap (faces down, dark) and a rounded dome cap at the top that
  // disappears inside the pastern
  const soleColor = hornDark.clone().multiplyScalar(0.5);
  const soleCenter = pos.length / 3;
  pos.push(0, 0.004, 0.008); col.push(soleColor.r, soleColor.g, soleColor.b);
  for (let i = 0; i < radial; i++) idx.push(soleCenter, i, (i + 1) % radial);

  const topStart = rows * radial;
  const [trx, trz] = hoofProfile(1);
  // two extra rings curving over the coronet into the pastern
  let prevStart = topStart;
  for (const [fy, fx, fz, yy] of [[1.0, 0.86, 0.86, height + 0.006], [0.72, 0.48, 0.48, height + 0.010]]) {
    const start = pos.length / 3;
    for (let i = 0; i < radial; i++) {
      const a = (i / radial) * Math.PI * 2;
      pos.push(Math.cos(a) * trx * fx, 0.004 + yy, 0.002 + Math.sin(a) * trz * fz);
      c.copy(hornMid).lerp(hornDark, 0.35);
      col.push(c.r, c.g, c.b);
    }
    for (let i = 0; i < radial; i++) {
      const a = prevStart + i, b = prevStart + (i + 1) % radial;
      const cc = start + i, d = start + (i + 1) % radial;
      idx.push(a, d, b, a, cc, d);
    }
    prevStart = start;
  }
  const topCenter = pos.length / 3;
  pos.push(0, 0.004 + height + 0.011, 0.002); col.push(hornDark.r, hornDark.g, hornDark.b);
  for (let i = 0; i < radial; i++) idx.push(topCenter, prevStart + (i + 1) % radial, prevStart + i);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

export function buildHooves(rig, palette) {
  const mat = new THREE.MeshPhysicalMaterial({
    vertexColors: true,
    roughness: 0.62,
    metalness: 0.0,
    clearcoat: 0.10,
    clearcoatRoughness: 0.5,
    sheen: 0.10,
    sheenRoughness: 0.6,
    sheenColor: HEX(palette.hoofLight).multiplyScalar(0.4),
    envMapIntensity: 0.4,
  });
  const geo = buildHoofGeometry(palette);
  const meshes = [];
  const L = HORSE.legChains;
  for (const [key, name] of [['fl', 'fl_hoof'], ['fr', 'fr_hoof'], ['hl', 'hl_hoof'], ['hr', 'hr_hoof']]) {
    const foot = L[key][4];
    const bone = rig.byName[name];
    const pivot = rig.pivot[name];
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = `hoof_${key}`;
    // mesh origin sits on the ground directly under the hoof bone; the wall
    // rises to wrap the bottom of the pastern so there is no visible seam
    mesh.position.set(foot[0] - pivot[0], -pivot[1] + 0.001, foot[2] - pivot[2] + 0.002);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    bone.add(mesh);
    meshes.push(mesh);
  }
  return {
    meshes, material: mat,
    recolor(p) {
      const next = buildHoofGeometry(p);
      for (const m of meshes) m.geometry = next;
      geo.dispose();
      mat.sheenColor.set(p.hoofLight).multiplyScalar(0.4);
    },
  };
}

/* ------------------------------------------------------------------ */
/*  Eyes                                                               */
/* ------------------------------------------------------------------ */

function makeEyeTexture(side) {
  const w = 512, h = 256;
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  const g = cv.getContext('2d');
  // Very dark brown-black surround: horses show almost no white sclera.
  g.fillStyle = '#0a0706';
  g.fillRect(0, 0, w, h);
  const bg = g.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, 'rgba(34,24,18,0.45)');
  bg.addColorStop(0.5, 'rgba(14,9,7,0.18)');
  bg.addColorStop(1, 'rgba(3,2,2,0.5)');
  g.fillStyle = bg; g.fillRect(0, 0, w, h);

  // u=0.5 is +X, u=0/1 is -X on THREE.SphereGeometry.
  const centers = side > 0 ? [256] : [0, 512];
  let seed = side > 0 ? 91 : 47;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const R = 56;

  for (const cx of centers) {
    // Deep brown iris — mostly dark, with a warm amber ring caught by the
    // light just outside the pupil.
    const rg = g.createRadialGradient(cx, 128, 3, cx, 128, R);
    rg.addColorStop(0.0, '#070403');
    rg.addColorStop(0.26, '#1c0e08');
    rg.addColorStop(0.46, '#3a1e0e');
    rg.addColorStop(0.62, '#4d2a13');
    rg.addColorStop(0.76, '#2a160c');
    rg.addColorStop(0.90, '#120a06');
    rg.addColorStop(1.0, '#060403');
    g.fillStyle = rg;
    g.beginPath(); g.arc(cx, 128, R, 0, Math.PI * 2); g.fill();

    // radial iris fibres
    g.save();
    g.beginPath(); g.arc(cx, 128, R - 3, 0, Math.PI * 2); g.clip();
    g.lineWidth = 1.05;
    for (let i = 0; i < 150; i++) {
      const a = rnd() * Math.PI * 2, r0 = 20 + rnd() * 9, r1 = 32 + rnd() * 18;
      g.strokeStyle = rnd() > 0.42 ? 'rgba(138,84,44,0.24)' : 'rgba(8,5,3,0.42)';
      g.beginPath();
      g.moveTo(cx + Math.cos(a) * r0, 128 + Math.sin(a) * r0);
      g.lineTo(cx + Math.cos(a) * r1, 128 + Math.sin(a) * r1);
      g.stroke();
    }
    g.restore();

    // large horizontal pupil
    g.fillStyle = '#020202';
    g.beginPath(); g.ellipse(cx, 128, 33, 12, 0, 0, Math.PI * 2); g.fill();
    g.strokeStyle = 'rgba(12,8,6,0.75)'; g.lineWidth = 2.4;
    g.beginPath(); g.ellipse(cx, 128, 35, 14, 0, 0, Math.PI * 2); g.stroke();

    // heavy limbal ring blends the iris into the dark surround
    g.strokeStyle = 'rgba(5,3,3,0.97)'; g.lineWidth = 9;
    g.beginPath(); g.arc(cx, 128, R - 2.5, 0, Math.PI * 2); g.stroke();

    // faint painted soft-box reflection on the upper iris
    g.save();
    g.translate(cx - 15, 111);
    g.rotate(-0.55);
    g.fillStyle = 'rgba(255,246,230,0.30)';
    g.beginPath(); g.ellipse(0, 0, 7.0, 3.2, 0, 0, Math.PI * 2); g.fill();
    g.restore();
    g.fillStyle = 'rgba(255,244,224,0.12)';
    g.beginPath(); g.ellipse(cx + 13, 141, 3.0, 1.8, 0.3, 0, Math.PI * 2); g.fill();
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = 4;
  return tex;
}

export function buildEyes(rig, palette, head) {
  const group = new THREE.Group();
  group.name = 'eyes';
  const headBone = rig.byName.head;
  const poll = HORSE.poll;
  const r = 0.024;
  const sphere = new THREE.SphereGeometry(r, 48, 32);
  const eyeRimColor = HEX(palette.eyeRim);
  // Lids are matte, very dark skin: they should frame the eye, never glint.
  const lidMat = new THREE.MeshStandardMaterial({
    color: eyeRimColor.clone().multiplyScalar(0.55),
    roughness: 0.82,
    metalness: 0,
    envMapIntensity: 0.18,
  });
  // Lids are swept tubes in the eye's local frame (+X outward for side +1).
  const makeLid = (side, upper) => {
    const pts = [];
    const n = 14;
    for (let k = 0; k <= n; k++) {
      const a = (k / n) * Math.PI;
      const sinA = Math.sin(a), cosA = Math.cos(a);
      let x, y, z;
      if (upper) {
        z = 0.0268 * cosA - 0.0012;
        y = -0.0032 + 0.0242 * sinA;
        x = side * (0.0072 + 0.0088 * sinA);
      } else {
        z = -0.0258 * cosA - 0.0004;
        y = -0.0038 - 0.0198 * sinA;
        x = side * (0.0064 + 0.0064 * sinA);
      }
      pts.push(new THREE.Vector3(x, y, z));
    }
    const curve = new THREE.CatmullRomCurve3(pts);
    return new THREE.TubeGeometry(curve, 28, upper ? 0.0042 : 0.0030, 8, false);
  };

  for (const side of [-1, 1]) {
    const tex = makeEyeTexture(side);
    const eyeMat = new THREE.MeshPhysicalMaterial({
      map: tex,
      roughness: 0.18,
      metalness: 0.0,
      clearcoat: 0.85,
      clearcoatRoughness: 0.07,
      envMapIntensity: 0.5,
      specularIntensity: 0.5,
    });
    const piece = new THREE.Group();
    piece.name = side > 0 ? 'eye_l' : 'eye_r';
    // Set into the socket so only a modest lens of the orb shows.
    const c = head.local(side * 0.085, 0.036, 0.197);
    piece.position.set(c[0] - poll[0], c[1] - poll[1], c[2] - poll[2]);
    // Gaze slightly forward of a pure side-facing eye.
    piece.rotation.y = -side * 0.36;

    const orb = new THREE.Mesh(sphere, eyeMat);
    orb.scale.set(0.82, 0.96, 1.05);
    orb.castShadow = false;
    piece.add(orb);

    const lid = new THREE.Mesh(makeLid(side, true), lidMat);
    lid.castShadow = false;
    piece.add(lid);
    const low = new THREE.Mesh(makeLid(side, false), lidMat);
    low.castShadow = false;
    piece.add(low);

    group.add(piece);
  }
  headBone.add(group);
  return {
    group, material: lidMat,
    recolor(p) {
      lidMat.color.set(p.eyeRim).multiplyScalar(0.55);
    },
  };
}

/* ------------------------------------------------------------------ */
/*  Ears                                                               */
/* ------------------------------------------------------------------ */

function buildEarGeometry(length, palette) {
  const rows = 16, radial = 14;
  const pos = [], col = [], idx = [];
  const outer = HEX(palette.body);
  const outerLight = HEX(palette.light);
  const outerDark = HEX(palette.dark);
  const inner = HEX(palette.innerEar);
  const tip = HEX(palette.points).lerp(outerDark, 0.35);
  const tmp = new THREE.Color();

  for (let j = 0; j <= rows; j++) {
    const t = j / rows;
    const env = Math.pow(Math.sin(Math.PI * Math.pow(t, 0.70)), 0.85);
    const w = 0.050 * env + 0.004 * (1 - t);
    const th = 0.021 * Math.pow(Math.sin(Math.PI * Math.pow(t, 0.82)), 0.75) + 0.002 * (1 - t);
    const cup = 0.016 * Math.pow(Math.sin(Math.PI * t), 0.7);
    const bendBack = -0.024 * t * t;
    for (let i = 0; i < radial; i++) {
      const a = (i / radial) * Math.PI * 2;
      const ca = Math.cos(a), sa = Math.sin(a);
      // front half (+Z local) is dished into a cupped opening
      const front = Math.max(0, sa);
      const back = Math.max(0, -sa);
      const x = ca * w * (1 - 0.22 * front * front);
      let z = th * (back - front * 0.55) - cup * front * front * (1 - 0.3 * ca * ca);
      z += bendBack + 0.006 * t;
      pos.push(x, t * length, z);

      // outer coat with darker edges and tip
      const edge = Math.abs(ca);
      tmp.copy(outer).lerp(outerLight, Math.max(0, -sa) * 0.35 + 0.15 * Math.sin(t * 6 + ca * 2));
      tmp.lerp(outerDark, 0.35 * edge * edge + 0.25 * t);
      if (t > 0.7) tmp.lerp(tip, (t - 0.7) / 0.3 * 0.75);
      // inner ear skin
      const innerMix = Math.pow(front, 1.35) * (1 - 0.45 * edge * edge) * (1 - Math.pow(t, 2.2) * 0.55);
      tmp.lerp(inner, innerMix * 0.9);
      col.push(tmp.r, tmp.g, tmp.b);
    }
  }
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < radial; i++) {
      const a = j * radial + i, b = j * radial + (i + 1) % radial;
      const c = (j + 1) * radial + i, d = (j + 1) * radial + (i + 1) % radial;
      idx.push(a, d, b, a, c, d);
    }
  }
  // close the base
  const bc = pos.length / 3;
  pos.push(0, 0, 0); col.push(outerDark.r, outerDark.g, outerDark.b);
  for (let i = 0; i < radial; i++) idx.push(bc, i, (i + 1) % radial);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

export function buildEars(rig, palette) {
  const mat = new THREE.MeshPhysicalMaterial({
    vertexColors: true,
    roughness: 0.64,
    metalness: 0,
    sheen: 0.55,
    sheenRoughness: 0.45,
    sheenColor: HEX(palette.sheen),
    clearcoat: 0.08,
    envMapIntensity: 0.7,
    side: THREE.DoubleSide,
  });
  const headBone = rig.byName.head;
  const poll = HORSE.poll;
  const pivots = [];
  const meshes = [];
  let geo = buildEarGeometry(HORSE.ears[0].length, palette);
  HORSE.ears.forEach((ear, i) => {
    const dir = V3(ear.dir).normalize();
    const pivot = new THREE.Group();
    pivot.name = i === 0 ? 'ear_l' : 'ear_r';
    pivot.position.set(ear.base[0] - poll[0], ear.base[1] - poll[1], ear.base[2] - poll[2]);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
    pivot.quaternion.copy(q);
    pivot.userData.restQuat = q.clone();
    pivot.userData.side = i === 0 ? 1 : -1;
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    pivot.add(mesh);
    headBone.add(pivot);
    pivots.push(pivot);
    meshes.push(mesh);
  });
  return {
    pivots, meshes, material: mat,
    recolor(p) {
      const next = buildEarGeometry(HORSE.ears[0].length, p);
      for (const m of meshes) m.geometry = next;
      geo.dispose();
      geo = next;
      mat.sheenColor.set(p.sheen);
    },
  };
}

/* ------------------------------------------------------------------ */
/*  Whiskers (subtle hairs on the muzzle and chin)                     */
/* ------------------------------------------------------------------ */

export function buildWhiskers(rig, sdf, head) {
  const pos = [], col = [];
  const poll = HORSE.poll;
  const light = HEX('#d9cbb8');
  const dark = HEX('#241a14');
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const inside = (lx, ly, lz) => { const w = head.local(lx, ly, lz); return sdf(w[0], w[1], w[2]) <= 0; };
  const push = (p, c) => {
    pos.push(p[0] - poll[0], p[1] - poll[1], p[2] - poll[2]);
    col.push(c.r, c.g, c.b);
  };
  const c = new THREE.Color();
  const snapSide = (side, lx, ly, lz) => {
    // move inward toward x = 0 until inside the head surface
    for (let i = 0; i < 20; i++) {
      if (inside(lx, ly, lz)) return [lx, ly, lz];
      lx -= side * 0.004;
    }
    return null;
  };
  const snapUp = (lx, ly, lz) => {
    for (let i = 0; i < 20; i++) {
      if (inside(lx, ly, lz)) return [lx, ly, lz];
      ly += 0.004;
    }
    return null;
  };

  for (const side of [-1, 1]) {
    // muzzle whiskers fanning outward
    for (let i = 0; i < 12; i++) {
      const lz = 0.555 + rnd() * 0.065;
      const ly = -0.045 + rnd() * 0.055;
      let lx = side * (0.072 + 0.006 * rnd());
      const root = snapSide(side, lx, ly, lz);
      if (!root) continue;
      [lx] = [root[0]];
      const dx = side * (0.45 + rnd() * 0.5);
      const dy = -0.12 + rnd() * 0.35;
      const dz = -0.15 + rnd() * 0.35;
      const len = 0.032 + rnd() * 0.035;
      const shade = 0.55 + rnd() * 0.4;
      c.copy(dark).lerp(light, shade);
      const p0 = head.local(lx, ly, lz);
      const p1 = head.local(lx + dx * len * 0.5, ly + dy * len * 0.5, lz + dz * len * 0.5);
      const p2 = head.local(lx + dx * len, ly + dy * len - 0.012 * len / 0.05, lz + dz * len);
      push(p0, c.clone().multiplyScalar(0.75)); push(p1, c);
      push(p1, c); push(p2, c.clone().multiplyScalar(0.85));
    }
    // long chin / jaw whiskers
    for (let i = 0; i < 5; i++) {
      const lz = 0.44 + rnd() * 0.12;
      const ly = -0.092 + rnd() * 0.012;
      let lx = side * (0.045 + rnd() * 0.03);
      const root = snapUp(lx, ly, lz);
      if (!root) continue;
      [lx] = [root[0]];
      const y0 = root[1];
      const len = 0.04 + rnd() * 0.05;
      const shade = 0.4 + rnd() * 0.3;
      c.copy(dark).lerp(light, shade);
      const p0 = head.local(lx, y0, lz);
      const p1 = head.local(lx + side * 0.2 * len, y0 - 0.55 * len, lz + 0.15 * len);
      const p2 = head.local(lx + side * 0.25 * len, y0 - 0.95 * len, lz + 0.1 * len);
      push(p0, c.clone().multiplyScalar(0.75)); push(p1, c);
      push(p1, c); push(p2, c.clone().multiplyScalar(0.85));
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  const mat = new THREE.LineBasicMaterial({
    vertexColors: true, transparent: true, opacity: 0.42, depthWrite: false,
  });
  const lines = new THREE.LineSegments(geo, mat);
  lines.name = 'whiskers';
  lines.frustumCulled = false;
  rig.byName.head.add(lines);
  return lines;
}
