import { surfaceNets, clamp } from '../js/horse/sdf.js';
import { buildHorseSDF } from '../js/horse/anatomy.js';
import fs from 'node:fs';
import path from 'node:path';

const h = parseFloat(process.argv[2] || '0.011');
const out = process.argv[3] || 'assets/horse.bin';

console.log(`building horse at ${h} m/voxel ...`);
const t0 = performance.now();
const built = buildHorseSDF();
const sdf = built.evalSDF;
const bounds = { min: [-0.48, -0.01, -1.25], max: [0.48, 2.02, 1.60] };
const mesh = surfaceNets(sdf, bounds, h, {
  onProgress: (p) => {
    if (Math.floor(p * 10) !== Math.floor((p - 0.001) * 10)) process.stdout.write(`${Math.floor(p * 100)}% `);
  },
});
const t1 = performance.now();

const vc = mesh.positions.length / 3;
const ic = mesh.indices.length;
const pos = mesh.positions;
const nrm = mesh.normals;

/* ---- baked ambient occlusion ------------------------------------- */
const ao = new Uint8Array(vc);
const hemi = [];
for (let i = 0; i < 6; i++) {
  const a = i * Math.PI * 2 / 6;
  hemi.push([Math.cos(a), Math.sin(a)]);
}
const steps = [0.018, 0.04, 0.075, 0.12, 0.18];
const weights = [1.0, 0.75, 0.5, 0.32, 0.18];
for (let v = 0; v < vc; v++) {
  const i = v * 3;
  const x = pos[i], y = pos[i + 1], z = pos[i + 2];
  const nx = nrm[i], ny = nrm[i + 1], nz = nrm[i + 2];

  // tangent frame
  let tx, ty, tz;
  if (Math.abs(ny) < 0.9) { tx = -nz; ty = 0; tz = nx; } else { tx = 0; ty = nz; tz = -ny; }
  const tl = Math.hypot(tx, ty, tz) || 1; tx /= tl; ty /= tl; tz /= tl;
  const bx = ny * tz - nz * ty, by = nz * tx - nx * tz, bz = nx * ty - ny * tx;

  // normal-direction crevice term
  let occ = 0;
  for (let s = 0; s < steps.length; s++) {
    const hs = steps[s];
    const d = sdf(x + nx * hs, y + ny * hs, z + nz * hs);
    occ += Math.max(0, hs - d) * weights[s];
  }
  let aoN = clamp(1 - 5.2 * occ, 0, 1);

  // hemisphere occlusion from nearby geometry
  let blocked = 0;
  for (let k = 0; k < 6; k++) {
    const c = hemi[k][0], s = hemi[k][1];
    const dx = nx * 0.62 + (tx * c + bx * s) * 0.78;
    const dy = ny * 0.62 + (ty * c + by * s) * 0.78;
    const dz = nz * 0.62 + (tz * c + bz * s) * 0.78;
    const d = sdf(x + dx * 0.10, y + dy * 0.10, z + dz * 0.10);
    if (d < 0.02) blocked += Math.min(1, (0.02 - d) / 0.03 + 0.5);
  }
  const aoH = 1 - blocked / 6 * 0.85;
  ao[v] = Math.round(clamp(aoN * 0.65 + aoH * 0.35, 0, 1) * 255);
}
const t2 = performance.now();

/* ---- binary: magic EQH1, version 2 ------------------------------- */
const positions = Buffer.from(mesh.positions.buffer, mesh.positions.byteOffset, mesh.positions.byteLength);
const normalsI16 = Buffer.alloc(vc * 6);
for (let i = 0; i < vc * 3; i++) {
  normalsI16.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(mesh.normals[i] * 32767))), i * 2);
}
const aoBuf = Buffer.from(ao.buffer, ao.byteOffset, ao.byteLength);
const indices = Buffer.from(mesh.indices.buffer, mesh.indices.byteOffset, mesh.indices.byteLength);

const head = Buffer.alloc(48);
head.write('EQH1', 0, 'ascii');
head.writeUInt32LE(2, 4); // version
head.writeUInt32LE(vc, 8);
head.writeUInt32LE(ic, 12);
head.writeFloatLE(bounds.min[0], 16);
head.writeFloatLE(bounds.min[1], 20);
head.writeFloatLE(bounds.min[2], 24);
head.writeFloatLE(bounds.max[0], 28);
head.writeFloatLE(bounds.max[1], 32);
head.writeFloatLE(bounds.max[2], 36);

let off = 48 + positions.length + normalsI16.length + aoBuf.length;
const pad = (4 - (off % 4)) % 4;
const data = Buffer.concat([head, positions, normalsI16, aoBuf, Buffer.alloc(pad), indices]);
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, data);
console.log(`\nverts ${vc}  tris ${ic / 3}  size ${(data.length / 1048576).toFixed(2)} MB  mesh ${((t1 - t0) / 1000).toFixed(1)}s  ao ${((t2 - t1) / 1000).toFixed(1)}s -> ${out}`);
