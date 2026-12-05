// Femur: broaching, trial and final reduction, leg length and offset feedback, impingement and stability tests.
// Methods of Procedure (proc.js).
import * as THREE from 'three';
import { sampleVol } from './assets.js';
import { stemSize, stemUniforms, headCentreStem, stemFrame, stemMesh, cupMesh } from './implants.js';
import { SYS, stemLabel, sizeLabel, neckOf, neckOk, neckName, headDiams, snapHead, headFits, headFitMsg } from './systems.js';

const R2D = 180 / Math.PI;
const mm = (m) => (m * 1000).toFixed(0);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export const FEMUR = {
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
  femurSamples() { // femur-rest points on GT, LT, intertrochanteric region for bone impingement
    const pos = this.app.anat.items.femur.geometry.attributes.position; const pts = [];
    for (let i = 0; i < pos.count; i += 7) {
      const p = new THREE.Vector3().fromBufferAttribute(pos, i);
      const h = p.clone().sub(this.LT).dot(this.shaftD);
      if (h > -0.02 && h < 0.07 && p.distanceTo(this.H) > this.headR + 0.004) pts.push(p);
    }
    return pts;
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
};
