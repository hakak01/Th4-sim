// Posterior approach THA: steps, state, checks and feedback.
import * as THREE from 'three';
import { setCutPath, G, boneFaceMaterial, bindFace, NOISE_GLSL } from './mats.js';
import { HAND } from './hand.js';
import { FEMTRACK } from './femtrack.js';
import { FIX } from './fixes.js';
import { STEPS } from './steps.js';
import { openGLSL, ZONE_FN } from './deform.js';
import { sampleVol, volTexture } from './assets.js';
import { stemSize, stemUniforms, headCentreStem, stemFrame, seatBroach, stemContact, stemMesh, cupMesh, reamerMesh, sawMesh, charnleyMesh, cortexT, NECK_ANGLE } from './implants.js';
import { NAMES } from './scene.js';
import { SYS, stemSizes, stemLabel, sizeLabel, necks, neckOf, neckOk, neckName, headDiams, headOffsets, defaultHeadLen, snapHead, setHeadMat, headLabel, minCupFor, headFits, headFitMsg, cupRange, implantRecord } from './systems.js';
import { LAYER, FLAP } from './deform.js';

const V3 = (a) => new THREE.Vector3(a[0], a[1], a[2]);
const D2R = Math.PI / 180, R2D = 180 / Math.PI;
const mm = (m) => (m * 1000).toFixed(0);
const mm1 = (m) => (m * 1000).toFixed(1);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const ROTATORS = ['piri', 'sgem', 'oint', 'igem', 'qf', 'oext'];
export const FEM_SHIFT = new THREE.Vector3(-0.07, 0.045, -0.045); // proximal femur delivered into the wound (dislocated, femoral preparation)
export const ACET_SHIFT = new THREE.Vector3(0.0, -0.055, -0.01); // femur retracted anteriorly for acetabular work

export class Procedure {
  constructor(app) {
    this.app = app; const L = app.assets.L; this.L = L;
    this.H = V3(L.head_center); this.A = V3(L.acet_center); this.headR = L.head_r;
    this.LT = V3(L.LT); this.GT = V3(L.GT);
    this.shaftP = V3(L.shaft_point); this.shaftD = V3(L.shaft_dir).normalize();
    this.neckAx = V3(L.neck_axis).normalize();
    this.pcAxis = V3(L.pc_med).sub(V3(L.pc_lat));
    this.vol = app.assets.vols;
    this.saddle = this.findSaddle(V3(L.neck_center));
    this.texF = volTexture(this.vol.femur); this.texH = volTexture(this.vol.hip);
    this.S = this.freshState();
    this.results = {};
    this.fitCanalAxis();
    this.computePlan();
    this.S.targets.neckLevel = this.plan.cutLevel;
    setHeadMat(0); this.S.trial.headD = this.plan.headD; this.S.trial.headLen = defaultHeadLen(this.plan.headD); this.S.cup.size = Math.max(cupRange()[0], Math.min(cupRange()[1], this.S.cup.size));
    this.buildProps();
    this.steps = STEPS(this);
    this.cur = 0; this.anims = new Set();
    this.pickFem = this.femurSamples();
  }
  freshState() {
    return {
      incision: null, fascia: null, released: {}, capsule: null, retract: 0, deepRetract: 0,
      marks: {}, fat: null, fatN: null, tags: {}, repairs: {}, closed: {}, small: false,
      targets: { incl: 40, antev: 15, tol: 10, version: 12, vtol: 3, neckLevel: 0.012 },
      dislocated: false, neck: { level: 0.012, angle: 45, done: false, hand: null, vertHand: null, complete: 0, useHand: false, tilt: 0 },
      head: { cut: false, removed: false, teresIntact: null, teresCut: false, measured: 0 },
      acet: { retr: {}, exposure: 0, bites: [], labrumOut: false, pulvinarOut: false, femurForward: false, tal: false },
      reams: [], ream: { size: 46, incl: 40, antev: 15, depth: 0.0, sup: 0.0 },
      cup: { size: Math.max(cupRange()[0], Math.min(cupRange()[1], 54)), incl: 40, antev: 15, done: false, screws: [], seat: 0, trialDone: false },
      liner: { done: false, tilt: 0 },
      box: { engaged: false, depth: 0, done: false }, canal: { entry: null, depth: 0, done: false, perf: false }, bh: null,
      broach: { size: 6, version: 12, varus: 0, lat: 0, done: false, fit: null },
      calcar: { done: false },
      trial: { high: 0, headLen: defaultHeadLen(36), headD: 36, headMat: 0, reduced: false, onTrunnion: false },
      fin: { stem: false, stemSeat: 0, head: false, headSeat: 0, reduced: false },
      final: false, repaired: false, quizI: 0,
    };
  }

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
  }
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
  }
  // height of the medial shoulder of the stem above the LT tip, along the shaft axis
  shoulderHeight(M, sz) {
    const p = new THREE.Vector3(sz.w0 + sz.F, 0, 0).applyMatrix4(M);
    return p.clone().sub(this.LT).dot(this.shaftD);
  }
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
  }
  fitBroach(sz, versionDeg, varusDeg, lat, intact) { return this.fitBroachFull(sz, versionDeg, varusDeg, 0, lat, intact); }
  // the bone your neck cut has taken away cannot grip the stem: a lower (or tilted) cut removes the top of the
  // metaphysis, so the stem sinks further before it is stable (short leg); bone left by a high cut can hold it up
  cutSkip() {
    if (!this.S.neck.done) return { key: 'intact', skip: null };
    const c = this.neckPlane(); const f = (v) => v.toArray().map(x => (x * 1000).toFixed(1)).join(',');
    const t = new THREE.Vector3();
    return { key: `${f(c.p)},${f(c.n.clone().multiplyScalar(100))},${f(c.sp)},${f(c.sn.clone().multiplyScalar(100))}`, skip: (q) => t.copy(q).sub(c.p).dot(c.n) > 0 && t.copy(q).sub(c.sp).dot(c.sn) > 0 };
  }
  // height of the medial shoulder above (+) or below (-) your neck cut, along the shaft, at the shoulder itself
  shoulderToCut(M, sz) {
    if (!this.S.neck.done) return this.shoulderHeight(M, sz) - this.S.neck.level;
    const q = new THREE.Vector3(sz.w0 + sz.F, 0, 0).applyMatrix4(M); const c = this.neckPlane();
    return q.sub(c.p).dot(c.n) / (this.shaftD.dot(c.n) || 1e-6);
  }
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
  }
  reconstruction(M, sz, high, headLen, cupC) {
    const hc = headCentreStem(sz, high, headLen).centre.clone().applyMatrix4(M); // femur rest
    // reduced in neutral: femur translated by d = (cupC - A) - (hc - H)
    const d = cupC.clone().sub(this.A).sub(hc.clone().sub(this.H));
    return { lld: -d.z, offset: -d.x, headF: hc, d };
  }

  // ---------- props: instruments, implants, cut faces ----------
  buildProps() {
    const app = this.app;
    this.props = new THREE.Group(); app.patient.add(this.props);
    // femoral neck cut face (in femur frame)
    this.faceMat = boneFaceMaterial(this.texF, this.vol.femur);
    this.faceMat.userData.U.uLTz.value = this.LT.z;
    this.face = new THREE.Mesh(new THREE.PlaneGeometry(0.1, 0.1), this.faceMat); this.face.visible = false; this.face.matrixAutoUpdate = false;
    app.femurGroup.add(this.face); bindFace(this.face, () => this.face.parent);
    this.face2Mat = boneFaceMaterial(this.texF, this.vol.femur); this.face2Mat.userData.U.uLTz.value = this.LT.z;
    this.face2 = new THREE.Mesh(new THREE.PlaneGeometry(0.08, 0.08), this.face2Mat); this.face2.visible = false; this.face2.matrixAutoUpdate = false;
    app.femurGroup.add(this.face2); bindFace(this.face2, () => this.face2.parent);
    // reaming cavity surfaces (in pelvis frame)
    this.cav = [];
    for (let i = 0; i < 12; i++) {
      const mat = boneFaceMaterial(this.texH, this.vol.hip);
      const U = mat.userData.U; U.uFemurCortex.value = 0; U.uCortex.value = 0.0007; U.uSelf.value = i;
      U.uSph.value = this.app.anat.items.hip.material.userData.U.uSph.value; U.uSphA.value = this.app.anat.items.hip.material.userData.U.uSphA.value;
      U.uSphN = this.app.anat.items.hip.material.userData.U.uSphN;
      const g = new THREE.Group();
      const sph = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 24), mat);
      const cyl = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 40, 1, true), mat); cyl.position.y = 0.5; // along +Y
      g.add(sph, cyl); g.visible = false; this.props.add(g); this.cav.push(g);
      bindFace(sph, this.props); bindFace(cyl, this.props);
    }
    this.tool = new THREE.Group(); this.props.add(this.tool);
    this.cupObj = null; this.stemObj = null; this.broachObj = null;
    // wound walls (fat)
    this.walls = null;
    this.charnley = null;
  }

  // lowest point of the superior neck between head and greater trochanter (where the neck cut meets the trochanter)
  findSaddle(neckC) {
    const pos = this.app.anat.items.femur.geometry.attributes.position; const bins = new Map();
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      if (Math.abs(y - neckC.y) > 0.01 || x > this.H.x - 0.012 || x < this.GT.x + 0.006) continue;
      const b = Math.round(x / 0.002); const cur = bins.get(b); if (!cur || z > cur.z) bins.set(b, new THREE.Vector3(x, y, z));
    }
    let best = null; for (const v of bins.values()) if (!best || v.z < best.z) best = v;
    return best || this.GT.clone().add(new THREE.Vector3(0.02, 0, -0.01));
  }
  femurSamples() { // femur-rest points on GT, LT, intertrochanteric region for bone impingement
    const pos = this.app.anat.items.femur.geometry.attributes.position; const pts = [];
    for (let i = 0; i < pos.count; i += 7) {
      const p = new THREE.Vector3().fromBufferAttribute(pos, i);
      const h = p.clone().sub(this.LT).dot(this.shaftD);
      if (h > -0.02 && h < 0.07 && p.distanceTo(this.H) > this.headR + 0.004) pts.push(p);
    }
    return pts;
  }

  // ---------- navigation ----------
  go(i) {
    i = clamp(i, 0, this.steps.length - 1);
    const prev = this.steps[this.cur];
    if (prev && prev.exit) prev.exit();
    this.app.sound && this.app.sound.stopAll();
    this.cur = i; const st = this.steps[i];
    this.app.drawTarget = null; this.app.tapTarget = null; this.app.limbEdit = false;
    if (this.app.vr) this.app.vr.msg = ''; // old messages belong to the old step
    this.clearTool();
    if (st.enter) st.enter();
    this.updateIdeal && this.updateIdeal();
    if (this.markObj) this.markObj.visible = ['plan', 'skin'].includes(st.id); // marker ink drawn for the incision only
    this.applyView(st, true);
    this.app.ui && this.app.ui.render();
    this.app.vr && this.app.vr.refresh();
    this.app.session && !this.restoring && this.app.session.save();
  }
  // ---------- the leg ----------
  // joint limits for the current state of the hip
  jointLimits() {
    const S = this.S;
    if (S.trial && S.trial.reduced) return { flex: [-20, 120], add: [-35, 35], rot: [-60, 90], knee: [0, 120] };
    if (S.dislocated) return { flex: [-15, 120], add: [-35, 45], rot: [-45, 95], knee: [0, 120] };
    const freed = S.capsule && S.released.piri && (S.released.oint || S.released.sgem);
    return { flex: [-15, 120], add: [-30, 30], rot: [-45, freed ? 95 : 45], knee: [0, 120] };
  }
  legPreset(name) {
    const S = this.S; const app = this.app; let t;
    if (name === 'neutral') t = { flex: 0, add: 0, rot: 0, knee: 20 };
    if (name === 'disloc') t = S.dislocated ? { flex: 85, add: 10, rot: 88, knee: 90 } : { flex: 60, add: 12, rot: 45, knee: 80 };
    if (name === 'acet') t = { flex: 30, add: 0, rot: 30, knee: 60, shift: S.neck.done ? ACET_SHIFT.clone() : undefined };
    if (name === 'femur') t = { flex: 85, add: 10, rot: 88, knee: 90, shift: S.dislocated ? FEM_SHIFT.clone() : undefined };
    if (name === 'stab') t = S.trial.reduced ? { flex: 90, add: 10, rot: 20, knee: 90 } : { flex: 90, add: 0, rot: 0, knee: 90 };
    if (!t) return;
    const lim = this.jointLimits(); t.flex = clamp(t.flex, ...lim.flex); t.add = clamp(t.add, ...lim.add); t.rot = clamp(t.rot, ...lim.rot);
    if (name === 'femur' && !S.dislocated) app.ui.toast('The hip is not dislocated yet: the leg goes to the position, but the femur stays in the socket.');
    if (name === 'stab' && !S.trial.reduced) app.ui.toast('Stability testing needs a reduced trial. The leg is placed at 90° flexion.');
    this.animatePose(t, 0.8, () => { app.ui.syncSliders(); app.vr && app.vr.refresh(); });
  }
  // operative field: camera framing and the clear zone (tissue held back by retractors)
  zoneCentre(kind) {
    if (kind === 'femur') return V3(this.L.neck_center).applyMatrix4(this.app.rig.Mfem);
    if (kind === 'post') return this.H.clone().applyMatrix4(this.app.rig.Mfem).add(new THREE.Vector3(-0.012, 0.024, -0.004));
    if (kind === 'acet') return this.A.clone();
    return this.woundCentre();
  }
  applyView(st, moveCam) {
    const v = typeof st.view === 'function' ? st.view() : (st.view || {});
    G.uZoneOn.value = v.zone ? 1 : 0;
    this.setZoneMask(v.mask ?? 0xffffff);
    if (moveCam) this._postDir = null;
    G.uStretchAll.value = this.S.dislocated && !this.S.trial.reduced && !this.S.fin.reduced ? 1 : 0;
    this.zoneKind = v.zone || null; this.zoneV = v; this._zoneKey = null;
    // acetabulum: the retracted wound stays over the pelvis while the femur is held forward;
    // femur: the wound follows the delivered femur and the retractors part every layer down to the neck
    this.setAnchor(this.anchorWanted(st)); G.uZoneSup.value = (v.zone === 'femur' || v.zone === 'post') ? 1 : 0; G.uZoneSkin.value = 1;
    if (v.zone) this.updateZone();
    if (this.walls) this.walls.visible = !!this.S.incision && !this.S.closed.skin && this.app.ui?.view === 'patient' && !this.deepField(); // when every layer is held apart the fat walls are not drawn
    if (moveCam && v.cam && this.app.focus) {
      const c = this.zoneCentre(v.cam);
      const dir = this.viewDir(v);
      this.app.focus(c, v.dist || 0.5, dir);
    }
    this.ensureExposure(st);
    this.app.tissueChanged && this.app.tissueChanged();
  }
  deepField() { return this.zoneKind === 'femur' || this.zoneKind === 'post' || this.app.retract.charnley.placed; } // the Charnley blades show the wound edges; the fat walls are not drawn
  // which layers the deep retraction moves (the posterior view keeps the rotators and capsule in place)
  setZoneMask(mask) {
    G.uZoneMask.value = mask;
    for (const m of Object.values(this.app.anat.items)) { const U = m.material.userData.U; if (U && U.uZoneMaskOk) U.uZoneMaskOk.value = (U.uLayerBit.value & mask) ? 1 : 0; }
  }
  // Around a retracted wound the superficial layers stay with the pelvis while the femur moves beneath them.
  setAnchor(to) {
    const S = this.S; if (S.incision) G.uAnchorC.value.copy(S.incision.reduce((a, q) => a.add(q), new THREE.Vector3()).multiplyScalar(1 / S.incision.length));
    if (this.restoring) { G.uAnchor.value = to; return; }
    if (Math.abs(G.uAnchor.value - to) > 0.01) this.animUniform(G.uAnchor, to, 0.6);
  }
  // The assistant opens the wound the first time a step needs it; after that it stays as the surgeon leaves it.
  ensureExposure(st) {
    const R = this.app.retract, S = this.S; if (!R || this.restoring) return;
    const a = R.auto || (R.auto = {});
    const idx = this.steps ? this.steps.indexOf(st) : 0;
    if ((st.id === 'fat' || st.id === 'fascia') && S.incision && !S.fascia && !a.skin && !R.charnley.placed && R.pulls.skin.length === 0) {
      a.skin = true;
      for (const side of [1, -1]) { const h = R.pull('skin', 0.5, side, 0.04); h.amount = 0.024; h.auto = true; }
      R.apply(); this.app.ui && this.app.ui.toast('The assistant is holding the skin edges apart. Grab an edge to pull it further.');
    }
    if (false && S.fascia && !S.final && !a.charnley && idx >= 3 && !R.charnley.placed) { // Part 2: the Charnley is placed by hand
      a.charnley = true; R.pulls.skin = R.pulls.skin.filter(h => !h.auto); // the assistant lets go once the Charnley is in
      R.setCharnley(true); this.app.instruments && this.app.instruments.seatCharnley();
      this.app.ui && this.app.ui.toast('A Charnley retractor now holds the wound open. Grab it to move or remove it.');
    }
  }
  viewDir(v) {
    if (v.zone === 'post' && this.S.incision) { // straight in through the wound; fixed when the step opens so the retracted tissue holds still
      if (!this._postDir) { this.app.picker.ensure(['skin'], this.app.rig.Mfem, this.app.rig.Mtib); const d = this.woundGap().sub(this.zoneCentre('post')).normalize(); d.x = Math.min(d.x, -0.45); this._postDir = d.normalize(); }
      return this._postDir.clone();
    }
    const d = new THREE.Vector3(...(v.dir || [-0.94, 0.33, -0.05])).normalize();
    if (v.zone !== 'femur') return d;

    const n = this.neckAx.clone().transformDirection(this.app.rig.Mfem); // neck axis now
    const s = d.sub(n.clone().multiplyScalar(d.dot(n) * 0.85)).normalize();
    if (s.x > -0.3) { s.x = -0.3; s.normalize(); }
    return s;
  }
  // wound held open by a self-retaining retractor: an elliptical keyhole from the surface down to the target
  updateZone() {
    const v = this.zoneV || {}; const c = this.zoneCentre(this.zoneKind);
    const D = this.viewDir(v);
    let U = this.S.incision ? this.S.incision[this.S.incision.length - 1].clone().sub(this.S.incision[0]) : this.shaftD.clone();
    U.sub(D.clone().multiplyScalar(U.dot(D))).normalize();
    G.uZoneC.value.copy(c); G.uZoneD.value.copy(D); G.uZoneU.value.copy(U); G.uZoneAB.value.set(...(v.ab || [0.045, 0.03, 0.012]));
    // the picker only needs to follow when the retracted field actually moved
    const key = [c.x, c.y, c.z, D.x, D.y, D.z].map(x => Math.round(x * 2000)).join(',');
    if (key !== this._zoneKey) { this._zoneKey = key; this.app.tissueChanged && this.app.tissueChanged(); }
  }
  woundCentre() { // current (deformed) position of the middle of the skin incision
    const rest = this.S.incision ? this.S.incision.reduce((a, p) => a.add(p), new THREE.Vector3()).multiplyScalar(1 / this.S.incision.length) : this.projectToSkin(this.GT.clone().addScaledVector(this.shaftD, -0.02));
    return this.deformedSkin(rest);
  }
  // a point on the skin incision (rest frame) nearest to a body point, judged on the skin surface (ignoring depth)
  incisionPointNear(b) {
    const P = this.resample(this.S.incision, 0.002); let best = null, bd = 1e9;
    for (const q of P) { const d = Math.hypot(q.y - b.y, q.z - b.z); if (d < bd) { bd = d; best = q; } }
    return best.clone();
  }
  // where the Charnley goes by default: the part of the incision over the posterior trochanter and the short rotators
  charnleyHome() { const T = this.H.clone().add(new THREE.Vector3(-0.012, 0.024, -0.008)); return this.incisionPointNear(T); }
  skinNormalAt(c) {
    const g = this.app.anat.items.skin.geometry; const pos = g.attributes.position, nrm = g.attributes.normal; const n = new THREE.Vector3();
    for (let i = 0; i < pos.count; i += 2) { const dx = pos.getX(i) - c.x, dy = pos.getY(i) - c.y, dz = pos.getZ(i) - c.z; if (dx * dx + dy * dy + dz * dz < 0.02 * 0.02) n.add(new THREE.Vector3().fromBufferAttribute(nrm, i)); }
    return n.lengthSq() > 1e-9 ? n.normalize() : new THREE.Vector3(-1, 0, 0);
  }
  // Gluteus medius and minimus held up (superiorly) by a blunt retractor, so piriformis and the capsule show below them.
  gmedHook() {
    if (this._hook) return this._hook;
    const it = this.app.anat.items; const pp = it.piri.geometry.attributes.position, pi = it.piri.geometry.attributes.ins;
    let top = null; for (let i = 0; i < pp.count; i++) if (pi.getX(i) > 0.5) { const v = new THREE.Vector3().fromBufferAttribute(pp, i); if (!top || v.z > top.z) top = v; }
    const g = it.gmed.geometry; const gp = g.attributes.position, gw = g.attributes.skw; const c = new THREE.Vector3(); let n = 0;
    for (let i = 0; i < gp.count; i++) { if (gw.getX(i) > 0.35) continue; const v = new THREE.Vector3().fromBufferAttribute(gp, i); if (v.distanceTo(top) < 0.035) { c.add(v); n++; } }
    if (n) c.multiplyScalar(1 / n); else c.copy(top).add(new THREE.Vector3(0, 0, 0.02));
    this._hook = { a: c, r: 0.04, d: new THREE.Vector3(-0.004, -0.002, 0.03), mask: LAYER.abductors, assist: true, prop: true };
    return this._hook;
  }
  // The posterior flap (skin, fat, fascia and gluteus maximus behind the wound) held back toward the surgeon,
  // so the sciatic nerve can be seen on the back of the short rotators and quadratus femoris.
  postFlapHook() {
    if (this._pHook) return this._pHook;
    const sc = this.app.anat.items.sciatic.geometry.attributes.position; const c = new THREE.Vector3(); let n = 0;
    for (let i = 0; i < sc.count; i++) { const v = new THREE.Vector3().fromBufferAttribute(sc, i); if (v.z > this.LT.z + 0.025 && v.z < this.H.z) { c.add(v); n++; } }
    if (n) c.multiplyScalar(1 / n); else c.copy(this.H).add(new THREE.Vector3(0.03, 0.06, -0.02));
    this.sciaticMid = c.clone();
    // anchored in the middle of the flap's thickness with a wide reach, so skin, fat, fascia and muscle move together as one flap
    this._pHook = { a: c.clone().add(new THREE.Vector3(-0.09, 0.02, 0)), r: 0.055, d: new THREE.Vector3(0, 0.028, 0), mask: LAYER.skin | LAYER.fat | LAYER.fascia | LAYER.gmax | FLAP, assist: true };
    return this._pHook;
  }
  assistHandles() { return [this.gmedHook(), this.postFlapHook()]; }
  showAssist(on) {
    if (!this.assistObj) {
      const m = new THREE.MeshStandardMaterial({ color: 0xc6cbd0, metalness: 0.9, roughness: 0.3 }); const root = new THREE.Group(); root.name = 'assistRetractors';
      for (const h of this.assistHandles().filter(x => x.prop)) {
        const g = new THREE.Group(); const blade = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.003, 0.03), m); blade.position.set(0, 0, 0.012); g.add(blade);
        const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.16, 10), m); shaft.position.set(0, 0.08, 0); g.add(shaft);
        const tip = h.a.clone().add(h.d);
        const out = new THREE.Vector3(-1, 0, 0).add(h.d.clone().normalize().multiplyScalar(0.9)).normalize(); // handle out of the wound, leaning the way it pulls
        g.position.copy(tip); g.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), out); root.add(g);
      }
      this.props.add(root); this.assistObj = root;
    }
    this.assistObj.visible = on;
  }
  // superficial layers stay with the pelvis around the wound when they are held by retractors
  refreshAnchor() { const st = this.steps && this.steps[this.cur]; if (st) this.setAnchor(this.anchorWanted(st)); }
  anchorWanted(st) { const v = typeof st.view === 'function' ? st.view() : (st.view || {}); return (v.zone === 'acet' || (this.app.retract.charnley.placed && !this.S.closed.fascia)) ? 1 : 0; }
  // middle of the open skin wound (average of both deformed edges around the middle of the incision)
  woundGap() {
    const S = this.S; if (!S.incision) return this.woundCentre();
    this.app.picker.ensure(['skin'], this.app.rig.Mfem, this.app.rig.Mtib);
    const m = S.incision.reduce((a, q) => a.add(q), new THREE.Vector3()).multiplyScalar(1 / S.incision.length);
    const pm = this.app.picker.byKey.skin; const rest = pm.userData.src.geometry.attributes.position, cur = pm.geometry.attributes.position;
    const out = new THREE.Vector3(); let n = 0;
    for (let i = 0; i < rest.count; i++) { const dx = rest.getX(i) - m.x, dy = rest.getY(i) - m.y, dz = rest.getZ(i) - m.z; if (dx * dx + dy * dy + dz * dz < 0.012 * 0.012) { out.x += cur.getX(i); out.y += cur.getY(i); out.z += cur.getZ(i); n++; } }
    return n ? out.multiplyScalar(1 / n) : this.woundCentre();
  }
  deformedSkin(rest) {
    const vi = this.skinNearest(rest); const pm = this.app.picker.list.find(x => x.userData.key === 'skin');
    return new THREE.Vector3().fromBufferAttribute(pm.geometry.attributes.position, vi);
  }
  next() { const st = this.steps[this.cur]; if (this.S.fixMode && this.S.fixMode.steps.includes(st.id)) return this.fixNext(); if (st.canNext && !st.canNext()) { this.app.ui.toast(st.blockMsg || 'Finish this step first.'); return; } this.go(this.cur + 1); }
  back() { this.go(this.cur - 1); }
  // redo this step from the start (later steps that were built on it are reset as well)
  redo() { this.practiceUndo(this.steps[this.cur].id, { full: true }); }
  tick(dt) {
    const st = this.steps[this.cur]; if (st && st.tick) st.tick(dt); if (this.zoneKind) this.updateZone(); if (this.anim) this.anim(dt); for (const f of [...this.anims]) f(dt);
    if (this.frag) this.updateFragment(); if (this.teresBand || (this.S.head.teresIntact && this.S.dislocated)) this.updateTeres();
    const sa = this.S.dislocated && !this.S.trial.reduced && !this.S.fin.reduced ? 1 : 0;
    if (G.uStretchAll.value !== sa) { G.uStretchAll.value = sa; this.app.tissueChanged && this.app.tissueChanged(); }
  }
  setResult(id, fb) {
    if (this.restoring) return;
    const worst = fb.reduce((w, f) => Math.max(w, { good: 0, info: 0, warn: 1, bad: 2 }[f.l] ?? 0), 0);
    this.results[id] = { fb, grade: ['good', 'warn', 'bad'][worst] };
    if (this.app.ui && !this.app.renderer.xr.isPresenting) this.app.ui.render(); // the page is redrawn when you leave VR
    if (this.app.vr) this.app.vr.dirtyMain = true; // the VR panel is redrawn at most a few times a second
    this.app.session && this.app.session.requestSave();
  }

  // ---------- helpers on tissues ----------
  mat(key) { return this.app.anat.items[key].material.userData.U; }
  show(keys, v) { for (const k of keys) { const m = this.app.anat.items[k]; if (m) { m.userData.gone = !v; m.visible = v; } } if (this.app.ui) this.app.ui.setView(this.app.ui.view); }
  animatePose(target, secs = 1.0, after) {
    const p = this.app.rig.pose; const from = { ...p }; const sh0 = this.app.rig.shift.clone(); const sh1 = target.shift ? target.shift.clone() : sh0.clone();
    let t = 0;
    this.anim = (dt) => {
      t = Math.min(1, t + dt / secs); const e = t * t * (3 - 2 * t);
      for (const k of ['flex', 'add', 'rot', 'knee']) if (target[k] !== undefined) p[k] = from[k] + (target[k] - from[k]) * e;
      this.app.rig.shift.lerpVectors(sh0, sh1, e);
      this.app.poseDirty = true;
      if (t >= 1) { this.anim = null; after && after(); }
    };
  }
  resample(path, step = 0.003) {
    const out = [path[0].clone()]; let acc = 0;
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1], b = path[i]; const d = a.distanceTo(b); acc += d;
      while (acc >= step) { acc -= step; out.push(b.clone().lerp(a, acc / d)); }
    }
    if (out.length < 2) out.push(path[path.length - 1].clone());
    return out;
  }
  simplify(path, n = 12) { // pick n roughly equally spaced points
    if (path.length <= n) return path;
    const out = []; for (let i = 0; i < n; i++) out.push(path[Math.round(i * (path.length - 1) / (n - 1))]); return out;
  }
  // stroke hits -> simplified rest-frame path with outward normals (for incisions)
  pathFrom(hits, step = 0.004) {
    const pts = hits.map(h => h.rest);
    const sp = this.simplify(this.resample(pts, step), 12);
    const nr = sp.map(q => { let best = hits[0], bd = 1e9; for (const h of hits) { const d = h.rest.distanceToSquared(q); if (d < bd) { bd = d; best = h; } }
      const n = (best.restNormal || best.normal).clone(); if (n.dot(q.clone().sub(this.H)) < 0) n.negate(); return n; });
    return { pts: sp, nrms: nr };
  }
  pathLen(p) { let s = 0; for (let i = 1; i < p.length; i++) s += p[i].distanceTo(p[i - 1]); return s; }
  distToPath(q, path) { let best = 1e9; for (let i = 1; i < path.length; i++) { const l = new THREE.Line3(path[i - 1], path[i]); const c = l.closestPointToPoint(q, true, new THREE.Vector3()); best = Math.min(best, c.distanceTo(q)); } return best; }
  skinNearest(p) { // nearest skin vertex (rest)
    const pos = this.app.anat.items.skin.geometry.attributes.position; let bi = 0, bd = 1e9;
    for (let i = 0; i < pos.count; i++) { const dx = pos.getX(i) - p.x, dy = pos.getY(i) - p.y, dz = pos.getZ(i) - p.z; const d = dx * dx + dy * dy + dz * dz; if (d < bd) { bd = d; bi = i; } }
    return bi;
  }

  // ideal skin incision (rest frame): over posterior third of GT, distal limb along femur, proximal limb toward PSIS
  idealIncision() {
    const up = this.shaftD; const post = new THREE.Vector3(0, 1, 0);
    const c = this.GT.clone().addScaledVector(up, -0.025).addScaledVector(post, 0.012).add(new THREE.Vector3(-0.02, 0, 0));
    const pts = [];
    for (let t = -0.07; t <= 0.0001; t += 0.01) pts.push(c.clone().addScaledVector(up, t));
    const prox = up.clone().multiplyScalar(Math.cos(40 * D2R)).addScaledVector(post, Math.sin(40 * D2R)).normalize();
    for (let t = 0.01; t <= 0.065; t += 0.01) pts.push(c.clone().addScaledVector(prox, t));
    return pts.map(p => this.projectToSkin(p));
  }
  projectToSkin(p) { // push outward laterally (-X) until on the skin surface
    const pos = this.app.anat.items.skin.geometry.attributes.position; let best = null, bd = 1e9;
    for (let i = 0; i < pos.count; i += 2) {
      const dy = pos.getY(i) - p.y, dz = pos.getZ(i) - p.z; const d = dy * dy + dz * dz;
      if (d < bd && pos.getX(i) < p.x) { bd = d; best = i; }
    }
    return new THREE.Vector3().fromBufferAttribute(pos, best);
  }

  // build fat walls for the skin incision (lens-shaped opening; width follows the skin cut spread)
  buildWalls(path) {
    if (this.walls) { this.app.anat.group.remove(this.walls); this.walls.geometry.dispose(); }
    const skin = this.app.anat.items.skin.geometry; const sp = skin.attributes.position, sn = skin.attributes.normal, sw = skin.attributes.skw, sf = skin.attributes.fat;
    // the shader measures distance to the simplified polyline, so build the walls along that same polyline
    const P = this.resample(path, 0.002); const n = P.length; const tot = this.pathLen(P);
    const pos = [], skw = [], side = [], dir = [], sfr = [], dep = [], idx = [];
    const avgN = (p) => { const out = new THREE.Vector3(); for (let i = 0; i < sp.count; i++) { const dx = sp.getX(i) - p.x, dy = sp.getY(i) - p.y, dz = sp.getZ(i) - p.z; if (dx * dx + dy * dy + dz * dz < 0.012 * 0.012) out.add(new THREE.Vector3().fromBufferAttribute(sn, i)); } return out.normalize(); };
    let acc = 0;
    for (let i = 0; i < n; i++) {
      if (i > 0) acc += P[i].distanceTo(P[i - 1]);
      const vi = this.skinNearest(P[i]); const nr = avgN(P[i]);
      const t = (i < n - 1 ? P[i + 1].clone().sub(P[i]) : P[i].clone().sub(P[i - 1])).normalize();
      const b = new THREE.Vector3().crossVectors(t, nr).normalize();
      const f = Math.max(0.006, sf.getX(vi));
      for (const s of [-1, 1]) for (const d of [0, 1]) {
        const p = P[i].clone().addScaledVector(nr, -f * d * 0.95 + 0.0004);
        pos.push(p.x, p.y, p.z); skw.push(sw.getX(vi) * 255, sw.getY(vi) * 255); side.push(s); dir.push(b.x, b.y, b.z); sfr.push(acc / tot); dep.push(d);
      }
    }
    for (let i = 0; i < n - 1; i++) for (let s = 0; s < 2; s++) {
      const a = i * 4 + s * 2, b = a + 1, c = a + 4, d = a + 5;
      if (s === 0) idx.push(a, c, b, b, c, d); else idx.push(a, b, c, b, d, c);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('skw', new THREE.BufferAttribute(new Uint8Array(skw), 2, true));
    g.setAttribute('wside', new THREE.Float32BufferAttribute(side, 1)); g.setAttribute('wdir', new THREE.Float32BufferAttribute(dir, 3));
    g.setAttribute('ws', new THREE.Float32BufferAttribute(sfr, 1)); g.setAttribute('wdep', new THREE.Float32BufferAttribute(dep, 1));
    g.setIndex(idx); g.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.45, side: THREE.DoubleSide, envMapIntensity: 0.4 });
    const sk = this.app.cuts.skin, fa = this.app.cuts.fascia;
    const WU = { uSkSpread: sk.uCSpread, uSkH: sk.uCH, uSkHN: sk.uCHN, uSkL: sk.uCL, uSkW: sk.uCW, uSkE: sk.uCEdge, uSkC: sk.uCC,
      uFaSpread: fa.uCSpread, uFaH: fa.uCH, uFaHN: fa.uCHN, uFaL: fa.uCL, uFaW: fa.uCW, uFaE: fa.uCEdge, uFaN: fa.uCN, uFaC: fa.uCC };
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, WU); sh.uniforms.uFem = G.uFem; sh.uniforms.uTib = G.uTib; sh.uniforms.uNoiseT = G.uNoiseT; sh.uniforms.uAnchor = G.uAnchor; sh.uniforms.uAnchorC = G.uAnchorC;
      for (const k of ['uZoneOn', 'uZoneC', 'uZoneD', 'uZoneU', 'uZoneAB', 'uZoneSup']) sh.uniforms[k] = G[k];
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 skw; attribute float wside; attribute vec3 wdir; attribute float ws; attribute float wdep; uniform mat4 uFem; uniform mat4 uTib; uniform int uFaN; uniform float uAnchor; uniform vec3 uAnchorC; uniform float uZoneOn; uniform vec3 uZoneC; uniform vec3 uZoneD; uniform vec3 uZoneU; uniform vec3 uZoneAB; uniform float uZoneSup; varying vec3 vR; varying float vDep;\n' + openGLSL('uSk') + openGLSL('uFa') + ZONE_FN)
        .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n float anc=uAnchor; float wf=skw.x*(1.-anc), wt=skw.y*(1.-anc), wp=1.-wf-wt; objectNormal=wp*objectNormal+wf*(mat3(uFem)*objectNormal)+wt*(mat3(uTib)*objectNormal);')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          vR=position; vDep=wdep;
          float top=uSkEdge(uSkOpen(ws,wside));
          float bot=uFaN>1 ? max(uFaEdge(uFaOpen(ws,wside))*0.95, top*0.5) : top*0.55;
          transformed += wdir*wside*max(mix(top,bot,wdep),0.0012);
          transformed = wp*transformed + wf*(uFem*vec4(transformed,1.)).xyz + wt*(uTib*vec4(transformed,1.)).xyz;
          if(uZoneOn>0.5 && uZoneSup>0.5){ float ze; float zh; transformed+=zonePush(transformed,ze,zh); }`);
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vR; varying float vDep;\n' + NOISE_GLSL)
        .replace('#include <color_fragment>', '#include <color_fragment>\n vec3 P=vR*1000.; float lob=fbm(P*0.35); vec3 fat=mix(vec3(0.90,0.72,0.34),vec3(0.98,0.86,0.50),lob); fat=mix(fat,vec3(0.55,0.10,0.07),smoothstep(0.8,1.0,vDep)*0.55+smoothstep(0.62,0.8,fbm(P*0.12))*0.3); if(vDep<0.06) fat=vec3(0.86,0.62,0.52); diffuseColor.rgb=pow(fat,vec3(2.2));');
    };
    mat.customProgramCacheKey = () => 'woundwalls2';
    const m = new THREE.Mesh(g, mat); m.frustumCulled = false; this.walls = m; this.app.anat.group.add(m);
  }

  // outward skin normal at the middle of the incision (rest frame)
  woundNormal() {
    if (this._woundN && this._woundNFor === this.S.incision) return this._woundN.clone();
    const S = this.S; const c = S.incision.reduce((a, q) => a.add(q), new THREE.Vector3()).multiplyScalar(1 / S.incision.length);
    const g = this.app.anat.items.skin.geometry; const pos = g.attributes.position, nrm = g.attributes.normal; const n = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) { const dx = pos.getX(i) - c.x, dy = pos.getY(i) - c.y, dz = pos.getZ(i) - c.z; if (dx * dx + dy * dy + dz * dz < 0.025 * 0.025) n.add(new THREE.Vector3().fromBufferAttribute(nrm, i)); }
    if (n.lengthSq() < 1e-9) n.set(-1, 0, 0);
    this._woundN = n.normalize(); this._woundNFor = S.incision; return n.clone();
  }

  // ---------- incisions (also replayed when a saved case is restored) ----------
  applySkinCut() {
    const S = this.S, c = this.app.cuts.skin; setCutPath(c, S.incision, S.incisionN);
    c.uCMaxDepth.value = 0.006; c.uCW.value = 0.0015; c.uCEdge.value = 0.008;
    this.buildWalls(S.incision); this.app.retract.apply();
  }
  applyFasciaCut() {
    const S = this.S, c = this.app.cuts.fascia; setCutPath(c, S.fascia, S.fasciaN);
    c.uCW.value = 0.002; c.uCEdge.value = 0.014; c.uCMaxDepth.value = 0.07; this.app.retract.apply();
    this.app.structs && this.app.structs.apply();
  }
  applyCapsuleCut() {
    const S = this.S, c = this.app.cuts.capsule; setCutPath(c, S.capsule, S.capsuleN);
    c.uCMaxDepth.value = 0.012; c.uCW.value = 0.0025; c.uCEdge.value = 0.01;
    const R = this.app.retract; R.capsuleFlap = Math.max(R.capsuleFlap, 0.012); R.apply();
  }

  // ---------- evaluations ----------
  evalIncision(path) {
    const fb = []; const len = this.pathLen(path);
    const ideal = this.idealIncision();
    let md = 0; for (const p of path) md += this.distToPath(p, ideal); md /= path.length;
    // anterior/posterior bias near the GT
    const gtSkin = this.projectToSkin(this.GT.clone().addScaledVector(this.shaftD, -0.025));
    let nearest = path[0], nd = 1e9; for (const p of path) { const d = p.distanceTo(gtSkin); if (d < nd) { nd = d; nearest = p; } }
    const ap = nearest.y - (gtSkin.y + 0.012); // + posterior
    // distal limb direction vs femoral shaft
    const distal = path.filter(p => p.clone().sub(gtSkin).dot(this.shaftD) < -0.01);
    let angle = null;
    if (distal.length >= 2) { const d = distal[0].clone().sub(distal[distal.length - 1]).normalize(); angle = Math.acos(Math.abs(d.dot(this.shaftD))) * R2D; }
    fb.push({ l: 'info', t: `Length ${mm(len)} mm. Closest to the greater trochanter: ${mm(nd)} mm.` });
    if (len < 0.08) fb.push({ l: 'warn', t: 'Short incision. Exposure of the rotators and acetabulum will be tight; most learners start at 12–15 cm.' });
    else if (len > 0.2) fb.push({ l: 'warn', t: 'Longer than needed. 12–15 cm is enough for a standard posterior approach.' });
    else fb.push({ l: 'good', t: 'Length is in the usual 10–20 cm range.' });
    if (nd > 0.03) fb.push({ l: 'bad', t: 'The incision does not pass over the greater trochanter. Centre it on the posterior third of the trochanter.' });
    else if (ap < -0.018) fb.push({ l: 'warn', t: `About ${mm(-ap)} mm too anterior. You will come down on tensor fasciae latae and make the posterior structures hard to reach.` });
    else if (ap > 0.022) fb.push({ l: 'warn', t: `About ${mm(ap)} mm too posterior. Femoral preparation becomes awkward and you approach the buttock and sciatic nerve.` });
    else fb.push({ l: 'good', t: 'Centred on the posterior part of the greater trochanter.' });
    if (angle !== null) {
      if (angle > 25) fb.push({ l: 'warn', t: `Distal limb is ${angle.toFixed(0)}° off the femoral shaft line. Keep it in line with the femur.` });
      else fb.push({ l: 'good', t: `Distal limb follows the femoral shaft (${angle.toFixed(0)}° off).` });
    }
    fb.push({ l: 'info', t: `Mean distance from the reference incision line: ${mm(md)} mm.` });
    return fb;
  }
  evalFascia(path, hitKeys) {
    const fb = []; const skin = this.S.incision;
    const fatA = this.app.anat.items.skin.geometry.attributes.fat;
    let out = 0; for (const p of path) { const d = this.distToPath(p, skin); const f = fatA.getX(this.skinNearest(p)); if (Math.sqrt(Math.max(0, d * d - f * f)) > 0.02) out++; }
    const len = this.pathLen(path);
    fb.push({ l: 'info', t: `Deep incision ${mm(len)} mm long.` });
    if (len < 0.06) fb.push({ l: 'warn', t: 'Short fascial incision. Open the fascia lata and split gluteus maximus along most of the skin incision.' });
    if (out > path.length * 0.3) fb.push({ l: 'warn', t: 'Part of the deep incision lies outside the skin wound. Keep it under the skin incision.' });
    if (hitKeys.tfl) fb.push({ l: 'bad', t: 'You cut into tensor fasciae latae. Stay posterior to it: incise the fascia lata over the posterior trochanter.' });
    // gluteus maximus fibres: proximal part of the cut vs muscle axis
    const gmaxPts = path.filter((p, i) => hitKeys._seq[i] === 'gmax');
    if (gmaxPts.length >= 3) {
      const d = gmaxPts[gmaxPts.length - 1].clone().sub(gmaxPts[0]).normalize();
      const ax = this.app.anat.items.gmax.material.userData.U.uAxis.value.clone().normalize();
      const ang = Math.acos(Math.abs(d.dot(ax))) * R2D;
      if (ang > 35) fb.push({ l: 'warn', t: `Gluteus maximus cut ${ang.toFixed(0)}° across its fibres. Split it bluntly in line with the fibres to limit bleeding and denervation.` });
      else fb.push({ l: 'good', t: `Gluteus maximus split in line with its fibres (${ang.toFixed(0)}° off).` });
    }
    if (hitKeys.sciatic) fb.push({ l: 'bad', t: 'The cut reached the sciatic nerve.' });
    if (!fb.some(f => f.l === 'warn' || f.l === 'bad')) fb.push({ l: 'good', t: 'Fascia lata incised and gluteus maximus split in line with the skin incision.' });
    return fb;
  }
}

// ---------- step actions (methods attached to the prototype) ----------
Object.assign(Procedure.prototype, {
  toggleGuide() {
    if (this.guide) { this.app.anat.group.remove(this.guide); this.guide = null; return; }
    const pts = this.idealIncision();
    const geo = new THREE.BufferGeometry().setFromPoints(pts);
    const mat = new THREE.LineDashedMaterial({ color: 0x2bd4c0, dashSize: 0.006, gapSize: 0.004, depthTest: false });
    // follow limb pose by skinning on the CPU once (rest pose drawn in current pose)
    const p = pts.map(q => { const r = q.clone(); return r; });
    const line = new THREE.Line(geo, mat); line.computeLineDistances(); line.renderOrder = 10;
    this.guide = line; this.app.anat.group.add(line);
  },
  // Release of the short external rotators, quadratus femoris and obturator externus from the trochanter.
  // Each muscle can be released fully or partly: the part of its insertion (from superior to inferior) your cut
  // crossed is freed; cut again to free more. Released tendons retract a little; once tagged with a stay suture
  // they are folded back over the sciatic nerve to protect it.
  insExtent(k) {
    this._insExt = this._insExt || {}; if (this._insExt[k]) return this._insExt[k];
    const g = this.app.anat.items[k].geometry; const pos = g.attributes.position, ins = g.attributes.ins; let lo = 9, hi = -9;
    for (let i = 0; i < pos.count; i++) if (ins.getX(i) > 0.8) { const z = pos.getZ(i); lo = Math.min(lo, z); hi = Math.max(hi, z); }
    if (lo > hi) { lo = -9; hi = 9; }
    return (this._insExt[k] = [lo, hi]);
  },
  // how far each stroke point is from the sciatic nerve and from the medial circumflex femoral artery (mm)
  dangerDist(pts) {
    const P = this.app.picker; let sci = 99, mfca = 99, deepQF = 99;
    pts.forEach((p, i) => {
      if (i % 2 && i !== pts.length - 1) return;
      const w = p.point || p.rest.clone().applyMatrix4(this.app.patient.matrixWorld);
      const s = P.nearest(w, 0.015, ['sciatic'], 'surgery'); if (s) sci = Math.min(sci, s.distance * 1000);
      const m = P.nearest(w, 0.015, ['mfca'], 'surgery'); if (m) { mfca = Math.min(mfca, m.distance * 1000); if (p.key === 'qf' || p.key === 'oext') deepQF = Math.min(deepQF, m.distance * 1000); }
    });
    return { sci, mfca, deepQF };
  },
  doRelease(pts) {
    const app = this.app, S = this.S;
    S.relZ = S.relZ || {}; S.relFrac = S.relFrac || {};
    const fb = []; const byK = {};
    for (const p of pts) (byK[p.key] = byK[p.key] || []).push(p);
    const changed = [];
    for (const k of ROTATORS) {
      const hs = byK[k]; if (!hs || hs.length < 2 || S.released[k]) continue;
      const ext = this.insExtent(k); const zs = hs.map(h => h.rest.z);
      let z0 = Math.min(...zs) - 0.004, z1 = Math.max(...zs) + 0.004;
      const prev = S.relZ[k]; if (prev) { z0 = Math.min(z0, prev[0]); z1 = Math.max(z1, prev[1]); }
      const frac = clamp((Math.min(z1, ext[1]) - Math.max(z0, ext[0])) / Math.max(0.004, ext[1] - ext[0]), 0, 1);
      if (frac < 0.08) continue;
      if (frac >= 0.85) { S.released[k] = true; S.relFrac[k] = 1; delete S.relZ[k]; } else { S.relZ[k] = [z0, z1]; S.relFrac[k] = frac; }
      changed.push(k);
    }
    const danger = this.dangerDist(pts);
    if (!changed.length && !pts.some(p => p.key === 'sciatic' || p.key === 'gmed')) { app.ui.toast('Draw across the tendons near their insertion on the trochanter.'); return; }
    for (const k of changed) {
      const hits = byK[k];
      let dmin = 1e9; for (const h of hits) dmin = Math.min(dmin, Math.max(0, sampleVol(this.vol.femur, h.rest.x, h.rest.y, h.rest.z)));
      const name = NAMES[k]; const part = S.released[k] ? 'released' : `partly released (${Math.round(S.relFrac[k] * 100)}% of its insertion; ${this.relPartName(k)} part)`;
      if (k === 'qf') fb.push({ l: 'warn', t: `Quadratus femoris ${part}: branches of the medial circumflex femoral artery run in and deep to it. Coagulate as you go and stay close to bone.` });
      else if (dmin < 0.012) fb.push({ l: 'good', t: `${name} ${part} ${mm(dmin)} mm from the trochanter. Good tendon length for repair.` });
      else if (dmin < 0.025) fb.push({ l: 'warn', t: `${name} ${part} ${mm(dmin)} mm from bone. Closer to the trochanter leaves a longer stump for repair.` });
      else fb.push({ l: 'bad', t: `${name} ${part} ${mm(dmin)} mm from bone: the stump is short and you are working toward the sciatic nerve.` });
      this.applyRelease(k, true);
    }
    // danger: the sciatic nerve lies on the back of the rotators; the medial circumflex artery runs deep to quadratus femoris
    if (pts.some(p => p.key === 'sciatic') || danger.sci < 3) { fb.push({ l: 'bad', t: 'The cut touched the sciatic nerve. It lies on the back of the rotators, medial to your line: keep your cut on the trochanter.' }); this.alarm('sci'); }
    else if (danger.sci < 8) { fb.push({ l: 'warn', t: `Your cut came within ${danger.sci.toFixed(0)} mm of the sciatic nerve. Cut closer to the trochanter, away from it.` }); this.alarm('scinear'); }
    if (danger.deepQF < 4) { fb.push({ l: 'bad', t: `Deep in quadratus femoris, ${danger.deepQF.toFixed(0)} mm from the medial circumflex femoral artery: brisk bleeding. Stay on the posterior surface, close to bone.` }); this.alarm('mfca'); }
    else if (danger.deepQF < 8) fb.push({ l: 'warn', t: `Your cut is ${danger.deepQF.toFixed(0)} mm from the medial circumflex femoral artery in quadratus femoris. Do not go deeper.` });
    if (((byK.gmed || []).length + (byK.gmin || []).length) > 2) fb.push({ l: 'bad', t: 'You cut into gluteus medius/minimus above piriformis. Abductor damage causes a limp.' });
    const rid = this.steps[this.cur].id;
    const prev = (this.results[rid]?.fb || []).filter(f => f.l !== 'info');
    const all = [...prev, ...fb];
    const left = ['piri', 'oint'].filter(k => !S.released[k] && !(k === 'oint' && (S.released.sgem || S.released.igem)));
    const untagged = Object.keys(this.tagTargets()).filter(k => k !== 'capsule' && !S.tags[k]);
    all.push({ l: 'info', t: left.length ? 'Still attached: ' + left.map(k => NAMES[k]).join(', ') + '.' : untagged.length ? 'Now tag each released tendon with a stay suture: it is then folded back over the sciatic nerve.' : 'Released and tagged; the tendons lie folded over the sciatic nerve.' });
    this.setResult(rid, all);
  },
  relPartName(k) { const z = this.S.relZ[k]; if (!z) return 'whole'; const e = this.insExtent(k); const m = ((z[0] + z[1]) / 2 - e[0]) / Math.max(0.001, e[1] - e[0]); return m > 0.62 ? 'upper' : m < 0.38 ? 'lower' : 'middle'; },
  alarm(kind) { const s = this.app.sound; if (s) { s.play('warn'); s.buzz(1, 160); } },
  applyRelease(k, animate) {
    const U = this.mat(k); const S = this.S; const pos = this.app.anat.items[k].geometry.attributes.position, ins = this.app.anat.items[k].geometry.attributes.ins;
    const z = S.relZ && S.relZ[k]; U.uRelZ.value.set(z ? z[0] : -10, z ? z[1] : 10);
    const a = new THREE.Vector3(), b = new THREE.Vector3(); let na = 0, nb = 0;
    for (let i = 0; i < pos.count; i++) { const w = ins.getX(i); const v = new THREE.Vector3().fromBufferAttribute(pos, i); if (z && (v.z < z[0] || v.z > z[1]) && w > 0.85) continue; if (w > 0.85) { a.add(v); na++; } else if (w < 0.25) { b.add(v); nb++; } }
    let to = new THREE.Vector3();
    if (na && nb) { a.multiplyScalar(1 / na); b.multiplyScalar(1 / nb); to.copy(b.clone().sub(a).normalize().multiplyScalar(0.022)).add(new THREE.Vector3(-0.004, 0.006, 0)); }
    const fold = this.foldVector(k); if (fold) to = fold;
    if (animate) { this.animUniform(U.uRel, 1, 0.8); this.animVec(U.uRelV, to, 0.8); } else { U.uRel.value = 1; U.uRelV.value.copy(to); this.app.tissueChanged(); }
  },
  // a tagged tendon is folded back so that its end lies over the sciatic nerve, as a cushion between the nerve and the retractors
  tagOf(k) { return k === 'piri' ? 'piri' : ['sgem', 'oint', 'igem'].includes(k) ? 'conjoint' : k; },
  foldVector(k) {
    const S = this.S; if (!S.tags || !S.tags[this.tagOf(k)] || (S.repairs && S.repairs[this.tagOf(k)])) return null;
    const g = this.app.anat.items[k].geometry; const pos = g.attributes.position, ins = g.attributes.ins; const z = S.relZ && S.relZ[k];
    const a = new THREE.Vector3(); let n = 0; for (let i = 0; i < pos.count; i++) if (ins.getX(i) > 0.85) { const v = new THREE.Vector3().fromBufferAttribute(pos, i); if (z && (v.z < z[0] || v.z > z[1])) continue; a.add(v); n++; }
    if (!n) return null; a.multiplyScalar(1 / n);
    // nearest point of the sciatic nerve, then a little superficial to it (toward the wound) so the tendon lies on top
    const sc = this.app.anat.items.sciatic.geometry.attributes.position; let best = null, bd = 1e9; const v = new THREE.Vector3();
    for (let i = 0; i < sc.count; i += 2) { v.fromBufferAttribute(sc, i); const d = v.distanceToSquared(a); if (d < bd) { bd = d; best = v.clone(); } }
    if (!best) return null;
    const out = this.S.incision ? this.woundNormal() : new THREE.Vector3(-1, 0, 0);
    const target = best.addScaledVector(out, 0.007);
    const vec = target.sub(a); if (vec.length() > 0.07) vec.setLength(0.07);
    return vec;
  },
  foldOverNerve(tagKey) {
    const ks = tagKey === 'conjoint' ? ['sgem', 'oint', 'igem'] : [tagKey];
    for (const k of ks) { if (!(this.S.released[k] || (this.S.relZ && this.S.relZ[k]))) continue; const f = this.foldVector(k); if (f) this.animVec(this.mat(k).uRelV, f, 0.9); }
  },
  animVec(u, to, secs) {
    const from = u.value.clone(); let t = 0;
    const fn = (dt) => { t = Math.min(1, t + dt / secs); const e = t * t * (3 - 2 * t); u.value.lerpVectors(from, to, e); this.app.tissueChanged && this.app.tissueChanged(); if (t >= 1) this.anims.delete(fn); };
    this.anims.add(fn);
  },
  animUniform(u, to, secs) {
    const from = u.value; let t = 0;
    const fn = (dt) => { t = Math.min(1, t + dt / secs); u.value = from + (to - from) * t * t * (3 - 2 * t); this.app.tissueChanged && this.app.tissueChanged(); if (t >= 1) this.anims.delete(fn); };
    this.anims.add(fn);
  },

  // neck cut plane in femur rest frame
  neckPlane() {
    if (this.S.neck.useHand && this.S.neck.hand) return this.handNeckPlane();
    const S = this.S, up = this.shaftD;
    const e = this.neckAx.clone().sub(up.clone().multiplyScalar(this.neckAx.dot(up))).normalize();
    const a = S.neck.angle * D2R;
    const n = up.clone().multiplyScalar(Math.sin(a)).addScaledVector(e, Math.cos(a)).normalize();
    const p = this.LT.clone().addScaledVector(up, S.neck.level);
    // second (vertical) cut along the medial wall of the trochanter, through the saddle; normal points medially
    const sp = this.saddle.clone(); const sn = e.clone();
    return { p, n, e, sp, sn };
  },
  removedFem(q) { // is femur-rest point q in the resected head/neck?
    if (!this.S.neck.done) return false; const c = this.neckPlane();
    return q.clone().sub(c.p).dot(c.n) > 0 && q.clone().sub(c.sp).dot(c.sn) > 0;
  },
  placeSaw(markOnly) {
    this.clearTool();
    const { p, n } = this.neckPlane();
    if (markOnly || (this.app.vr && this.app.vr.active)) markOnly = true;
    const saw = sawMesh(); saw.matrixAutoUpdate = false; saw.children[2].visible = false; saw.visible = !markOnly;
    // blade plane = plane of the cut; edge pointing medially-anteriorly through the neck
    const ex = new THREE.Vector3(0, -1, 0).sub(n.clone().multiplyScalar(-n.y)).normalize(); // toward anterior within plane
    const ez = new THREE.Vector3().crossVectors(ex, n).normalize();
    const M = new THREE.Matrix4().makeBasis(ex, n, ez).setPosition(p.clone().addScaledVector(ex, -0.05));
    this.toolFem = M; saw.matrix.copy(M);
    this.app.femurGroup.add(saw); this.sawObj = saw;
    // preview plane
    const pl = new THREE.Mesh(new THREE.PlaneGeometry(0.07, 0.07), new THREE.MeshBasicMaterial({ color: 0x3fe0c8, transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false })); pl.visible = !markOnly;
    pl.matrixAutoUpdate = false; pl.matrix.copy(new THREE.Matrix4().makeBasis(ex, ez, n).setPosition(p));
    this.app.femurGroup.add(pl); this.sawPlane = pl;
    // diathermy mark on the bone where the saw will go (oblique cut medial to the saddle)
    const c = this.neckPlane(); const g = this.app.anat.items.femur.geometry; const P = g.attributes.position, I = g.index.array; const seg = [];
    const va = new THREE.Vector3(), vb = new THREE.Vector3(), vc = new THREE.Vector3();
    for (let t = 0; t < I.length; t += 3) {
      va.fromBufferAttribute(P, I[t]); vb.fromBufferAttribute(P, I[t + 1]); vc.fromBufferAttribute(P, I[t + 2]);
      const tri = [va, vb, vc]; const d = tri.map(v => v.clone().sub(c.p).dot(c.n)); const pts = [];
      for (let e = 0; e < 3; e++) { const a = tri[e], b = tri[(e + 1) % 3], da = d[e], db = d[(e + 1) % 3]; if ((da > 0) !== (db > 0)) pts.push(a.clone().lerp(b, da / (da - db))); }
      if (pts.length === 2 && pts.every(q => q.clone().sub(c.sp).dot(c.sn) > -0.001) && pts[0].distanceTo(this.H) < 0.07) seg.push(pts[0], pts[1]);
    }
    const lg = new THREE.BufferGeometry().setFromPoints(seg);
    const ln = new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color: 0x3fe0c8, depthTest: false, transparent: true, opacity: 0.95 }));
    ln.matrixAutoUpdate = false; ln.renderOrder = 12; this.app.femurGroup.add(ln); this.sawMark = ln;
  },
  clearTool() {
    while (this.tool.children.length) this.tool.remove(this.tool.children[0]);
    for (const k of ['sawObj', 'sawPlane', 'sawMark', 'reamerObj', 'introObj']) if (this[k]) { this[k].parent && this[k].parent.remove(this[k]); this[k] = null; }
    if (this.broachObj && !this.S.broach.done) { this.broachObj.parent && this.broachObj.parent.remove(this.broachObj); this.broachObj = null; }
  },
  applyNeckCut() {
    const c = this.neckPlane(); const { p, n } = c;
    const U = this.mat('femur'); U.uNeckOn.value = 1; U.uNeckP.value.copy(p); U.uNeckN.value.copy(n); U.uNeck2P.value.copy(c.sp); U.uNeck2N.value.copy(c.sn);
    // cut faces: oblique neck cut (medial of the saddle) and vertical cut along the trochanter (above the neck cut)
    const ex = new THREE.Vector3(0, 1, 0).sub(n.clone().multiplyScalar(n.y)).normalize(); const ez = new THREE.Vector3().crossVectors(n, ex);
    this.face.matrix.copy(new THREE.Matrix4().makeBasis(ex, ez, n).setPosition(p)); this.face.visible = true;
    const FU = this.faceMat.userData.U; FU.uClipOn.value = 1; FU.uClipP.value.copy(c.sp); FU.uClipN.value.copy(c.sn);
    const sx = new THREE.Vector3(0, 1, 0).sub(c.sn.clone().multiplyScalar(c.sn.y)).normalize(); const sz2 = new THREE.Vector3().crossVectors(c.sn, sx);
    this.face2.matrix.copy(new THREE.Matrix4().makeBasis(sx, sz2, c.sn).setPosition(c.sp)); this.face2.visible = true;
    const FU2 = this.face2Mat.userData.U; FU2.uClipOn.value = 1; FU2.uClipP.value.copy(p); FU2.uClipN.value.copy(n);
    this.S.neck.done = true; this.show(['teres'], false);
    this.app.tissueChanged();
  },
  cutNeck() {
    const S = this.S; const c = this.neckPlane(); const { p, n } = c;
    this.applyNeckCut();
    this.clearTool();
    // evaluate
    const fb = []; const err = S.neck.level - this.plan.cutLevel;
    fb.push({ l: 'info', t: `Cut ${mm(S.neck.level)} mm above the lesser trochanter at ${S.neck.angle}° to the shaft (template ${mm(this.plan.cutLevel)} mm).` });
    if (Math.abs(err) <= 0.003) fb.push({ l: 'good', t: 'Level matches the template.' });
    else if (err > 0) fb.push({ l: err > 0.006 ? 'bad' : 'warn', t: `${mm(err)} mm higher than planned. A press-fit stem still seats where the canal grips it, so calcar is left above the stem shoulder and can impinge; a collared or cemented stem would sit high and lengthen the leg.` });
    else fb.push({ l: -err > 0.006 ? 'bad' : 'warn', t: `${mm(-err)} mm lower than planned. You lose calcar support; you may need to sink the stem or use a longer neck, and leg length and stability suffer.` });
    if (Math.abs(S.neck.angle - this.plan.cutAngle) > 8) fb.push({ l: 'warn', t: `Cut angle ${S.neck.angle}° differs from the planned ${this.plan.cutAngle}° (perpendicular to this patient's neck). The stem shoulder will not sit evenly on the calcar.` });
    if (S.neck.useHand && (S.neck.tilt || 0) > 10) fb.push({ l: 'warn', t: `The cut is tilted ${Math.round(S.neck.tilt)}° front to back. More calcar is left on one side: the stem shoulder meets the cut unevenly.` });
    const pr = this.cutPrediction(); if (pr) fb.push({ l: 'info', t: pr });
    // where the neck cut meets the trochanter, relative to the saddle
    const up = this.shaftD; const k = p.clone().sub(c.sp).dot(n) / up.dot(n); // + = plane meets the saddle line above the saddle
    S.neck.saddleGap = k;
    if (k > 0.007) fb.push({ l: 'warn', t: `The cut meets the trochanter ${mm(k)} mm above the saddle, leaving a lateral wedge of neck. Remove it with the box chisel or the stem will be pushed into varus.` });
    else if (k < -0.012) fb.push({ l: 'bad', t: `The cut meets the trochanter ${mm(-k)} mm below the saddle, so the vertical cut runs deep along the trochanter. This weakens it and risks a trochanteric fracture.` });
    else fb.push({ l: 'good', t: 'The cut ends at the saddle and the greater trochanter is protected.' });
    this.setResult('neck', fb);
  },
  exposeAcetabulum() {
    const S = this.S; S.aexposed = true;
    this.show(['labrum', 'teres'], false);
    this.app.retract.capsuleFlap = 0.02; this.app.retract.apply();
    // femur retracted anteriorly, leg in slight flexion and internal rotation
    this.animatePose({ flex: 30, add: 0, rot: 30, knee: 60, shift: new THREE.Vector3(0.0, -0.055, -0.01) }, 1.0);
    this.setResult('aexpose', [{ l: 'good', t: 'Labrum excised, fossa cleared. The floor of the cotyloid fossa marks how far medially you can ream; the transverse ligament marks native version.' }]);
  },

  // ---------- reaming ----------
  cupAxis(incl, antev) { // radiographic definitions, right hip; axis points out of the opening
    const I = incl * D2R, A = antev * D2R;
    return new THREE.Vector3(-Math.cos(A) * Math.sin(I), -Math.sin(A), -Math.cos(A) * Math.cos(I)).normalize();
  },
  reamCentre() {
    const r = this.S.ream;
    return this.A.clone().add(new THREE.Vector3(r.depth, 0, r.sup));
  },
  placeReamer() {
    if (this.reamerObj) this.props.remove(this.reamerObj);
    const r = this.S.ream; const c = this.reamCentre(); const ax = this.cupAxis(r.incl, r.antev);
    const m = reamerMesh(r.size); m.position.copy(c); m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), ax);
    this.props.add(m); this.reamerObj = m;
  },
  updateSpheres() {
    const U = this.mat('hip'); const S = this.S;
    const list = S.reams.slice(-12);
    for (let i = 0; i < 12; i++) {
      const g = this.cav[i];
      if (i < list.length) {
        const r = list[i]; U.uSph.value[i].set(r.c.x, r.c.y, r.c.z, r.size / 2000); U.uSphA.value[i].copy(r.ax);
        g.visible = true; g.position.copy(r.c); g.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), r.ax); g.scale.setScalar(r.size / 2000);
        g.children[1].scale.set(1, 0.05 / (r.size / 2000), 1); g.children[1].position.y = 0.025 / (r.size / 2000);
      } else g.visible = false;
    }
    U.uSphN.value = list.length;
    // labrum/capsule remnants removed by reaming
    for (const k of ['capsule', 'labrum']) { if (!this.app.anat.items[k]) continue; const u = this.mat(k); u.uSphN.value = list.length; for (let i = 0; i < 12; i++) { u.uSph.value[i].copy(U.uSph.value[i]); u.uSphA.value[i].copy(U.uSphA.value[i]); } }
  },
  doReam() {
    const S = this.S; const r = S.ream; const c = this.reamCentre(); const ax = this.cupAxis(r.incl, r.antev);
    S.reams.push({ size: r.size, c, ax, incl: r.incl, antev: r.antev, depth: r.depth, sup: r.sup });
    this.updateSpheres();
    this.setResult('ream', this.evalReam());
  },
  undoReam() { this.S.reams.pop(); this.updateSpheres(); this.setResult('ream', this.S.reams.length ? this.evalReam() : []); },
  // bone thickness remaining beyond the reamed surface along direction dir from centre
  // bone left beyond the reamed surface along dir: thickness, and the gap before bone starts (a gap means the reamer has not reached that wall)
  boneBeyond(c, dir, R) {
    const v = this.vol.hip; let inBone = false, start = null;
    for (let t = R - 0.0005; t < R + 0.03; t += 0.0004) {
      const p = c.clone().addScaledVector(dir, t);
      if (this.reamedAt(p)) continue;
      const sd = sampleVol(v, p.x, p.y, p.z);
      if (sd < 0) { if (!inBone) { inBone = true; start = t; } }
      else if (inBone) return { thick: t - start, gap: Math.max(0, start - R) };
    }
    return inBone ? { thick: 0.03 - (start - R), gap: Math.max(0, start - R) } : { thick: 0, gap: 0 };
  },
  reamedAt(p) {
    for (const r of this.S.reams) { const d = p.clone().sub(r.c); const R = r.size / 2000; if (d.lengthSq() < R * R) return true; const h = d.dot(r.ax); if (h > 0 && d.lengthSq() - h * h < R * R) return true; }
    return false;
  },
  evalReam() {
    const S = this.S, fb = []; const last = S.reams[S.reams.length - 1]; const R = last.size / 2000;
    // medial floor (cotyloid fossa / quadrilateral plate): bone left medial to the reamed surface
    const inward = last.ax.clone().negate();
    const floor = this.boneBeyond(last.c, new THREE.Vector3(1, 0, 0.12).normalize(), R);
    // anterior and posterior walls: directions on the equator toward anterior (-Y) and posterior (+Y)
    const eq = (v) => v.clone().sub(last.ax.clone().multiplyScalar(v.dot(last.ax))).normalize();
    const antW = this.boneBeyond(last.c, eq(new THREE.Vector3(0, -1, 0)).multiplyScalar(0.95).addScaledVector(inward, 0.3).normalize(), R);
    const postW = this.boneBeyond(last.c, eq(new THREE.Vector3(0, 1, 0)).multiplyScalar(0.95).addScaledVector(inward, 0.3).normalize(), R);
    S.floor = floor.thick; S.walls = { a: antW.thick, p: postW.thick };
    fb.push({ l: 'info', t: `Reamer ${last.size} mm. Floor left: ${mm1(floor.thick)} mm. Anterior wall: ${mm1(antW.thick)} mm, posterior wall: ${mm1(postW.thick)} mm.` });
    if (floor.thick < 0.0008) fb.push({ l: 'bad', t: 'Medial wall breached. The cup can migrate into the pelvis (protrusio); you would need bone graft and screws.' });
    else if (floor.thick < 0.002) fb.push({ l: 'warn', t: 'Medial floor very thin. Stop medialising.' });
    else if (floor.gap > 0.003 || floor.thick > 0.012) fb.push({ l: 'warn', t: 'The reamer has not reached the floor. A lateral cup has less coverage and a longer lever arm.' });
    else fb.push({ l: 'good', t: 'Reamed to the floor without breaching it.' });
    for (const [n, w] of [['Anterior', antW], ['Posterior', postW]]) {
      if (w.gap > 0.002) continue; // the reamer has not reached this wall yet
      if (w.thick < 0.0015) fb.push({ l: 'bad', t: `${n} wall reamed through. The cup loses rim support; ${n === 'Anterior' ? 'iliopsoas impingement' : 'posterior instability'} is likely.` });
      else if (w.thick < 0.004) fb.push({ l: 'warn', t: `${n} wall thin (${mm1(w.thick)} mm). Do not go larger in this direction.` });
    }
    if (last.size < this.plan.cup - 4) fb.push({ l: 'info', t: `Keep going up: template is ${this.plan.cup} mm.` });
    if (last.size > this.plan.cup + 4) fb.push({ l: 'warn', t: `${last.size} mm is well above the ${this.plan.cup} mm template. Check the walls.` });
    return fb;
  },

  // ---------- cup ----------
  placeCup() {
    if (this.introObj) this.props.remove(this.introObj);
    if (this.cupObj) { this.props.remove(this.cupObj); this.cupObj = null; }
    const S = this.S; const last = S.reams[S.reams.length - 1]; if (!last) return;
    const ax = this.cupAxis(S.cup.incl, S.cup.antev);
    const extra = Math.max(0, (S.cup.size - last.size) / 2000 - 0.001); // proud if oversized
    const c = last.c.clone().addScaledVector(ax, extra);
    const g = cupMesh(S.cup.size, this.S.trial.headD, { noLiner: !S.liner.done }); g.position.copy(c); g.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), ax);
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.32, 12), new THREE.MeshStandardMaterial({ color: 0x9aa0a6, metalness: 0.8, roughness: 0.35 }));
    shaft.position.y = 0.16; if (!S.cup.done) g.add(shaft);
    if (!S.cup.done && this.app.vr && this.app.vr.active) g.visible = false; // in VR the cup is on the introducer in your hand
    this.props.add(g); this.cupObj = g; this.cupC = c; this.cupAx = ax;
  },
  impactCup() {
    const S = this.S; const last = S.reams[S.reams.length - 1];
    S.cup.done = true; this.placeCup();
    const fb = []; const over = S.cup.size - last.size;
    fb.push({ l: 'info', t: `Cup ${S.cup.size} mm in ${last.size} mm reaming: ${S.cup.incl}° inclination, ${S.cup.antev}° anteversion.` });
    if (over <= 0) fb.push({ l: 'warn', t: 'No under-reaming: the cup may lack press-fit. Add screws or ream 1–2 mm smaller.' });
    else if (over > 2) fb.push({ l: 'bad', t: `${over} mm oversized: the cup sits proud and the rim can fracture. Stay within 1–2 mm.` });
    else fb.push({ l: 'good', t: `${over} mm press-fit.` });
    const inc = S.cup.incl, av = S.cup.antev;
    if (inc < 30) fb.push({ l: 'warn', t: `Inclination ${inc}° is low: limits abduction and raises impingement risk.` });
    else if (inc > 50) fb.push({ l: 'warn', t: `Inclination ${inc}° is high: edge loading, wear and less coverage.` });
    else fb.push({ l: 'good', t: `Inclination ${inc}° is within 30–50°.` });
    if (av < 5) fb.push({ l: av < 0 ? 'bad' : 'warn', t: `Anteversion ${av}° is low. After a posterior approach this invites posterior dislocation.` });
    else if (av > 25) fb.push({ l: 'warn', t: `Anteversion ${av}° is high: anterior instability in extension and external rotation.` });
    else fb.push({ l: 'good', t: `Anteversion ${av}° is within 5–25°.` });
    // coverage: fraction of outer hemisphere touching bone
    let n = 0, cov = 0; const R = S.cup.size / 2000; const ax = this.cupAx;
    const t1 = new THREE.Vector3(1, 0, 0).cross(ax).normalize(); const t2 = new THREE.Vector3().crossVectors(ax, t1);
    for (let i = 0; i < 14; i++) for (let j = 0; j < 28; j++) {
      const th = (i + 0.5) / 14 * Math.PI / 2, ph = j / 28 * Math.PI * 2;
      const d = ax.clone().multiplyScalar(-Math.cos(th)).addScaledVector(t1, Math.sin(th) * Math.cos(ph)).addScaledVector(t2, Math.sin(th) * Math.sin(ph));
      const p = this.cupC.clone().addScaledVector(d, R + 0.0015);
      const w = Math.sin(th); n += w; if (sampleVol(this.vol.hip, p.x, p.y, p.z) < 0.0005) cov += w;
    }
    S.coverage = cov / n;
    if (S.coverage < 0.7) fb.push({ l: 'warn', t: `Bone covers about ${(S.coverage * 100).toFixed(0)}% of the cup. Less than about 70% needs screws or a different position.` });
    else fb.push({ l: 'good', t: `Bone covers about ${(S.coverage * 100).toFixed(0)}% of the cup.` });
    this.setResult('cup', fb);
  },

  // ---------- femur ----------
  stemState(size, seat) {
    const S = this.S; const sz = stemSize(size);
    const fit = this.fitBroach(sz, S.broach.version, S.broach.varus, S.broach.lat);
    return { sz, fit };
  },
  placeBroach(mallet, handFit) {
    const S = this.S; const sz = stemSize(S.broach.size);
    if (handFit) { S.broach.useHand = true; S.broach.handFit = handFit; }
    const fit = S.broach.useHand && S.broach.handFit && mallet ? S.broach.handFit : this.fitBroach(sz, S.broach.version, S.broach.varus, S.broach.lat);
    if (this.broachObj) { this.app.femurGroup.remove(this.broachObj); this.broachObj = null; }
    const g = stemMesh(sz, false, 0, 0, { broach: true });
    g.matrixAutoUpdate = false;
    let M = fit.M;
    if (!mallet) { // hovering above, aligned
      const ax = this.stemAxes(S.broach.version, S.broach.varus, S.broach.lat);
      M = stemFrame(ax.up, ax.med, ax.ref.clone().addScaledVector(ax.up, 0.05));
    }
    g.matrix.copy(M); this.app.femurGroup.add(g); this.broachObj = g;
    if (!mallet) return;
    g.children.slice(-2).forEach(c => c.visible = false); // handle off once seated
    if (S.broach.useHand && this.app.vr && this.app.vr.active) g.visible = false; // the broach in your hand is the one in the canal
    S.broach.done = true; S.broach.fit = fit; S.broach.M = fit.M; S.broach.sz = sz;
    // cavity in bone
    const inv = fit.M.clone().invert(); const u = stemUniforms(sz, 0.06);
    for (const U of [this.mat('femur'), this.faceMat.userData.U]) { U.uCavOn.value = 1; U.uCavM.value.copy(inv); U.uCavA.value.copy(u.A); U.uCavB.value.copy(u.B); }
    // evaluate
    const fb = []; const toCut = this.shoulderToCut(fit.M, sz); // + = shoulder above the calcar cut
    S.broach.toCut = toCut;
    fb.push({ l: 'info', t: `${stemLabel(sz.k)} broach seated with its medial shoulder ${toCut >= 0 ? mm(toCut) + ' mm above' : mm(-toCut) + ' mm below'} the neck cut.` });
    if (!fit.seated) fb.push({ l: 'bad', t: 'The broach does not grip: it keeps sinking. Undersized stems subside and rotate. Go up a size.' });
    else if (toCut > 0.004) fb.push({ l: 'warn', t: 'The broach stops proud of the cut: the canal is too tight for this size. Forcing it risks a calcar fracture; check alignment or go down a size.' });
    else if (toCut < -0.008) fb.push({ l: 'warn', t: 'The broach sits well below the cut: probably undersized. Try the next size up for proximal fill.' });
    else fb.push({ l: 'good', t: 'Broach stable at the level of the cut.' });
    if (fit.tipPerf > 2 || fit.perf > 12) fb.push({ l: 'bad', t: `The broach is breaching the cortex${fit.tipPerf > 2 ? ' at its tip' : ''}. Correct varus/valgus and the entry point.` });
    const T = S.targets; const gtTip = this.GT.clone().sub(this.LT).dot(this.shaftD) - this.shoulderHeight(fit.M, sz); S.broach.belowGT = gtTip;
    fb.push({ l: 'info', t: `Shoulder ${mm(gtTip)} mm below the tip of the greater trochanter.` });
    if (S.broach.varus > 3) fb.push({ l: 'warn', t: `${S.broach.varus}° varus: usually from a medial entry point. Lateralise into the piriformis fossa.` });
    else if (S.broach.varus < -3) fb.push({ l: 'warn', t: `${-S.broach.varus}° valgus.` });
    if (S.broach.version < T.version - 8) fb.push({ l: 'warn', t: `Stem anteversion ${S.broach.version}° (target ${T.version}°): low version adds to posterior instability.` });
    else if (S.broach.version > T.version + 13) fb.push({ l: 'warn', t: `Stem anteversion ${S.broach.version}° (target ${T.version}°) is high: anterior instability.` });
    else fb.push({ l: Math.abs(S.broach.version - T.version) <= T.vtol ? 'good' : 'info', t: `Stem anteversion ${S.broach.version}° (target ${T.version}°).` });
    if (Math.abs(S.broach.flex || 0) > 5) fb.push({ l: 'warn', t: `Broach ${Math.abs(S.broach.flex)}° ${S.broach.flex > 0 ? 'flexed' : 'extended'} in the canal: the tip will hit the anterior or posterior cortex.` });
    const comb = S.cup.antev + S.broach.version;
    fb.push({ l: comb >= 25 && comb <= 50 ? 'good' : 'warn', t: `Combined anteversion (cup + stem): ${comb}°. Many surgeons aim for about 25–45°.` });
    if (sz.k < this.plan.stem - 1) fb.push({ l: 'info', t: `Template suggested size ${sizeLabel(this.plan.stem)}.` });
    this.setResult('broach', fb);
  },
  // ---------- trial reduction ----------
  reduceTrial(doReduce, byHand, traction) {
    const S = this.S, app = this.app; if (!S.broach.done || !S.cup.done) { app.ui.toast('You need a seated broach and a cup.'); return; }
    if (!S.liner.done) { app.ui.toast('Seat the liner first.'); return; }
    if (!headFits(S.trial.headD, S.cup.size)) { // no liner for this head in this shell size
      const d = [...headDiams()].reverse().find(x => headFits(x, S.cup.size)) || headDiams()[0];
      app.ui.toast(`${headFitMsg(S.trial.headD)}: using ${d} mm.`);
      S.trial.headD = d; S.trial.headLen = snapHead(d, S.trial.headLen); app.instruments && (app.instruments.rebuild('trialhead'), app.instruments.rebuild('headfinal'));
    }
    if (!neckOk(S.trial.high, S.broach.sz.k)) { app.ui.toast(`${neckName(S.trial.high)} is not made in ${stemLabel(S.broach.sz.k)}: using ${neckName(0)}.`); S.trial.high = 0; }
    const rule = SYS().stem.rule && SYS().stem.rule(S.broach.sz, neckOf(S.trial.high), S.trial.headD, S.trial.headLen);
    if (rule) app.ui.toast(rule);
    const sz = S.broach.sz; const r = this.reconstruction(S.broach.M, sz, S.trial.high, S.trial.headLen, this.cupC);
    S.recon = r;
    if (this.cupObj) { this.props.remove(this.cupObj); }
    const cup = cupMesh(S.cup.size, S.trial.headD); cup.position.copy(this.cupC); cup.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), this.cupAx); this.props.add(cup); this.cupObj = cup;
    if (this.trialObj) app.femurGroup.remove(this.trialObj);
    const t = stemMesh(sz, S.trial.high, S.trial.headLen, S.trial.headD, { broach: true, trial: true });
    t.children.forEach(c => { if (c.geometry && c.geometry.type === 'CylinderGeometry' && c.position.y > 0.1) c.visible = false; });
    t.matrixAutoUpdate = false; t.matrix.copy(S.broach.M); app.femurGroup.add(t); this.trialObj = t;
    if (!S.trial.onTrunnion) t.children.forEach(c => { if (c.geometry && c.geometry.type === 'SphereGeometry') c.visible = false; });
    if (this.broachObj) this.broachObj.visible = false;
    if (!doReduce && !S.trial.reduced) return;
    if (!S.trial.onTrunnion) { app.ui.toast('Put the trial head on the trunnion first.'); return; }
    // soft-tissue tension from the new leg length and offset (minus any extra release); the normal manoeuvre
    // (traction, the head over the posterior rim, then out of internal rotation) reduces anything up to 8;
    // 8-14 needs firm traction; above 14 it will not go in without a fracture or a sciatic nerve stretch.
    const tension = r.lld * 1000 * 0.8 + r.offset * 1000 * 0.3 - (S.trial.softRel || 0);
    if (tension > 14) {
      S.trial.failed = true; const why = this.trialProblems()[0];
      app.ui.toast(`Cannot reduce: far too tight (leg ${r.lld >= 0 ? '+' : ''}${(r.lld * 1000).toFixed(0)} mm). See "How to fix".`);
      this.setResult('trial', [{ l: 'bad', t: `The hip will not reduce: too tight (leg ${r.lld >= 0 ? '+' : ''}${(r.lld * 1000).toFixed(0)} mm, offset ${r.offset >= 0 ? '+' : ''}${(r.offset * 1000).toFixed(0)} mm). Forcing it risks a femoral fracture or a sciatic nerve stretch.${why ? ' Main reason: ' + why.what : ''}` }, ...((this.results.trial || {}).fb || []).filter(f => !f.t.startsWith('The hip will not reduce'))]);
      this.app.sound && this.app.sound.play('warn'); this.pulseAll && this.pulseAll(1, 200);
      this.app.session && this.app.session.log('error', `Trial reduction failed: too tight (leg ${(r.lld * 1000).toFixed(0)} mm)`);
      app.ui.render(); app.vr && app.vr.refresh(); return;
    }
    if (tension > 8 && byHand && !traction) { app.ui.toast('Tight: pull the leg firmly (traction) while you bring it out of internal rotation.'); return; }
    S.trial.failed = false;
    S.trial.reduced = true; S.tension = tension; this.app.sound && this.app.sound.play('clunk');
    app.rig.headF.copy(r.headF); app.rig.joint.copy(this.cupC);
    if (byHand) this.animatePose({ shift: new THREE.Vector3() }, 0.25);
    else this.animatePose({ flex: 30, add: 5, rot: 10, knee: 40, shift: new THREE.Vector3() }, 1.0);
    app.limbEdit = true; app.limits = { flex: [-20, 120], add: [-35, 35], rot: [-60, 90] };
    const fb = this.reconFeedback(r, tension);
    if (tension > 8) fb.unshift({ l: 'warn', t: 'Reduced, but only with firm traction: the hip is tight. Check the leg length.' });
    if (byHand) fb.unshift({ l: 'good', t: 'Reduced by hand: traction, the head over the posterior rim, then out of internal rotation – it drops in.' });
    this.setResult(this.steps[this.cur].id === 'final' ? 'final' : 'trial', fb);
    app.ui.render();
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
  // final stem and head (same position as the last broach) and their reduction
  showFinalStem() {
    const S = this.S, app = this.app;
    if (this.stemObj) app.femurGroup.remove(this.stemObj);
    const st = stemMesh(S.broach.sz, S.trial.high, S.trial.headLen, S.fin.head ? S.trial.headD : 0, { headMat: S.trial.headMat }); st.matrixAutoUpdate = false; st.matrix.copy(this.stemM());
    if (!S.fin.head) st.children.forEach(c => { if (c.geometry && c.geometry.type === 'SphereGeometry') c.visible = false; });
    app.femurGroup.add(st); this.stemObj = st;
    if (this.trialObj) { app.femurGroup.remove(this.trialObj); this.trialObj = null; }
    if (this.broachObj) this.broachObj.visible = false;
    app.structs && app.structs.apply();
  },
  reduceFinal(byHand) {
    const S = this.S, app = this.app;
    if (!S.fin.stem || !S.fin.head) { app.ui.toast('Insert the final stem and impact the head first.'); return; }
    const r = this.reconstruction(this.stemM(), S.broach.sz, S.trial.high, S.trial.headLen, this.cupC); S.recon = r;
    S.fin.reduced = true; S.trial.reduced = true; S.tension = r.lld * 1000 * 0.8 + r.offset * 1000 * 0.3;
    app.rig.headF.copy(r.headF); app.rig.joint.copy(this.cupC);
    if (byHand) this.animatePose({ shift: new THREE.Vector3() }, 0.25); else this.animatePose({ flex: 30, add: 5, rot: 10, knee: 40, shift: new THREE.Vector3() }, 1.0);
    S.stabHand = null;
    const lift = this.collarLift(); const collar = lift > 0.001 ? [{ l: lift > 0.004 ? 'bad' : 'warn', t: `The collar rests on the calcar ${mm(lift)} mm above where the broach sat: the stem stands ${mm(lift)} mm proud and the leg is that much longer than at the trial. Plane the calcar flush with the broach before a collared stem.` }] : [];
    this.setResult('final', [{ l: 'good', t: 'Final implants reduced. Repeat the stability tests: 90° flexion with adduction and internal rotation, then extension with external rotation.' }, ...collar, ...this.reconFeedback(r, S.tension).filter(f => f.l !== 'good')]);
  },
  reconFeedback(r, tension) {
    const fb = []; const L = r.lld * 1000, O = r.offset * 1000;
    fb.push({ l: 'info', t: `Leg length ${L >= 0 ? '+' : ''}${L.toFixed(0)} mm, global offset (cup and femur together) ${O >= 0 ? '+' : ''}${O.toFixed(0)} mm compared with before surgery.` });
    if (Math.abs(L) <= 5) fb.push({ l: 'good', t: 'Leg length restored within 5 mm.' });
    else if (L > 5) fb.push({ l: L > 10 ? 'bad' : 'warn', t: `${L.toFixed(0)} mm longer. Patients notice more than about 10 mm, and large lengthening stretches the sciatic nerve.` });
    else fb.push({ l: L < -10 ? 'bad' : 'warn', t: `${(-L).toFixed(0)} mm shorter: a lax hip that dislocates more easily.` });
    if (O < -5) fb.push({ l: 'warn', t: `Global offset reduced by ${(-O).toFixed(0)} mm (a medialised cup counts here too): weaker abductors, limp and instability. A high-offset neck restores it without lengthening.` });
    else if (O > 8) fb.push({ l: 'warn', t: `Global offset increased by ${O.toFixed(0)} mm: trochanteric pain is more likely.` });
    else fb.push({ l: 'good', t: 'Offset restored.' });
    if (tension < -6) fb.push({ l: 'warn', t: 'Shuck test: the head pistons out more than a few millimetres. Soft tissues are lax.' });
    else if (tension > 8) fb.push({ l: 'warn', t: 'Reduction is tight.' });
    else fb.push({ l: 'good', t: 'Shuck test: good soft-tissue tension.' });
    return fb;
  },
  // impingement: component (neck on liner rim) and bone (femur on pelvis)
  impingeAt(pose) {
    const S = this.S, app = this.app; const rig = app.rig;
    const M = rig.femurMatrix(pose);
    const nk = headCentreStem(S.broach.sz, S.trial.high, S.trial.headLen);
    const neckDirF = nk.dir.clone().transformDirection(S.broach.M); // femur rest, from base toward head
    const neckDir = neckDirF.transformDirection(M).negate(); // pointing from head centre toward the stem
    const ang = Math.acos(clamp(neckDir.dot(this.cupAx), -1, 1)) * R2D;
    const lim = 90 - Math.asin(0.00575 / (S.trial.headD / 2000)) * R2D;
    if (ang > lim) return 'component';
    for (let i = 0; i < this.pickFem.length; i += 2) {
      const p = this.pickFem[i];
      const h = p.clone().sub(this.LT).dot(this.shaftD);
      if (this.removedFem(p)) continue;
      const q = p.clone().applyMatrix4(M);
      if (this.reamedAt(q)) continue;
      if (sampleVol(this.vol.hip, q.x, q.y, q.z) < -0.001) return 'bone';
    }
    return null;
  },
  stabilityTest(kind) {
    const S = this.S, app = this.app; if (!S.trial.reduced) { app.ui.toast('Reduce the trial first.'); return; }
    const base = kind === 'post' ? { flex: 90, add: 10, knee: 90 } : { flex: -10, add: 0, knee: 10 };
    const reserve = 8 + clamp(S.tension, 0, 8) * 0.8 + (S.repaired ? 6 : 0);
    let imp = null, impAt = null, disAt = null; const sign = kind === 'post' ? 1 : -1;
    for (let r = 0; r <= 90; r += 1) {
      const pose = { ...base, rot: sign * r };
      const what = this.impingeAt(pose);
      if (what && !imp) { imp = what; impAt = r; }
      if (imp && r >= impAt + reserve) { disAt = r; break; }
    }
    const end = disAt ?? 90;
    const fb = (this.results.trial?.fb || []).filter(f => !f.t.startsWith(kind === 'post' ? 'Posterior' : 'Anterior'));
    const name = kind === 'post' ? 'Posterior' : 'Anterior';
    const motion = kind === 'post' ? 'internal rotation at 90° flexion with 10° adduction' : 'external rotation in extension';
    const okAt = kind === 'post' ? 30 : 35, badAt = kind === 'post' ? 20 : 20; // posterior: with adduction added, 30° of internal rotation is a stable hip
    if (!imp) fb.push({ l: 'good', t: `${name} test: stable to ${end}° ${motion}, no impingement.` });
    else if (!disAt) fb.push({ l: 'good', t: `${name} test: ${imp === 'bone' ? 'bone' : 'neck-on-rim'} impingement at ${impAt}° but the hip stays reduced to 90°.` });
    else {
      const where = imp === 'bone' ? 'bone (trochanter or calcar on the pelvis)' : 'neck on the cup rim';
      let lvl = disAt >= okAt ? 'good' : disAt >= badAt ? 'warn' : 'bad';
      if (lvl === 'good' && impAt < (kind === 'post' ? 25 : 20)) lvl = 'warn';
      const tip = kind === 'post' ? 'Low cup or stem anteversion, low offset, a short leg or leftover bone make posterior dislocation more likely.' : 'Too much anteversion makes anterior dislocation more likely.';
      fb.push({ l: lvl, t: `${name} test: ${where} impingement at ${impAt}° ${motion}; dislocates at ${disAt}°. ${lvl === 'good' ? 'Adequate.' : tip}` });
    }
    this.setResult('trial', fb);
    // animate the test
    const target = { ...base, rot: sign * end };
    const home = { flex: 30, add: 5, rot: 10, knee: 40 };
    this.animatePose({ ...base, rot: 0 }, 0.6, () => this.animatePose(target, 1.4, () => {
      if (disAt) { const sh = kind === 'post' ? new THREE.Vector3(-0.012, 0.03, 0) : new THREE.Vector3(-0.01, -0.025, 0); this.animatePose({ shift: sh }, 0.35, () => setTimeout(() => this.animatePose({ ...home, shift: new THREE.Vector3() }, 1.0), 700)); }
      else setTimeout(() => this.animatePose(home, 1.0), 500);
    }));
    S.stab = S.stab || {}; S.stab[kind] = { impAt, disAt, imp };
  },
  applyFinal() { // restore the final implants
    const S = this.S; if (!S.fin.stem) return; this.showFinalStem();
  },
  // rebuild a saved case: replay each finished action without feedback, then return to the saved step
  restoreCase(S, results, rig, retract, cur) {
    this.restoring = true; const app = this.app;
    try {
      const fresh = this.freshState();
      for (const [k, v] of Object.entries(S)) this.S[k] = (v && typeof v === 'object' && !Array.isArray(v) && !v.isVector3 && fresh[k] && typeof fresh[k] === 'object' && !Array.isArray(fresh[k])) ? { ...fresh[k], ...v } : v;
      S = this.S;
      if (!headDiams().includes(S.trial.headD)) S.trial.headD = this.plan.headD; setHeadMat(S.trial.headMat | 0); S.trial.headLen = snapHead(S.trial.headD, S.trial.headLen); S.trial.high = neckOf(S.trial.high) === necks()[0] ? 0 : necks().indexOf(neckOf(S.trial.high));
      if (S.marks && (S.marks.gt || S.marks.shaft)) this.drawMarks();
      if (S.incision) { this.applySkinCut(); this.buildFatFloor(S.incision); }
      if (S.fat) this.applyFatCut();
      if (S.fascia) this.applyFasciaCut();
      for (const k of ROTATORS) if (S.released && (S.released[k] || (S.relZ && S.relZ[k]))) this.applyRelease(k, false);
      if (S.capsule) this.applyCapsuleCut();
      if (S.dislocated) this.show(['teres'], false);
      if (S.neck && S.neck.done) { this.applyNeckCut(); this.makeFragment(); }
      if (S.acet.labrumOut || S.aexposed) this.show(['labrum'], false);
      if (S.acet.pulvinarOut) { this.buildPulvinar(); this.show(['pulvinar'], false); }
      if (S.reams && S.reams.length) this.updateSpheres();
      if (S.cup && S.cup.done) { this.placeCup(); if (S.cup.screws && S.cup.screws.length) this.drawScrews(); }
      if (S.box && S.box.entry) this.applyBox();
      if (S.canal && S.canal.entry && S.canal.tip) this.applyCanalHole();
      if (S.broach && S.broach.done) this.placeBroach(true);
      if (S.trial && S.trial.reduced && !S.fin.stem) { this.reduceTrial(true); this.anim = null; }
      else if (S.broach && S.broach.done && S.trial.onTrunnion) this.reduceTrial(false);
      if (S.fin && S.fin.stem) this.applyFinal();
      if (S.tags && Object.keys(S.tags).length) this.drawTags();
      if (S.repaired) for (const k of ROTATORS) if (S.released[k] || (S.relZ && S.relZ[k])) { this.mat(k).uRel.value = 0.15; }
      if (rig) { Object.assign(app.rig.pose, rig.pose); app.rig.shift.copy(rig.shift); app.rig.headF.copy(rig.headF); app.rig.joint.copy(rig.joint); app.poseDirty = true; }
      if (retract) { app.retract.auto = retract.auto || {}; app.retract.restore(retract); }
      this.results = results || {};
    } finally { this.restoring = false; }
    const keepPose = { ...app.rig.pose }, keepShift = app.rig.shift.clone();
    this.go(cur);
    this.anim = null; Object.assign(app.rig.pose, keepPose); app.rig.shift.copy(keepShift); app.poseDirty = true;
    this.syncUsedInstruments();
  },
  // implants that are now part of the patient are no longer on the tray
  syncUsedInstruments() {
    const I = this.app.instruments; if (!I) return; const S = this.S;
    const used = { liner: S.liner.done, trialhead: S.trial.onTrunnion && !S.fin.stem, stemfinal: S.fin.stem, headfinal: S.fin.head };
    for (const [id, u] of Object.entries(used)) { const it = I.byId[id]; if (!it || it.held) continue; if (u) { if (it.state !== 'tray') I.home(it, false); it.used = true; it.obj.visible = false; } else if (it.used) { it.used = false; it.obj.visible = true; } }
  },
  finish() {
    const S = this.S, app = this.app;
    S.final = true;
    const fb = [];
    const stab = S.stab || {};
    fb.push(S.repaired ? { l: 'good', t: 'Posterior capsule and rotators repaired to the trochanter. A meta-analysis found about eight times fewer dislocations with this repair (Kwon 2006).' }
      : { l: 'bad', t: 'No posterior repair. Without it, dislocation after the posterior approach was about 4.5% versus 0.5% with repair in a meta-analysis (Kwon 2006).' });
    if (!S.closed.skin) fb.push({ l: 'warn', t: 'The wound was not closed in layers.' });
    if (S.fin.stem) fb.push({ l: 'info', t: 'Implant record for the operation note (stickers): ' + implantRecord(S) });
    this.animatePose({ flex: 35, add: 8, rot: 0, knee: 45, shift: new THREE.Vector3() }, 1.0);
    app.retract.apply(); if (this.walls) this.walls.visible = false;
    if (app.instruments) { app.instruments.unseatCharnley(); app.instruments.returnAll(); }
    this.setResult('report', fb);
    setTimeout(() => app.xray.open('post'), 1100);
  },
});
Object.assign(Procedure.prototype, HAND);
Object.assign(Procedure.prototype, FEMTRACK);
Object.assign(Procedure.prototype, FIX);
