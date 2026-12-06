// Posterior approach THA: the case state, step flow, saving and the final report (Procedure).
// Methods for each part of the operation are in proc-*.js, hand.js, femtrack.js and fixes.js and are added below.
import * as THREE from 'three';
import { G, boneFaceMaterial, bindFace } from './mats.js';
import { HAND } from './hand.js';
import { FEMTRACK } from './femtrack.js';
import { FIX } from './fixes.js';
import { HEAD } from './head.js';
import { ACETAIM } from './acetaim.js';
import { AIMGHOST } from './aimghost.js';
import { PLAN } from './proc-plan.js';
import { VIEW } from './proc-view.js';
import { INCISE } from './proc-incise.js';
import { RELEASE } from './proc-release.js';
import { NECK } from './proc-neck.js';
import { ACET } from './proc-acet.js';
import { FEMUR } from './proc-femur.js';
import { STEPS } from './steps.js';
import { volTexture } from './assets.js';
import { necks, neckOf, headDiams, defaultHeadLen, snapHead, setHeadMat, cupRange, implantRecord } from './systems.js';

const V3 = (a) => new THREE.Vector3(a[0], a[1], a[2]);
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
      dislocated: false, neck: { level: 0.012, angle: 45, done: false, hand: null, vertHand: null, complete: 0, useHand: false, tilt: 0, prev: [], kerfs: [] },
      head: { cut: false, removed: false, teresIntact: null, teresCut: false, measured: 0, tries: {}, practiceD: 0 },
      acet: { retr: {}, exposure: 0, bites: [], labrumOut: false, pulvinarOut: false, femurForward: false, tal: false },
      reams: [], ream: { size: 46, incl: 40, antev: 15, depth: 0.0, sup: 0.0 },
      cup: { size: Math.max(cupRange()[0], Math.min(cupRange()[1], 54)), incl: 40, antev: 15, done: false, screws: [], seat: 0, trialDone: false, off: null },
      liner: { done: false, tilt: 0 },
      box: { engaged: false, depth: 0, done: false }, canal: { entry: null, depth: 0, done: false, perf: false }, bh: null,
      broach: { size: 6, version: 12, varus: 0, lat: 0, done: false, fit: null },
      calcar: { done: false },
      trial: { high: 0, headLen: defaultHeadLen(36), headD: 36, headMat: 0, reduced: false, onTrunnion: false },
      fin: { stem: false, stemSeat: 0, head: false, headSeat: 0, reduced: false },
      final: false, repaired: false, quizI: 0,
    };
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
  next() { const st = this.steps[this.cur]; if (this.S.fixMode && this.S.fixMode.steps.includes(st.id)) return this.fixNext(); if (st.canNext && !st.canNext()) { this.app.ui.toast(st.blockMsg || 'Finish this step first.'); return; } this.go(this.cur + 1); }
  back() { this.go(this.cur - 1); }
  // redo this step from the start (later steps that were built on it are reset as well)
  redo() { this.practiceUndo(this.steps[this.cur].id, { full: true }); }
  tick(dt) {
    const st = this.steps[this.cur]; if (st && st.tick) st.tick(dt); if (this.zoneKind) this.updateZone(); if (this.anim) this.anim(dt); for (const f of [...this.anims]) f(dt);
    if (this.frag) this.updateFragment(); this.specimenTick(); this.aimTick(); if (this._bladeT) this.bladeOff(); if (this.teresBand || (this.S.head.teresIntact && this.S.dislocated)) this.updateTeres();
    const sa = this.S.dislocated && !this.S.trial.reduced && !this.S.fin.reduced ? 1 : 0;
    if (G.uStretchAll.value !== sa) { G.uStretchAll.value = sa; this.app.tissueChanged && this.app.tissueChanged(); }
    // muscles part into a pelvic and a femoral piece over 0.6 s as the hip comes out (and join again on reduction)
    const sh = G.uSharp.value, sh1 = sa ? Math.min(1, sh + dt / 0.6) : Math.max(0, sh - dt / 0.6);
    if (sh1 !== sh) { G.uSharp.value = sh1; this.app.tissueChanged && this.app.tissueChanged(); }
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
  applyFinal() { // restore the final implants
    const S = this.S; if (!S.fin.stem) return; this.showFinalStem();
  }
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
      if (S.neck && S.neck.kerfs && S.neck.kerfs.length) this.setKerfs();
      if (S.neck && S.neck.done) { this.applyNeckCut(); this.makeFragment(); if (S.head && S.head.removed) this.specimenOut(null); }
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
  }
  // implants that are now part of the patient are no longer on the tray
  syncUsedInstruments() {
    const I = this.app.instruments; if (!I) return; const S = this.S;
    const used = { liner: S.liner.done, trialhead: S.trial.onTrunnion && !S.fin.stem, stemfinal: S.fin.stem, headfinal: S.fin.head };
    for (const [id, u] of Object.entries(used)) { const it = I.byId[id]; if (!it || it.held) continue; if (u) { if (it.state !== 'tray') I.home(it, false); it.used = true; it.obj.visible = false; } else if (it.used) { it.used = false; it.obj.visible = true; } }
  }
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
  }
}

// methods kept in other files, by feature
Object.assign(Procedure.prototype, PLAN, VIEW, INCISE, RELEASE, NECK, ACET, FEMUR);
Object.assign(Procedure.prototype, HAND);
Object.assign(Procedure.prototype, FEMTRACK);
Object.assign(Procedure.prototype, FIX);
Object.assign(Procedure.prototype, HEAD, ACETAIM, AIMGHOST);
