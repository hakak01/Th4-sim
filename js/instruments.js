// Instruments and implants you pick up by hand, the tray they live on, and where they go when you let go.
// Every instrument is built with its working tip at the local origin and its handle along local +Y.
import * as THREE from 'three';
import { stemSize, stemMesh, cupMesh, reamerMesh, scalpelMesh, charnleyMesh, headMaterial } from './implants.js';
import { instName, sawName } from './systems.js';
export { stemSize };
import { sampleVol } from './assets.js';
import { headGaugeMesh, specimenGroup, GAUGE_GRIP } from './head.js';

const M = {
  steel: () => new THREE.MeshStandardMaterial({ color: 0xc9ced3, metalness: 0.9, roughness: 0.28 }),
  dark: () => new THREE.MeshStandardMaterial({ color: 0x2a2f33, metalness: 0.2, roughness: 0.6 }),
  blue: () => new THREE.MeshStandardMaterial({ color: 0x2d6fb0, roughness: 0.5 }),
  white: () => new THREE.MeshStandardMaterial({ color: 0xe9e9e2, roughness: 0.5 }),
  gold: () => new THREE.MeshStandardMaterial({ color: 0xc8a14a, metalness: 0.8, roughness: 0.35 }),
  ti: () => new THREE.MeshStandardMaterial({ color: 0xa8a49a, metalness: 0.8, roughness: 0.55 }),
  poly: () => new THREE.MeshStandardMaterial({ color: 0xf1efe6, roughness: 0.4 }),
  trial: () => new THREE.MeshStandardMaterial({ color: 0x7fb3d6, roughness: 0.35, metalness: 0.1 }),
};
const box = (w, h, d, mat, x = 0, y = 0, z = 0) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); return m; };
const cyl = (r1, r2, h, mat, y = 0, seg = 16) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(r1, r2, h, seg), mat); m.position.y = y; return m; };

// ---------- models (tip at origin, handle toward +Y) ----------
function diathermyMesh() {
  const g = new THREE.Group(); const s = M.steel();
  g.add(box(0.0024, 0.016, 0.0007, s, 0, 0.008, 0));
  g.add(cyl(0.0055, 0.0042, 0.02, M.white(), 0.026));
  g.add(cyl(0.0055, 0.0055, 0.13, M.white(), 0.1));
  g.add(box(0.004, 0.012, 0.004, M.gold(), 0, 0.06, 0.0055)); g.add(box(0.004, 0.012, 0.004, M.blue(), 0, 0.078, 0.0055));
  g.add(cyl(0.0022, 0.0022, 0.06, M.dark(), 0.195));
  return g;
}
function langenbeckMesh() {
  const g = new THREE.Group(); const s = M.steel();
  g.add(box(0.014, 0.0022, 0.03, s, 0, 0.0, -0.015));     // blade (toward -Z from the tip)
  g.add(box(0.014, 0.012, 0.0022, s, 0, 0.006, -0.0005)); // lip
  g.add(box(0.012, 0.19, 0.005, s, 0, 0.1, -0.03));       // handle
  g.add(box(0.016, 0.06, 0.008, M.dark(), 0, 0.17, -0.03));
  return g;
}
function hohmannMesh() {
  const g = new THREE.Group(); const s = M.steel();
  const shape = new THREE.Shape(); shape.moveTo(0, 0); shape.lineTo(0.011, 0.02); shape.lineTo(0.011, 0.07); shape.lineTo(-0.011, 0.07); shape.lineTo(-0.011, 0.02); shape.lineTo(0, 0);
  const blade = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: 0.002, bevelEnabled: false }), s); blade.position.z = -0.001; g.add(blade);
  g.add(box(0.012, 0.16, 0.004, s, 0, 0.15, -0.006));
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.009, 0.0025, 8, 20), s); ring.position.set(0, 0.235, -0.006); g.add(ring);
  return g;
}
function pinMesh() {
  const g = new THREE.Group(); const s = M.steel();
  g.add(cyl(0.0016, 0.0001, 0.006, s, 0.003, 8)); g.add(cyl(0.0016, 0.0016, 0.15, s, 0.081, 10));
  return g;
}
function sawMeshHand() { // blade plane = local YZ (normal +X), teeth at the origin
  const g = new THREE.Group();
  g.add(box(0.0012, 0.09, 0.022, M.steel(), 0, 0.045, 0));
  g.add(box(0.0016, 0.004, 0.024, new THREE.MeshStandardMaterial({ color: 0x9aa0a4, metalness: 0.9, roughness: 0.4 }), 0, 0.001, 0));
  g.add(box(0.04, 0.12, 0.035, M.white(), 0, 0.15, 0));
  g.add(box(0.032, 0.03, 0.09, M.white(), 0, 0.2, 0.04));     // pistol grip
  g.add(box(0.012, 0.02, 0.012, M.blue(), 0, 0.175, 0.03));   // trigger
  return g;
}
function corkscrewMesh() {
  const g = new THREE.Group(); const s = M.steel();
  const pts = []; for (let t = 0; t <= 1; t += 1 / 80) { const a = t * Math.PI * 2 * 4; pts.push(new THREE.Vector3(Math.cos(a) * 0.004 * (0.3 + 0.7 * t), t * 0.035, Math.sin(a) * 0.004 * (0.3 + 0.7 * t))); }
  g.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 120, 0.0012, 6), s));
  g.add(cyl(0.003, 0.003, 0.17, s, 0.12)); const bar = cyl(0.008, 0.008, 0.1, M.dark(), 0); bar.rotation.z = Math.PI / 2; bar.position.y = 0.205; g.add(bar);
  return g;
}
function skidMesh() {
  const g = new THREE.Group(); const s = M.steel();
  const shape = new THREE.Shape(); shape.moveTo(-0.008, 0.008); shape.quadraticCurveTo(0, -0.004, 0.008, 0.008); shape.lineTo(0.009, 0.25); shape.lineTo(-0.009, 0.25); shape.lineTo(-0.008, 0.008);
  const m = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: 0.0025, bevelEnabled: false }), s); m.position.z = -0.00125;
  const p = m.geometry.attributes.position; for (let i = 0; i < p.count; i++) { const y = p.getY(i); p.setZ(i, p.getZ(i) + 0.03 * Math.pow(1 - Math.min(y / 0.08, 1), 2)); } m.geometry.computeVertexNormals();
  g.add(m); return g;
}
function introducerMesh(cupD, empty) {
  const g = new THREE.Group(); const R = cupD / 2000;
  if (!empty) { const cup = cupMesh(cupD, 32, { noLiner: true }); cup.position.y = R; g.add(cup); }
  g.add(cyl(0.006, 0.006, 0.32, M.steel(), R + 0.16)); g.add(cyl(0.016, 0.016, 0.11, M.dark(), R + 0.27));
  const guide = cyl(0.0025, 0.0025, 0.16, M.steel(), 0); guide.rotation.z = Math.PI / 2; guide.position.set(0, R + 0.2, 0); g.add(guide); // alignment bar
  return g;
}
function reamerHand(d) { const g = new THREE.Group(); const r = reamerMesh(d); r.position.y = d / 2000; g.add(r); return g; }
function boxChiselMesh() {
  const g = new THREE.Group(); const s = M.steel();
  // a hollow box blade, 16 mm medial-lateral by 10 mm front-back, 35 mm long, open at the cutting end
  for (const x of [0.008, -0.008]) g.add(box(0.001, 0.035, 0.010, s, x, 0.0175, 0));
  for (const z of [0.005, -0.005]) g.add(box(0.017, 0.035, 0.001, s, 0, 0.0175, z));
  g.add(cyl(0.005, 0.005, 0.17, s, 0.115)); g.add(cyl(0.012, 0.012, 0.09, M.dark(), 0.18)); g.add(cyl(0.016, 0.016, 0.008, s, 0.229));
  return g;
}
function awlMesh() {
  const g = new THREE.Group(); const s = M.steel();
  g.add(cyl(0.004, 0.001, 0.08, s, 0.04)); g.add(cyl(0.004, 0.004, 0.11, s, 0.135));
  const bar = cyl(0.009, 0.009, 0.11, M.dark(), 0); bar.rotation.z = Math.PI / 2; bar.position.y = 0.195; g.add(bar);
  return g;
}
function broachHand(size) { // broach frame: shoulder at origin, tip at -L; we shift so the tip is at the origin
  const sz = stemSize(size); const g = new THREE.Group(); const b = stemMesh(sz, false, 0, 0, { broach: true }); b.position.y = sz.L; g.add(b); g.userData.L = sz.L; return g;
}
function malletMesh() {
  const g = new THREE.Group();
  g.add(cyl(0.011, 0.012, 0.27, new THREE.MeshStandardMaterial({ color: 0x5a3b22, roughness: 0.7 }), 0.135));
  const head = cyl(0.026, 0.026, 0.08, M.steel(), 0); head.rotation.z = Math.PI / 2; head.position.y = 0.285; g.add(head);
  return g;
}
function markerMesh() {
  const g = new THREE.Group();
  g.add(cyl(0.0012, 0.0045, 0.012, M.dark(), 0.006, 10)); g.add(cyl(0.006, 0.006, 0.12, new THREE.MeshStandardMaterial({ color: 0x6a3fa0, roughness: 0.5 }), 0.072));
  g.add(cyl(0.0065, 0.0065, 0.03, M.white(), 0.14));
  return g;
}
function needleHolderMesh() { // jaws at the origin, rings toward +Y, a green stay suture hanging from the jaws
  const g = new THREE.Group(); const s = M.steel();
  for (const sx of [-1, 1]) {
    const arm = box(0.004, 0.13, 0.003, s, sx * 0.004, 0.075, 0); arm.rotation.z = sx * 0.035; g.add(arm);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.009, 0.0022, 8, 20), s); ring.position.set(sx * 0.013, 0.15, 0); g.add(ring);
  }
  g.add(box(0.005, 0.02, 0.004, s, 0, 0.01, 0));
  const pts = []; for (let k = 0; k <= 20; k++) { const t = k / 20; pts.push(new THREE.Vector3(0.01 * Math.sin(t * 6), -0.02 * t + 0.002, 0.05 * t)); }
  g.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 30, 0.0006, 5), new THREE.MeshStandardMaterial({ color: 0x2f9a5a, roughness: 0.6 })));
  return g;
}
function neckGuideMesh() { // flat template: its lower edge (along local X) marks the cut line
  const g = new THREE.Group(); const s = M.steel();
  const shape = new THREE.Shape(); shape.moveTo(-0.03, 0); shape.lineTo(0.03, 0); shape.lineTo(0.02, 0.03); shape.lineTo(-0.02, 0.03); shape.lineTo(-0.03, 0);
  const plate = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: 0.0015, bevelEnabled: false }), s); plate.position.z = -0.00075; g.add(plate);
  g.add(box(0.008, 0.16, 0.005, s, 0, 0.11, 0)); g.add(box(0.014, 0.06, 0.012, M.dark(), 0, 0.17, 0));
  return g;
}
function rongeurMesh() {
  const g = new THREE.Group(); const s = M.steel();
  const cup = new THREE.Mesh(new THREE.SphereGeometry(0.004, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), s); cup.rotation.x = Math.PI; cup.position.y = 0.004; g.add(cup);
  for (const sx of [-1, 1]) { const h = box(0.005, 0.17, 0.004, s, sx * 0.012, 0.095, 0); h.rotation.z = sx * 0.12; g.add(h); }
  g.add(box(0.012, 0.012, 0.006, s, 0, 0.012, 0));
  return g;
}
function screwdriverMesh() { // a 25 mm screw on the driver tip
  const g = new THREE.Group();
  g.add(cyl(0.0032, 0.0012, 0.025, M.gold(), 0.0125, 10)); g.add(cyl(0.004, 0.004, 0.003, M.gold(), 0.026, 12));
  g.add(cyl(0.0022, 0.0022, 0.17, M.steel(), 0.11)); g.add(cyl(0.012, 0.01, 0.1, M.blue(), 0.24));
  return g;
}
function planerMesh() {
  const g = new THREE.Group(); const s = M.steel();
  const d = cyl(0.016, 0.016, 0.004, s, 0.002, 24); g.add(d);
  g.add(cyl(0.003, 0.003, 0.012, s, 0.01)); g.add(cyl(0.004, 0.004, 0.16, s, 0.09)); g.add(cyl(0.013, 0.013, 0.09, M.white(), 0.2));
  return g;
}
function headMesh(d, trial, mat) { const g = new THREE.Group(); const m = new THREE.Mesh(new THREE.SphereGeometry(d / 2000, 32, 20), trial ? M.trial() : headMaterial(false, mat)); m.position.y = d / 2000; g.add(m); return g; }
function finalCupMesh(od) { const g = new THREE.Group(); const c = cupMesh(od, 36, { noLiner: true }); c.position.y = od / 2000; g.add(c); return g; }
function linerMesh(od) {
  const g = new THREE.Group(); const R = od / 2000 - 0.0035;
  const m = new THREE.Mesh(new THREE.SphereGeometry(R, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xf1efe6, roughness: 0.4, side: THREE.DoubleSide })); m.rotation.x = Math.PI; m.position.y = R; g.add(m);
  return g;
}
function stemHand(size) { const sz = stemSize(size); const g = new THREE.Group(); const s = stemMesh(sz, false, 0, 0); s.position.y = sz.L; g.add(s); return g; }

// catalogue: id, name, group, factory, grip (local point), kind (what the readout shows), tray row
const CATALOG = [
  { id: 'marker', name: 'Skin marker', make: markerMesh, grip: 0.08, kind: 'marker', row: 0 },
  { id: 'scalpel', name: 'Scalpel', make: () => { const g = new THREE.Group(); g.add(scalpelMesh()); return g; }, grip: 0.075, kind: 'blade', row: 0 },
  { id: 'diathermy', name: 'Diathermy', make: diathermyMesh, grip: 0.1, kind: 'blade', row: 0 },
  { id: 'langenbeck1', name: 'Langenbeck retractor', make: langenbeckMesh, grip: 0.16, gripZ: -0.03, kind: 'retractor', row: 0 },
  { id: 'langenbeck2', name: 'Langenbeck retractor', make: langenbeckMesh, grip: 0.16, gripZ: -0.03, kind: 'retractor', row: 0 },
  { id: 'charnley', name: 'Charnley retractor', make: () => { const g = new THREE.Group(); const c = charnleyMesh(0.07); c.position.y = 0.07; g.add(c); return g; }, grip: 0.1, gripZ: 0.125, kind: 'charnley', row: 0 },
  { id: 'hohmann1', name: 'Hohmann retractor', make: hohmannMesh, grip: 0.17, gripZ: -0.006, kind: 'hohmann', row: 0 },
  { id: 'hohmann2', name: 'Hohmann retractor', make: hohmannMesh, grip: 0.17, gripZ: -0.006, kind: 'hohmann', row: 0 },
  { id: 'hohmann3', name: 'Hohmann retractor', make: hohmannMesh, grip: 0.17, gripZ: -0.006, kind: 'hohmann', row: 0 },
  { id: 'pin1', name: 'Steinmann pin', make: pinMesh, grip: 0.11, kind: 'pin', row: 0 },
  { id: 'pin2', name: 'Steinmann pin', make: pinMesh, grip: 0.11, kind: 'pin', row: 0 },
  { id: 'needleholder', name: 'Needle holder with stay suture', make: needleHolderMesh, grip: 0.13, kind: 'suture', row: 0 },
  { id: 'rongeur', name: 'Rongeur', make: rongeurMesh, grip: 0.14, kind: 'rongeur', row: 0 },
  { id: 'screwdriver', name: 'Screwdriver with cup screw', make: screwdriverMesh, grip: 0.24, kind: 'screw', row: 0 },
  { id: 'neckguide', name: 'Neck cut guide', make: neckGuideMesh, grip: 0.16, kind: 'guide', row: 1 },
  { id: 'saw', name: 'Oscillating saw', make: sawMeshHand, grip: 0.19, gripZ: 0.035, kind: 'saw', row: 1 },
  { id: 'corkscrew', name: 'Corkscrew', make: corkscrewMesh, grip: 0.2, kind: 'corkscrew', row: 1 },
  { id: 'skid1', name: 'Bone skid', make: skidMesh, grip: 0.19, kind: 'skid', row: 1 },
  { id: 'skid2', name: 'Bone skid', make: skidMesh, grip: 0.19, kind: 'skid', row: 1 },
  { id: 'headgauge', name: 'Head gauge', make: headGaugeMesh, grip: GAUGE_GRIP, kind: 'gauge', row: 1, spot: { pos: [0.0, 0.016, -0.32], flat: true } },
  { id: 'femhead', name: 'Removed femoral head', make: specimenGroup, grip: 0, kind: 'specimen', row: 1, spot: { pos: [-0.12, 0.04, -0.32] } },
  { id: 'reamer', name: 'Acetabular reamer', make: (P) => reamerHand(P ? P.S.ream.size : 46), grip: 0.33, kind: 'reamer', row: 1, sizeOf: (P) => P.S.ream.size },
  { id: 'introducer', name: 'Cup introducer', make: (P) => introducerMesh(P ? P.S.cup.size : 54, P && P.S.cup.done), grip: 0.3, kind: 'cup', row: 1, sizeOf: (P) => P.S.cup.size, strikeY: (P) => (P ? P.S.cup.size : 54) / 2000 + 0.325 },
  { id: 'boxchisel', name: 'Box chisel', make: boxChiselMesh, grip: 0.18, kind: 'femoral', row: 1, strikeY: () => 0.233 },
  { id: 'awl', name: 'Canal finder (T-handle awl)', make: awlMesh, grip: 0.16, kind: 'femoral', row: 1 },
  { id: 'broach', name: 'Broach on handle', make: (P) => broachHand(P ? P.S.broach.size : 6), grip: 0.3, kind: 'broach', row: 1, sizeOf: (P) => P.S.broach.size, strikeY: (P) => stemSize(P ? P.S.broach.size : 6).L + 0.23 },
  { id: 'planer', name: 'Calcar planer', make: planerMesh, grip: 0.2, kind: 'planer', row: 1 },
  { id: 'mallet', name: 'Mallet', make: malletMesh, grip: 0.07, kind: 'mallet', row: 1 },
  { id: 'trialhead', name: 'Trial head', make: (P) => headMesh(P ? P.S.trial.headD : 36, true), grip: 0.018, kind: 'trialhead', group: 'Implants', row: 2, sizeOf: (P) => P.S.trial.headD },
  { id: 'liner', name: 'Liner', make: (P) => linerMesh(P ? P.S.cup.size : 54), grip: 0.02, kind: 'liner', group: 'Implants', row: 2, sizeOf: (P) => P.S.cup.size, strikeY: (P) => (P ? P.S.cup.size : 54) / 2000 - 0.0035 },
  { id: 'stemfinal', name: 'Femoral stem (final)', make: (P) => stemHand(P ? P.S.broach.size : 6), grip: 0.12, kind: 'stem', group: 'Implants', row: 2, sizeOf: (P) => P.S.broach.size, strikeY: (P) => stemSize(P ? P.S.broach.size : 6).L + 0.03 },
  { id: 'headfinal', name: 'Femoral head (final)', make: (P) => headMesh(P ? P.S.trial.headD : 36, false, P ? P.S.trial.headMat : 0), grip: 0.018, kind: 'head', group: 'Implants', row: 2, sizeOf: (P) => P.S.trial.headD + '/' + (P.S.trial.headMat | 0), strikeY: (P) => (P ? P.S.trial.headD : 36) / 1000 },
];
// the active implant system names its own instruments and implants (the scrub nurse hands you the system's set)
for (const c of CATALOG) c.name = c.id === 'saw' ? sawName(c.name) : instName(c.id, c.name);
export const INSTRUMENT_NAMES = Object.fromEntries(CATALOG.map(c => [c.id, c.name]));

// How each instrument sits in the hand when picked up in VR.
//  front: the tip points out of the front of the controller (like a pen, knife or pistol grip).
//  tail:  the handle is in the fist and the shaft comes out of the little-finger end (chisel, broach, stem, mallet).
// up: the instrument's own direction (local) that faces the top of the hand. Not listed (Charnley, heads, liner):
// it stays at the angle it had when you took hold of it.
const HOLD = {
  scalpel: ['front', [-1, 0, 0]], diathermy: ['front', [0, 0, 1]], marker: ['front', [0, 0, 1]],
  langenbeck: ['front', [0, 0, 1]], hohmann: ['front', [0, 0, 1]], pin: ['front', [0, 0, 1]],
  needleholder: ['front', [0, 0, 1]], rongeur: ['front', [0, 0, 1]], screwdriver: ['front', [0, 0, 1]],
  neckguide: ['front', [0, 0, 1]], saw: ['front', [0, 0, -1]], skid: ['front', [0, 0, 1]],
  headgauge: ['front', [0, 0, 1]], reamer: ['front', [0, 0, 1]],
  boxchisel: ['tail', [1, 0, 0]], awl: ['tail', [1, 0, 0]], broach: ['tail', [1, 0, 0]], planer: ['tail', [1, 0, 0]],
  stemfinal: ['tail', [1, 0, 0]], introducer: ['tail', [1, 0, 0]], corkscrew: ['tail', [1, 0, 0]], mallet: ['tail', [1, 0, 0]],
};
export const holdOf = (it) => HOLD[it.id.replace(/\d+$/, '')] || null;

// Where the instrument sits relative to the hand frame (Slot.pose), or null to keep the grab-time angle.
// Controller grip space (WebXR): -Z along the fist toward the thumb, +Z out of the little-finger end, +Y toward the arm.
// The front of a controller is its pointer ray. Hand tracking (middle metacarpal): -Z toward the fingers, +Y the back
// of the hand, little finger toward +X on the right hand and -X on the left.
export function holdOffset(it, s) {
  const h = holdOf(it); if (!h) return null;
  let T, U;
  if (s.isHand) {
    const pinky = new THREE.Vector3(s.side === 'left' ? -1 : 1, 0, 0);
    if (h[0] === 'front') { T = new THREE.Vector3(0, 0, -1); U = new THREE.Vector3(0, 1, 0); }
    else { T = pinky; U = new THREE.Vector3(0, 0, -1); }
  } else if (h[0] === 'front') {
    // the pointer ray's direction and top, in the grip frame (a fixed tilt on each controller)
    const q = new THREE.Quaternion();
    if (!s.sim) { s.gripSpace.updateMatrixWorld(true); s.ray.updateMatrixWorld(true);
      const qg = new THREE.Quaternion(), qr = new THREE.Quaternion(), v = new THREE.Vector3();
      s.gripSpace.matrixWorld.decompose(v, qg, new THREE.Vector3()); s.ray.matrixWorld.decompose(v, qr, new THREE.Vector3());
      q.copy(qg).invert().multiply(qr); }
    T = new THREE.Vector3(0, 0, -1).applyQuaternion(q); U = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
  } else { T = new THREE.Vector3(0, 0, 1); U = new THREE.Vector3(0, -1, 0); }
  U.addScaledVector(T, -U.dot(T)).normalize();
  // instrument frame: tip direction is local -Y, 'up' is h[1]
  const a = new THREE.Vector3(0, -1, 0), b = new THREE.Vector3().fromArray(h[1]);
  const Mh = new THREE.Matrix4().makeBasis(T, U, T.clone().cross(U));
  const Mi = new THREE.Matrix4().makeBasis(a, b, a.clone().cross(b));
  const R = Mh.multiply(Mi.transpose());
  // the grip point of the instrument sits in the hand (for hand tracking: in the palm, ahead of the metacarpal base)
  const g = new THREE.Vector3(0, it.grip, it.gripZ || 0).applyMatrix4(R).negate();
  if (s.isHand) g.add(new THREE.Vector3(0, -0.02, -0.035));
  return R.setPosition(g);
}

export class Instruments {
  constructor(app) {
    this.app = app; this.items = []; this.byId = {};
    this.tray = this.buildTray(); app.scene.add(this.tray);
    for (const c of CATALOG) this.add(c);
    this.layoutTray();
    this.selected = null; // last released instrument, target of the fine-adjust buttons
  }
  buildTray() {
    const g = new THREE.Group(); g.name = 'tray';
    const top = box(0.92, 0.012, 0.66, new THREE.MeshStandardMaterial({ color: 0xb9c2c6, metalness: 0.7, roughness: 0.35 }), 0, 0, -0.08); // the back strip holds the head gauge and the removed head
    const towel = box(0.88, 0.004, 0.62, new THREE.MeshStandardMaterial({ color: 0x2c6e8f, roughness: 0.95 }), 0, 0.008, -0.08);
    const leg = cyl(0.015, 0.015, 0.9, new THREE.MeshStandardMaterial({ color: 0x9aa3a8, metalness: 0.6, roughness: 0.35 }), -0.45); leg.position.x = -0.38;
    g.add(top, towel, leg);
    // push handles at both ends of the trolley: grab one to move the trolley
    const hm = new THREE.MeshStandardMaterial({ color: 0x7d878c, metalness: 0.7, roughness: 0.35 });
    for (const sx of [-1, 1]) { const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.36, 12), hm); bar.rotation.x = Math.PI / 2; bar.position.set(sx * 0.51, 0.07, 0); g.add(bar);
      for (const sz of [-1, 1]) { const post = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.007, 0.065, 8), hm); post.position.set(sx * 0.49, 0.04, sz * 0.17); post.rotation.z = sx * 0.6; g.add(post); } }
    g.position.set(0.56, 0.98, -0.08); g.userData.furniture = true; g.visible = false; // shown in VR only
    return g;
  }
  add(c) {
    const obj = c.make(this.app.proc); obj.name = c.id;
    obj.traverse(o => { if (o.isMesh) { o.material = o.material.clone(); o.userData.inst = c.id; } });
    const it = { ...c, obj, home: null, state: 'tray', parentKind: 'tray', seated: null, handleIds: [] };
    obj.userData.instrument = it;
    this.items.push(it); this.byId[c.id] = it;
    this.tray.add(obj);
    return it;
  }
  // lay instruments flat on the tray, handles toward the surgeon, in rows
  layoutTray() {
    const rows = [[], [], []]; for (const it of this.items) { if (it.spot) { this.placeSpot(it); continue; } rows[it.row].push(it); }
    const z0 = [0.16, -0.02, -0.19];
    rows.forEach((row, r) => {
      let x = -0.43; const pad = r === 0 ? 0.006 : 0.01;
      for (const it of row) {
        const o = it.obj; o.position.set(0, 0, 0); o.quaternion.identity(); o.scale.setScalar(1);
        if (r < 2) o.rotation.set(-Math.PI / 2, 0, 0); // handle toward +Z (the surgeon), lying flat
        o.updateMatrix(); o.updateMatrixWorld(true);
        const bb = new THREE.Box3().setFromObject(o, true); const inv = new THREE.Matrix4().copy(this.tray.matrixWorld).invert(); bb.applyMatrix4(inv);
        const w = bb.max.x - bb.min.x;
        o.position.x = x - bb.min.x + pad; o.position.y = 0.012 - bb.min.y + 0.002; o.position.z = z0[r] - (bb.min.z + bb.max.z) / 2 + (r < 2 ? 0 : 0);
        x += w + pad * 2;
        it.home = { pos: o.position.clone(), quat: o.quaternion.clone() };
      }
    });
  }
  // a fixed place on the tray (the head gauge lies flat at the right end; the removed head is put beside it)
  placeSpot(it) {
    const o = it.obj; o.position.fromArray(it.spot.pos); o.quaternion.identity(); o.scale.setScalar(1);
    if (it.spot.flat) o.rotation.set(-Math.PI / 2, 0, -Math.PI / 2); // lying flat on the back strip, handle toward the right end
    it.home = { pos: o.position.clone(), quat: o.quaternion.clone() };
  }
  // tray to the surgeon's right, at waist height, facing them
  trayToUser(head) {
    const app = this.app; const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(head.quaternion); fwd.y = 0; fwd.normalize();
    const right = new THREE.Vector3().crossVectors(fwd, new THREE.Vector3(0, 1, 0)).normalize();
    const p = head.position.clone().addScaledVector(fwd, 0.35).addScaledVector(right, 0.45); p.y = Math.max(0.75, head.position.y - 0.62);
    this.tray.position.copy(p); this.tray.rotation.set(0, Math.atan2(-fwd.x, -fwd.z), 0);
    this.tray.updateMatrixWorld(true);
  }

  // swap in a new size (the scrub nurse hands you the next one); keeps where it is and who holds it
  rebuild(id) {
    const it = this.byId[id]; if (!it) return; const P = this.app.proc;
    const old = it.obj; const parent = old.parent; const m = old.matrix.clone(); const vis = old.visible;
    const obj = it.make(P); obj.name = id; obj.traverse(o => { if (o.isMesh) { o.material = o.material.clone(); o.userData.inst = id; } });
    obj.userData.instrument = it; obj.matrixAutoUpdate = old.matrixAutoUpdate; obj.matrix.copy(m); obj.matrix.decompose(obj.position, obj.quaternion, obj.scale); obj.visible = vis;
    for (const c of [...old.children]) if (c.userData.keep) obj.add(c); // e.g. the femoral head on the corkscrew
    if (parent) { parent.remove(old); parent.add(obj); }
    it.obj = obj; it.builtSize = it.sizeOf ? it.sizeOf(P) : null;
    this.app.structs && this.app.structs.apply();
  }
  strikeWorld(it) { const y = it.strikeY ? it.strikeY(this.app.proc) : it.grip + 0.06; return new THREE.Vector3(0, y, 0).applyMatrix4(it.obj.matrixWorld); }
  // a hand on one of the trolley's push handles (local x = ±0.51, y = 0.07, z from -0.18 to 0.18)
  nearTrayHandle(p) { const l = this.tray.worldToLocal(p.clone()); return Math.abs(Math.abs(l.x) - 0.51) < 0.06 && Math.abs(l.y - 0.07) < 0.07 && Math.abs(l.z) < 0.22; }
  // ---------- grabbing ----------
  gripWorld(it) { return new THREE.Vector3(0, it.grip, it.gripZ || 0).applyMatrix4(it.obj.matrixWorld); }
  tipWorld(it) { return new THREE.Vector3(0, 0, 0).applyMatrix4(it.obj.matrixWorld); }
  axisWorld(it) { return new THREE.Vector3(0, 1, 0).transformDirection(it.obj.matrixWorld); } // tip -> handle
  // nearest instrument whose handle (or body) is within reach of a hand point
  nearest(p, reach) {
    let best = null, bd = reach;
    for (const it of this.items) {
      if (it.held || !it.obj.visible) continue;
      it.obj.updateMatrixWorld(true);
      const a = this.tipWorld(it), b = this.gripWorld(it);
      const d = new THREE.Line3(a, b).closestPointToPoint(p, true, new THREE.Vector3()).distanceTo(p);
      const dg = b.distanceTo(p);
      const s = Math.min(d + 0.01, dg); // prefer the handle
      if (s < bd) { bd = s; best = it; }
    }
    return best;
  }
  // take hold: the instrument moves to world space and follows the hand
  pick(it) {
    const o = it.obj; o.updateMatrixWorld(true);
    const wm = o.matrixWorld.clone(); this.app.scene.attach(o); o.matrixAutoUpdate = true; o.matrix.copy(wm); o.matrix.decompose(o.position, o.quaternion, o.scale);
    it.held = true; it.state = 'held';
    if (it.seated) this.unseat(it);
    this.app.proc.onPick && this.app.proc.onPick(it);
    if (this.selected === it) this.selected = null;
    this.app.retract.listeners && this.app.retract.apply();
  }
  // let go: into bone, into the wound, back to the tray, or where it is
  drop(it, info = {}) {
    // a saw or reamer that is put down stops sounding at once
    const app = this.app, P = app.proc; it.held = false; app.sound && app.sound.stopAll(); const o = it.obj; o.updateMatrixWorld(true);
    if (it.id === 'saw' && P.sawPass) P.endSawPass(); // a saw put down leaves its cut: the next cut starts afresh
    const tip = this.tipWorld(it); const body = app.patient.worldToLocal(tip.clone());
    const femurRest = body.clone().applyMatrix4(app.rig.Mfem.clone().invert());
    const inFem = sampleVol(app.assets.vols.femur, femurRest.x, femurRest.y, femurRest.z) < 0.003 && !P.removedFem(femurRest);
    const inHip = sampleVol(app.assets.vols.hip, body.x, body.y, body.z) < 0.003;
    const nearTissue = app.picker.nearest(tip, 0.03, null, 'view');
    const wc = P.S.incision ? P.woundCentre().applyMatrix4(app.patient.matrixWorld) : null;
    const inWound = wc && tip.distanceTo(wc) < 0.1;
    const trayDist = tip.distanceTo(this.tray.getWorldPosition(new THREE.Vector3()));
    if (it.kind === 'charnley' && inWound) { this.seatCharnley(body); P.onDrop && P.onDrop(it, body); return; }
    // cutting and power tools go back to the tray; the rest stay where they are put
    if (['blade', 'saw', 'mallet'].includes(it.kind)) { this.home(it); return; }
    if (inFem) { app.femurGroup.attach(o); it.state = 'placed'; it.parentKind = 'femur'; }
    else if (inHip || nearTissue || inWound) { app.patient.attach(o); it.state = 'placed'; it.parentKind = 'patient'; }
    else if (trayDist < 0.45 || !info.keep) { this.home(it); return; }
    else { it.state = 'placed'; it.parentKind = 'world'; }
    this.selected = it;
    if (it.kind === 'hohmann' && inHip) this.seatHohmann(it, body);
    P.onDrop && P.onDrop(it, body);
  }
  home(it, animate = true) {
    const o = it.obj; if (it.seated) this.unseat(it);
    this.tray.attach(o); it.state = 'tray'; it.parentKind = 'tray'; it.held = false;
    if (!animate || !it.home) { o.position.copy(it.home.pos); o.quaternion.copy(it.home.quat); return; }
    const p0 = o.position.clone(), q0 = o.quaternion.clone(); let t = 0;
    const fn = (dt) => { t = Math.min(1, t + dt / 0.5); const e = t * t * (3 - 2 * t); o.position.lerpVectors(p0, it.home.pos, e); o.quaternion.slerpQuaternions(q0, it.home.quat, e); if (t >= 1) this.app.proc.anims.delete(fn); };
    this.app.proc.anims.add(fn);
    if (this.selected === it) this.selected = null;
  }
  returnAll() { for (const it of this.items) if (!it.held && it.state !== 'tray' && !(it.kind === 'charnley' && it.seated)) this.home(it); }

  // ---------- retractors that hold tissue ----------
  // Seat the Charnley across the skin incision: where it was let go (near, body frame), else where it already sat,
  // else over the posterior trochanter and short rotators. The superficial layers are then held by its blades
  // (they stay with the pelvis while the femur turns underneath).
  seatCharnley(near) {
    const app = this.app, P = app.proc, R = app.retract, it = this.byId.charnley; if (!P.S.incision || it.held) return;
    let at = null;
    if (near) at = P.incisionPointNear(near);
    else if (R.charnley.at) at = R.charnley.at.clone ? R.charnley.at.clone() : new THREE.Vector3(R.charnley.at.x, R.charnley.at.y, R.charnley.at.z);
    else at = P.charnleyHome();
    R.setCharnley(true, null, at);
    this.poseCharnley();
  }
  // put the Charnley mesh where the retraction model holds the wound open
  poseCharnley() {
    const app = this.app, P = app.proc, R = app.retract, it = this.byId.charnley; const at = R.charnley.at; if (!at) return;
    const o = it.obj; app.patient.attach(o); o.matrixAutoUpdate = true;
    const n = P.skinNormalAt(at); const loc = R.locate('skin', at) || { b: new THREE.Vector3(0, 1, 0) };
    const bx = loc.b.clone().sub(n.clone().multiplyScalar(loc.b.dot(n))).normalize(); const by = n.clone(); const bz = new THREE.Vector3().crossVectors(bx, by).normalize();
    const pos = at.clone().addScaledVector(n, -0.004 - 0.07); // blade tips 7 cm into the wound, frame rising from the skin edges
    o.matrix.makeBasis(bx, by, bz).setPosition(pos); o.matrix.decompose(o.position, o.quaternion, o.scale);
    const c = o.children[0]; const w = R.charnley.width; c.scale.set((w + 0.006) / 0.043, 1, 1);
    it.state = 'placed'; it.parentKind = 'patient'; it.seated = { kind: 'charnley' }; it.frameB = { bx, by, bz, at: at.clone() };
  }
  unseatCharnley() { const it = this.byId.charnley; if (it.seated) { it.seated = null; it.obj.children[0].scale.set(1, 1, 1); } if (it.state !== 'held') this.home(it, false); }
  unseat(it) {
    const R = this.app.retract;
    if (it.kind === 'charnley') { it.seated = null; it.obj.children[0].scale.set(1, 1, 1); R.setCharnley(false); R.fallBack(['skin', 'fat', 'fascia']); this.app.ui.toast('Charnley removed: the wound edges fall back.'); return; }
    if (it.seated && it.seated.handle) { R.deep = R.deep.filter(h => h !== it.seated.handle); R.apply(); }
    it.seated = null;
  }
  // a Hohmann with its tip on bone levers the soft tissue on its blade away from the joint
  seatHohmann(it, tipBody) {
    const app = this.app, R = app.retract;
    const ax = this.axisWorld(it); const axB = ax.clone().transformDirection(new THREE.Matrix4().copy(app.patient.matrixWorld).invert()).normalize();
    const target = app.proc.A.clone();
    let lever = axB.clone().sub(target.clone().sub(tipBody).normalize().multiplyScalar(0.3)).normalize();
    const anchor = tipBody.clone().addScaledVector(axB, 0.03);
    const h = R.deepHandle(anchor, 0.028); h.d.copy(lever.multiplyScalar(0.025)); R.apply();
    it.seated = { kind: 'hohmann', handle: h };
  }

  // ---------- fine adjustment of the instrument you last placed ----------
  nudge(kind, amount) {
    const it = this.selected; if (!it || it.held) return false;
    const o = it.obj; const mm = 0.001 * amount, deg = THREE.MathUtils.degToRad(amount);
    o.updateMatrixWorld(true); const tip0 = this.tipWorld(it);
    const L = (x, y, z) => new THREE.Vector3(x, y, z).applyQuaternion(o.quaternion);
    if (kind === 'x') o.position.addScaledVector(L(1, 0, 0), mm);
    if (kind === 'z') o.position.addScaledVector(L(0, 0, 1), mm);
    if (kind === 'axis') o.position.addScaledVector(L(0, -1, 0), mm); // advance toward the tip
    if (kind === 'tilt') o.rotateOnAxis(new THREE.Vector3(1, 0, 0), deg);
    if (kind === 'turn') o.rotateOnAxis(new THREE.Vector3(0, 1, 0), deg);
    const P = this.app.proc; if (P.afterNudge) { o.updateMatrixWorld(true); P.afterNudge(it, tip0); } // e.g. the cup stops on bone
    return true;
  }

  // ---------- opacity / visibility (Structures panel) ----------
  setLook(ids, visible, opacity) {
    for (const it of this.items) if (!ids || ids.includes(it.id)) {
      it.obj.visible = visible;
      it.obj.traverse(m => { if (m.isMesh) { const tr = opacity < 0.999; if (m.material.transparent !== tr) { m.material.transparent = tr; m.material.depthWrite = !tr; m.material.needsUpdate = true; } m.material.opacity = opacity; } });
    }
  }

  // ---------- saving ----------
  serialize() {
    const out = [];
    for (const it of this.items) {
      if (it.state === 'tray' || it.held || it.onTool) continue;
      const o = it.obj; out.push({ id: it.id, parent: it.parentKind, m: o.matrix.toArray(), seated: it.seated ? it.seated.kind : null });
    }
    return { items: out, tray: { p: this.tray.position.toArray(), r: this.tray.rotation.y } };
  }
  restore(s) {
    if (!s) return;
    if (s.tray) { this.tray.position.fromArray(s.tray.p); this.tray.rotation.y = s.tray.r; this.tray.updateMatrixWorld(true); }
    for (const e of s.items || []) {
      const it = this.byId[e.id]; if (!it) continue;
      if (e.seated === 'charnley') { this.poseCharnley(); continue; }
      const parent = e.parent === 'femur' ? this.app.femurGroup : e.parent === 'patient' ? this.app.patient : this.app.scene;
      parent.add(it.obj); it.obj.matrix.fromArray(e.m); it.obj.matrix.decompose(it.obj.position, it.obj.quaternion, it.obj.scale);
      it.state = 'placed'; it.parentKind = e.parent;
    }
  }
}
export { CATALOG };
