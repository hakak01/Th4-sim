// Loads the anatomy bundle (meshes, skin weights, distance volumes) exported from Z-Anatomy.
import * as THREE from 'three';

// Files are gzip-compressed; if the server already decompressed them, use the bytes as they are.
async function gunzip(url, onProgress) {
  const res = await fetch(url);
  if (!res.ok) throw new Error('Could not load ' + url + ' (' + res.status + ')');
  // data files are gzip-compressed binary stored as base64 text
  const txt = (await res.text()).trim();
  const bin = atob(txt); const u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  let buf = u8.buffer;
  const b = new Uint8Array(buf, 0, 2);
  if (b[0] === 0x1f && b[1] === 0x8b) buf = await new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  if (onProgress) onProgress();
  return buf;
}

export async function loadAssets(base, progress) {
  const man = await (await fetch(base + 'manifest.json')).json();
  let done = 0; const total = man.leg ? 6 : 5;
  const tick = (t) => { done++; progress && progress(done / total, t); };
  const [anat, vf, vh, vs, fat, legb] = await Promise.all([
    gunzip(base + 'anat.txt', () => tick('Anatomy meshes')),
    gunzip(base + 'vol_femur.txt', () => tick('Femur volume')),
    gunzip(base + 'vol_hip.txt', () => tick('Pelvis volume')),
    gunzip(base + 'vol_sacrum.txt', () => tick('Sacrum volume')),
    gunzip(base + 'skinfat.txt', () => tick('Skin')),
    man.leg ? gunzip(base + man.leg.file, () => tick('Leg and foot bones')) : null,
  ]);
  const lo = man.lo, hi = man.hi;
  const meshes = {};
  for (const m of man.meshes) {
    const q = new Uint16Array(anat, m.pos[0], m.nv * 3);
    const pos = new Float32Array(m.nv * 3);
    for (let i = 0; i < m.nv; i++) for (let k = 0; k < 3; k++) pos[i * 3 + k] = lo[k] + (q[i * 3 + k] / 65535) * (hi[k] - lo[k]);
    const idx = m.i32 ? new Uint32Array(anat, m.idx[0], m.nf * 3) : new Uint16Array(anat, m.idx[0], m.nf * 3);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setIndex(new THREE.BufferAttribute(m.i32 ? new Uint32Array(idx) : new Uint16Array(idx), 1));
    const w = new Uint8Array(anat, m.w[0], m.nv * 2);
    g.setAttribute('skw', new THREE.BufferAttribute(new Uint8Array(w), 2, true));
    if (m.ins) g.setAttribute('ins', new THREE.BufferAttribute(new Uint8Array(new Uint8Array(anat, m.ins[0], m.nv)), 1, true));
    else g.setAttribute('ins', new THREE.BufferAttribute(new Uint8Array(m.nv), 1, true));
    if (m.reg) g.setAttribute('reg', new THREE.BufferAttribute(new Uint8Array(new Uint8Array(anat, m.reg[0], m.nv)), 1, true));
    if (m.key === 'skin') {
      const f = new Uint8Array(fat);
      const fa = new Float32Array(m.nv); for (let i = 0; i < m.nv; i++) fa[i] = f[i] / 4000; // metres
      g.setAttribute('fat', new THREE.BufferAttribute(fa, 1));
    }
    g.computeVertexNormals();
    g.computeBoundingSphere();
    meshes[m.key] = { geom: g, group: m.group, nv: m.nv };
  }
  // bones below the knee (tibia, fibula, patella, foot): rigid, they move with the tibia (the patella has its own matrix)
  if (man.leg && legb) {
    const { lo: l0, hi: h0 } = man.leg;
    for (const m of man.leg.meshes) {
      const q = new Uint16Array(legb, m.pos[0], m.pos[1]);
      const pos = new Float32Array(q.length);
      for (let i = 0; i < q.length; i++) { const k = i % 3; pos[i] = l0[k] + (q[i] / 65535) * (h0[k] - l0[k]); }
      const idx = m.i32 ? new Uint32Array(legb, m.idx[0], m.idx[1]) : new Uint16Array(legb, m.idx[0], m.idx[1]);
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      g.setIndex(new THREE.BufferAttribute(m.i32 ? new Uint32Array(idx) : new Uint16Array(idx), 1));
      const w = new Uint8Array(m.nv * 2); if (m.key !== 'patella') for (let i = 0; i < m.nv; i++) w[i * 2 + 1] = 255;
      g.setAttribute('skw', new THREE.BufferAttribute(w, 2, true));
      g.setAttribute('ins', new THREE.BufferAttribute(new Uint8Array(m.nv), 1, true));
      g.computeVertexNormals(); g.computeBoundingSphere();
      meshes[m.key] = { geom: g, group: 'bone', nv: m.nv, parts: m.parts };
    }
  }
  const vols = {};
  for (const [k, buf] of [['femur', vf], ['hip', vh], ['sacrum', vs]]) {
    const meta = man.volumes[k];
    vols[k] = { ...meta, data: new Int8Array(buf) };
  }
  return { man, meshes, vols, L: man.landmarks };
}

// Trilinear sample of an int8 distance volume (metres). p in body frame.
export function sampleVol(v, x, y, z) {
  const [nx, ny, nz] = v.shape; const h = v.h;
  let fx = (x - v.lo[0]) / h, fy = (y - v.lo[1]) / h, fz = (z - v.lo[2]) / h;
  if (fx < 0 || fy < 0 || fz < 0 || fx > nx - 1.001 || fy > ny - 1.001 || fz > nz - 1.001) return 0.03;
  const ix = Math.floor(fx), iy = Math.floor(fy), iz = Math.floor(fz);
  const tx = fx - ix, ty = fy - iy, tz = fz - iz;
  const d = v.data, sx = 1, sy = nx, sz = nx * ny;
  const i0 = ix + iy * sy + iz * sz;
  const c000 = d[i0], c100 = d[i0 + sx], c010 = d[i0 + sy], c110 = d[i0 + sx + sy];
  const c001 = d[i0 + sz], c101 = d[i0 + sx + sz], c011 = d[i0 + sy + sz], c111 = d[i0 + sx + sy + sz];
  const c00 = c000 + (c100 - c000) * tx, c10 = c010 + (c110 - c010) * tx, c01 = c001 + (c101 - c001) * tx, c11 = c011 + (c111 - c011) * tx;
  const c0 = c00 + (c10 - c00) * ty, c1 = c01 + (c11 - c01) * ty;
  return (c0 + (c1 - c0) * tz) * v.step;
}

export function volTexture(v) {
  const [nx, ny, nz] = v.shape;
  const u = new Uint8Array(v.data.length);
  for (let i = 0; i < u.length; i++) u[i] = v.data[i] + 128;
  const t = new THREE.Data3DTexture(u, nx, ny, nz);
  t.format = THREE.RedFormat; t.type = THREE.UnsignedByteType;
  t.minFilter = THREE.LinearFilter; t.magFilter = THREE.LinearFilter;
  t.wrapS = t.wrapT = t.wrapR = THREE.ClampToEdgeWrapping;
  t.unpackAlignment = 1; t.needsUpdate = true;
  return t;
}
