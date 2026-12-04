// Builds assets/legbones.txt (tibia, fibula, patella and the bones of the foot) from the Frac-sim-vr bone files.
// Both projects use the Z-Anatomy / BodyParts3D frame, so the bones land on our femur without any fitting.
// Usage: npm i @gltf-transform/core @gltf-transform/extensions draco3dgltf
//        node tools/legbones.mjs /path/to/Frac-sim-vr
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import draco3d from 'draco3dgltf';
import fs from 'fs'; import zlib from 'zlib';
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'draco3d.decoder': await draco3d.createDecoderModule() });
async function meshes(file) {
  const doc = await io.read(file); const out = [];
  for (const node of doc.getRoot().listNodes()) {
    const m = node.getMesh(); if (!m) continue;
    const M = node.getWorldMatrix();
    for (const p of m.listPrimitives()) {
      const pa = p.getAttribute('POSITION').getArray(); const ia = p.getIndices().getArray();
      const pos = new Float32Array(pa.length);
      for (let i = 0; i < pa.length; i += 3) {
        const x = pa[i], y = pa[i+1], z = pa[i+2];
        const X = M[0]*x+M[4]*y+M[8]*z+M[12], Y = M[1]*x+M[5]*y+M[9]*z+M[13], Z = M[2]*x+M[6]*y+M[10]*z+M[14];
        pos[i] = X; pos[i+1] = -Z; pos[i+2] = Y; // glTF (x, up, front) -> body (x left, y posterior, z up)
      }
      out.push({ name: node.getName() || m.getName(), pos, idx: Array.from(ia) });
    }
  }
  return out;
}
const SRC = (process.argv[2] || '../Frac-sim-vr') + '/assets/';
const OUT = new URL('../assets/', import.meta.url).pathname;
const thigh = await meshes(SRC + 'thigh_right/bones.glb');
const leg = await meshes(SRC + 'leg_right/bones.glb');
const foot = await meshes(SRC + 'foot_right/bones.glb');
const pick = (list, f) => list.filter(m => f(m.name));
const groups = {
  tibia: pick(leg, n => n === 'Tibia.r'),
  fibula: pick(leg, n => n === 'Fibula.r'),
  patella: pick(thigh, n => n === 'Patella.r'),
  foot: [...pick(leg, n => n === 'Talus.r'), ...pick(foot, n => !['Tibia.r', 'Fibula.r', 'Talus.r'].includes(n))],
};
// shared quantisation box
const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
for (const g of Object.values(groups)) for (const m of g) for (let i = 0; i < m.pos.length; i += 3) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], m.pos[i + k]); hi[k] = Math.max(hi[k], m.pos[i + k]); }
for (let k = 0; k < 3; k++) { lo[k] -= 0.001; hi[k] += 0.001; }
const chunks = []; let off = 0; const out = [];
const push = (ta) => { const b = Buffer.from(ta.buffer, ta.byteOffset, ta.byteLength); const at = off; chunks.push(b); off += b.length; if (off % 4) { const pad = 4 - off % 4; chunks.push(Buffer.alloc(pad)); off += pad; } return [at, ta.length]; };
for (const [key, list] of Object.entries(groups)) {
  // merge the primitives; parts = vertex ranges per named bone (both primitives of a bone are next to each other)
  const P = [], I = [], parts = []; let nv = 0;
  for (const m of list) {
    const name = m.name.replace(/\.r$/, '').replace(/finger of foot/, 'toe').replace(/ bone$/, '');
    const last = parts[parts.length - 1];
    if (last && last.name === name) last.v1 = nv + m.pos.length / 3; else parts.push({ name, v0: nv, v1: nv + m.pos.length / 3 });
    for (const v of m.pos) P.push(v); for (const i of m.idx) I.push(i + nv); nv += m.pos.length / 3;
  }
  const q = new Uint16Array(P.length); for (let i = 0; i < P.length; i++) { const k = i % 3; q[i] = Math.round((P[i] - lo[k]) / (hi[k] - lo[k]) * 65535); }
  const i32 = nv > 65535; const idx = i32 ? new Uint32Array(I) : new Uint16Array(I);
  const pos = push(q), ix = push(idx);
  out.push({ key, nv, nf: I.length / 3, pos, idx: ix, i32, parts: parts.length > 1 ? parts : undefined });
  console.log(key, nv, I.length / 3, parts.length);
}
const bin = Buffer.concat(chunks);
const gz = zlib.gzipSync(bin, { level: 9 });
fs.writeFileSync(OUT + 'legbones.txt', gz.toString('base64'));
const man = JSON.parse(fs.readFileSync(OUT + 'manifest.json', 'utf8'));
man.leg = { file: 'legbones.txt', lo, hi, meshes: out, source: 'Frac-sim-vr assets/{thigh,leg,foot}_right/bones.glb (BodyParts3D 3.0 bones fitted to Z-Anatomy)' };
fs.writeFileSync(OUT + 'manifest.json', JSON.stringify(man));
console.log('bytes', bin.length, 'gz', gz.length);
