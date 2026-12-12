// Converts the Tilly glTF model into the small mesh file the engine reads.
// Run after the model changes:
//   MESHOPT=/path/to/node_modules/meshoptimizer/index.js node site/tools/tilly-mesh.mjs
// Output (little endian): "TLY1", vertex count, triangle count, part count
// (int32 each); 8 material colours (sRGB bytes, 4 each); a pivot per part
// (float32 x3); vertices (int16 x3 in 1/8192 units, int8 normal x3, one byte
// part<<4 | material); triangles (uint16 x3).
import fs from 'node:fs';
import path from 'node:path';
const { MeshoptDecoder, MeshoptSimplifier } = await import(process.env.MESHOPT || 'meshoptimizer');
await MeshoptDecoder.ready; await MeshoptSimplifier.ready;
const site = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const glb = fs.readFileSync(path.join(site, 'img/tilly3d/tilly.glb'));
const jl = glb.readUInt32LE(12);
const g = JSON.parse(glb.subarray(20, 20 + jl).toString());
const bin = glb.subarray(20 + jl + 8);
const RATIO = +(process.env.RATIO || 0.3);

// buffer views, decoded from meshopt when compressed
const views = g.bufferViews.map((v) => {
  const m = v.extensions?.EXT_meshopt_compression;
  if (!m) return bin.subarray(v.byteOffset || 0, (v.byteOffset || 0) + v.byteLength);
  const out = new Uint8Array(m.count * m.byteStride);
  MeshoptDecoder.decodeGltfBuffer(out, m.count, m.byteStride, bin.subarray(m.byteOffset || 0, (m.byteOffset || 0) + m.byteLength), m.mode, m.filter);
  return out;
});
const SIZE = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 }, NC = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
function read(i) {
  const a = g.accessors[i], v = g.bufferViews[a.bufferView], data = views[a.bufferView];
  const n = NC[a.type], cs = SIZE[a.componentType];
  const stride = v.extensions?.EXT_meshopt_compression?.byteStride || v.byteStride || n * cs;
  const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const out = new Float32Array(a.count * n);
  for (let k = 0; k < a.count; k++) for (let c = 0; c < n; c++) {
    const o = (a.byteOffset || 0) + k * stride + c * cs;
    let x;
    switch (a.componentType) {
      case 5120: x = dv.getInt8(o); if (a.normalized) x = Math.max(x / 127, -1); break;
      case 5121: x = dv.getUint8(o); if (a.normalized) x /= 255; break;
      case 5122: x = dv.getInt16(o, true); if (a.normalized) x = Math.max(x / 32767, -1); break;
      case 5123: x = dv.getUint16(o, true); if (a.normalized) x /= 65535; break;
      case 5125: x = dv.getUint32(o, true); break;
      default: x = dv.getFloat32(o, true);
    }
    out[k * n + c] = x;
  }
  return out;
}

// 4x4 column-major matrices
const mul = (a, b) => { const o = new Array(16).fill(0); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) for (let k = 0; k < 4; k++) o[j * 4 + i] += a[k * 4 + i] * b[j * 4 + k]; return o; };
function trs(n) {
  if (n.matrix) return n.matrix;
  const [x, y, z, w] = n.rotation || [0, 0, 0, 1], [sx, sy, sz] = n.scale || [1, 1, 1], [tx, ty, tz] = n.translation || [0, 0, 0];
  return [(1 - 2 * (y * y + z * z)) * sx, 2 * (x * y + z * w) * sx, 2 * (x * z - y * w) * sx, 0,
    2 * (x * y - z * w) * sy, (1 - 2 * (x * x + z * z)) * sy, 2 * (y * z + x * w) * sy, 0,
    2 * (x * z + y * w) * sz, 2 * (y * z - x * w) * sz, (1 - 2 * (x * x + y * y)) * sz, 0, tx, ty, tz, 1];
}
const ap = (m, p, w = 1) => [m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12] * w, m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13] * w, m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14] * w];

const PARTS = { AntennaL: 1, AntennaR: 2, HandL: 3, HandR: 4, FootL: 5, FootR: 6 };
const pivots = Array.from({ length: 7 }, () => [0, 0, 0]);
const verts = [], tris = [];
let before = 0;
function walk(ni, parent, part) {
  const n = g.nodes[ni], m = mul(parent, trs(n));
  if (PARTS[n.name] !== undefined) { part = PARTS[n.name]; pivots[part] = ap(m, [0, 0, 0]); }
  if (n.mesh !== undefined) for (const pr of g.meshes[n.mesh].primitives) {
    const pos = read(pr.attributes.POSITION), nor = read(pr.attributes.NORMAL), idx = read(pr.indices);
    const nv = pos.length / 3;
    const wp = new Float32Array(nv * 3);
    for (let k = 0; k < nv; k++) wp.set(ap(m, [pos[k * 3], pos[k * 3 + 1], pos[k * 3 + 2]]), k * 3);
    const ii = Uint32Array.from(idx);
    before += ii.length / 3;
    const target = Math.max(36, Math.floor(ii.length * RATIO / 3) * 3);
    const [si] = MeshoptSimplifier.simplify(ii, wp, 3, target, 0.02, []);
    const remap = new Map();
    for (const k of si) if (!remap.has(k)) {
      remap.set(k, verts.length);
      const nn = ap(m, [nor[k * 3], nor[k * 3 + 1], nor[k * 3 + 2]], 0), l = Math.hypot(...nn) || 1;
      verts.push({ p: [wp[k * 3], wp[k * 3 + 1], wp[k * 3 + 2]], n: nn.map(v => v / l), part, mat: pr.material || 0 });
    }
    for (let k = 0; k < si.length; k++) tris.push(remap.get(si[k]));
  }
  for (const c of n.children || []) walk(c, m, part);
}
const I = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
for (const r of g.scenes[0].nodes) walk(r, I, 0);

const lin2s = (c) => Math.round(255 * (c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055));
const nT = tris.length / 3;
const buf = Buffer.alloc(16 + 32 + 7 * 12 + verts.length * 10 + tris.length * 2);
let o = 0;
buf.write('TLY1', 0); o = 4;
buf.writeInt32LE(verts.length, o); o += 4; buf.writeInt32LE(nT, o); o += 4; buf.writeInt32LE(7, o); o += 4;
for (let k = 0; k < 8; k++) { const c = g.materials[k]?.pbrMetallicRoughness?.baseColorFactor || [1, 1, 1]; buf[o++] = lin2s(c[0]); buf[o++] = lin2s(c[1]); buf[o++] = lin2s(c[2]); buf[o++] = 255; }
for (const p of pivots) for (const v of p) { buf.writeFloatLE(v, o); o += 4; }
for (const v of verts) {
  for (const c of v.p) { buf.writeInt16LE(Math.round(c * 8192), o); o += 2; }
  for (const c of v.n) { buf.writeInt8(Math.round(c * 127), o); o += 1; }
  buf[o++] = (v.part << 4) | v.mat;
}
for (const t of tris) { buf.writeUInt16LE(t, o); o += 2; }
fs.writeFileSync(path.join(site, 'img/tilly3d/tilly.bin'), buf);
const ys = verts.map(v => v.p[1]);
console.log(JSON.stringify({ trianglesBefore: before, triangles: nT, vertices: verts.length, bytes: buf.length, minY: Math.min(...ys).toFixed(2), maxY: Math.max(...ys).toFixed(2), pivots: pivots.map(p => p.map(v => +v.toFixed(2))) }));
