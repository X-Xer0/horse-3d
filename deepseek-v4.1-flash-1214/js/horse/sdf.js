/* ------------------------------------------------------------------
   Signed-distance-field horse anatomy + surface-nets mesher.
   Coordinate system: +Z toward the head, +Y up, +X to the horse's left.
   Ground plane is y = 0.  Units are metres.
   ------------------------------------------------------------------ */

export function clamp(x, a, b) {
  return x < a ? a : x > b ? b : x;
}

export function smoothstep(a, b, x) {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}

/* Polynomial smooth minimum — blends two distance fields. */
export function smin(a, b, k) {
  const h = clamp(0.5 + 0.5 * (b - a) / k, 0, 1);
  return b * (1 - h) + a * h - k * h * (1 - h);
}

/* Exact signed distance to a tapered capsule (round cone). */
export function sdRoundCone(px, py, pz, ax, ay, az, bx, by, bz, r1, r2) {
  const bax = bx - ax, bay = by - ay, baz = bz - az;
  const l2 = bax * bax + bay * bay + baz * baz;
  const rr = r1 - r2;
  const a2 = l2 - rr * rr;
  const il2 = 1 / l2;
  const pax = px - ax, pay = py - ay, paz = pz - az;
  const y = pax * bax + pay * bay + paz * baz;
  const z = y - l2;
  const xx = pax * l2 - bax * y;
  const xy = pay * l2 - bay * y;
  const xz = paz * l2 - baz * y;
  const x2 = xx * xx + xy * xy + xz * xz;
  const y2 = y * y * l2;
  const z2 = z * z * l2;
  const k = Math.sign(rr) * rr * rr * x2;
  if (Math.sign(z) * a2 * z2 > k) return Math.sqrt(x2 + z2) * il2 - r2;
  if (Math.sign(y) * a2 * y2 < k) return Math.sqrt(x2 + y2) * il2 - r1;
  return (Math.sqrt(x2 * a2 * il2) + y * rr) * il2 - r1;
}

/* Approximate signed distance to an oriented ellipsoid. */
export function sdEllipsoid(px, py, pz, cx, cy, cz, rx, ry, rz, m) {
  let dx = px - cx, dy = py - cy, dz = pz - cz;
  if (m) {
    const x = m[0] * dx + m[1] * dy + m[2] * dz;
    const y = m[3] * dx + m[4] * dy + m[5] * dz;
    const z = m[6] * dx + m[7] * dy + m[8] * dz;
    dx = x; dy = y; dz = z;
  }
  const ax = dx / rx, ay = dy / ry, az = dz / rz;
  const k0 = Math.sqrt(ax * ax + ay * ay + az * az);
  const bx = dx / (rx * rx), by = dy / (ry * ry), bz = dz / (rz * rz);
  const k1 = Math.sqrt(bx * bx + by * by + bz * bz);
  if (k1 === 0) return -Math.min(rx, ry, rz);
  return (k0 * (k0 - 1)) / k1;
}

/* Build a 3x3 world->local rotation whose local +Z points along dir. */
export function axesForDirection(dir, upHint = [0, 1, 0]) {
  let [zx, zy, zz] = dir;
  const zl = Math.hypot(zx, zy, zz) || 1;
  zx /= zl; zy /= zl; zz /= zl;

  // local X = up x z, then orthogonalise; keeps width lateral.
  let x = upHint[1] * zz - upHint[2] * zy;
  let y = upHint[2] * zx - upHint[0] * zz;
  let z = upHint[0] * zy - upHint[1] * zx;
  let xl = Math.hypot(x, y, z);
  if (xl < 1e-5) {
    x = 1; y = 0; z = 0;
    xl = 1;
  }
  x /= xl; y /= xl; z /= xl;

  // local Y = z x x
  const yx = zy * z - zz * y;
  const yy = zz * x - zx * z;
  const yz = zx * y - zy * x;

  // rows are local axes (world -> local)
  return [x, y, z, yx, yy, yz, zx, zy, zz];
}

export function vec(a, b, t) {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

export function add(a, b) {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

export function mul(a, s) {
  return [a[0] * s, a[1] * s, a[2] * s];
}

export function normalize(a) {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
}

/* Catmull-Rom interpolation of four scalar samples. */
export function catmullRom(p0, p1, p2, p3, t) {
  const t2 = t * t, t3 = t2 * t;
  return 0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
}

/* ------------------------------------------------------------------
   Lofted volume #1: elliptical cross-sections swept along Z.
   rows: [z, centreY, halfWidth, halfHeight], sorted by z.
   The zero-set is exactly the lofted surface; rounded end caps are
   added with cap0 / cap1 lengths.
   ------------------------------------------------------------------ */
export function makeAxialLoft(rows, cap0 = 0.06, cap1 = 0.06) {
  const n = rows.length;
  const zmin = rows[0][0], zmax = rows[n - 1][0];

  // precompute uniform lookup by z index for fast segment search
  const seg = (z) => {
    let i = 0;
    // linear scan is fine: n is small
    while (i < n - 2 && rows[i + 1][0] < z) i++;
    return i;
  };

  return (x, y, z) => {
    const zc = z < zmin ? zmin : z > zmax ? zmax : z;
    const i = seg(zc);
    const r1 = rows[i], r2 = rows[i + 1];
    const r0 = rows[Math.max(0, i - 1)], r3 = rows[Math.min(n - 1, i + 2)];
    const t = (zc - r1[0]) / (r2[0] - r1[0] || 1);
    const cy = catmullRom(r0[1], r1[1], r2[1], r3[1], t);
    const rx = Math.max(0.004, catmullRom(r0[2], r1[2], r2[2], r3[2], t));
    const ry = Math.max(0.004, catmullRom(r0[3], r1[3], r2[3], r3[3], t));
    const dx = x / rx;
    const dy = (y - cy) / ry;
    let q2 = dx * dx + dy * dy;
    if (z < zmin) {
      const dz = (zmin - z) / cap0;
      q2 += dz * dz;
    } else if (z > zmax) {
      const dz = (z - zmax) / cap1;
      q2 += dz * dz;
    }
    const q = Math.sqrt(q2);
    return (q - 1) * Math.min(rx, ry);
  };
}

/* ------------------------------------------------------------------
   Lofted volume #2: elliptical cross-sections swept along a smooth
   Catmull-Rom centreline in the sagittal plane (x = 0).
   ctrl: [[x,y,z], ...] (x ignored); widths/depths: half-extents per
   control point.  The closest centreline point is found globally over
   every segment, so the field stays smooth on tilted cross-sections
   (a z-indexed guess fails there).  Rounded ellipsoidal end caps are
   added beyond the two end planes.
   ------------------------------------------------------------------ */
export function makeCurveLoft(ctrl, widths, depths, opts = {}) {
  const { cap0 = 0.05, cap1 = 0.06 } = opts;
  const m = ctrl.length;
  const nseg = m - 1;

  const cr = (a0, a1, a2, a3) => [
    0.5 * (2 * a1),
    0.5 * (-a0 + a2),
    0.5 * (2 * a0 - 5 * a1 + 4 * a2 - a3),
    0.5 * (-a0 + 3 * a1 - 3 * a2 + a3),
  ];
  const segs = [];
  for (let i = 0; i < nseg; i++) {
    const p0 = ctrl[Math.max(0, i - 1)], p1 = ctrl[i], p2 = ctrl[i + 1], p3 = ctrl[Math.min(m - 1, i + 2)];
    const w0 = widths[Math.max(0, i - 1)], w1 = widths[i], w2 = widths[i + 1], w3 = widths[Math.min(m - 1, i + 2)];
    const d0 = depths[Math.max(0, i - 1)], d1 = depths[i], d2 = depths[i + 1], d3 = depths[Math.min(m - 1, i + 2)];
    segs.push({
      y: cr(p0[1], p1[1], p2[1], p3[1]),
      z: cr(p0[2], p1[2], p2[2], p3[2]),
      w: cr(w0, w1, w2, w3),
      d: cr(d0, d1, d2, d3),
    });
  }
  const ev = (c, u) => c[0] + u * (c[1] + u * (c[2] + u * c[3]));
  const evD = (c, u) => c[1] + u * (2 * c[2] + u * 3 * c[3]);
  const evDD = (c, u) => 2 * c[2] + u * 6 * c[3];

  const end = (sg, u) => {
    const ty = evD(sg.y, u), tz = evD(sg.z, u);
    const l = Math.hypot(ty, tz) || 1;
    return { y: ev(sg.y, u), z: ev(sg.z, u), ty: ty / l, tz: tz / l };
  };
  const S0 = end(segs[0], 0), S1 = end(segs[nseg - 1], 1);

  // Closest point on one segment.  d/du |P-C(u)|^2 = -2 g(u), with
  // g(u) = (P - C(u)) . C'(u).  On an outward-bent piece the stationary
  // point can be a maximum, so we first bracket the local minimum with a
  // few coarse samples and only then polish g(u) = 0 with guarded Newton.
  const NSUB = 6;
  const project = (px, py, pz, i) => {
    const gy = segs[i].y, gz = segs[i].z;
    const evalAt = (u) => {
      const cy = ev(gy, u), cz = ev(gz, u);
      const ry = py - cy, rz = pz - cz;
      return { d2: px * px + ry * ry + rz * rz, cy, cz };
    };
    const evalG = (u) => {
      const cy = ev(gy, u), cz = ev(gz, u);
      const ty = evD(gy, u), tz = evD(gz, u);
      const ay = evDD(gy, u), az = evDD(gz, u);
      const ry = py - cy, rz = pz - cz;
      return { g: ry * ty + rz * tz, gp: -(ty * ty + tz * tz) + ry * ay + rz * az, cy, cz };
    };
    let bu = 0, bd = 1e30;
    for (let k = 0; k <= NSUB; k++) {
      const u = k / NSUB;
      const e = evalAt(u);
      if (e.d2 < bd) { bd = e.d2; bu = u; }
    }
    const step = 1 / NSUB;
    const gu = evalG(bu);
    let u;
    if (Math.abs(gu.g) < 1e-10) {
      u = bu;
    } else {
      // g > 0 => distance still decreasing to the right; walk that way
      // until g changes sign (bracketing a local minimum) or an end is hit.
      let a, b, ga, gb;
      if (gu.g > 0) {
        a = bu; ga = gu.g;
        b = Math.min(1, bu + step); gb = evalG(b).g;
        while (gb > 0 && b < 1) { a = b; ga = gb; b = Math.min(1, b + step); gb = evalG(b).g; }
        if (gb >= 0) u = 1;            // decreasing all the way to the end
      } else {
        b = bu; gb = gu.g;
        a = Math.max(0, bu - step); ga = evalG(a).g;
        while (ga < 0 && a > 0) { b = a; gb = ga; a = Math.max(0, a - step); ga = evalG(a).g; }
        if (ga <= 0) u = 0;            // decreasing all the way to the start
      }
      if (u === undefined) {
        // ga > 0 > gb: interior local minimum
        u = 0.5 * (a + b);
        for (let it = 0; it < 14; it++) {
          const d = evalG(u);
          if (d.g > 0) { a = u; ga = d.g; } else { b = u; gb = d.g; }
          if (b - a < 1e-6 || Math.abs(d.g) < 1e-9) break;
          let nu = Math.abs(d.gp) > 1e-12 ? u - d.g / d.gp : 0.5 * (a + b);
          if (!(nu > a && nu < b)) nu = 0.5 * (a + b);
          if (Math.abs(nu - u) < 1e-7) { u = nu; break; }
          u = nu;
        }
      }
    }
    const e = evalAt(u);
    return { d2: e.d2, u };
  };

  const sdf = (px, py, pz) => {
    let bSeg = 0, bU = 0, bD2 = 1e30;
    for (let i = 0; i < nseg; i++) {
      const pr = project(px, py, pz, i);
      if (pr.d2 < bD2) { bD2 = pr.d2; bSeg = i; bU = pr.u; }
    }
    const sg = segs[bSeg];
    const u = bU;
    const cy = ev(sg.y, u), cz = ev(sg.z, u);
    const ty = evD(sg.y, u), tz = evD(sg.z, u);
    const tl = Math.hypot(ty, tz) || 1;
    // in-plane normal pointing up/back
    let ny = tz / tl, nz = -ty / tl;
    if (ny < 0) { ny = -ny; nz = -nz; }
    const w = Math.max(0.004, ev(sg.w, u));
    const d = Math.max(0.004, ev(sg.d, u));

    const lx = px;
    const ly = (py - cy) * ny + (pz - cz) * nz;
    let q2 = (lx / w) * (lx / w) + (ly / d) * (ly / d);

    // rounded caps only when the nearest centreline point is an endpoint
    if (bSeg === 0 && bU === 0) {
      const dS = (py - S0.y) * S0.ty + (pz - S0.z) * S0.tz;
      if (dS < 0) q2 += (dS / cap0) * (dS / cap0);
    } else if (bSeg === nseg - 1 && bU === 1) {
      const dE = (py - S1.y) * S1.ty + (pz - S1.z) * S1.tz;
      if (dE > 0) q2 += (dE / cap1) * (dE / cap1);
    }
    return (Math.sqrt(q2) - 1) * Math.min(w, d);
  };
  sdf.segs = segs; sdf._projectSeg = project; sdf._nseg = nseg;
  return sdf;
}

/* ------------------------------------------------------------------
   Surface nets
   ------------------------------------------------------------------ */

export function surfaceNets(sdf, bounds, h, opts = {}) {
  const { onProgress = null } = opts;
  const nx = Math.ceil((bounds.max[0] - bounds.min[0]) / h) + 1;
  const ny = Math.ceil((bounds.max[1] - bounds.min[1]) / h) + 1;
  const nz = Math.ceil((bounds.max[2] - bounds.min[2]) / h) + 1;
  const field = new Float32Array(nx * ny * nz);
  const idx = (i, j, k) => i + nx * (j + ny * k);

  for (let k = 0; k < nz; k++) {
    const z = bounds.min[2] + k * h;
    for (let j = 0; j < ny; j++) {
      const y = bounds.min[1] + j * h;
      let o = nx * (j + ny * k);
      for (let i = 0; i < nx; i++) {
        field[o + i] = sdf(bounds.min[0] + i * h, y, z);
      }
    }
    if (onProgress && k % 12 === 0) onProgress(k / nz);
  }

  const cx = nx - 1, cy = ny - 1, cz = nz - 1;
  const cellVert = new Int32Array(cx * cy * cz).fill(-1);
  const cellIdx = (i, j, k) => i + cx * (j + cy * k);
  const positions = [];
  const edges = [
    [0, 1], [2, 3], [4, 5], [6, 7],
    [0, 2], [1, 3], [4, 6], [5, 7],
    [0, 4], [1, 5], [2, 6], [3, 7],
  ];
  // corner offsets, index bits: x=1, y=2, z=4
  const co = [
    [0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0],
    [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1],
  ];

  for (let k = 0; k < cz; k++) {
    for (let j = 0; j < cy; j++) {
      for (let i = 0; i < cx; i++) {
        const v = [];
        for (let c = 0; c < 8; c++) v[c] = field[idx(i + co[c][0], j + co[c][1], k + co[c][2])];
        let mask = 0;
        for (let c = 0; c < 8; c++) if (v[c] < 0) mask |= 1 << c;
        if (mask === 0 || mask === 255) continue;
        let sx = 0, sy = 0, sz = 0, count = 0;
        for (let e = 0; e < 12; e++) {
          const a = edges[e][0], b = edges[e][1];
          if ((v[a] < 0) !== (v[b] < 0)) {
            const t = v[a] / (v[a] - v[b]);
            sx += co[a][0] + (co[b][0] - co[a][0]) * t;
            sy += co[a][1] + (co[b][1] - co[a][1]) * t;
            sz += co[a][2] + (co[b][2] - co[a][2]) * t;
            count++;
          }
        }
        const vi = positions.length / 3;
        positions.push(
          bounds.min[0] + (i + sx / count) * h,
          bounds.min[1] + (j + sy / count) * h,
          bounds.min[2] + (k + sz / count) * h,
        );
        cellVert[cellIdx(i, j, k)] = vi;
      }
    }
    if (onProgress && k % 10 === 0) onProgress(k / cz);
  }

  // Emit quads around every sign-changing grid edge.
  const indices = [];
  const quad = (a, b, c, d, flip) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    if (flip) indices.push(a, c, b, a, d, c);
    else indices.push(a, b, c, a, c, d);
  };

  for (let k = 0; k < cz; k++) {
    for (let j = 0; j < cy; j++) {
      for (let i = 0; i < cx; i++) {
        const v0 = field[idx(i, j, k)];
        // x edge
        if (i + 1 < nx) {
          const v1 = field[idx(i + 1, j, k)];
          if ((v0 < 0) !== (v1 < 0) && j > 0 && k > 0) {
            const a = cellVert[cellIdx(i, j - 1, k - 1)];
            const b = cellVert[cellIdx(i, j, k - 1)];
            const c = cellVert[cellIdx(i, j, k)];
            const d = cellVert[cellIdx(i, j - 1, k)];
            quad(a, b, c, d, v0 < 0);
          }
        }
        // y edge
        if (j + 1 < ny) {
          const v1 = field[idx(i, j + 1, k)];
          if ((v0 < 0) !== (v1 < 0) && i > 0 && k > 0) {
            const a = cellVert[cellIdx(i - 1, j, k - 1)];
            const b = cellVert[cellIdx(i - 1, j, k)];
            const c = cellVert[cellIdx(i, j, k)];
            const d = cellVert[cellIdx(i, j, k - 1)];
            quad(a, b, c, d, v0 < 0);
          }
        }
        // z edge
        if (k + 1 < nz) {
          const v1 = field[idx(i, j, k + 1)];
          if ((v0 < 0) !== (v1 < 0) && i > 0 && j > 0) {
            const a = cellVert[cellIdx(i - 1, j - 1, k)];
            const b = cellVert[cellIdx(i, j - 1, k)];
            const c = cellVert[cellIdx(i, j, k)];
            const d = cellVert[cellIdx(i - 1, j, k)];
            quad(a, b, c, d, v0 < 0);
          }
        }
      }
    }
  }

  const pos = new Float32Array(positions);
  // Project vertices onto the true isosurface (two Newton steps).
  const eps = h * 0.15;
  const grad = (x, y, z, out) => {
    out[0] = sdf(x + eps, y, z) - sdf(x - eps, y, z);
    out[1] = sdf(x, y + eps, z) - sdf(x, y - eps, z);
    out[2] = sdf(x, y, z + eps) - sdf(x, y, z - eps);
    out[3] = 2 * eps;
  };
  const g = [0, 0, 0, 1];
  const normals = new Float32Array(pos.length);
  for (let i = 0; i < pos.length; i += 3) {
    let x = pos[i], y = pos[i + 1], z = pos[i + 2];
    for (let it = 0; it < 2; it++) {
      const d = sdf(x, y, z);
      grad(x, y, z, g);
      const gl2 = g[0] * g[0] + g[1] * g[1] + g[2] * g[2];
      if (gl2 > 1e-12) {
        let step = (d / gl2);
        // limit to half a voxel to stay inside the cell
        const maxStep = 0.7 * h;
        const len = Math.hypot(g[0], g[1], g[2]) || 1;
        const dx = (g[0] / len) * step, dy = (g[1] / len) * step, dz = (g[2] / len) * step;
        const dl = Math.hypot(dx, dy, dz);
        const s = dl > maxStep ? maxStep / dl : 1;
        x -= dx * s; y -= dy * s; z -= dz * s;
      }
    }
    pos[i] = x; pos[i + 1] = y; pos[i + 2] = z;
    grad(x, y, z, g);
    const l = Math.hypot(g[0], g[1], g[2]) || 1;
    normals[i] = g[0] / l;
    normals[i + 1] = g[1] / l;
    normals[i + 2] = g[2] / l;
  }

  // Make winding consistent with outward normals.
  let score = 0;
  for (let t = 0; t < indices.length; t += 3) {
    const a = indices[t] * 3, b = indices[t + 1] * 3, c = indices[t + 2] * 3;
    const e1x = pos[b] - pos[a], e1y = pos[b + 1] - pos[a + 1], e1z = pos[b + 2] - pos[a + 2];
    const e2x = pos[c] - pos[a], e2y = pos[c + 1] - pos[a + 1], e2z = pos[c + 2] - pos[a + 2];
    const nx = e1y * e2z - e1z * e2y;
    const ny = e1z * e2x - e1x * e2z;
    const nz = e1x * e2y - e1y * e2x;
    const vnx = normals[a] + normals[b] + normals[c];
    const vny = normals[a + 1] + normals[b + 1] + normals[c + 1];
    const vnz = normals[a + 2] + normals[b + 2] + normals[c + 2];
    score += nx * vnx + ny * vny + nz * vnz;
  }
  if (score < 0) {
    for (let t = 0; t < indices.length; t += 3) {
      const tmp = indices[t + 1];
      indices[t + 1] = indices[t + 2];
      indices[t + 2] = tmp;
    }
  }

  return {
    positions: pos,
    normals,
    indices: new Uint32Array(indices),
    bounds: { min: bounds.min, max: bounds.max, nx, ny, nz, h },
  };
}
