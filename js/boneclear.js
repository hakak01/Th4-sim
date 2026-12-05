// Retractors that rest on bone: a Hohmann or a Steinmann pin (bone spike) that is put down with its tip or blade
// inside the pelvis or femur is lifted out, the shortest way, until it lies on the bone surface. Its angle is kept.
import * as THREE from 'three';
import { sampleVol } from './assets.js';

const CLEAR = 0.0008; // the tip rests 0.8 mm off the bone surface ("on bone" is within 4 mm)

// points on each instrument (local frame: tip at the origin, handle along +Y) that must stay out of bone
function points(kind) {
  const p = [];
  if (kind === 'hohmann') {
    for (let y = 0; y <= 0.23; y += 0.005) p.push(new THREE.Vector3(0, y, y < 0.07 ? 0 : -0.006));
    for (let y = 0.02; y <= 0.07; y += 0.005) { p.push(new THREE.Vector3(0.011, y, 0)); p.push(new THREE.Vector3(-0.011, y, 0)); }
    for (let y = 0.004; y < 0.02; y += 0.004) { const w = 0.011 * y / 0.02; p.push(new THREE.Vector3(w, y, 0)); p.push(new THREE.Vector3(-w, y, 0)); }
  } else if (kind === 'pin') {
    for (let y = 0; y <= 0.156; y += 0.004) p.push(new THREE.Vector3(0, y, 0));
  }
  return p;
}
const PTS = { hohmann: points('hohmann'), pin: points('pin') };

export function isBoneRetractor(it) { return !!PTS[it.kind]; }

// move the instrument out of bone; returns how far it moved (m)
// First try drawing it back along its own shaft (as you would pull it out); if the shaft itself crosses bone,
// lift it the shortest way out instead. The smaller move wins.
export function keepOutOfBone(app, it) {
  const pts = PTS[it.kind]; if (!pts) return 0;
  const P = app.proc, o = it.obj, femVol = app.assets.vols.femur;
  const Fi = app.rig.Mfem.clone().invert(), f = new THREE.Vector3();
  const sd = (b) => { // signed distance to bone (negative inside), body frame; reamed and resected bone does not count
    let d = P.hipSD(b);
    f.copy(b).applyMatrix4(Fi); if (!P.removedFem(f)) d = Math.min(d, sampleVol(femVol, f.x, f.y, f.z));
    return d;
  };
  o.updateMatrixWorld(true); app.patient.updateMatrixWorld(true);
  const toB = new THREE.Matrix4().copy(app.patient.matrixWorld).invert();
  const M0 = new THREE.Matrix4().multiplyMatrices(toB, o.matrixWorld); // instrument -> body
  const P0 = pts.map(p => p.clone().applyMatrix4(M0));
  const worstAt = (off) => { let w = null, wd = CLEAR; const b = new THREE.Vector3(); for (const p of P0) { b.copy(p).add(off); const d = sd(b); if (d < wd) { wd = d; w = b.clone(); } } return { w, wd }; };
  if (!worstAt(new THREE.Vector3()).w) return 0;
  // 1) back out along the shaft, up to 4 cm
  const ax = new THREE.Vector3(0, 1, 0).transformDirection(M0).normalize();
  let offA = null; for (let s = 0.0005; s <= 0.04; s += 0.0005) { const off = ax.clone().multiplyScalar(s); if (!worstAt(off).w) { offA = off; break; } }
  // 2) the shortest way out: step along the distance gradient at the deepest point
  const offB = new THREE.Vector3(); const g = new THREE.Vector3(), e = 0.0008;
  for (let k = 0; k < 60; k++) {
    const { w, wd } = worstAt(offB); if (!w) break;
    const dx = (v) => sd(w.clone().add(v)) - sd(w.clone().sub(v));
    g.set(dx(new THREE.Vector3(e, 0, 0)), dx(new THREE.Vector3(0, e, 0)), dx(new THREE.Vector3(0, 0, e)));
    if (g.lengthSq() < 1e-12) g.copy(ax);
    offB.addScaledVector(g.normalize(), Math.min(0.01, CLEAR - wd + 0.0003));
  }
  const off = offA && offA.length() <= offB.length() * 1.5 ? offA : offB;
  const pw = o.getWorldPosition(new THREE.Vector3()).add(off.clone().transformDirection(app.patient.matrixWorld).multiplyScalar(off.length()));
  o.position.copy(o.parent ? o.parent.worldToLocal(pw) : pw); o.updateMatrixWorld(true);
  return off.length();
}
