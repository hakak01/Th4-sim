// Acetabular reamer and cup introducer in the hand (VR):
// - bone stops them: the dome does not go into bone that has not been reamed; the hand feels it (vibration);
// - the running reamer cuts its way in slowly (about 2 mm a second, half that in the hard subchondral bone);
// - a second hand on the shaft steers it: the hand on the handle (and trigger) and the hand on the shaft set its line;
// - two angles float over the instrument (they can be hidden): to the bed (seen from the foot of the table, the
//   coronal plane) and in the patient's sagittal plane (seen from above, as the patient lies on the side),
//   with the cup inclination and anteversion they give, in large type; ghost lines show the same angles on the
//   instrument (aimghost.js).
// Methods of Procedure (proc.js), plus two helpers for VRControls (vr.js).
import * as THREE from 'three';
import { sampleVol } from './assets.js';
import { Tag, F } from './panels.js';
import { GHOST_COL } from './aimghost.js';

const R2D = 180 / Math.PI;
const REAM_RATE = 0.002, REAM_RATE_HARD = 0.001; // m/s the running reamer advances into bone
const RINGS = [[0, 1], [25, 8], [50, 10], [72, 12], [86, 14]]; // polar angle on the dome (°), points on that ring
// the cup: more points, out to its rim, so no edge of bone slips in between them
const CUP_RINGS = [[0, 1], [10, 6], [20, 10], [30, 12], [40, 14], [50, 16], [60, 20], [68, 22], [76, 24], [83, 28], [90, 32]];
export const TWO_HAND = ['reamer', 'introducer'];

export const ACETAIM = {
  // ---------- bone stop ----------
  // Is any point of a dome of radius R (apex at tipB, axis axB from apex to handle) in solid, unreamed pelvis?
  domeHits(tipB, axB, R, s, rings = RINGS) {
    const a = new THREE.Vector3().crossVectors(axB, Math.abs(axB.x) < 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0)).normalize(), b = new THREE.Vector3().crossVectors(axB, a);
    const c = tipB.clone().addScaledVector(axB, R + s); const p = new THREE.Vector3(); const V = this.vol.hip;
    for (const [th, n] of rings) {
      const ct = Math.cos(th / R2D), st = Math.sin(th / R2D);
      for (let k = 0; k < n; k++) {
        const f = k / n * Math.PI * 2; p.copy(c).addScaledVector(axB, -R * ct).addScaledVector(a, R * st * Math.cos(f)).addScaledVector(b, R * st * Math.sin(f));
        if (sampleVol(V, p.x, p.y, p.z) < 0 && !(this.S.reams.length && this.reamedAt(p))) return true;
      }
    }
    return false;
  },
  // How far back along its axis the dome must go to clear the bone (0 when it is clear).
  // `from`: how far back it was a moment ago, clear of bone. Then the dome is moved in from there and stops at the
  // first bone it meets, so a quick push cannot carry it through a thin wall or floor to free space beyond.
  domeClear(tipB, axB, R, rings, from = 0) {
    if (from > 0 && !this.domeHits(tipB, axB, R, from, rings)) {
      let hi = from;
      for (let s = from - 0.001; ; s -= 0.001) {
        const m = Math.max(0, s);
        if (this.domeHits(tipB, axB, R, m, rings)) { let lo = m; for (let i = 0; i < 6; i++) { const x = (lo + hi) / 2; if (this.domeHits(tipB, axB, R, x, rings)) lo = x; else hi = x; } return hi; }
        if (m === 0) return 0; hi = m;
      }
    }
    if (!this.domeHits(tipB, axB, R, 0, rings)) return 0;
    let lo = 0, hi = 0.002; while (this.domeHits(tipB, axB, R, hi, rings) && hi < 0.05) { lo = hi; hi += 0.003; }
    for (let i = 0; i < 7; i++) { const m = (lo + hi) / 2; if (this.domeHits(tipB, axB, R, m, rings)) lo = m; else hi = m; }
    return hi;
  },
  // Hold the instrument back on the bone: it may go `allow` metres past the surface (cutting), no more.
  // Moves the instrument and d.tip; returns how far the hand pushed past the surface.
  // `inset`: the dome checked is that far in from the tip (a cup checked smaller than it is stays concentric).
  boneStop(it, d, R, allow = 0, rings, from = 0, inset = 0) {
    const axB = this.dirToBody(d.ax), tipB = this.toBody(d.tip).addScaledVector(axB, inset);
    const need = this.domeClear(tipB, axB, R - 0.0002, rings, from); // a hair smaller, so it does not stick on the bed it has just cut
    const back = Math.max(0, need - allow);
    if (back > 0) { // move it back in world space (it may hang on the patient when put down in the wound)
      const o = it.obj; o.updateMatrixWorld(true); const w = new THREE.Vector3().setFromMatrixPosition(o.matrixWorld).addScaledVector(d.ax, back);
      if (o.parent) o.parent.worldToLocal(w); o.position.copy(w); o.updateMatrixWorld(true); d.tip.addScaledVector(d.ax, back);
    }
    // feel it: a knock on first contact, then a buzz that grows the harder you push
    const now = performance.now();
    if (need > 0 && !this._stopOn) { this._stopOn = true; this.pulseHeld(it, 0.6, 35); }
    else if (need === 0) this._stopOn = false;
    if (back > 0.002 && (!this._stopT || now - this._stopT > 140)) { this._stopT = now; this.pulseHeld(it, Math.min(1, 0.3 + back * 60), 40); }
    return { need, back };
  },
  // the reamer: how far the running reamer may cut past the bone it has already reamed (grows while it runs)
  reamAllow(d, powered, hard, need) {
    if (!powered || need <= 0) { this._reamAdv = 0; return 0; }
    this._reamAdv = Math.min(need, (this._reamAdv || 0) + (hard ? REAM_RATE_HARD : REAM_RATE) * (d.dt || 0.016));
    return this._reamAdv;
  },
  // the cup: it stops where its full size touches bone. A cup larger than the last reamer (press-fit) goes into
  // the reamed bed only as the mallet drives it in: each blow lets it go deeper, until it is seated.
  cupStopRadius() {
    const last = this.S.reams[this.S.reams.length - 1]; const R = this.S.cup.size / 2000; if (!last) return R;
    const press = Math.max(0, R - last.size / 2000); return R - press * Math.min(1, this.S.cup.seat || 0);
  },
  // stop the cup on bone, coming in from where it was the frame before (if that was a moment ago)
  cupStop(it, d) {
    const now = performance.now(), prev = this._cupPrev && now - this._cupPrev.t < 400 ? this._cupPrev.tip : null;
    const tipB = this.toBody(d.tip), axB = this.dirToBody(d.ax);
    const from = prev ? Math.min(0.06, Math.max(0, prev.clone().sub(tipB).dot(axB)) + 0.0003) : 0;
    const Rs = this.cupStopRadius(); const r = this.boneStop(it, d, Rs, 0, CUP_RINGS, from, this.S.cup.size / 2000 - Rs);
    this._cupPrev = { tip: this.toBody(d.tip), t: now }; return r;
  },
  // the cup set with the panel (computer), before it is impacted: how far out along its axis from centre c it rests,
  // brought in from outside until it first touches bone
  cupRest(c, ax) {
    const Rs = this.cupStopRadius(); const tip = c.clone().addScaledVector(ax, -Rs);
    return this.domeClear(tip, ax, Rs - 0.0002, CUP_RINGS, 0.06);
  },
  // an introducer put down in the wound and moved with the fine-adjust buttons stops on bone too
  afterNudge(it, tipBefore) {
    if (it.id !== 'introducer' || this.steps[this.cur].id !== 'cup' || this.S.cup.done) return;
    const I = this.app.instruments; this._cupPrev = { tip: this.toBody(tipBefore), t: performance.now() };
    this.cupFrame(it, { tip: I.tipWorld(it), ax: I.axisWorld(it), isHand: false, trigger: 0, dt: 0 });
  },

  // ---------- angles over the instrument ----------
  aimAngles(axB) {
    const a = axB; // tip -> handle, body frame (+X left, +Y posterior, +Z superior)
    return {
      bed: Math.atan2(-a.x, -a.z) * R2D, // in the coronal plane, from the long axis of the bed (seen from the foot)
      sag: Math.atan2(-a.y, Math.hypot(a.x, a.z)) * R2D, // out of the coronal plane, in the sagittal direction (+ = handle tilted back)
      sagView: Math.atan2(-a.y, -a.z) * R2D, // the shaft seen from above (sagittal plane), from the long axis of the bed
      incl: Math.atan2(-a.x, -a.z) * R2D, antev: Math.asin(Math.max(-1, Math.min(1, -a.y))) * R2D,
    };
  },
  showAngles() { return this.S.showAngles !== false; },
  aimShow(it, d) {
    if (!this.showAngles() || !this.app.renderer.xr.isPresenting) return;
    if (!this.aimTag) { this.aimTag = new Tag(0.22, 720, 330); this.aimTag.set = (g, T, ok) => drawAimTag(this.aimTag, g, T, ok); this.app.scene.add(this.aimTag.mesh); }
    const axB = this.dirToBody(d.ax), g = this.aimAngles(axB), T = this.S.targets; const ok = Math.abs(g.incl - T.incl) <= T.tol && Math.abs(g.antev - T.antev) <= T.tol;
    this.aimTag.set(g, T, ok);
    // over the shaft, above it, facing you, the same size whatever the distance
    const head = this.app.vr && this.app.vr.head(); if (!head) return;
    const mid = d.tip.clone().addScaledVector(d.ax, 0.17).add(new THREE.Vector3(0, 0.1, 0)); const m = this.aimTag.mesh;
    m.position.copy(mid); m.lookAt(head.position); m.scale.setScalar(Math.max(0.8, mid.distanceTo(head.position) / 0.5)); m.visible = true; this._aimT = performance.now();
    // ghost lines from the centre of the dome / cup (aimghost.js)
    const R = (it.id === 'introducer' ? this.S.cup.size : this.S.ream.size) / 2000;
    this.ghostShow(this.toBody(d.tip).addScaledVector(axB, R), axB, head.position);
  },
  aimTick() { if (this.aimTag && this.aimTag.mesh.visible && performance.now() - (this._aimT || 0) > 120) this.aimTag.hide(); this.ghostTick(); },
  toggleAngles() { this.S.showAngles = !this.showAngles(); if (!this.S.showAngles) { if (this.aimTag) this.aimTag.hide(); this.ghostHide(); } this.app.ui.toast(this.S.showAngles ? 'Angles and angle lines shown on the reamer and cup introducer.' : 'Angles hidden.'); },
};

// The big angle panel: the two angles in large type, in the colours of their ghost lines, then the cup angles.
function drawAimTag(tag, g, T, ok) {
  const k = [g.bed, g.sagView, g.incl, g.antev].map(v => v.toFixed(0)).join() + T.incl + T.antev + ok; if (k === tag.key) return; tag.key = k;
  const P = tag.panel, c = P.g; c.clearRect(0, 0, P.W, P.H);
  c.fillStyle = 'rgba(10,18,22,0.9)'; P.round(0, 0, P.W, P.H, 24); c.fill();
  const st = ok ? '#3fe0c8' : '#f2b84b'; c.fillStyle = st; c.fillRect(0, 22, 12, P.H - 44);
  const big = (label, val, x, col) => {
    c.font = `600 34px ${F.body}`; c.fillStyle = col; c.fillText(label, x, 58);
    c.font = `700 118px ${F.display}`; c.fillText(val + '°', x, 170);
  };
  big('Bed', g.bed.toFixed(0), 36, GHOST_COL.bed); big('Sagittal', g.sagView.toFixed(0), 380, GHOST_COL.sag);
  c.font = `700 50px ${F.display}`; c.fillStyle = st; const cup = `Cup ${g.incl.toFixed(0)}° / ${g.antev.toFixed(0)}°`; c.fillText(cup, 36, 240);
  const w = c.measureText(cup).width; c.font = `500 40px ${F.display}`; c.fillStyle = GHOST_COL.target; c.fillText(`  target ${T.incl}° / ${T.antev}°`, 36 + w, 240);
  c.font = `500 27px ${F.body}`; c.fillStyle = '#c8d4d7'; c.fillText('Bed: seen from the foot · Sagittal: seen from above', 36, 300);
  P.tex.needsUpdate = true;
}

// ---------- VR: a second hand on the shaft ----------
// The other hand closes on the shaft of the reamer or introducer held in one hand: it steers the line.
export function shaftGrab(vr, s, p) {
  const I = vr.app.instruments;
  for (const o of vr.slots) {
    const h = vr.hold[o.i]; if (o === s || !h || h.type !== 'inst' || !TWO_HAND.includes(h.it.id)) continue;
    const it = h.it; it.obj.updateMatrixWorld(true); const tip = I.tipWorld(it), ax = I.axisWorld(it);
    const t = p.clone().sub(tip).dot(ax); if (t < 0.04 || t > it.grip - 0.05) continue;
    if (tip.clone().addScaledVector(ax, t).distanceTo(p) > (s.isHand ? 0.05 : 0.06)) continue;
    vr.hold[s.i] = { type: 'shaft', it, main: o.i }; s.pulse(0.5, 30); if (s.ctrlModel) s.ctrlModel.visible = false;
    vr.say(it.id === 'reamer' ? 'Two hands on the reamer: this hand on the shaft steers it, the other runs it with the trigger.' : 'Two hands on the introducer: this hand on the shaft steers it.');
    return true;
  }
  return false;
}
// After the main hand has placed the instrument: turn it about the grip so its shaft runs through the steering hand.
export function steerByShaft(vr, s, h) {
  const other = vr.slots.find(o => o !== s && vr.hold[o.i] && vr.hold[o.i].type === 'shaft' && vr.hold[o.i].it === h.it); if (!other) return;
  const it = h.it, o = it.obj, I = vr.app.instruments; o.updateMatrixWorld(true);
  const G = I.gripWorld(it), L = vr.handPoint(other); const want = G.clone().sub(L); if (want.lengthSq() < 1e-4) return; want.normalize();
  const q = new THREE.Quaternion().setFromUnitVectors(I.axisWorld(it), want); o.quaternion.premultiply(q); o.updateMatrixWorld(true);
  o.position.add(G.sub(I.gripWorld(it))); o.updateMatrixWorld(true);
}
