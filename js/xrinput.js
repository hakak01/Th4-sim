// One "hand slot" per side, whether the surgeon is holding a Quest controller or using hand tracking.
// Each frame a slot reports: a hold frame (where a gripped object sits), grip and trigger state with
// press/release edges, a pointer ray, a fingertip for poking and touching, and haptics.
// Hand tracking: a fist or a pinch near something grips it; a pinch while pointing clicks.
import * as THREE from 'three';

const J = ['wrist', 'thumb-tip', 'index-finger-tip', 'middle-finger-tip', 'ring-finger-tip', 'pinky-finger-tip', 'index-finger-metacarpal', 'middle-finger-metacarpal', 'pinky-finger-metacarpal', 'index-finger-phalanx-proximal'];

// One Euro filter: smooths small slow shaking but follows quick deliberate moves.
class OneEuro {
  constructor() { this.x = null; this.dx = 0; }
  filter(v, dt, minCut, beta) {
    if (this.x === null || dt <= 0) { this.x = v; this.dx = 0; return v; }
    const a = (c) => { const tau = 1 / (2 * Math.PI * c); return 1 / (1 + tau / dt); };
    const dv = (v - this.x) / dt; this.dx += a(1.0) * (dv - this.dx);
    const cut = minCut + beta * Math.abs(this.dx); this.x += a(cut) * (v - this.x); return this.x;
  }
  reset() { this.x = null; }
}

export const STEADY = { off: null, low: { minCut: 2.2, beta: 0.9 }, high: { minCut: 0.9, beta: 0.5 } };

export class Slot {
  constructor(i, xr) {
    this.i = i; this.ray = xr.getController(i); this.gripSpace = xr.getControllerGrip(i); this.handSpace = xr.getHand(i);
    this.connected = false; this.isHand = false; this.side = null; this.gp = null; this.source = null;
    this.pos = new THREE.Vector3(); this.quat = new THREE.Quaternion(); // raw hold frame
    this.fpos = new THREE.Vector3(); this.fquat = new THREE.Quaternion(); // steadied hold frame
    this.pose = new THREE.Matrix4();
    this.rayO = new THREE.Vector3(); this.rayD = new THREE.Vector3(0, 0, -1);
    this.tip = new THREE.Vector3(); this.thumb = new THREE.Vector3(); this.palmN = new THREE.Vector3(0, 1, 0);
    this.grip = false; this.trigger = false; this.gripEdge = 0; this.trigEdge = 0; this.pinch = false; this.fist = false; this.pinchEdge = 0;
    this.btn = {}; this.btnEdge = {};
    this.f = [new OneEuro(), new OneEuro(), new OneEuro()]; this.fq = null; this._t = 0;
    this.sim = null; // test harness input
    this.ray.addEventListener('connected', (e) => this.onConnect(e.data));
    this.ray.addEventListener('disconnected', () => { this.connected = false; this.source = null; this.gp = null; });
  }
  onConnect(src) {
    this.connected = true; this.source = src; this.isHand = !!src.hand; this.side = src.handedness; this.gp = src.gamepad || null;
    this.grip = this.trigger = this.pinch = this.fist = false; this.reset();
  }
  reset() { for (const f of this.f) f.reset(); this.fq = null; }
  joint(name) { const j = this.handSpace.joints && this.handSpace.joints[name]; return j && j.visible !== false ? j : null; }
  update(dt, steady) {
    const prevGrip = this.grip, prevTrig = this.trigger, prevPinch = this.pinch;
    if (this.sim) this.fromSim();
    else if (this.connected && this.isHand) this.fromHand();
    else if (this.connected) this.fromController();
    this.gripEdge = this.grip === prevGrip ? 0 : this.grip ? 1 : -1;
    this.trigEdge = this.trigger === prevTrig ? 0 : this.trigger ? 1 : -1;
    this.pinchEdge = this.pinch === prevPinch ? 0 : this.pinch ? 1 : -1;
    // steady hand
    if (steady && this.connected) {
      this.fpos.set(this.f[0].filter(this.pos.x, dt, steady.minCut, steady.beta), this.f[1].filter(this.pos.y, dt, steady.minCut, steady.beta), this.f[2].filter(this.pos.z, dt, steady.minCut, steady.beta));
      if (!this.fq) this.fq = this.quat.clone();
      const ang = this.fq.angleTo(this.quat); const sp = ang / Math.max(dt, 1e-3);
      const cut = steady.minCut + steady.beta * sp * 0.15; const tau = 1 / (2 * Math.PI * cut); const a = 1 / (1 + tau / Math.max(dt, 1e-3));
      this.fq.slerp(this.quat, Math.min(1, a)); this.fquat.copy(this.fq);
    } else { this.fpos.copy(this.pos); this.fquat.copy(this.quat); this.reset(); }
    this.pose.compose(this.fpos, this.fquat, new THREE.Vector3(1, 1, 1));
  }
  fromController() {
    this.gripSpace.updateMatrixWorld(true); this.ray.updateMatrixWorld(true);
    this.gripSpace.matrixWorld.decompose(this.pos, this.quat, new THREE.Vector3());
    this.rayO.setFromMatrixPosition(this.ray.matrixWorld); this.rayD.set(0, 0, -1).transformDirection(this.ray.matrixWorld);
    this.tip.copy(this.rayO).addScaledVector(this.rayD, 0.03);
    const b = this.gp ? this.gp.buttons : [];
    this.trigger = !!(b[0] && b[0].pressed); this.grip = !!(b[1] && b[1].pressed);
    const names = ['a', 'b']; // buttons 4 and 5: A/B on the right, X/Y on the left
    for (let k = 0; k < 2; k++) { const nm = (this.side === 'left' ? ['x', 'y'] : names)[k]; const p = !!(b[4 + k] && b[4 + k].pressed); this.btnEdge[nm] = p && !this.btn[nm] ? 1 : 0; this.btn[nm] = p; }
    this.stick = this.gp && this.gp.axes && this.gp.axes.length >= 4 ? [this.gp.axes[2], this.gp.axes[3]] : [0, 0];
    this.pinch = this.trigger;
  }
  fromHand() {
    const P = {}; for (const n of J) { const j = this.joint(n); if (!j) { return; } j.updateMatrixWorld(true); P[n] = new THREE.Vector3().setFromMatrixPosition(j.matrixWorld); }
    const mc = this.joint('middle-finger-metacarpal'); mc.matrixWorld.decompose(this.pos, this.quat, new THREE.Vector3());
    this.tip.copy(P['index-finger-tip']); this.thumb.copy(P['thumb-tip']);
    const pd = P['thumb-tip'].distanceTo(P['index-finger-tip']);
    this.pinch = this.pinch ? pd < 0.03 : pd < 0.018;
    const palm = P['middle-finger-metacarpal'];
    let fd = 0; for (const n of ['index-finger-tip', 'middle-finger-tip', 'ring-finger-tip', 'pinky-finger-tip']) fd += P[n].distanceTo(palm); fd /= 4;
    this.fist = this.fist ? fd < 0.072 : fd < 0.055;
    const n = new THREE.Vector3().crossVectors(P['index-finger-metacarpal'].clone().sub(P.wrist), P['pinky-finger-metacarpal'].clone().sub(P.wrist)).normalize();
    this.palmN.copy(this.side === 'left' ? n : n.negate());
    this.ray.updateMatrixWorld(true); this.rayO.setFromMatrixPosition(this.ray.matrixWorld); this.rayD.set(0, 0, -1).transformDirection(this.ray.matrixWorld);
    this.grip = this.fist; this.trigger = false; this.stick = [0, 0];
  }
  fromSim() {
    const s = this.sim; this.connected = true; this.isHand = !!s.isHand; this.side = s.side || this.side;
    this.pos.fromArray(s.pos); this.quat.fromArray(s.quat || [0, 0, 0, 1]);
    this.rayO.copy(this.pos); this.rayD.set(0, 0, -1).applyQuaternion(this.quat);
    if (s.rayD) this.rayD.fromArray(s.rayD).normalize();
    this.tip.fromArray(s.tip || this.pos.toArray()); this.thumb.fromArray(s.thumb || s.tip || this.pos.toArray());
    this.grip = !!s.grip; this.trigger = !!s.trigger; this.pinch = !!(s.pinch ?? s.trigger); this.fist = !!s.grip; this.stick = s.stick || [0, 0];
    for (const nm of ['a', 'b', 'x', 'y']) { const p = !!(s.btn && s.btn[nm]); this.btnEdge[nm] = p && !this.btn[nm] ? 1 : 0; this.btn[nm] = p; }
    if (s.palmN) this.palmN.fromArray(s.palmN);
  }
  pulse(strength, ms) {
    const h = this.gp && this.gp.hapticActuators && this.gp.hapticActuators[0];
    if (h && h.pulse) { try { h.pulse(Math.min(1, strength), ms); } catch (e) { } }
    if (this.sim) (this.sim.pulses = this.sim.pulses || []).push([strength, ms]);
  }
}
