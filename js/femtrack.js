// Box chisel and canal finder held in their track (femur rest frame).
// Before the first mallet blow (chisel) or the first touch on bone (canal finder) the instrument follows your hand.
// Its aim is then the average of your hand over the last 0.25 s, so a shake or the jolt of the blow at that moment
// does not tilt it, and its entry is where that aim line meets the bone surface (a tip pushed into the bone or held
// a few mm above it still starts at the surface). From then on the bone holds it: it only goes in and out along its
// own axis, from wherever and in whatever direction you started it.
import * as THREE from 'three';
import { sampleVol } from './assets.js';

export const BOX_HX = 0.008, BOX_HZ = 0.005; // box chisel half-size: 16 mm medial-lateral, 10 mm front-back
const D2R = Math.PI / 180;
const mm = (m) => (m * 1000).toFixed(0);
const AVG_S = 0.25; // seconds of hand movement that are averaged for the aim
const AWL_FREE = 0.015; // draw the canal finder this far back out of its entry to free it

export const FEMTRACK = {
  // ---------- the hand, smoothed ----------
  // remember the instrument's femur-frame pose (tip, axis from tip to handle, side) for the last 0.3 s
  trackHand(key, it) {
    const M = this.instFrameFemur(it); const t = performance.now() / 1000;
    this._hist = this._hist || {}; const h = this._hist[key] || (this._hist[key] = []);
    h.push({ t, tip: new THREE.Vector3().setFromMatrixPosition(M), up: new THREE.Vector3(0, 1, 0).transformDirection(M).normalize(), x: new THREE.Vector3(1, 0, 0).transformDirection(M).normalize() });
    while (h.length && t - h[0].t > 0.3) h.shift();
  },
  // the average pose over the last 0.25 s, or null if the instrument has not been in the hand just now
  steadyHand(key) {
    const h = this._hist && this._hist[key]; const t = performance.now() / 1000;
    if (!h || !h.length || t - h[h.length - 1].t > 0.1) return null;
    const tip = new THREE.Vector3(), up = new THREE.Vector3(), x = new THREE.Vector3(); let n = 0;
    for (const s of h) if (t - s.t <= AVG_S) { tip.add(s.tip); up.add(s.up); x.add(s.x); n++; }
    if (!n || up.lengthSq() < 1e-8) return null;
    tip.multiplyScalar(1 / n); up.normalize(); x.addScaledVector(up, -x.dot(up)); if (x.lengthSq() < 1e-8) x.set(up.y, -up.x, 0); x.normalize();
    return { tip, up, x };
  },
  clearHand(key) { if (this._hist) this._hist[key] = []; },
  poseNow(it) {
    const M = this.instFrameFemur(it);
    return { tip: new THREE.Vector3().setFromMatrixPosition(M), up: new THREE.Vector3(0, 1, 0).transformDirection(M).normalize(), x: new THREE.Vector3(1, 0, 0).transformDirection(M).normalize() };
  },
  // where the line along `up` (tip -> handle) first meets bone, coming down from `back` behind the tip to `past` beyond it
  surfaceAlong(tip, up, solid, back = 0.03, past = 0.006) {
    for (let s = back; s >= -past; s -= 0.0005) { const q = tip.clone().addScaledVector(up, s); if (solid(q)) return q; }
    return null;
  },
  // distance from q to the segment a -> a + dir * len
  distToTrack(q, a, dir, len) { const t = Math.max(0, Math.min(len, q.clone().sub(a).dot(dir))); return q.distanceTo(a.clone().addScaledVector(dir, t)); },
  // put a held instrument in the femur frame Mf (instrument local -> femur rest), whatever the hand does
  poseInFemur(it, Mf) {
    const W = this.app.patient.matrixWorld.clone().multiply(this.app.rig.Mfem).multiply(Mf);
    const obj = it.obj; if (obj.parent) { obj.parent.updateMatrixWorld(); W.premultiply(obj.parent.matrixWorld.clone().invert()); }
    obj.matrix.copy(W); obj.matrix.decompose(obj.position, obj.quaternion, obj.scale); obj.updateMatrixWorld(true);
  },

  // ---------- box chisel ----------
  // the aim of the chisel: the steady hand (or where it lies, if it was let go), with its entry on the bone surface
  chiselAim(it) {
    const h = (it.held && this.steadyHand('box')) || this.poseNow(it);
    h.entry = this.surfaceAlong(h.tip, h.up, (q) => this.femurSD(q) < 0, 0.03, 0.01); // tip up to 10 mm short of the bone is fine
    return h;
  },
  inBoxHole(q) {
    const ch = this.S.box; if (!ch.entry || !ch.frame || !(ch.depth > 0.001)) return false; const F = ch.frame;
    const v = q.clone().sub(ch.entry); const y = v.dot(F.up);
    return y < 0.004 && y > -ch.depth && Math.abs(v.dot(F.x)) < BOX_HX && Math.abs(v.dot(F.z)) < BOX_HZ;
  },

  // ================= B16 canal finder =================
  // The tip makes its entry where it first meets bone that is still there (the floor of the box cut, or the cut neck),
  // aimed along your steady hand. From then on it stays in that track: it goes deeper or comes back along it, but a
  // shaking hand cannot bend the hole. Draw it 15 mm back out of the entry to free it; put it back in the same track to
  // go on, or in a new direction to redirect (the new track replaces the old one).
  awlSolid(q) { return this.femurSD(q) < 0 && !this.inBoxHole(q); },
  awlFrame(it, d) {
    const S = this.S, cn = S.canal; if (!S.neck.done) return;
    let L = this.awlLock;
    if (L && (L.it !== it || !cn.entry || L.entry.distanceTo(cn.entry) > 1e-6)) L = this.awlLock = null;
    if (!L) {
      this.trackHand('awl', it);
      const now = this.poseNow(it); const cut = this.neckPlane();
      if (now.tip.clone().sub(cut.p).dot(cut.n) > 0.004) return; // not down at the cut neck yet
      const oldTrack = cn.entry && cn.dir && this.distToTrack(now.tip, cn.entry, cn.dir, cn.depth || 0) < 0.006;
      if (!oldTrack && !this.awlSolid(now.tip)) return;
      const h = this.steadyHand('awl') || now;
      const entry = oldTrack ? cn.entry.clone() : (this.surfaceAlong(h.tip, h.up, (q) => this.awlSolid(q)) || now.tip.clone());
      const dir = h.up.clone().negate(); // into the bone
      if (oldTrack && dir.angleTo(cn.dir) < 6 * D2R) L = { it, entry: cn.entry.clone(), dir: cn.dir.clone() }; // back into its own track
      else {
        const redo = !!cn.entry;
        Object.assign(cn, { entry: entry.clone(), dir: dir.clone(), tip: entry.clone(), depth: 0, done: false });
        L = { it, entry: entry.clone(), dir: dir.clone() };
        this.evalAwlEntry(h.up);
        if (redo) this.note('canal', 'info', 'Canal finder redirected: a new track from this entry.');
      }
      this.awlLock = L; this.clearHand('awl'); this.pulseHeld(it, 0.5, 40);
    }
    // in the track: only how deep it is follows the hand
    const depth = Math.min(0.2, this.toFemur(d.tip).sub(L.entry).dot(L.dir));
    if (depth < -AWL_FREE) { this.awlLock = null; this.clearHand('awl'); return; } // drawn back out: it follows the hand again
    const y = L.dir.clone().negate(); const x = new THREE.Vector3(1, 0, 0).transformDirection(this.instFrameFemur(it));
    x.addScaledVector(y, -x.dot(y)); if (x.lengthSq() < 1e-8) x.set(y.y, -y.x, 0); x.normalize();
    const tipF = L.entry.clone().addScaledVector(L.dir, depth);
    this.poseInFemur(it, new THREE.Matrix4().makeBasis(x, y, new THREE.Vector3().crossVectors(x, y)).setPosition(tipF));
    if (depth > (cn.depth || 0)) { cn.depth = depth; cn.tip = tipF.clone(); this.applyCanalHole(); }
    const sd = sampleVol(this.vol.femur, tipF.x, tipF.y, tipF.z); const ct = this.cortexAt(tipF);
    if (depth > 0.02 && sd > -0.0005) { if (!cn.perf) { cn.perf = true; this.warnOnce('perf', 'The canal finder has gone through the cortex: cortical perforation. Withdraw and redirect along the canal.', 'bad'); } }
    else if (depth > 0.015 && sd > -ct - 0.0005) this.warnOnce('cortex', 'Tip against the inner cortex: redirect along the canal.');
    if (depth > 0.06 && !cn.done) { cn.done = true; this.note('canal', cn.perf ? 'bad' : 'good', cn.perf ? 'Canal opened, but with a perforation.' : `Canal opened ${mm(depth)} mm along the femoral canal.`); }
  },
  awlLines() {
    const cn = this.S.canal; if (!cn.entry) return ['Tip on the floor of the box cut, aimed at the knee'];
    return [`Depth ${mm(cn.depth || 0)} mm (aim 60+)`, this.awlLock ? 'Held in its track: draw back 15 mm to free it' : 'Free: put it back in the track, or redirect'];
  },
};
