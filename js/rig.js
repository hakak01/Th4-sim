// Limb kinematics in the body frame (metres; +X patient left, +Y posterior, +Z superior).
import * as THREE from 'three';
const V3 = (a) => new THREE.Vector3(a[0], a[1], a[2]);
const PAT_RATIO = 0.7; // patellar flexion / knee flexion

export class Rig {
  constructor(L) {
    this.L = L;
    this.H = V3(L.head_center);            // native femoral head centre (femur rest frame)
    this.A = V3(L.acet_center);
    this.K = V3(L.knee);
    this.Ank = V3(L.ankle);
    this.tea = V3(L.epi_med).sub(V3(L.epi_lat)).normalize();
    this.u = this.H.clone().sub(this.K).normalize(); // mechanical axis, knee -> hip
    this.pose = { flex: 35, add: 8, rot: 0, knee: 45 };
    this.headF = this.H.clone();   // head centre in femur frame (prosthetic after THA)
    this.joint = this.H.clone();   // joint centre in pelvis frame
    this.shift = new THREE.Vector3(); // extra translation (dislocation / retraction)
    this.Mfem = new THREE.Matrix4(); this.Mtib = new THREE.Matrix4(); this.Mpat = new THREE.Matrix4(); this.Q = new THREE.Matrix4();
    this.patShift = null; // patella pulled toward the knee axis (m) per 10 deg of knee flexion, fitted to the femur (fitPatella)
    this.update();
  }
  rotation(flex, add, rot) {
    const q1 = new THREE.Matrix4().makeRotationAxis(new THREE.Vector3(-1, 0, 0), THREE.MathUtils.degToRad(flex));
    const q2 = new THREE.Matrix4().makeRotationAxis(new THREE.Vector3(0, -1, 0), THREE.MathUtils.degToRad(add));
    const q3 = new THREE.Matrix4().makeRotationAxis(this.u, THREE.MathUtils.degToRad(rot));
    return q1.multiply(q2).multiply(q3);
  }
  femurMatrix(p = this.pose, out = new THREE.Matrix4()) {
    const Q = this.rotation(p.flex, p.add, p.rot);
    const t = this.joint.clone().add(this.shift);
    out.makeTranslation(t.x, t.y, t.z).multiply(Q).multiply(new THREE.Matrix4().makeTranslation(-this.headF.x, -this.headF.y, -this.headF.z));
    return out;
  }
  kneeMatrix(knee) {
    const K = this.K;
    return new THREE.Matrix4().makeTranslation(K.x, K.y, K.z)
      .multiply(new THREE.Matrix4().makeRotationAxis(this.tea, THREE.MathUtils.degToRad(knee)))
      .multiply(new THREE.Matrix4().makeTranslation(-K.x, -K.y, -K.z));
  }
  update() {
    this.femurMatrix(this.pose, this.Mfem);
    this.Q = this.rotation(this.pose.flex, this.pose.add, this.pose.rot);
    this.Mtib.copy(this.Mfem).multiply(this.kneeMatrix(this.pose.knee));
    this.Mpat.copy(this.Mfem).multiply(this.patellaMatrix(this.pose.knee));
  }
  // The patella glides on the trochlea and then the condyles: it turns about the knee axis by about two thirds of
  // the knee angle, and comes closer to the axis as it moves onto the smaller distal radius of the condyles.
  patellaMatrix(knee, shift) {
    const K = this.K, a = Math.max(0, knee);
    if (shift === undefined) { const t = this.patShift; shift = 0; if (t) { const f = Math.min(a / 10, t.length - 1.001); const i = Math.floor(f); shift = t[i] + (t[i + 1] - t[i]) * (f - i); } }
    const R = new THREE.Matrix4().makeRotationAxis(this.tea, THREE.MathUtils.degToRad(PAT_RATIO * a));
    const c = this.patC ? this.patC.clone().sub(K) : new THREE.Vector3(); c.addScaledVector(this.tea, -c.dot(this.tea)); // radial direction, rest frame
    const toAxis = c.lengthSq() > 1e-9 ? c.normalize().multiplyScalar(-shift) : c;
    return new THREE.Matrix4().makeTranslation(K.x, K.y, K.z).multiply(R).multiply(new THREE.Matrix4().makeTranslation(-K.x + toAxis.x, -K.y + toAxis.y, -K.z + toAxis.z));
  }
  // where a femur-rest point is now (body frame)
  femPoint(p) { return p.clone().applyMatrix4(this.Mfem); }
  tibPoint(p) { return p.clone().applyMatrix4(this.Mtib); }
}

// Small Gauss-Newton solver: move hip angles so a grabbed point follows a target (VR leg handling).
export function solveGrab(rig, grabRest, onTibia, target, limits, iters = 6) {
  const p = rig.pose;
  let x = [p.flex, p.add, p.rot];
  const x0 = x.slice();
  const wReg = [0.0004, 0.0008, 0.00015]; // twist is cheapest, so lifting a bent leg rotates the hip
  const pos = (xx) => {
    const m = rig.femurMatrix({ flex: xx[0], add: xx[1], rot: xx[2], knee: p.knee });
    if (onTibia) m.multiply(rig.kneeMatrix(p.knee));
    return grabRest.clone().applyMatrix4(m);
  };
  for (let it = 0; it < iters; it++) {
    const f0 = pos(x); const r = f0.clone().sub(target);
    const J = [];
    for (let k = 0; k < 3; k++) { const xx = x.slice(); xx[k] += 0.5; J.push(pos(xx).sub(f0).multiplyScalar(2)); }
    // normal equations (3x3)
    const A = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], b = [0, 0, 0];
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < 3; j++) A[i][j] = J[i].dot(J[j]);
      A[i][i] += wReg[i];
      b[i] = -J[i].dot(r) - wReg[i] * (x[i] - x0[i]);
    }
    const d = solve3(A, b); if (!d) break;
    for (let k = 0; k < 3; k++) x[k] += Math.max(-8, Math.min(8, d[k]));
    x[0] = clamp(x[0], limits.flex[0], limits.flex[1]);
    x[1] = clamp(x[1], limits.add[0], limits.add[1]);
    x[2] = clamp(x[2], limits.rot[0], limits.rot[1]);
  }
  p.flex = x[0]; p.add = x[1]; p.rot = x[2];
}
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
function solve3(A, b) {
  const m = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < 3; c++) {
    let piv = c; for (let r = c + 1; r < 3; r++) if (Math.abs(m[r][c]) > Math.abs(m[piv][c])) piv = r;
    if (Math.abs(m[piv][c]) < 1e-12) return null;
    [m[c], m[piv]] = [m[piv], m[c]];
    for (let r = 0; r < 3; r++) if (r !== c) { const f = m[r][c] / m[c][c]; for (let k = c; k < 4; k++) m[r][k] -= f * m[c][k]; }
  }
  return [m[0][3] / m[0][0], m[1][3] / m[1][1], m[2][3] / m[2][2]];
}

// Several hands on the leg at once (thigh, knee, foot). Solves hip flexion, adduction, rotation and,
// when a hand is below the knee, knee flexion so each grabbed point follows its hand. Returns how far
// the leg is from where the hands want it (m), which tells us when a joint limit is reached.
export function solveGrabMulti(rig, grabs, limits, iters = 4) {
  const p = rig.pose;
  // One hand on the foot or shin: the leg folds rather than straightens, as when you hold a heavy leg by the heel.
  // Pull the foot back toward the buttock and the knee bends; push it up toward the head and the hip flexes
  // (the knee stays bent); lift it toward the ceiling and the hip rotates internally. Straightening the knee or
  // the hip is slower (stiffer), so it happens only when nothing else can follow the hand.
  // With a hand on the thigh or knee as well, the knee follows both hands.
  const oneShin = grabs.length === 1 && grabs[0].onTibia;
  const useKnee = grabs.some(g => g.onTibia);
  const n = useKnee ? 4 : 3;
  let x = [p.flex, p.add, p.rot, p.knee];
  const x0 = x.slice();
  // the ratios between the weights decide which joint moves; their size decides how closely the leg follows the hand
  const wBase = oneShin ? [0.0001, 0.001, 0.00003, 0.000025] : [0.0004, 0.0008, 0.00015, 0.0003];
  const wBack = oneShin ? [0.0005, 0.001, 0.00003, 0.00016] : wBase; // weight when moving toward extension (flex, knee)
  const lo = [limits.flex[0], limits.add[0], limits.rot[0], 0], hi = [limits.flex[1], limits.add[1], limits.rot[1], limits.knee ? limits.knee[1] : 120];
  const pos = (xx, g) => {
    const m = rig.femurMatrix({ flex: xx[0], add: xx[1], rot: xx[2], knee: xx[3] });
    if (g.onTibia) m.multiply(rig.kneeMatrix(xx[3]));
    return g.rest.clone().applyMatrix4(m);
  };
  let resid = 0;
  for (let it = 0; it < iters; it++) {
    const A0 = [...Array(n)].map(() => new Array(n).fill(0)), b0 = new Array(n).fill(0);
    resid = 0;
    for (const g of grabs) {
      const f0 = pos(x, g); const r = f0.clone().sub(g.target); resid = Math.max(resid, r.length());
      const J = [];
      for (let k = 0; k < n; k++) { const xx = x.slice(); xx[k] += 0.5; J.push(pos(xx, g).sub(f0).multiplyScalar(2)); }
      for (let i = 0; i < n; i++) { for (let j = 0; j < n; j++) A0[i][j] += J[i].dot(J[j]); b0[i] -= J[i].dot(r); }
    }
    // solve with the base weights; where that straightens the hip or knee, solve again with the stiffer weights
    const step = (w) => { const A = A0.map(r => r.slice()), b = b0.slice(); for (let i = 0; i < n; i++) { A[i][i] += w[i]; b[i] -= w[i] * (x[i] - x0[i]); } return solveN(A, b); };
    let d = step(wBase); if (!d) break;
    if (oneShin) {
      const w = wBase.map((v, k) => ((k === 0 || k === 3) && x[k] + d[k] < x0[k] ? wBack[k] : v));
      if (w.some((v, k) => v !== wBase[k])) d = step(w) || d;
    }
    for (let k = 0; k < n; k++) x[k] = Math.max(lo[k], Math.min(hi[k], x[k] + Math.max(-8, Math.min(8, d[k]))));
  }
  p.flex = x[0]; p.add = x[1]; p.rot = x[2]; if (useKnee) p.knee = x[3];
  // How far the leg is behind the hands. With two hands, the hands' shared movement counts in full: VR hands are not
  // held together by a real leg, so a small mismatch between them is not force on the leg.
  let end = 0; const c = new THREE.Vector3();
  for (const g of grabs) { const e = g.target.clone().sub(pos(x, g)); c.addScaledVector(e, 1 / grabs.length); end = Math.max(end, e.length()); }
  return grabs.length > 1 ? Math.max(c.length(), 0.5 * end) : end;
}
function solveN(A, b) {
  const n = b.length; const m = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < n; c++) {
    let piv = c; for (let r = c + 1; r < n; r++) if (Math.abs(m[r][c]) > Math.abs(m[piv][c])) piv = r;
    if (Math.abs(m[piv][c]) < 1e-14) return null;
    [m[c], m[piv]] = [m[piv], m[c]];
    for (let r = 0; r < n; r++) if (r !== c) { const f = m[r][c] / m[c][c]; for (let k = c; k <= n; k++) m[r][k] -= f * m[c][k]; }
  }
  return m.map((r, i) => r[n] / r[i]);
}

// Fit how far the patella moves toward the knee axis at each 10 deg of knee flexion, so its back surface keeps the
// same small gap to the femur as its closest fit in the first 60 deg (on the trochlea). Uses the femur's BVH (three-mesh-bvh).
export function fitPatella(rig, femurGeom, patGeom) {
  if (!femurGeom.boundsTree) femurGeom.computeBoundsTree();
  const pp = patGeom.attributes.position; const pts = [];
  const c = new THREE.Vector3(); for (let i = 0; i < pp.count; i++) c.add(new THREE.Vector3().fromBufferAttribute(pp, i)); c.multiplyScalar(1 / pp.count);
  rig.patC = c;
  for (let i = 0; i < pp.count; i += 3) pts.push(new THREE.Vector3().fromBufferAttribute(pp, i));
  const hit = {}; const q = new THREE.Vector3();
  const gap = (knee, shift) => { const M = rig.patellaMatrix(knee, shift); let g = 1; for (const p of pts) { q.copy(p).applyMatrix4(M); const r = femurGeom.boundsTree.closestPointToPoint(q, hit, 0, g); if (r && r.distance < g) g = r.distance; } return g; };
  // reference gap: the smallest in the first 60 deg with no shift (where the patella sits deepest in the groove)
  const raw = []; for (let k = 0; k <= 150; k += 10) raw.push(gap(k, 0));
  const target = Math.max(0.002, Math.min(...raw.slice(0, 7)));
  const out = [];
  for (let k = 0, j = 0; k <= 150; k += 10, j++) {
    let lo = -0.01, hi = 0.03;
    for (let it = 0; it < 14; it++) { const m = (lo + hi) / 2; if (gap(k, m) > target) lo = m; else hi = m; }
    out.push(lo);
  }
  rig.patShift = out; rig.update();
  return { target, raw, shift: out };
}
