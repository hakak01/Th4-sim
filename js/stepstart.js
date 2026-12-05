// Start at any step: a new case is prepared up to the chosen step with every earlier step done to the plan
// (the template sizes and the target angles), so a trainee can practise one step from an ideal situation.
// Each earlier step is done with its own panel action ("… for me", "Cut the neck", "Ream" and so on), so the
// patient, the bones, the soft tissue, the leg and the case state are exactly what a perfect run would give.
import * as THREE from 'three';
import { sampleVol } from './assets.js';
import { stemSizes, necks, neckOk, headOffsets, headFits, headDiams, cupRange } from './systems.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export class StepStart {
  constructor(app) { this.app = app; this.busy = false; }

  // run the leg and tissue animations to their end at once
  settle(max = 400) {
    const app = this.app, P = app.proc;
    for (let i = 0; i < max && (P.anim || P.anims.size || i < 2); i++) { P.tick(0.05); if (app.poseDirty) app.updatePose(); }
  }
  // press a panel button of the current step by its label (as on the step card)
  press(label) {
    const P = this.app.proc, st = P.steps[P.cur];
    for (const c of (st.controls ? st.controls() : [])) if (c.type === 'buttons') for (const b of c.items) if (b.label === label && !b.hidden) { b.onClick(); this.settle(); return true; }
    return false;
  }
  pose(t) { const app = this.app; Object.assign(app.rig.pose, t); app.poseDirty = true; app.updatePose(); this.settle(); }

  // the capsulotomy: a line on the posterior capsule from the posterior-superior acetabular rim along the neck
  // to its base at the trochanter, cut as a drawn stroke
  idealCapsule() {
    const app = this.app, P = app.proc; const hits = [];
    app.patient.updateMatrixWorld(true);
    const r = P.rim(); const toRim = new THREE.Vector3(0, 1, 0.5).projectOnPlane(r.n).normalize();
    const a = r.c.clone().addScaledVector(toRim, r.R * 0.95); // rim, posterior-superior
    const nc = new THREE.Vector3(...P.L.neck_center); const b = nc.clone().lerp(P.GT, 0.45).applyMatrix4(app.rig.Mfem); // base of the neck
    for (let i = 0; i <= 10; i++) {
      const p = a.clone().lerp(b, i / 10).add(new THREE.Vector3(0, 0.012, 0)); // just behind the capsule: the outer surface is nearest
      const h = app.picker.nearest(app.patient.localToWorld(p), 0.03, ['capsule'], 'surgery');
      if (h) hits.push({ key: 'capsule', rest: h.rest, restNormal: h.normal, normal: h.normal });
    }
    if (hits.length >= 4 && app.drawTarget && app.drawTarget.onStroke) app.drawTarget.onStroke(hits);
  }

  // bone cover of a cup at centre c (same sampling as the cup check in proc-acet.js)
  cover(c, ax, size) {
    const P = this.app.proc; let n = 0, cov = 0; const R = size / 2000;
    const t1 = new THREE.Vector3(1, 0, 0).cross(ax).normalize(); const t2 = new THREE.Vector3().crossVectors(ax, t1);
    for (let i = 0; i < 14; i++) for (let j = 0; j < 28; j++) {
      const th = (i + 0.5) / 14 * Math.PI / 2, ph = j / 28 * Math.PI * 2;
      const d = ax.clone().multiplyScalar(-Math.cos(th)).addScaledVector(t1, Math.sin(th) * Math.cos(ph)).addScaledVector(t2, Math.sin(th) * Math.sin(ph));
      const p = c.clone().addScaledVector(d, R + 0.0015); const w = Math.sin(th); n += w; if (sampleVol(P.vol.hip, p.x, p.y, p.z) < 0.0005) cov += w;
    }
    return cov / n;
  }

  // the ideal action for each step (done while that step is open)
  doStep(id) {
    const app = this.app, P = app.proc, S = P.S, T = S.targets, plan = P.plan;
    switch (id) {
      case 'plan': this.press('Mark landmarks for me'); break;
      case 'skin': this.press('Make the incision for me'); break;
      case 'fat': this.press('Divide the fat for me'); break;
      case 'fascia': this.press('Incise for me'); if (!app.retract.charnley.placed) this.press('Place Charnley'); break;
      case 'rotators':
        this.pose({ rot: 25 }); // internal rotation 20–30° puts the rotators on stretch
        this.press('Release for me'); this.press('Tag released tendons'); break;
      case 'capsule': this.idealCapsule(); this.press('Tag the capsular flap'); break;
      case 'disloc':
        this.press('Dislocate'); this.settle();
        this.press('Divide ligamentum teres'); break;
      case 'neck':
        S.neck.useHand = false; S.neck.level = T.neckLevel; S.neck.angle = plan.cutAngle; P.placeSaw && P.placeSaw();
        this.press('Cut the neck'); break;
      case 'head': this.press('Divide ligamentum teres'); this.press('Remove the head for me'); this.press('Measure the head'); break;
      case 'aexpose':
        this.press('Place retractors for me'); this.press('Excise labrum'); this.press('Clear the fossa'); break;
      case 'ream': { // up in 2 mm steps to 2 mm under the template cup, down to the floor of the fossa
        const last = plan.cup - 2; const d0 = plan.cupC.x - P.A.x, s0 = plan.cupC.z - P.A.z;
        // the centre nearest the plan that leaves a safe floor and walls and gives the cup at least 70% bone cover
        const tries = [[0, 0], [0.002, 0], [0.002, 0.001], [0.001, 0.002], [0.002, 0.002], [0, 0.003], [0.002, 0.003]];
        let pick = tries[0];
        for (const [dd, ds] of tries) {
          Object.assign(S.ream, { size: last, incl: T.incl, antev: T.antev, depth: d0 + dd, sup: s0 + ds }); P.doReam();
          const good = P.results.ream && P.results.ream.grade === 'good'; const c = S.reams.pop(); P.updateSpheres();
          if (good && this.cover(c.c, P.cupAxis(T.incl, T.antev), plan.cup) >= 0.72) { pick = [dd, ds]; break; }
        }
        Object.assign(S.ream, { incl: T.incl, antev: T.antev, depth: d0 + pick[0], sup: s0 + pick[1] });
        for (let s = Math.max(40, last - 6); s <= last; s += 2) { S.ream.size = s; P.placeReamer(); P.doReam(); }
        app.instruments.rebuild && app.instruments.rebuild('reamer'); break;
      }
      case 'cup':
        S.cup.size = clamp(plan.cup, ...cupRange()); S.cup.incl = T.incl; S.cup.antev = T.antev; P.placeCup();
        this.press('Impact cup'); break;
      case 'liner': this.press('Seat liner'); break;
      case 'fempos': this.press('Femur prep position'); break;
      case 'box': this.press('Use the box chisel'); break;
      case 'canal': this.press('Open the canal'); break;
      case 'broach': { // broach up one size at a time to the template size, at the target anteversion
        Object.assign(S.broach, { useHand: false, version: T.version, varus: 0, lat: 0 });
        const to = Math.min(stemSizes(), plan.stem);
        for (let k = Math.max(1, to - 3); k <= to; k++) { S.broach.size = k; S.bh = null; P.placeBroach(true); }
        app.instruments.rebuild && app.instruments.rebuild('broach'); break;
      }
      case 'calcar': if (S.broach.toCut < -0.001) this.press('Plane the calcar'); break; // only when the broach sits below the cut
      case 'trial': {
        const d = [...headDiams()].includes(plan.headD) && headFits(plan.headD, S.cup.size) ? plan.headD : S.trial.headD; S.trial.headD = d;
        const b = P.bestTrial();
        if (b) { S.trial.high = b.high; S.trial.headLen = b.hl; }
        else { S.trial.high = neckOk(plan.high, S.broach.size) ? plan.high : 0; S.trial.headLen = headOffsets(d).includes(plan.headLen) ? plan.headLen : headOffsets(d)[0]; }
        if (S.trial.high >= necks().length) S.trial.high = 0;
        this.press('Put trial head on'); this.press('Reduce'); this.settle();
        this.press('Posterior test'); this.press('Anterior test'); this.settle();
        P.legPreset('neutral'); this.settle(); break;
      }
      case 'final':
        if (S.trial.reduced) { P.dislocateTrial(); this.settle(); }
        this.press('Insert final stem'); this.press('Impact final head'); this.press('Reduce'); this.settle(); break;
      case 'close':
        this.press('Remove Charnley'); this.press('Repair to trochanter');
        this.press('Close fascia'); this.press('Close fat'); this.press('Close skin'); break;
    }
    this.settle();
  }

  // prepare the case up to step `target` (index or id); every earlier step is done ideally
  run(target) {
    const app = this.app, P = app.proc, ses = app.session;
    const ti = typeof target === 'number' ? target : P.steps.findIndex(s => s.id === target);
    if (ti <= 0) return true;
    this.busy = true; const ui = app.ui, snd = app.sound;
    const keep = { toast: ui.toast, play: snd && snd.play, buzz: snd && snd.buzz, strike: snd && snd.strike };
    ui.toast = () => {}; if (snd) { snd.play = () => {}; snd.buzz = () => {}; snd.strike = () => {}; }
    const realTimeout = window.setTimeout; const later = [];
    window.setTimeout = (f, ms, ...a) => { if (typeof f === 'function' && ms < 2000) { later.push(() => f(...a)); return 0; } return realTimeout(f, ms, ...a); };
    ses.blockSave = true; let ok = true, failedAt = null;
    try {
      for (let i = 0; i < ti; i++) {
        if (P.cur !== i) P.go(i);
        const st = P.steps[i]; this.doStep(st.id);
        while (later.length) later.shift()();
        if (st.canNext && !st.canNext()) { ok = false; failedAt = st; break; }
      }
      if (ok) { P.go(ti); this.settle(); } // e.g. the final step dislocates the trial when it opens
    } catch (e) { console.error(e); ok = false; failedAt = failedAt || P.steps[P.cur]; }
    finally {
      window.setTimeout = realTimeout; while (later.length) { try { later.shift()(); } catch (e) { console.warn(e); } }
      ui.toast = keep.toast; if (snd) { snd.play = keep.play; snd.buzz = keep.buzz; snd.strike = keep.strike; }
      ses.blockSave = false; this.busy = false;
    }
    if (ok) {
      ses.log('start', `Case started at step ${ti + 1} (${P.steps[ti].title}). Steps 1–${ti} were done to the plan by the trainer.`);
      P.syncUsedInstruments(); ui.syncSliders && ui.syncSliders(); ui.render(); app.vr && app.vr.refresh(); ses.save();
      ui.toast(`Ready at step ${ti + 1}: ${P.steps[ti].title}. Everything before it was done to the plan.`, 5000);
    } else ui.toast(`Could not prepare the case past "${failedAt ? failedAt.title : '?'}". Carry on from here by hand.`, 6000);
    return ok;
  }
}
