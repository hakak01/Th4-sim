// Templating plan and the femoral canal-fit model: where a broach or stem of a given size comes to rest,
// what the neck cut means for the stem, and where the final stem sits. Methods of Procedure (proc.js).
import * as THREE from 'three';
import { sampleVol } from './assets.js';
import { stemSize, headCentreStem, stemFrame, seatBroach, stemContact, cortexT } from './implants.js';
import { stemSizes, sizeLabel, necks, neckOf, neckOk, headDiams, headOffsets, headFits, cupRange } from './systems.js';

const D2R = Math.PI / 180;
const mm = (m) => (m * 1000).toFixed(0);

export const PLAN = {
  // ---------- templating plan ----------
  computePlan() {
    const [cMin, cMax] = cupRange();
    const od = Math.max(cMin, Math.min(cMax, 2 * Math.round((this.headR * 2000 + 6) / 2)));
    const cupC = this.A.clone().add(new THREE.Vector3(0.003, 0, -0.001));
    const plan = { cup: od, cupC, version: 12 };
    // the largest head this cup takes (36 mm when it fits)
    plan.headD = [...headDiams()].reverse().find(d => d <= 36 && headFits(d, od)) || headDiams()[0];
    let best = null; const nSz = stemSizes();
    for (let k = 1; k <= nSz; k++) {
      const sz = stemSize(k);
      const fit = this.fitBroach(sz, 12, 0, 0, true); // template: intact bone
      if (!fit.seated) continue;
      const sh = this.shoulderHeight(fit.M, sz);
      if (sh < 0.004 || sh > 0.025) continue;
      const cost = Math.abs(sh - 0.012);
      if (!best || cost < best.cost) best = { k, fit, shoulderAboveLT: sh, cost };
    }
    if (!best) { const k = Math.ceil(nSz / 2); best = { k, fit: this.fitBroach(stemSize(k), 12, 0, 0, true), shoulderAboveLT: 0.012 }; }
    // neck option and head length to restore leg length and offset
    let opt = null;
    for (let high = 0; high < necks().length; high++) for (const hl of headOffsets(plan.headD, 0)) { // planned with the first head material
      if (!neckOk(high, best.k)) continue;
      const r = this.reconstruction(best.fit.M, stemSize(best.k), high, hl, cupC);
      const cost = Math.abs(r.lld) + 0.6 * Math.abs(r.offset);
      if (!opt || cost < opt.cost) opt = { high, hl, cost, r };
    }
    Object.assign(plan, { stem: best.k, cutLevel: Math.max(0.006, best.shoulderAboveLT + 0.001), high: opt.high, headLen: opt.hl, recon: opt.r });
    // cut angle that runs from the calcar point to the saddle
    const sav = { ...this.S.neck }; this.S.neck.level = plan.cutLevel;
    let lo = 15, hi = 65;
    for (let i = 0; i < 30; i++) { const mid = (lo + hi) / 2; this.S.neck.angle = mid; const c = this.neckPlane(); const k = c.p.clone().sub(c.sp).dot(c.n) / this.shaftD.dot(c.n); if (k > 0) lo = mid; else hi = mid; }
    plan.cutAngle = Math.round((lo + hi) / 2);
    this.S.neck = { ...sav, level: plan.cutLevel, angle: plan.cutAngle };
    this.plan = plan;
  },
  // centre line of the medullary canal (endosteal walls), the line a straight stem follows
  fitCanalAxis() {
    const up0 = this.shaftD.clone();
    const pcp = this.pcAxis.clone().sub(up0.clone().multiplyScalar(this.pcAxis.dot(up0))).normalize();
    const ap = new THREE.Vector3().crossVectors(pcp, up0).normalize();
    const t0 = this.LT.clone().sub(this.shaftP).dot(up0);
    const wall = (c, dir) => { for (let r = 0; r < 0.04; r += 0.0005) { const q = c.clone().addScaledVector(dir, r); if (sampleVol(this.vol.femur, q.x, q.y, q.z) + cortexT(q, this.LT.z) > 0) return r; } return 0.04; };
    const C = [];
    for (let h = 0.0; h >= -0.12; h -= 0.01) {
      const c = this.shaftP.clone().addScaledVector(up0, t0 + h);
      const m = wall(c, pcp), l = wall(c, pcp.clone().negate()), a = wall(c, ap), b = wall(c, ap.clone().negate());
      C.push(c.clone().addScaledVector(pcp, (m - l) / 2).addScaledVector(ap, (a - b) / 2));
    }
    const mean = C.reduce((s, q) => s.add(q), new THREE.Vector3()).multiplyScalar(1 / C.length);
    let d = C[0].clone().sub(C[C.length - 1]).normalize();
    for (let it = 0; it < 20; it++) { const n = new THREE.Vector3(); for (const q of C) { const v = q.clone().sub(mean); n.addScaledVector(v, v.dot(d)); } d = n.normalize(); }
    if (d.dot(up0) < 0) d.negate();
    this.canalP = mean; this.canalD = d;
  },
  // height of the medial shoulder of the stem above the LT tip, along the shaft axis
  shoulderHeight(M, sz) {
    const p = new THREE.Vector3(sz.w0 + sz.F, 0, 0).applyMatrix4(M);
    return p.clone().sub(this.LT).dot(this.shaftD);
  },
  // stem axis and frame for given version / varus / lateral entry
  stemAxes(versionDeg, varusDeg, lat) {
    const up = this.canalD.clone();
    const pc = this.pcAxis.clone().sub(up.clone().multiplyScalar(this.pcAxis.dot(up))).normalize(); // lateral->medial, perp to axis
    let med = pc.clone().applyAxisAngle(up, -versionDeg * D2R);
    // varus: tilt the axis in the stem's coronal plane (varus = distal tip lateral)
    const ap = new THREE.Vector3().crossVectors(med, up).normalize();
    const upV = up.clone().applyAxisAngle(ap, -varusDeg * D2R).normalize(); // + varus: tip toward the lateral cortex
    med = med.sub(upV.clone().multiplyScalar(med.dot(upV))).normalize();
    // reference point: shaft axis at LT level + 15mm, shifted laterally by entry offset
    const t = this.LT.clone().sub(this.canalP).dot(up);
    const ref = this.canalP.clone().addScaledVector(up, t + 0.015).addScaledVector(med, -lat);
    return { up: upV, med, ref };
  },
  fitBroach(sz, versionDeg, varusDeg, lat, intact) { return this.fitBroachFull(sz, versionDeg, varusDeg, 0, lat, intact); },
  // the bone your neck cut has taken away cannot grip the stem: a lower (or tilted) cut removes the top of the
  // metaphysis, so the stem sinks further before it is stable (short leg); bone left by a high cut can hold it up
  cutSkip() {
    if (!this.S.neck.done) return { key: 'intact', skip: null };
    const c = this.neckPlane(); const f = (v) => v.toArray().map(x => (x * 1000).toFixed(1)).join(',');
    const t = new THREE.Vector3();
    return { key: `${f(c.p)},${f(c.n.clone().multiplyScalar(100))},${f(c.sp)},${f(c.sn.clone().multiplyScalar(100))}`, skip: (q) => t.copy(q).sub(c.p).dot(c.n) > 0 && t.copy(q).sub(c.sp).dot(c.sn) > 0 };
  },
  // height of the medial shoulder above (+) or below (-) your neck cut, along the shaft, at the shoulder itself
  shoulderToCut(M, sz) {
    if (!this.S.neck.done) return this.shoulderHeight(M, sz) - this.S.neck.level;
    const q = new THREE.Vector3(sz.w0 + sz.F, 0, 0).applyMatrix4(M); const c = this.neckPlane();
    return q.sub(c.p).dot(c.n) / (this.shaftD.dot(c.n) || 1e-6);
  },
  // Where a broach or stem of this size comes to rest. It is seated along the canal at this version and entry offset
  // (it stops when its metaphyseal part grips the cortex), then tilted about its shoulder by any varus/valgus and
  // flexion/extension, sitting about 1 mm prouder for every degree off the canal axis.
  fitBroachFull(sz, versionDeg, varusDeg, flexDeg, lat, intact) {
    const cut = intact ? { key: 'intact', skip: null } : this.cutSkip();
    const key = `${sz.sys},${sz.k},${versionDeg.toFixed(1)},${(lat * 1000).toFixed(1)},${cut.key}`;
    this._fitCache = this._fitCache || new Map();
    let fit = this._fitCache.get(key);
    const ax = this.stemAxes(versionDeg, 0, lat);
    if (!fit) { const frameAt = (d) => stemFrame(ax.up, ax.med, ax.ref.clone().addScaledVector(ax.up, -d)); fit = seatBroach(this.vol.femur, this.LT.z, sz, frameAt, cut.skip ? { skip: cut.skip } : {}); if (this._fitCache.size > 200) this._fitCache.clear(); this._fitCache.set(key, fit); }
    const tilt = Math.hypot(varusDeg, flexDeg);
    if (tilt < 0.05) return { ...fit, varus: 0, flex: 0, up: ax.up.clone(), med: ax.med.clone() };
    // a straight stem tilts about the middle of its length: its proximal part against the calcar, its tip against the opposite cortex
    const O = new THREE.Vector3().setFromMatrixPosition(fit.M).addScaledVector(ax.up, -sz.L * 0.5); const apx = new THREE.Vector3().crossVectors(ax.med, ax.up).normalize();
    const Rm = new THREE.Matrix4().makeRotationAxis(apx, -varusDeg * D2R).multiply(new THREE.Matrix4().makeRotationAxis(ax.med, flexDeg * D2R));
    const up = ax.up.clone().applyMatrix4(Rm).normalize(); const proud = tilt * 0.001;
    const M = new THREE.Matrix4().makeTranslation(O.x + up.x * proud, O.y + up.y * proud, O.z + up.z * proud).multiply(Rm).multiply(new THREE.Matrix4().makeTranslation(-O.x, -O.y, -O.z)).multiply(fit.M);
    const c = stemContact(this.vol.femur, this.LT.z, sz, M);
    const Or = new THREE.Vector3().setFromMatrixPosition(M), O0 = new THREE.Vector3().setFromMatrixPosition(fit.M);
    return { ...fit, M, d: fit.d - Or.clone().sub(O0).dot(up), perf: c.perf, tipPerf: c.tipPerf, varus: varusDeg, flex: flexDeg, up, med: new THREE.Vector3(1, 0, 0).transformDirection(M).normalize() };
  },
  reconstruction(M, sz, high, headLen, cupC) {
    const hc = headCentreStem(sz, high, headLen).centre.clone().applyMatrix4(M); // femur rest
    // reduced in neutral: femur translated by d = (cupC - A) - (hc - H)
    const d = cupC.clone().sub(this.A).sub(hc.clone().sub(this.H));
    return { lld: -d.z, offset: -d.x, headF: hc, d };
  },
  // What this neck cut means for the stem: a press-fit stem seats where the canal grips it, so the size whose shoulder
  // comes level with your cut decides the leg length (with the planned neck and head).
  cutPrediction() {
    const S = this.S; let best = null; const n = stemSizes();
    for (let k = 1; k <= n; k++) {
      const sz = stemSize(k); const fit = this.fitBroach(sz, S.targets.version, 0, 0); if (!fit.seated) continue;
      const tc = this.shoulderToCut(fit.M, sz); if (!best || Math.abs(tc) < Math.abs(best.tc)) best = { k, sz, fit, tc };
    }
    if (!best) return null;
    const r = this.reconstruction(best.fit.M, best.sz, this.plan.high, this.plan.headLen, this.plan.cupC); const L = Math.round(r.lld * 1000);
    const leg = `leg ${L > 0 ? '+' : ''}${L} mm with the planned neck and head`;
    const flush = Math.abs(best.tc) <= 0.003 ? 'sits level with this cut' : `comes closest to this cut (${mm(Math.abs(best.tc))} mm ${best.tc > 0 ? 'above' : 'below'} it)`;
    return best.k === this.plan.stem ? `The templated size ${sizeLabel(best.k)} ${flush}: ${leg}.` : `Size ${sizeLabel(best.k)} ${flush}, not the templated ${sizeLabel(this.plan.stem)}. Sized to this cut: ${leg}.`;
  },
  // Where the final stem sits. Usually where the last broach sat. A collared stem stops when its collar meets the
  // calcar: if the broach sat below your cut and the calcar was not planed, the stem sits that much prouder (longer leg).
  collarLift() {
    const S = this.S; if (!S.broach.M || !S.broach.sz || !S.neck.done || S.calcar.done || !neckOf(S.trial.high).collar) return 0;
    return Math.max(0, -this.shoulderToCut(S.broach.M, S.broach.sz));
  },
  stemM() {
    const S = this.S; const gap = S.fin.stem ? this.collarLift() : 0; if (gap < 0.0005) return S.broach.M;
    const up = new THREE.Vector3(0, 1, 0).transformDirection(S.broach.M).normalize(); const n = this.neckPlane().n;
    const s = gap * this.shaftD.dot(n) / (up.dot(n) || 1e-6);
    return new THREE.Matrix4().makeTranslation(up.x * s, up.y * s, up.z * s).multiply(S.broach.M);
  },
};
