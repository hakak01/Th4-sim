// "Take out the pelvis": a copy of the pelvis, with the reamed acetabulum, the cup, the liner and the screws,
// lifted out of the patient so you can turn it all the way round and see where every screw goes.
// VR: it floats in front of you; grab it with either hand to move and turn it (let go and grab again to keep
// turning). Computer: drag to orbit all the way round it. The safe and unsafe screw zones (Wasielewski quadrants)
// and, if you like, the nearby vessels and nerves come with it.
import * as THREE from 'three';

const NEARBY = ['fa', 'fv', 'oba', 'obn', 'femn', 'sciatic', 'sga', 'sgv', 'sgn', 'iga'];

export class Inspector {
  constructor(app) { this.app = app; this.open = false; this.vessels = true; this.g = null; }
  // the bone and implants, as copies that share the real ones' shapes and materials (so the reaming shows)
  build() {
    const app = this.app, P = app.proc;
    const g = new THREE.Group(); g.name = 'pelvisOut';
    const inner = new THREE.Group(); inner.position.copy(P.A).negate(); g.add(inner); // turns about the acetabulum
    const copy = (m) => { const c = new THREE.Mesh(m.geometry, m.material); c.frustumCulled = false; c.matrixAutoUpdate = false; c.matrix.copy(m.matrix); c.renderOrder = m.renderOrder; return c; };
    inner.add(copy(app.anat.items.hip));
    this.nearby = new THREE.Group(); inner.add(this.nearby);
    for (const k of NEARBY) { const m = app.anat.items[k]; if (m) this.nearby.add(copy(m)); }
    this.nearby.visible = this.vessels;
    if (P.cupObj) inner.add(P.cupObj.clone());
    if (P.screwObj) { const s = P.screwObj.clone(); s.traverse(o => { if (o.isMesh) { o.material = new THREE.MeshStandardMaterial({ color: 0xffc94a, metalness: 0.7, roughness: 0.3, emissive: 0x332200 }); } }); inner.add(s); }
    if (P.S.cup.done) { P.showQuadrants(true); const wasVis = P.quadObj.visible; inner.add(P.quadObj.clone()); P.quadObj.visible = wasVis; }
    this.g = g; this.inner = inner; app.scene.add(g);
  }
  show() {
    const app = this.app; if (this.open) return;
    if (app.body && app.body.open) app.body.hide();
    this.build(); this.open = true;
    const vr = app.vr && app.renderer.xr.isPresenting;
    // it starts the same way round as it lies in the patient
    this.g.quaternion.setFromRotationMatrix(new THREE.Matrix4().extractRotation(app.patient.matrixWorld));
    if (vr) { // 40 cm in front of you at eye level, in the air above the table
      const h = app.vr.head(); const f = new THREE.Vector3(0, 0, -1).applyQuaternion(h.quaternion); f.y = 0; f.normalize();
      this.g.position.copy(h.position).addScaledVector(f, 0.4); this.g.position.y -= 0.04;
    } else { // on the computer the patient is hidden while you look, and the camera turns about the pelvis
      const cam = app.camera; const t = app.controls.target.clone(); const off = cam.position.clone().sub(t).setLength(0.5);
      this.saveCam = { pos: cam.position.clone(), target: t.clone() };
      this.g.position.copy(t); cam.position.copy(t).add(off); app.controls.target.copy(t); app.controls.update();
      this.hidden = [app.patient, ...app.scene.children.filter(o => o.userData.furniture)].filter(o => o.visible);
      for (const o of this.hidden) o.visible = false;
    }
    app.sound && app.sound.play('click');
    this.refresh();
  }
  hide() {
    const app = this.app; if (!this.open) return;
    app.scene.remove(this.g); this.g = null; this.open = false;
    for (const o of this.hidden || []) o.visible = true; this.hidden = null;
    if (this.saveCam && !app.renderer.xr.isPresenting) { app.camera.position.copy(this.saveCam.pos); app.controls.target.copy(this.saveCam.target); app.controls.update(); }
    this.saveCam = null; this.refresh();
  }
  toggle() { this.open ? this.hide() : this.show(); }
  // the cup or screws changed while it is out: make the copy again where it is
  rebuild() { if (!this.open || !this.g) return; const p = this.g.position.clone(), q = this.g.quaternion.clone(); this.app.scene.remove(this.g); this.build(); this.g.position.copy(p); this.g.quaternion.copy(q); this.refresh(); }
  turn(axis, deg) { if (!this.g) return; const a = axis === 'x' ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0); this.g.rotateOnWorldAxis(a, deg * Math.PI / 180); }
  setVessels(on) { this.vessels = on; if (this.nearby) this.nearby.visible = on; this.refresh(); }
  refresh() { this.app.ui && this.app.ui.render(); this.app.vr && this.app.vr.refresh(); this.app.ui && this.app.ui.syncInspect && this.app.ui.syncInspect(); this.app.vr && this.app.vr.drawWrist && this.app.vr.drawWrist(); }
  // VR: is the hand on the pelvis copy?
  near(p) { return this.open && this.g && p.distanceTo(this.g.position) < 0.16; }
  // what the step card shows while it is out
  control() {
    const P = this.app.proc, S = P.S;
    const scr = (S.cup.screws || []).map(s => `${s.q} (${s.q.startsWith('posterior') ? 'safe' : 'unsafe'})`);
    const lines = [this.app.renderer.xr.isPresenting ? 'Grab it with either hand to turn it; let go and grab again to keep turning.' : 'Drag to turn all the way round it; scroll to zoom.',
      S.cup.done ? `Screws: ${scr.length ? scr.join(', ') : 'none'}. Green rim = posterior (safe) quadrants, red = anterior (unsafe).` : S.reams.length ? 'The reamed acetabulum, before the cup goes in.' : 'The pelvis as it is now.'];
    return { type: 'fix', level: 'info', title: 'Pelvis out for inspection', lines, buttons: [
      { label: 'Turn 45°', onClick: () => this.turn('y', 45) }, { label: 'Tilt 45°', onClick: () => this.turn('x', 45) },
      { label: this.vessels ? 'Hide vessels and nerves' : 'Show vessels and nerves', onClick: () => this.setVessels(!this.vessels) },
      { label: 'Put the pelvis back', primary: true, onClick: () => this.hide() }] };
  }
}

// "Body out of the bed": the whole anatomical model – skin, muscles, bones, vessels, nerves, implants and the
// instruments in the wound – lifted off the table so you can see it from every side, including from below.
// The table and drapes are hidden while it is out. VR: it comes up in front of you; grab it near the hip to turn
// it (let go and grab again to keep turning). Computer: drag to orbit all the way round it.
// Nothing is copied: the real model moves, so every cut, retraction and implant is exactly as it is in the case.
export class BodyView {
  constructor(app) { this.app = app; this.open = false; this.pivot = new THREE.Object3D(); this.anim = null; }
  centre() { return this.app.proc.A.clone(); } // the hip joint, body frame: the point it turns about
  apply() {
    const app = this.app; const c = this.centre(); this.pivot.updateMatrix();
    app.patient.matrix.copy(this.pivot.matrix).multiply(new THREE.Matrix4().makeTranslation(-c.x, -c.y, -c.z)); app.patient.matrixWorldNeedsUpdate = true;
  }
  show() {
    const app = this.app; if (this.open) return;
    if (app.inspect && app.inspect.open) app.inspect.hide();
    this.saved = app.patient.matrix.clone(); this.open = true;
    // start exactly where it lies, then lift it
    const c = this.centre(); const w = c.clone().applyMatrix4(app.patient.matrixWorld);
    this.pivot.position.copy(w); this.pivot.quaternion.setFromRotationMatrix(new THREE.Matrix4().extractRotation(app.patient.matrixWorld));
    this.hidden = app.scene.children.filter(o => o.userData.furniture && o.visible); for (const o of this.hidden) o.visible = false;
    // the theatre lights shine from above: an even fill light so the underside is not in the dark
    if (!this.fill) this.fill = new THREE.HemisphereLight(0xffffff, 0xd8dde0, 1.1); app.scene.add(this.fill);
    const vr = app.renderer.xr.isPresenting; let to = w.clone();
    if (vr) { const h = app.vr.head(); const f = new THREE.Vector3(0, 0, -1).applyQuaternion(h.quaternion); f.y = 0; f.normalize(); to = h.position.clone().addScaledVector(f, 0.7); to.y = h.position.y - 0.3; }
    else { const cam = app.camera; this.saveCam = { pos: cam.position.clone(), target: app.controls.target.clone() }; const off = cam.position.clone().sub(app.controls.target).setLength(1.1); app.controls.target.copy(w); cam.position.copy(w).add(off); app.controls.update(); }
    this.moveTo(to, null, 0.6);
    app.sound && app.sound.play('click'); this.refresh();
  }
  hide() {
    const app = this.app; if (!this.open) return;
    this.open = false; this.anim = null; app.proc.anims.delete(this._fn);
    app.patient.matrix.copy(this.saved); app.patient.matrixWorldNeedsUpdate = true;
    for (const o of this.hidden || []) o.visible = true; this.hidden = null; if (this.fill) app.scene.remove(this.fill);
    if (this.saveCam && !app.renderer.xr.isPresenting) { app.camera.position.copy(this.saveCam.pos); app.controls.target.copy(this.saveCam.target); app.controls.update(); }
    this.saveCam = null; this.refresh();
  }
  toggle() { this.open ? this.hide() : this.show(); }
  // a smooth move of the pivot (position and/or turn)
  moveTo(pos, quat, secs) {
    const p0 = this.pivot.position.clone(), q0 = this.pivot.quaternion.clone(), p1 = pos || p0, q1 = quat || q0; let t = 0;
    if (this._fn) this.app.proc.anims.delete(this._fn);
    this._fn = (dt) => { t = Math.min(1, t + dt / secs); const e = t * t * (3 - 2 * t); this.pivot.position.lerpVectors(p0, p1, e); this.pivot.quaternion.slerpQuaternions(q0, q1, e); this.apply(); if (this.app.vr && this.app.vr.hold.some(h => h && h.type === 'body')) t = 1; if (t >= 1) this.app.proc.anims.delete(this._fn); };
    this.app.proc.anims.add(this._fn);
  }
  turn(axis, deg) {
    if (!this.open) return; const a = axis === 'x' ? new THREE.Vector3(1, 0, 0) : axis === 'z' ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(0, 1, 0);
    const q = new THREE.Quaternion().setFromAxisAngle(a, deg * Math.PI / 180).multiply(this.pivot.quaternion); this.moveTo(null, q, 0.5);
  }
  refresh() { const app = this.app; app.ui && app.ui.render(); app.vr && app.vr.refresh(); app.ui && app.ui.syncInspect && app.ui.syncInspect(); app.vr && app.vr.drawWrist && app.vr.drawWrist(); }
  near(p) { return this.open && p.distanceTo(this.pivot.position) < 0.35; }
  control() {
    const vr = this.app.renderer.xr.isPresenting;
    return { type: 'fix', level: 'info', title: 'Whole body out of the bed', lines: [vr ? 'Grab it near the hip with either hand to turn it; let go and grab again to keep turning. Crouch to look from below.' : 'Drag to go all the way round it, including from below; scroll to zoom. "See inside" and "Bones" work as usual.'], buttons: [
      { label: 'Turn 45°', onClick: () => this.turn('y', 45) }, { label: 'Tilt 45°', onClick: () => this.turn('x', 45) }, { label: 'Turn over', onClick: () => this.turn('z', 180) },
      { label: 'Put back in the bed', primary: true, onClick: () => this.hide() }] };
  }
}
