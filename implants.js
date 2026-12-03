// Generic implants (no brand), instruments and the femoral canal fit model.
import * as THREE from 'three';
import { sampleVol } from './assets.js';

const D2R = Math.PI / 180;
export const NECK_ANGLE = 132; // stem neck-shaft angle (deg)

// Tapered-wedge uncemented stem sizes 1..12 (metres)
export function stemSize(k) {
  return {
    k,
    L: (110 + 5 * k) / 1000,
    w0: (8.0 + 0.6 * k) / 1000,    // proximal half-width (ML) below the medial flare
    wl0: (8.0 + 0.6 * k) / 1000,   // lateral half-width at the shoulder
    w1: (3.0 + 0.35 * k) / 1000,   // half-width at the tip
    F: (5.0 + 0.4 * k) / 1000,     // medial (calcar) flare at the shoulder
    t0: (4.5 + 0.2 * k) / 1000,    // proximal AP half-thickness (flat wedge)
    t1: (3.0 + 0.15 * k) / 1000,   // distal AP half-thickness
    off: (34 + 0.5 * k) / 1000,    // standard offset: head centre to stem axis
  };
}
export function stemUniforms(sz, chimney = 0.03) {
  return { A: new THREE.Vector4(sz.L, sz.w0, sz.w1, sz.F), B: new THREE.Vector4(sz.t0, sz.t1, chimney, sz.wl0) };
}
// stem-frame neck base and head centre
export function headCentreStem(sz, highOffset, headLen) {
  const ba = (180 - NECK_ANGLE) * D2R; // neck angle from the proximal axis
  const dir = new THREE.Vector3(Math.sin(ba), Math.cos(ba), 0);
  const base = new THREE.Vector3(sz.w0 * 0.2, 0.020, 0); // neck rises from the proximal block, 20 mm above the medial shoulder
  const off = sz.off + (highOffset ? 0.006 : 0);
  const len = (off - base.x) / Math.sin(ba) + headLen;
  return { base, dir, centre: base.clone().addScaledVector(dir, len), len };
}

// Femur cortex thickness model (matches shader): thin in metaphysis, thick in diaphysis.
export function cortexT(p, LTz) {
  return 0.0016 + (0.0055 - 0.0016) * smooth(LTz + 0.005, LTz - 0.06, p.z);
}
function smooth(a, b, x) { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); }

// sample points on the stem body surface (stem frame)
export function stemSamples(sz) {
  const pts = [];
  for (let s = 0.004; s <= sz.L; s += 0.004) {
    const u = s / sz.L; const w = sz.w0 + (sz.w1 - sz.w0) * u; const wl = sz.wl0 + (sz.w1 - sz.wl0) * u; const e = sz.F * Math.exp(-s / 0.015); const t = sz.t0 + (sz.t1 - sz.t0) * u;
    // rounded (superellipse) cross-section, centred between the lateral and medial borders
    const cx = (w + e - wl) / 2, hw = (w + e + wl) / 2;
    for (let i = 0; i < 20; i++) {
      const a = (i / 20) * Math.PI * 2; const c = Math.cos(a), sn = Math.sin(a);
      pts.push(new THREE.Vector3(cx + Math.sign(c) * Math.pow(Math.abs(c), 0.5) * hw, -s, Math.sign(sn) * Math.pow(Math.abs(sn), 0.5) * t));
    }
  }
  pts.push(new THREE.Vector3(0, -sz.L, 0));
  return pts;
}

// Stem frame (stem -> femur rest) from axis direction, medial direction and shoulder point.
export function stemFrame(up, med, O) {
  const x = med.clone().sub(up.clone().multiplyScalar(med.dot(up))).normalize();
  const y = up.clone().normalize();
  const z = new THREE.Vector3().crossVectors(x, y);
  return new THREE.Matrix4().makeBasis(x, y, z).setPosition(O);
}

// Canal fit: push the broach down its axis until it grips the endosteal cortex.
// Returns depth (m, + = deeper than reference), max interference, perforation flag.
// How deep a broach (or stem) goes before it is stable. It stops when its proximal (metaphyseal) part grips the
// endosteal cortex by about 1 mm. The distal part, which the canal guides, only stops it if it is driven a full
// 3 mm into the cortex (a badly misaligned broach): small angle errors make the tip scrape the cortex, not jam.
export function seatBroach(vol, LTz, sz, frameAt, opts = {}) {
  const samples = stemSamples(sz);
  const grip = opts.grip ?? 0.001, distalJam = opts.jam ?? 0.003;
  let best = null;
  for (let d = -0.02; d <= 0.04; d += 0.001) {
    const M = frameAt(d);
    let maxI = -1, maxP = -1, maxD = -1, perf = 0, tipPerf = 0;
    const p = new THREE.Vector3();
    for (let i = 0; i < samples.length; i++) {
      p.copy(samples[i]).applyMatrix4(M);
      if (opts.skip && opts.skip(p)) continue;
      const sd = sampleVol(vol, p.x, p.y, p.z);
      const I = sd + cortexT(p, LTz);
      if (I > maxI) maxI = I;
      if (-samples[i].y < sz.L * 0.55) { if (I > maxP) maxP = I; } else if (I > maxD) maxD = I;
      if (sd > -0.0003) { perf++; if (-samples[i].y > sz.L * 0.6) tipPerf++; }
    }
    best = { d, maxI, maxP, maxD, perf, tipPerf, M };
    if (maxP >= grip || maxD >= distalJam) return { ...best, seated: true, jammed: maxP < grip };
  }
  return { ...best, seated: false };
}

// how much of a stem at frame M lies in or through the cortex (for perforation warnings)
export function stemContact(vol, LTz, sz, M) {
  const samples = stemSamples(sz); const p = new THREE.Vector3(); let perf = 0, tipPerf = 0, maxI = -1;
  for (const s of samples) { p.copy(s).applyMatrix4(M); const sd = sampleVol(vol, p.x, p.y, p.z); maxI = Math.max(maxI, sd + cortexT(p, LTz)); if (sd > -0.0003) { perf++; if (-s.y > sz.L * 0.6) tipPerf++; } }
  return { perf, tipPerf, maxI };
}

// ---------- meshes ----------
const metal = () => new THREE.MeshStandardMaterial({ color: 0xc9ced3, metalness: 0.92, roughness: 0.22 });
const titan = () => new THREE.MeshStandardMaterial({ color: 0xa8a49a, metalness: 0.8, roughness: 0.55 });
export function stemMesh(sz, highOffset, headLen, headD, opts = {}) {
  const g = new THREE.Group();
  // lofted body: rounded rectangle sections
  const rings = [], N = 28; const S = Math.ceil(sz.L / 0.004) + 1;
  const pos = [];
  for (let j = 0; j < S; j++) {
    const s = Math.min(sz.L, j * 0.004); const u = s / sz.L;
    const w = sz.w0 + (sz.w1 - sz.w0) * u; const wl = sz.wl0 + (sz.w1 - sz.wl0) * u; const e = sz.F * Math.exp(-s / 0.015); const t = sz.t0 + (sz.t1 - sz.t0) * u;
    const cx = (w + e - wl) / 2, hw = (w + e + wl) / 2;
    for (let i = 0; i < N; i++) {
      const a = (i / N) * Math.PI * 2; const cxs = Math.cos(a), sns = Math.sin(a);
      // superellipse-ish rounded rect
      const px = cx + Math.sign(cxs) * Math.pow(Math.abs(cxs), 0.5) * hw;
      const pz = Math.sign(sns) * Math.pow(Math.abs(sns), 0.5) * t;
      pos.push(px, -s, pz);
    }
  }
  const idx = [];
  for (let j = 0; j < S - 1; j++) for (let i = 0; i < N; i++) {
    const a = j * N + i, b = j * N + (i + 1) % N, c = (j + 1) * N + i, d = (j + 1) * N + (i + 1) % N; idx.push(a, b, c, b, d, c);
  }
  // caps
  const top = pos.length / 3; pos.push(sz.F / 2, 0, 0); const bot = top + 1; pos.push(0, -sz.L - 0.004, 0);
  for (let i = 0; i < N; i++) { idx.push(top, (i + 1) % N, i); idx.push(bot, (S - 1) * N + i, (S - 1) * N + (i + 1) % N); }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setIndex(idx); geo.computeVertexNormals();
  const body = new THREE.Mesh(geo, opts.broach ? new THREE.MeshStandardMaterial({ color: 0x8b9096, metalness: 0.85, roughness: 0.45 }) : titan());
  g.add(body);
  // proximal block between the shoulder and the neck base
  {
    const w = sz.w0 + sz.F * 0.6, wl = sz.wl0; const blk = new THREE.Mesh(new THREE.BoxGeometry(w + wl, 0.021, sz.t0 * 1.7), body.material);
    blk.position.set((w - wl) / 2, 0.0095, 0); g.add(blk);
  }
  // neck + trunnion + head
  const nk = headCentreStem(sz, highOffset, headLen);
  const neckLen = nk.len - headLen - 0.006;
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.0055, 0.0068, neckLen, 20), opts.broach ? body.material : titan());
  neck.position.copy(nk.base).addScaledVector(nk.dir, neckLen / 2);
  neck.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), nk.dir); g.add(neck);
  if (headD) {
    const head = new THREE.Mesh(new THREE.SphereGeometry(headD / 2000, 40, 28), opts.trial ? new THREE.MeshStandardMaterial({ color: 0x7fb3d6, roughness: 0.35, metalness: 0.1 }) : metal());
    head.position.copy(nk.centre); g.add(head);
  }
  if (opts.broach) { // handle
    const h = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.22, 16), new THREE.MeshStandardMaterial({ color: 0x2b2f33, roughness: 0.5 }));
    h.position.set(0.004, 0.11, 0); g.add(h);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.02, 24), metal()); cap.position.set(0.004, 0.22, 0); g.add(cap);
  }
  return g;
}

export function cupMesh(od, headD, opts = {}) {
  const g = new THREE.Group();
  const R = od / 2000, Ri = R - 0.0035;
  const shell = new THREE.Mesh(new THREE.SphereGeometry(R, 48, 24, 0, Math.PI * 2, 0, Math.PI / 2), opts.trial ? new THREE.MeshStandardMaterial({ color: 0x8fb2c6, roughness: 0.3 }) : new THREE.MeshStandardMaterial({ color: 0xb8b2a2, metalness: 0.75, roughness: 0.62 }));
  shell.rotation.x = Math.PI; shell.material.side = THREE.DoubleSide; g.add(shell); // dome toward -Y (local), opening toward +Y
  if (!opts.noLiner) {
    const liner = new THREE.Mesh(new THREE.SphereGeometry(headD / 2000 + 0.0002, 40, 20, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xf1efe6, roughness: 0.4, side: THREE.BackSide }));
    liner.rotation.x = Math.PI; g.add(liner);
    const rim = new THREE.Mesh(new THREE.RingGeometry(headD / 2000 + 0.0002, R, 48), new THREE.MeshStandardMaterial({ color: 0xece9df, roughness: 0.4, side: THREE.DoubleSide }));
    rim.rotation.x = -Math.PI / 2; g.add(rim);
  } else { // porous shell inner surface
    const inner = new THREE.Mesh(new THREE.SphereGeometry(Ri, 40, 20, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xc4c8cc, metalness: 0.85, roughness: 0.3, side: THREE.BackSide }));
    inner.rotation.x = Math.PI; g.add(inner);
    const rim = new THREE.Mesh(new THREE.RingGeometry(Ri, R, 48), new THREE.MeshStandardMaterial({ color: 0xb8b2a2, metalness: 0.75, roughness: 0.5, side: THREE.DoubleSide }));
    rim.rotation.x = -Math.PI / 2; g.add(rim);
  }
  return g; // local +Y = cup axis (opening direction)
}

export function reamerMesh(d) {
  const g = new THREE.Group();
  const R = d / 2000;
  const m = new THREE.MeshStandardMaterial({ color: 0xd0d4d8, metalness: 0.9, roughness: 0.3, side: THREE.DoubleSide });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(R, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2), m); dome.rotation.x = Math.PI; g.add(dome);
  for (let i = 0; i < 6; i++) { // cutting ribs
    const rib = new THREE.Mesh(new THREE.TorusGeometry(R * 0.995, 0.0008, 6, 32, Math.PI / 2), m);
    rib.rotation.set(0, (i / 6) * Math.PI * 2, 0); rib.rotateX(Math.PI); g.add(rib);
  }
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, 0.3, 12), new THREE.MeshStandardMaterial({ color: 0x9aa0a6, metalness: 0.8, roughness: 0.35 }));
  shaft.position.y = 0.15; g.add(shaft);
  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.1, 16), new THREE.MeshStandardMaterial({ color: 0x2a2f33, roughness: 0.6 }));
  handle.position.y = 0.3; g.add(handle);
  return g;
}

export function sawMesh() {
  const g = new THREE.Group();
  const blade = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.0012, 0.022), new THREE.MeshStandardMaterial({ color: 0xd9dde0, metalness: 0.9, roughness: 0.25 }));
  blade.position.x = 0.045; g.add(blade);
  const teeth = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.0016, 0.024), new THREE.MeshStandardMaterial({ color: 0x9aa0a4, metalness: 0.9, roughness: 0.4 }));
  teeth.position.x = 0.091; g.add(teeth);
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.04, 0.035), new THREE.MeshStandardMaterial({ color: 0xe8e8e2, roughness: 0.5 }));
  body.position.x = -0.06; g.add(body);
  return g; // blade plane = local XZ, cutting edge toward +X
}

export function scalpelMesh() {
  const g = new THREE.Group();
  const handle = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.11, 0.003), new THREE.MeshStandardMaterial({ color: 0xbfc4c8, metalness: 0.85, roughness: 0.3 }));
  handle.position.y = 0.065; g.add(handle);
  const shape = new THREE.Shape(); shape.moveTo(0, 0); shape.quadraticCurveTo(0.009, 0.006, 0.006, 0.03); shape.lineTo(-0.003, 0.012); shape.lineTo(0, 0);
  const blade = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: 0.0006, bevelEnabled: false }), new THREE.MeshStandardMaterial({ color: 0xe8ecef, metalness: 0.95, roughness: 0.15 }));
  blade.position.set(-0.002, 0.0, -0.0003); g.add(blade);
  return g; // tip at origin, handle along +Y
}

// Charnley self-retaining retractor. Local frame: x across the wound, y out of the wound (skin level at y = 0), z along the wound.
// The blades go 7 cm into the wound at x = ±hw; the frame rises out of the wound and the bow sits beyond one end of the incision,
// so it never lies across the field of view.
export function charnleyMesh(width) {
  const g = new THREE.Group(); const hw = width * 0.62;
  const m = new THREE.MeshStandardMaterial({ color: 0xc6cbd0, metalness: 0.9, roughness: 0.3 });
  const rod = (a, b, r = 0.0035) => { const d = b.clone().sub(a); const c = new THREE.Mesh(new THREE.CylinderGeometry(r, r, d.length(), 10), m); c.position.copy(a).addScaledVector(d, 0.5); c.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()); return c; };
  for (const s of [-1, 1]) {
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.0035, 0.07, 0.05), m); blade.position.set(s * hw, -0.035, 0); g.add(blade);
    const lip = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.0035, 0.05), m); lip.position.set(s * (hw + 0.005), -0.069, 0); g.add(lip); // blade tip turned outward under the fascia
    g.add(rod(new THREE.Vector3(s * hw, 0, 0.02), new THREE.Vector3(s * hw, 0.03, 0.085)));
  }
  const bow = new THREE.Mesh(new THREE.TorusGeometry(hw, 0.0045, 8, 40, Math.PI), m); bow.rotation.x = Math.PI / 2 - 0.35; bow.position.set(0, 0.03, 0.085); g.add(bow);
  return g;
}
