// Implants (branded systems from systems.js, or the generic set), instruments and the femoral canal fit model.
import * as THREE from 'three';
import { sampleVol } from './assets.js';
import { SYS, neckOf, headMat, neckDelta, headRef, cupHoles } from './systems.js';

const D2R = Math.PI / 180;
export const NECK_ANGLE = 132; // generic stem neck-shaft angle (deg); branded systems set their own

// Generic tapered-wedge geometry at a continuous size index g (1..12), metres
function genericSize(g) {
  return {
    w0: (8.0 + 0.6 * g) / 1000,    // proximal half-width (ML) below the medial flare
    wl0: (8.0 + 0.6 * g) / 1000,   // lateral half-width at the shoulder
    w1: (3.0 + 0.35 * g) / 1000,   // half-width at the tip
    F: (5.0 + 0.4 * g) / 1000,     // medial (calcar) flare at the shoulder
    t0: (4.5 + 0.2 * g) / 1000,    // proximal AP half-thickness (flat wedge)
    t1: (3.0 + 0.15 * g) / 1000,   // distal AP half-thickness
  };
}
// Stem size k (1..n of the active system). Each system's sizes are spread over the same width range, so every
// system fits the same femur; length and standard offset come from the system's tables (systems.js).
export function stemSize(k) {
  const st = SYS().stem; const n = st.sizes.length; k = Math.max(1, Math.min(n, Math.round(k)));
  const g = 1 + (k - 1) * 11 / Math.max(1, n - 1); const label = st.sizes[k - 1];
  return { k, g, label, sys: SYS().id, ...genericSize(g), L: st.length(k, n, label) / 1000, off: st.offset(k, n, label) / 1000 };
}
export function stemUniforms(sz, chimney = 0.03) {
  return { A: new THREE.Vector4(sz.L, sz.w0, sz.w1, sz.F), B: new THREE.Vector4(sz.t0, sz.t1, chimney, sz.wl0) };
}
// stem-frame neck base, direction and head centre for a neck option (index, or true/false for high/standard)
// and a head neck length. The standard neck sets the reference: its offset table gives the head centre for the
// system's reference head (headRef, e.g. CORAIL tables use a +5 head). Another option either moves that centre by its
// published offset and neck-height change (dOff, dH, mm) or turns the neck about its base to the option's angle.
export function headCentreStem(sz, neck, headLen) {
  const std = SYS().stem.necks[0], opt = neckOf(neck), ref = headRef();
  const ba0 = (180 - std.nsa) * D2R, ba = (180 - opt.nsa) * D2R;
  const dir0 = new THREE.Vector3(Math.sin(ba0), Math.cos(ba0), 0), dir = new THREE.Vector3(Math.sin(ba), Math.cos(ba), 0);
  const base0 = new THREE.Vector3(sz.w0 * 0.2, 0.020, 0); // neck rises from the proximal block, 20 mm above the medial shoulder
  const lenRef = (sz.off - base0.x) / Math.sin(ba0);
  let cRef;
  if (opt.dOff != null || opt.dH != null) cRef = base0.clone().addScaledVector(dir0, lenRef).add(new THREE.Vector3(neckDelta(opt.dOff, sz) / 1000, neckDelta(opt.dH, sz) / 1000, 0));
  else cRef = base0.clone().addScaledVector(dir, lenRef);
  const c0 = cRef.addScaledVector(dir, -ref); // head centre with a 0 mm head
  const l0 = (c0.y - base0.y) / dir.y; // the neck rises from the top of the proximal body, as on the standard stem
  const base = c0.clone().addScaledVector(dir, -l0);
  return { base, dir, centre: c0.clone().addScaledVector(dir, headLen), len: l0 + headLen, opt };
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
const polishedTi = () => new THREE.MeshStandardMaterial({ color: 0xb7b5ad, metalness: 0.85, roughness: 0.32 });
// a small shared bump texture for porous and coated surfaces (sintered beads, plasma spray, 3D-printed titanium, HA)
let _bump = null;
function porousBump() {
  if (_bump) return _bump;
  const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d');
  g.fillStyle = '#808080'; g.fillRect(0, 0, 256, 256);
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 2600; i++) { const x = rnd() * 256, y = rnd() * 256, r = 1 + rnd() * 2.6, v = 120 + rnd() * 135; g.fillStyle = `rgb(${v},${v},${v})`; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill(); }
  _bump = new THREE.CanvasTexture(c); _bump.wrapS = _bump.wrapT = THREE.RepeatWrapping; _bump.repeat.set(6, 3);
  return _bump;
}
const coatMat = (look) => look === 'ha'
  ? new THREE.MeshStandardMaterial({ color: 0xcdc6b1, metalness: 0.12, roughness: 0.92, bumpMap: porousBump(), bumpScale: 0.6 }) // hydroxyapatite: matte, off-white grey
  : new THREE.MeshStandardMaterial({ color: 0xa29e94, metalness: 0.7, roughness: 0.8, bumpMap: porousBump(), bumpScale: 0.8 }); // porous titanium
export function headMaterial(trial, matIdx) {
  if (trial) return new THREE.MeshStandardMaterial({ color: 0x7fb3d6, roughness: 0.35, metalness: 0.1 });
  const m = headMat(matIdx); return new THREE.MeshStandardMaterial({ color: m.color, metalness: m.metalness, roughness: m.roughness });
}
// Stem body lofted from rounded-rectangle sections. Branded systems: a coated proximal part (or a full coat), the
// grooves of a CORAIL-type stem (horizontal proximally, vertical distally), and a collar where the neck option has one.
export function stemMesh(sz, neckOpt, headLen, headD, opts = {}) {
  const g = new THREE.Group(); const st = SYS().stem; const branded = SYS().id !== 'generic' && sz.sys === SYS().id;
  const N = branded ? 40 : 28, step = branded ? 0.002 : 0.004; const S = Math.ceil(sz.L / step) + 1;
  const grooves = branded && st.grooves && !opts.broach;
  const ring = (j) => {
    const s = Math.min(sz.L, j * step); const u = s / sz.L; const out = [];
    const w = sz.w0 + (sz.w1 - sz.w0) * u; const wl = sz.wl0 + (sz.w1 - sz.wl0) * u; const e = sz.F * Math.exp(-s / 0.015); const t = sz.t0 + (sz.t1 - sz.t0) * u;
    const cx = (w + e - wl) / 2, hw = (w + e + wl) / 2;
    // horizontal grooves (proximal 45%) every 4 mm; vertical flutes distally on the front and back faces
    const hg = grooves && u > 0.05 && u < 0.45 ? 1 - 0.07 * Math.pow(Math.max(0, Math.cos(s / 0.004 * Math.PI * 2)), 6) : 1;
    for (let i = 0; i < N; i++) {
      const a = (i / N) * Math.PI * 2; const cxs = Math.cos(a), sns = Math.sin(a);
      const vg = grooves && u >= 0.45 ? 1 - 0.1 * Math.pow(Math.max(0, Math.cos(a * 8)), 10) * Math.min(1, (u - 0.45) / 0.05) : 1;
      out.push(cx + Math.sign(cxs) * Math.pow(Math.abs(cxs), 0.5) * hw * hg, -s, Math.sign(sns) * Math.pow(Math.abs(sns), 0.5) * t * hg * vg);
    }
    return out;
  };
  const loft = (j0, j1, capTop, capBot) => {
    const pos = []; for (let j = j0; j <= j1; j++) pos.push(...ring(j));
    const R = j1 - j0 + 1; const idx = [];
    for (let j = 0; j < R - 1; j++) for (let i = 0; i < N; i++) { const a = j * N + i, b = j * N + (i + 1) % N, c = (j + 1) * N + i, d = (j + 1) * N + (i + 1) % N; idx.push(a, b, c, b, d, c); }
    if (capTop) { const top = pos.length / 3; pos.push(sz.F / 2, -j0 * step, 0); for (let i = 0; i < N; i++) idx.push(top, (i + 1) % N, i); }
    if (capBot) { const bot = pos.length / 3; pos.push(0, -sz.L - 0.004, 0); for (let i = 0; i < N; i++) idx.push(bot, (R - 1) * N + i, (R - 1) * N + (i + 1) % N); }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setIndex(idx); geo.computeVertexNormals();
    const uv = new Float32Array(pos.length / 3 * 2); for (let k = 0; k < pos.length / 3; k++) { uv[k * 2] = (k % N) / N; uv[k * 2 + 1] = pos[k * 3 + 1] * -12; } geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    return geo;
  };
  const broachMat = new THREE.MeshStandardMaterial({ color: 0x8b9096, metalness: 0.85, roughness: 0.45 });
  let body;
  if (opts.broach || !branded || !st.coat) body = new THREE.Mesh(loft(0, S - 1, true, true), opts.broach ? broachMat : titan());
  else {
    const jc = Math.max(1, Math.min(S - 1, Math.round((S - 1) * st.coat)));
    body = new THREE.Mesh(loft(0, jc, true, jc === S - 1), coatMat(st.look));
    if (jc < S - 1) g.add(new THREE.Mesh(loft(jc, S - 1, false, true), polishedTi()));
  }
  g.add(body);
  // proximal block between the shoulder and the neck base
  {
    const w = sz.w0 + sz.F * 0.6, wl = sz.wl0; const blk = new THREE.Mesh(new THREE.BoxGeometry(w + wl, 0.021, sz.t0 * 1.7), body.material);
    blk.position.set((w - wl) / 2, 0.0095, 0); g.add(blk);
  }
  // neck + trunnion + head
  const nk = headCentreStem(sz, neckOpt, headLen);
  if (branded && nk.opt.collar) { // collar resting on the calcar
    const cw = sz.w0 + sz.F + 0.003; const col = new THREE.Mesh(new THREE.BoxGeometry(cw * 0.7, 0.002, sz.t0 * 2.4), opts.broach ? broachMat : polishedTi());
    col.position.set(cw - cw * 0.35, 0.0, 0); g.add(col);
  }
  const neckLen = nk.len - headLen - 0.006;
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.0055, 0.0068, neckLen, 20), opts.broach ? body.material : branded ? polishedTi() : titan());
  neck.position.copy(nk.base).addScaledVector(nk.dir, neckLen / 2);
  neck.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), nk.dir); g.add(neck);
  if (headD) {
    const head = new THREE.Mesh(new THREE.SphereGeometry(headD / 2000, 40, 28), headMaterial(opts.trial, opts.headMat));
    head.position.copy(nk.centre); g.add(head);
  }
  if (opts.broach) { // handle
    const h = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.22, 16), new THREE.MeshStandardMaterial({ color: 0x2b2f33, roughness: 0.5 }));
    h.position.set(0.004, 0.11, 0); g.add(h);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.02, 24), metal()); cap.position.set(0.004, 0.22, 0); g.add(cap);
  }
  return g;
}

// Acetabular shell (with liner when seated). Branded shells show their surface (sintered beads, porous titanium,
// plasma spray) and their screw holes.
export function cupMesh(od, headD, opts = {}) {
  const g = new THREE.Group(); const look = SYS().cup.look;
  const R = od / 2000, Ri = R - 0.0035;
  const outerMat = opts.trial ? new THREE.MeshStandardMaterial({ color: 0x8fb2c6, roughness: 0.3 })
    : look === 'beads' ? new THREE.MeshStandardMaterial({ color: 0xbab5a8, metalness: 0.7, roughness: 0.85, bumpMap: porousBump(), bumpScale: 1.0 })
      : look === 'porous' ? new THREE.MeshStandardMaterial({ color: 0x9e9a90, metalness: 0.65, roughness: 0.9, bumpMap: porousBump(), bumpScale: 1.2 })
        : look === 'plasma' ? new THREE.MeshStandardMaterial({ color: 0xaaa69b, metalness: 0.7, roughness: 0.8, bumpMap: porousBump(), bumpScale: 0.6 })
          : new THREE.MeshStandardMaterial({ color: 0xb8b2a2, metalness: 0.75, roughness: 0.62 });
  const shell = new THREE.Mesh(new THREE.SphereGeometry(R, 48, 24, 0, Math.PI * 2, 0, Math.PI / 2), outerMat);
  shell.rotation.x = Math.PI; shell.material.side = THREE.DoubleSide; g.add(shell); // dome toward -Y (local), opening toward +Y
  if (!opts.noLiner) {
    const liner = new THREE.Mesh(new THREE.SphereGeometry(headD / 2000 + 0.0002, 40, 20, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xf1efe6, roughness: 0.4, side: THREE.BackSide }));
    liner.rotation.x = Math.PI; g.add(liner);
    const rim = new THREE.Mesh(new THREE.RingGeometry(headD / 2000 + 0.0002, R, 48), new THREE.MeshStandardMaterial({ color: 0xece9df, roughness: 0.4, side: THREE.DoubleSide }));
    rim.rotation.x = -Math.PI / 2; g.add(rim);
  } else { // shell inner surface
    const inner = new THREE.Mesh(new THREE.SphereGeometry(Ri, 40, 20, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xc4c8cc, metalness: 0.85, roughness: 0.3, side: THREE.BackSide }));
    inner.rotation.x = Math.PI; g.add(inner);
    const rim = new THREE.Mesh(new THREE.RingGeometry(Ri, R, 48), new THREE.MeshStandardMaterial({ color: look === 'plain' ? 0xb8b2a2 : 0xc9ccce, metalness: 0.8, roughness: look === 'plain' ? 0.5 : 0.25, side: THREE.DoubleSide }));
    rim.rotation.x = -Math.PI / 2; g.add(rim);
  }
  if (look !== 'plain' && !opts.trial && R > 0.01) { // screw holes in the dome (per system) and the apical hole
    const hm = new THREE.MeshBasicMaterial({ color: 0x1b1d1f, side: THREE.DoubleSide });
    const nh = cupHoles(od), holes = [[0, 0, 0.0028]]; // [polar angle, azimuth, radius]: the apical hole, then the screw holes
    for (let i = 0; i < nh; i++) holes.push([nh > 3 && i % 2 ? 0.8 : 0.5, i * 2 * Math.PI / nh, 0.0034]);
    for (const [th, ph, r] of holes) {
      const n = new THREE.Vector3(Math.sin(th) * Math.cos(ph), -Math.cos(th), Math.sin(th) * Math.sin(ph));
      for (const [rad, k] of [[R + 0.0002, 1], [Ri - 0.0002, -1]]) {
        if (k < 0 && !opts.noLiner) continue;
        const d = new THREE.Mesh(new THREE.CircleGeometry(r, 18), hm); d.position.copy(n).multiplyScalar(rad); d.lookAt(n.clone().multiplyScalar(rad + k)); g.add(d);
      }
    }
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
