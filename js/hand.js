// What each instrument does when you use it by hand (Part 2, Section B).
// Every mechanic also has a panel backup so the case can be finished on a computer.
// This file: frames, running feedback, the calls from held instruments, and the leg (dislocation, reduction,
// stability) by hand. The actions for each part of the operation are in hand-soft.js, hand-neck.js, corkscrew.js,
// hand-acet.js and hand-femur.js and are added to HAND at the end.
import * as THREE from 'three';
import { sampleVol } from './assets.js';
import { FEM_SHIFT } from './proc.js';
import { HAND_SOFT } from './hand-soft.js';
import { HAND_NECK } from './hand-neck.js';
import { HAND_CORK } from './corkscrew.js';
import { HAND_ACET } from './hand-acet.js';
import { HAND_FEMUR } from './hand-femur.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const _m = new THREE.Matrix4();

export const HAND = {
  // ---------- frames ----------
  toBody(w) { return this.app.patient.worldToLocal(w.clone()); },
  dirToBody(d) { return d.clone().transformDirection(_m.copy(this.app.patient.matrixWorld).invert()).normalize(); },
  femInv() { return this.app.rig.Mfem.clone().invert(); },
  toFemur(w) { return this.toBody(w).applyMatrix4(this.femInv()); },
  dirToFemur(d) { return this.dirToBody(d).transformDirection(this.femInv()).normalize(); },
  instFrameFemur(it) { // instrument local -> femur rest
    return this.femInv().multiply(_m.copy(this.app.patient.matrixWorld).invert()).multiply(it.obj.matrixWorld);
  },
  femurSD(f) { return this.removedFem(f) ? 0.02 : sampleVol(this.vol.femur, f.x, f.y, f.z); },
  hipSD(b) { return this.reamedAt(b) ? 0.02 : sampleVol(this.vol.hip, b.x, b.y, b.z); },

  // ---------- running feedback ----------
  note(id, l, t) {
    const r = this.results[id] || { fb: [], grade: 'good' };
    const fb = r.fb.filter(f => f.t !== t); fb.push({ l, t });
    this.setResult(id, fb.slice(-8));
  },
  warnOnce(key, text, l = 'warn') {
    this._warned = this._warned || {};
    const now = performance.now(); if (this._warned[key] && now - this._warned[key] < 4000) return;
    this._warned[key] = now; this.app.ui.toast(text);
    const st = this.steps[this.cur]; this.note(st.id, l, text);
    this.app.session && this.app.session.log(l === 'bad' ? 'error' : 'warning', text);
    if (this.app.vr) for (const s of this.app.vr.slots) if (this.app.vr.hold[s.i]) s.pulse(l === 'bad' ? 1 : 0.7, l === 'bad' ? 180 : 90);
    if (this.app.sound) this.app.sound.play('warn', { gain: l === 'bad' ? 1 : 0.55 });
  },
  // a blade in the wound near the sciatic nerve or deep in quadratus femoris by the medial circumflex artery
  bladeNearNerve(it, d) {
    const now = performance.now(); if (this._bnT && now - this._bnT < 150) return; this._bnT = now;
    const P = this.app.picker; const s = P.nearest(d.tip, 0.012, ['sciatic'], 'surgery');
    if (s && s.distance < 0.005) this.warnOnce('bladeSci', `The blade is ${Math.max(0, Math.round(s.distance * 1000))} mm from the sciatic nerve. Move back onto the trochanter.`, 'bad');
    else if (s && s.distance < 0.009) this.pulseHeld(it, 0.45, 40);
    const m = P.nearest(d.tip, 0.008, ['mfca'], 'surgery');
    if (m && m.distance < 0.005) this.warnOnce('bladeMfca', 'The blade is deep in quadratus femoris, next to the medial circumflex femoral artery: it will bleed. Stay on the posterior surface, close to bone.', 'warn');
  },
  pulseHeld(it, strength, ms) { const vr = this.app.vr; if (!vr) return; for (const s of vr.slots) { const h = vr.hold[s.i]; if (h && h.it === it) s.pulse(strength, ms); } },

  // called every frame for an instrument in the hand
  onTool(it, d) {
    const st = this.steps[this.cur]; if (st && st.onTool) st.onTool(it, d);
    if (it.id === 'saw') this.sawFrame(it, d);
    if (it.id === 'headgauge') this.gauge(it, d); // the gauge in your hand, the head anywhere
    else if (it.id === 'femhead' && !this.app.instruments.byId.headgauge.held) this.gauge(this.app.instruments.byId.headgauge, d); // the head in your hand, the gauge on the tray
  },
  // a mallet blow on an instrument
  // a mallet blow on an instrument: a knock you hear (its note rises as the instrument seats) and feel in both hands
  onStrike(it, speed) {
    const st = this.steps[this.cur];
    let r = null;
    if (st && st.onStrike) r = st.onStrike(it, speed);
    else this.app.ui.toast('Nothing to strike in this step.');
    const snd = this.app.sound; if (snd) { snd.strike(it, r && r.pitch !== undefined ? r.pitch : 0.45, { gain: r && r.miss ? 0.5 : 1 }); if (r && r.crack) setTimeout(() => snd.play('crack'), 60); }
    else this.pulseHeld(it, 0.9, 50);
  },
  toolLines(it) { if (it.id === 'headgauge' || it.id === 'femhead') return this.gaugeLines(); const st = this.steps[this.cur]; return st && st.toolLines ? st.toolLines(it) : null; },
  // an instrument let go of (tip in body frame) or picked up
  onDrop(it, tipB) { const st = this.steps[this.cur]; if (st && st.onDrop) st.onDrop(it, tipB); },
  onPick(it) { const st = this.steps[this.cur]; if (st && st.onPick) st.onPick(it); if (it.kind === 'hohmann' || it.kind === 'pin') this.unseatRetractor(it); },

  // ================= B7 dislocation force =================
  legMoved(info) {
    const S = this.S; const st = this.steps[this.cur]; if (!info) return;
    const p = this.app.rig.pose;
    if (!S.dislocated && st && st.id === 'disloc') {
      const freed = S.capsule && S.released.piri && (S.released.oint || S.released.sgem);
      if (info.end > 0.045 && p.flex > 35 && p.rot > 25) {
        this._force = (this._force || 0) + info.dt;
        if (this._force > 0.6) this.warnOnce('fract', freed ? 'Too much force on the leg: you can fracture the femoral shaft or the posterior wall. Flex, adduct and internally rotate gently.' : 'The hip is still held by the capsule and rotators. Forcing it risks a femoral fracture; complete the release first.', 'bad');
      } else this._force = 0;
      if (info.speed > 260) this.warnOnce('rough', 'Rough, fast manoeuvre. Dislocate slowly and smoothly.', 'warn');
    }
    if (st && st.legMoved) st.legMoved(info);
  },

  // ================= B19/B20 reduction by hand =================
  reduceByHand(info) {
    const S = this.S, st = this.steps[this.cur]; const p = this.app.rig.pose;
    if (info && info.end > 0.02) this._tractT = performance.now(); // pulling the leg beyond where it can go = traction
    const ready = st.id === 'trial' ? S.trial.onTrunnion && !S.trial.reduced : st.id === 'final' ? S.fin.head && !S.fin.reduced : false;
    if (ready && p.rot > 45) this._armed = true; // the head is out, over the posterior rim
    if (ready && p.flex < 55 && p.rot < 40 && (this._armed || info?.panel)) {
      this._armed = false;
      const traction = this._tractT && performance.now() - this._tractT < 2000;
      if (st.id === 'trial') this.reduceTrial(true, true, traction); else this.reduceFinal(true);
      this.pulseAll(0.9, 120);
    }
    if ((st.id === 'trial' && S.trial.reduced) || (st.id === 'final' && S.fin.reduced)) this.liveStability();
  },
  dislocateTrial() {
    const S = this.S, app = this.app; if (!S.trial.reduced) return;
    S.trial.reduced = false; S.fin.reduced = false; app.rig.headF.copy(this.H); app.rig.joint.copy(this.H);
    this.animatePose({ flex: 85, add: 10, rot: 88, knee: 90, shift: FEM_SHIFT.clone() }, 0.9);
    this.note(this.steps[this.cur].id, 'info', 'Hip dislocated again for the next step.');
  },
  pulseAll(s, ms) { const vr = this.app.vr; if (vr) for (const sl of vr.slots) if (vr.hold[sl.i]) sl.pulse(s, ms); },
  liveStability() {
    const S = this.S; const p = this.app.rig.pose; const key = `${Math.round(p.flex / 2)},${Math.round(p.add / 2)},${Math.round(p.rot / 2)}`; if (key === this._stKey) return; this._stKey = key; // only when the leg has moved
    const what = this.impingeAt(p);
    const kind = p.flex > 60 && p.rot > 0 ? 'post' : p.flex < 15 && p.rot < 0 ? 'ant' : null;
    S.stabHand = S.stabHand || { post: { max: 0 }, ant: { max: 0 } };
    if (kind) {
      const r = S.stabHand[kind]; const ang = Math.abs(p.rot); r.max = Math.max(r.max, ang);
      if (what && !r.impAt) { r.impAt = Math.round(ang); r.what = what; this.note(this.steps[this.cur].id, 'info', `${kind === 'post' ? 'Posterior' : 'Anterior'} test by hand: ${what === 'bone' ? 'bone' : 'neck-on-rim'} impingement at ${r.impAt}° ${kind === 'post' ? 'internal' : 'external'} rotation.`); this.pulseAll(0.6, 60); }
      const reserve = 8 + clamp(S.tension || 0, 0, 8) * 0.8 + (S.repaired ? 6 : 0);
      if (r.impAt && ang > r.impAt + reserve && !r.disAt) {
        r.disAt = Math.round(ang); S.stab = S.stab || {}; S.stab[kind] = { impAt: r.impAt, disAt: r.disAt, imp: r.what };
        const lvl = r.disAt >= (kind === 'post' ? 40 : 35) ? 'good' : r.disAt >= (kind === 'post' ? 25 : 20) ? 'warn' : 'bad';
        this.note(this.steps[this.cur].id, lvl, `${kind === 'post' ? 'Posterior' : 'Anterior'} test by hand: the hip dislocates at ${r.disAt}°.`);
        this.app.ui.toast('The hip dislocated. Bring the leg back to neutral; it reduces.'); this.pulseAll(1, 200);
      }
    }
  },
};

// the instrument actions for each part of the operation, kept in other files
Object.assign(HAND, HAND_SOFT, HAND_NECK, HAND_CORK, HAND_ACET, HAND_FEMUR);
