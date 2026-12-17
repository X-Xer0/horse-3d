/* EQH1 binary mesh loader (version 2, with baked ambient occlusion). */

export async function loadHorseAsset(url, onProgress) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Could not load horse asset (${res.status})`);
  const total = Number(res.headers.get('content-length')) || 0;
  if (!res.body?.getReader || !total) {
    const buf = await res.arrayBuffer();
    onProgress?.(1);
    return parseHorseAsset(buf);
  }
  const reader = res.body.getReader();
  const chunks = [];
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    received += value.length;
    onProgress?.(Math.min(1, received / total));
  }
  const buf = new Uint8Array(received);
  let at = 0;
  for (const c of chunks) { buf.set(c, at); at += c.length; }
  return parseHorseAsset(buf.buffer);
}

export function parseHorseAsset(buffer) {
  const dv = new DataView(buffer);
  const magic = String.fromCharCode(dv.getUint8(0), dv.getUint8(1), dv.getUint8(2), dv.getUint8(3));
  if (magic !== 'EQH1') throw new Error('Invalid horse asset');
  const version = dv.getUint32(4, true);
  const vertexCount = dv.getUint32(8, true);
  const indexCount = dv.getUint32(12, true);
  const bounds = {
    min: [dv.getFloat32(16, true), dv.getFloat32(20, true), dv.getFloat32(24, true)],
    max: [dv.getFloat32(28, true), dv.getFloat32(32, true), dv.getFloat32(36, true)],
  };
  let off = 48;
  const positions = new Float32Array(buffer.slice(off, off + vertexCount * 12));
  off += vertexCount * 12;
  const normalsRaw = new Int16Array(buffer.slice(off, off + vertexCount * 6));
  off += vertexCount * 6;
  const normals = new Float32Array(vertexCount * 3);
  for (let i = 0; i < normals.length; i++) normals[i] = normalsRaw[i] / 32767;
  let ao = null;
  if (version >= 2) {
    ao = new Uint8Array(buffer.slice(off, off + vertexCount));
    off += vertexCount;
  }
  off = (off + 3) & ~3;
  const indices = new Uint32Array(buffer.slice(off, off + indexCount * 4));
  return { positions, normals, ao, indices, vertexCount, indexCount, bounds, version };
}
