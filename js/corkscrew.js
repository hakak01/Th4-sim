// Head removal with the corkscrew (B9), by hand. Part of HAND (hand.js); methods of Procedure.
// The corkscrew is a screw. Once its tip meets the cut head it holds its line (the bone holds it), and it goes in
// only as far as you turn it: twist your wrist about the shaft, or hold the trigger (hand tracking: push, with a
// twist). Pushing harder does not drive it in: the bone stops it and you feel a buzz. When it is in 12 mm or more,
// pull it back and the head comes out on it.
import * as THREE from 'three';
import { sampleVol } from './assets.js';

const R2D = 180 / Math.PI;
const mm = (m) => (m * 1000).toFixed(0);
const PITCH = 0.004; // the thread goes in 4 mm for each turn
const TRIGGER_TURNS = 2; // turns a second while the trigger is held (controllers)
const HAND_PUSH = 0.008; // hand tracking: a push alone screws it in this fast (m/s), as twisting is hard to see
const MAX_DEPTH = 0.035; // the length of the helix
const PULL = 0.004; // drawn back this far from its depth, it pulls on the head
const OFF_LINE = 0.03; // the hand this far off the line pulls it out sideways

export const HAND_CORK = {
  // is femur-rest point q in the cut-off head and neck (still in place, before it is removed)?
  inFragment(q) { return this.S.neck.done && this.removedFem(q) && sampleVol(this.vol.femur, q.x, q.y, q.z) < 0; },
  corkscrew(it, d) {
    const S = this.S; if (!this.frag || S.head.removed) return;
    const now = performance.now() / 1000;
    const F = this.instFrameFemur(it); // where your hand holds it (femur rest frame)
    const tip = new THREE.Vector3().setFromMatrixPosition(F), up = new THREE.Vector3(0, 1, 0).transformDirection(F).normalize(), x = new THREE.Vector3(1, 0, 0).transformDirection(F).normalize();
    const q = it.obj.getWorldQuaternion(new THREE.Quaternion());
    let ck = this.cork;
    // picked up again (ck.dropped, set by the step's onPick) away from its line, e.g. from the tray: it starts afresh
    if (ck && ck.dropped) { ck.dropped = false; if (ck.entry && this.distToTrack(tip, ck.entry, ck.ax.clone().negate(), MAX_DEPTH) > 0.03) ck = null; }
    if (!ck) ck = this.cork = { entry: null, ax: null, depth: 0, turns: 0, lastQ: null, t: now };
    const dt = Math.min(0.1, Math.max(0, now - ck.t)); ck.t = now;
    // turning: the twist of your hand about the shaft (either way), or the trigger
    let turn = 0;
    if (ck.lastQ) {
      const dq = ck.lastQ.clone().invert().multiply(q); const ang = 2 * Math.acos(Math.min(1, Math.abs(dq.w)));
      const a = new THREE.Vector3(dq.x, dq.y, dq.z); if (a.lengthSq() > 1e-10) turn += ang * Math.abs(a.normalize().y) / (Math.PI * 2);
    }
    ck.lastQ = q.clone();
    if (d.trigger) turn += dt * TRIGGER_TURNS;
    if (!ck.entry) {
      if (!this.inFragment(tip)) return;
      // the tip has met the head: the screw starts where its line meets the bone, and keeps that line
      const e = this.surfaceAlong(tip, up, (p) => this.inFragment(p), 0.03, 0.003) || tip.clone();
      ck.entry = e; ck.ax = up.clone(); ck.depth = 0.001; ck.turns = 0; ck.q4 = 0;
      const toC = this.H.clone().sub(e); ck.offC = toC.sub(up.clone().multiplyScalar(toC.dot(up))).length();
      ck.offAx = Math.acos(Math.min(1, Math.abs(up.dot(this.neckAx)))) * R2D;
      this.pulseHeld(it, 0.4, 30);
      if (ck.offC > 0.008) this.warnOnce('corkoff', `The corkscrew is ${mm(ck.offC)} mm off the centre of the head: it will spin. Start again in the centre of the cut surface.`);
    }
    const inward = ck.ax.clone().negate();
    const want = tip.clone().sub(ck.entry).dot(inward); // how deep your hand would put the tip
    const offLine = tip.clone().sub(ck.entry).addScaledVector(inward, -want).length();
    // drawn back, or pulled off its line: the screw pulls on the head
    if (want < ck.depth - PULL || offLine > OFF_LINE) { this.tryExtract(it, d); return; }
    // the thread goes in as far as it has been turned, and no further than your hand pushes it
    const adv = turn * PITCH + (d.isHand && want > ck.depth ? HAND_PUSH * dt : 0);
    ck.depth = Math.min(MAX_DEPTH, ck.depth + adv, Math.max(ck.depth, want + 0.002));
    ck.turns += turn;
    if (Math.floor(ck.turns * 4) > ck.q4) { ck.q4 = Math.floor(ck.turns * 4); this.pulseHeld(it, 0.3, 20); } // a click each quarter turn
    // pushing harder than it has been turned: the bone stops it
    if (want > ck.depth + 0.003 && ck.depth < MAX_DEPTH - 0.001) {
      ck.push = (ck.push || 0) + dt;
      if (!ck.buzzT || now - ck.buzzT > 0.12) { ck.buzzT = now; this.pulseHeld(it, 0.25, 30); }
      if (ck.push > 0.8 && turn === 0 && !d.isHand) this.warnOnce('corkturn', 'Turn the corkscrew to screw it in: twist your wrist about the shaft, or hold the trigger. Pushing alone does not drive it in.', 'info');
    } else ck.push = 0;
    if (ck.depth > 0.008) ck.engaged = true;
    // the corkscrew sits in its track at its depth; it turns with your hand
    const y = ck.ax; const xx = x.clone().sub(y.clone().multiplyScalar(x.dot(y)));
    if (xx.lengthSq() < 1e-8) xx.set(y.y, -y.x, 0); xx.normalize();
    this.poseInFemur(it, new THREE.Matrix4().makeBasis(xx, y, new THREE.Vector3().crossVectors(xx, y)).setPosition(ck.entry.clone().addScaledVector(inward, ck.depth)));
  },
  // pulled back: the head comes out on the corkscrew, or the corkscrew comes out of the head, or nothing moves
  tryExtract(it, d) {
    const S = this.S, ck = this.cork; const why = []; let comesOut = false;
    if (ck.depth < 0.012) { why.push(['warn', `The corkscrew pulled out of the head: it was only ${mm(ck.depth)} mm in. Screw it in at least 12 mm (20-30 mm holds best), along the neck axis.`]); comesOut = true; }
    else if (ck.offC > 0.008) { why.push(['warn', `The corkscrew spun in the head: it was ${mm(ck.offC)} mm off centre. Re-insert it centrally.`]); comesOut = true; }
    else {
      if ((S.neck.complete || 0) < 0.9) why.push(['bad', 'The head does not move: the neck cut is incomplete. Complete the cut with the saw.']);
      if (S.head.teresIntact && !S.head.teresCut) why.push(['warn', 'The head does not come: the ligamentum teres still tethers it. Divide it with the scalpel or diathermy, then pull again.']);
    }
    if (why.length) {
      for (const [l, t] of why) this.warnOnce('ex' + t.slice(0, 16), t, l);
      if (comesOut) this.cork = null; // it follows your hand again
      else { // the head holds it: it stays in, at its depth
        const inward = ck.ax.clone().negate(); const x = new THREE.Vector3(1, 0, 0).transformDirection(this.instFrameFemur(it)).normalize();
        const xx = x.sub(ck.ax.clone().multiplyScalar(x.dot(ck.ax))); if (xx.lengthSq() < 1e-8) xx.set(ck.ax.y, -ck.ax.x, 0); xx.normalize();
        this.poseInFemur(it, new THREE.Matrix4().makeBasis(xx, ck.ax, new THREE.Vector3().crossVectors(xx, ck.ax)).setPosition(ck.entry.clone().addScaledVector(inward, ck.depth)));
      }
      return;
    }
    // out it comes, on the corkscrew (head.js: an object on the corkscrew until you take it off or put it on the tray)
    S.head.removed = true; this.specimenOut(it); this.cork = null;
    const skid = this.app.instruments.items.find(x => x.kind === 'skid' && x.state !== 'tray' && this.app.instruments.tipWorld(x).distanceTo(d.tip) < 0.07);
    this.note('head', 'good', `Head removed on the corkscrew (${mm(ck.depth)} mm deep, ${mm(ck.offC)} mm off centre, ${ck.offAx.toFixed(0)}° off the neck axis).`);
    this.note('head', skid ? 'good' : 'info', skid ? 'Bone skid used to lever the head out.' : 'A bone skid under the head helps lever it out without straining the soft tissues.');
    if (this.app.sound) this.app.sound.play('snap'); this.pulseHeld(it, 0.8, 120);
  },
};
