// Passthrough (mixed reality) on Quest 3.
// An 'immersive-ar' WebXR session shows your real room through the headset cameras. In that session the
// virtual theatre room (floor, theatre lights, dark background) is hidden, so the table, drapes and patient
// stand in your own room. The wrist menu can switch the theatre room back on without leaving the session.
// three.js clears to a see-through colour in this kind of session, so "room on" needs an opaque dome behind it.
import * as THREE from 'three';

export class Passthrough {
  constructor(app) {
    this.app = app; this.supported = false; this.on = false;
    this.room = app.scene.children.filter(o => o.userData.room);
    this.bg = app.scene.background;
    const bgCol = this.bg && this.bg.isColor ? this.bg : new THREE.Color(0x0d1518);
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(12, 32, 16),
      new THREE.MeshBasicMaterial({ color: bgCol, side: THREE.BackSide, depthWrite: false, toneMapped: false }));
    this.dome.renderOrder = -1; this.dome.visible = false; this.dome.name = 'roomDome';
    app.scene.add(this.dome);
    const xr = app.renderer.xr;
    xr.addEventListener('sessionstart', () => this.set(this.inAR));
    xr.addEventListener('sessionend', () => this.set(false));
  }
  // true while a passthrough session is running (the headset blends our picture over the camera view)
  get inAR() { const xr = this.app.renderer.xr; return xr.isPresenting && xr.getEnvironmentBlendMode() === 'alpha-blend'; }
  async check() {
    try { this.supported = !!(navigator.xr && navigator.xr.isSessionSupported && await navigator.xr.isSessionSupported('immersive-ar')); }
    catch (e) { this.supported = false; }
    return this.supported;
  }
  // on: show the real room (hide the theatre room). off: show the theatre room.
  set(on) {
    this.on = !!on;
    for (const o of this.room) o.visible = !this.on;
    this.app.scene.background = this.on ? null : this.bg;
    this.dome.visible = !this.on && this.inAR;
  }
  toggle() { if (this.inAR) this.set(!this.on); }
}
