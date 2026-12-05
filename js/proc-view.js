// Operative field: camera framing, the clear zone held back by retractors, the open wound and the
// assistant's retractors. Methods of Procedure (proc.js).
import * as THREE from 'three';
import { G } from './mats.js';
import { LAYER, FLAP } from './deform.js';

const V3 = (a) => new THREE.Vector3(a[0], a[1], a[2]);

export const VIEW = {
  // operative field: camera framing and the clear zone (tissue held back by retractors)
  zoneCentre(kind) {
    if (kind === 'femur') return V3(this.L.neck_center).applyMatrix4(this.app.rig.Mfem);
    if (kind === 'post') return this.H.clone().applyMatrix4(this.app.rig.Mfem).add(new THREE.Vector3(-0.012, 0.024, -0.004));
    if (kind === 'acet') return this.A.clone();
    return this.woundCentre();
  },
  applyView(st, moveCam) {
    const v = typeof st.view === 'function' ? st.view() : (st.view || {});
    G.uZoneOn.value = v.zone ? 1 : 0;
    this.setZoneMask(v.mask ?? 0xffffff);
    if (moveCam) this._postDir = null;
    G.uStretchAll.value = this.S.dislocated && !this.S.trial.reduced && !this.S.fin.reduced ? 1 : 0; G.uSharp.value = G.uStretchAll.value;
    this.zoneKind = v.zone || null; this.zoneV = v; this._zoneKey = null;
    // acetabulum: the retracted wound stays over the pelvis while the femur is held forward;
    // femur: the wound follows the delivered femur and the retractors part every layer down to the neck
    this.setAnchor(this.anchorWanted(st)); G.uZoneSup.value = this.zoneSupWanted(v); G.uZoneSkin.value = 1;
    if (v.zone) this.updateZone();
    if (this.walls) this.walls.visible = !!this.S.incision && !this.S.closed.skin && this.app.ui?.view === 'patient' && !this.deepField() && !(this.app.structs && this.app.structs.get('fat').hidden); // when every layer is held apart the fat walls are not drawn; fat hidden in Structures stays hidden
    if (moveCam && v.cam && this.app.focus) {
      const c = this.zoneCentre(v.cam);
      const dir = this.viewDir(v);
      this.app.focus(c, v.dist || 0.5, dir);
    }
    this.ensureExposure(st);
    this.app.tissueChanged && this.app.tissueChanged();
  },
  deepField() { return this.zoneKind === 'femur' || this.zoneKind === 'post' || this.app.retract.charnley.placed; }, // the Charnley blades show the wound edges; the fat walls are not drawn
  // which layers the deep retraction moves (the posterior view keeps the rotators and capsule in place)
  setZoneMask(mask) {
    G.uZoneMask.value = mask;
    for (const m of Object.values(this.app.anat.items)) { const U = m.material.userData.U; if (U && U.uZoneMaskOk) U.uZoneMaskOk.value = (U.uLayerBit.value & mask) ? 1 : 0; }
  },
  // Around a retracted wound the superficial layers stay with the pelvis while the femur moves beneath them.
  setAnchor(to) {
    const S = this.S; if (S.incision) G.uAnchorC.value.copy(S.incision.reduce((a, q) => a.add(q), new THREE.Vector3()).multiplyScalar(1 / S.incision.length));
    if (this.restoring) { G.uAnchor.value = to; return; }
    if (Math.abs(G.uAnchor.value - to) > 0.01) this.animUniform(G.uAnchor, to, 0.6);
  },
  // The assistant opens the wound the first time a step needs it; after that it stays as the surgeon leaves it.
  ensureExposure(st) {
    const R = this.app.retract, S = this.S; if (!R || this.restoring) return;
    const a = R.auto || (R.auto = {});
    const idx = this.steps ? this.steps.indexOf(st) : 0;
    if ((st.id === 'fat' || st.id === 'fascia') && S.incision && !S.fascia && !a.skin && !R.charnley.placed && R.pulls.skin.length === 0) {
      a.skin = true;
      for (const side of [1, -1]) { const h = R.pull('skin', 0.5, side, 0.04); h.amount = 0.024; h.auto = true; }
      R.apply(); this.app.ui && this.app.ui.toast('The assistant is holding the skin edges apart. Grab an edge to pull it further.');
    }
    if (false && S.fascia && !S.final && !a.charnley && idx >= 3 && !R.charnley.placed) { // Part 2: the Charnley is placed by hand
      a.charnley = true; R.pulls.skin = R.pulls.skin.filter(h => !h.auto); // the assistant lets go once the Charnley is in
      R.setCharnley(true); this.app.instruments && this.app.instruments.seatCharnley();
      this.app.ui && this.app.ui.toast('A Charnley retractor now holds the wound open. Grab it to move or remove it.');
    }
  },
  viewDir(v) {
    if (v.zone === 'post' && this.S.incision) { // straight in through the wound; fixed when the step opens so the retracted tissue holds still
      if (!this._postDir) { this.app.picker.ensure(['skin'], this.app.rig.Mfem, this.app.rig.Mtib); const d = this.woundGap().sub(this.zoneCentre('post')).normalize(); d.x = Math.min(d.x, -0.45); this._postDir = d.normalize(); }
      return this._postDir.clone();
    }
    const d = new THREE.Vector3(...(v.dir || [-0.94, 0.33, -0.05])).normalize();
    if (v.zone !== 'femur') return d;

    const n = this.neckAx.clone().transformDirection(this.app.rig.Mfem); // neck axis now
    const s = d.sub(n.clone().multiplyScalar(d.dot(n) * 0.85)).normalize();
    if (s.x > -0.3) { s.x = -0.3; s.normalize(); }
    return s;
  },
  // wound held open by a self-retaining retractor: an elliptical keyhole from the surface down to the target
  updateZone() {
    const v = this.zoneV || {}; const c = this.zoneCentre(this.zoneKind);
    const D = this.viewDir(v);
    let U = this.S.incision ? this.S.incision[this.S.incision.length - 1].clone().sub(this.S.incision[0]) : this.shaftD.clone();
    U.sub(D.clone().multiplyScalar(U.dot(D))).normalize();
    G.uZoneC.value.copy(c); G.uZoneD.value.copy(D); G.uZoneU.value.copy(U); G.uZoneAB.value.set(...(v.ab || [0.045, 0.03, 0.012]));
    // the picker only needs to follow when the retracted field actually moved
    const key = [c.x, c.y, c.z, D.x, D.y, D.z].map(x => Math.round(x * 2000)).join(',');
    if (key !== this._zoneKey) { this._zoneKey = key; this.app.tissueChanged && this.app.tissueChanged(); }
  },
  woundCentre() { // current (deformed) position of the middle of the skin incision
    const rest = this.S.incision ? this.S.incision.reduce((a, p) => a.add(p), new THREE.Vector3()).multiplyScalar(1 / this.S.incision.length) : this.projectToSkin(this.GT.clone().addScaledVector(this.shaftD, -0.02));
    return this.deformedSkin(rest);
  },
  // a point on the skin incision (rest frame) nearest to a body point, judged on the skin surface (ignoring depth)
  incisionPointNear(b) {
    const P = this.resample(this.S.incision, 0.002); let best = null, bd = 1e9;
    for (const q of P) { const d = Math.hypot(q.y - b.y, q.z - b.z); if (d < bd) { bd = d; best = q; } }
    return best.clone();
  },
  // where the Charnley goes by default: the part of the incision over the posterior trochanter and the short rotators
  charnleyHome() { const T = this.H.clone().add(new THREE.Vector3(-0.012, 0.024, -0.008)); return this.incisionPointNear(T); },
  skinNormalAt(c) {
    const g = this.app.anat.items.skin.geometry; const pos = g.attributes.position, nrm = g.attributes.normal; const n = new THREE.Vector3();
    for (let i = 0; i < pos.count; i += 2) { const dx = pos.getX(i) - c.x, dy = pos.getY(i) - c.y, dz = pos.getZ(i) - c.z; if (dx * dx + dy * dy + dz * dz < 0.02 * 0.02) n.add(new THREE.Vector3().fromBufferAttribute(nrm, i)); }
    return n.lengthSq() > 1e-9 ? n.normalize() : new THREE.Vector3(-1, 0, 0);
  },
  // Gluteus medius and minimus held up (superiorly) by a blunt retractor, so piriformis and the capsule show below them.
  gmedHook() {
    if (this._hook) return this._hook;
    const it = this.app.anat.items; const pp = it.piri.geometry.attributes.position, pi = it.piri.geometry.attributes.ins;
    let top = null; for (let i = 0; i < pp.count; i++) if (pi.getX(i) > 0.5) { const v = new THREE.Vector3().fromBufferAttribute(pp, i); if (!top || v.z > top.z) top = v; }
    const g = it.gmed.geometry; const gp = g.attributes.position, gw = g.attributes.skw; const c = new THREE.Vector3(); let n = 0;
    for (let i = 0; i < gp.count; i++) { if (gw.getX(i) > 0.35) continue; const v = new THREE.Vector3().fromBufferAttribute(gp, i); if (v.distanceTo(top) < 0.035) { c.add(v); n++; } }
    if (n) c.multiplyScalar(1 / n); else c.copy(top).add(new THREE.Vector3(0, 0, 0.02));
    this._hook = { a: c, r: 0.04, d: new THREE.Vector3(-0.004, -0.002, 0.03), mask: LAYER.abductors, assist: true, prop: true };
    return this._hook;
  },
  // The posterior flap (skin, fat, fascia and gluteus maximus behind the wound) held back toward the surgeon,
  // so the sciatic nerve can be seen on the back of the short rotators and quadratus femoris.
  postFlapHook() {
    if (this._pHook) return this._pHook;
    const sc = this.app.anat.items.sciatic.geometry.attributes.position; const c = new THREE.Vector3(); let n = 0;
    for (let i = 0; i < sc.count; i++) { const v = new THREE.Vector3().fromBufferAttribute(sc, i); if (v.z > this.LT.z + 0.025 && v.z < this.H.z) { c.add(v); n++; } }
    if (n) c.multiplyScalar(1 / n); else c.copy(this.H).add(new THREE.Vector3(0.03, 0.06, -0.02));
    this.sciaticMid = c.clone();
    // anchored in the middle of the flap's thickness with a wide reach, so skin, fat, fascia and muscle move together as one flap
    this._pHook = { a: c.clone().add(new THREE.Vector3(-0.09, 0.02, 0)), r: 0.055, d: new THREE.Vector3(0, 0.028, 0), mask: LAYER.skin | LAYER.fat | LAYER.fascia | LAYER.gmax | FLAP, assist: true };
    return this._pHook;
  },
  assistHandles() { return [this.gmedHook(), this.postFlapHook()]; },
  showAssist(on) {
    if (!this.assistObj) {
      const m = new THREE.MeshStandardMaterial({ color: 0xc6cbd0, metalness: 0.9, roughness: 0.3 }); const root = new THREE.Group(); root.name = 'assistRetractors';
      for (const h of this.assistHandles().filter(x => x.prop)) {
        const g = new THREE.Group(); const blade = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.003, 0.03), m); blade.position.set(0, 0, 0.012); g.add(blade);
        const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.16, 10), m); shaft.position.set(0, 0.08, 0); g.add(shaft);
        const tip = h.a.clone().add(h.d);
        const out = new THREE.Vector3(-1, 0, 0).add(h.d.clone().normalize().multiplyScalar(0.9)).normalize(); // handle out of the wound, leaning the way it pulls
        g.position.copy(tip); g.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), out); root.add(g);
      }
      this.props.add(root); this.assistObj = root;
    }
    this.assistObj.visible = on;
  },
  // superficial layers stay with the pelvis around the wound when they are held by retractors
  refreshAnchor() {
    const st = this.steps && this.steps[this.cur]; if (!st) return; this.setAnchor(this.anchorWanted(st));
    const v = typeof st.view === 'function' ? st.view() : (st.view || {}); const zs = this.zoneSupWanted(v);
    if (G.uZoneSup.value !== zs) { G.uZoneSup.value = zs; this.app.tissueChanged && this.app.tissueChanged(); }
  },
  // the superficial layers (skin, fat, fascia, gluteus maximus) are held apart in the deep views only while the Charnley is in:
  // take it out and they fall back over the wound (the assistant's deep retractors still hold the deep layers)
  zoneSupWanted(v) { return (v.zone === 'femur' || v.zone === 'post') && this.app.retract.charnley.placed ? 1 : 0; },
  anchorWanted(st) { const v = typeof st.view === 'function' ? st.view() : (st.view || {}); return (v.zone === 'acet' || (this.app.retract.charnley.placed && !this.S.closed.fascia)) ? 1 : 0; },
  // middle of the open skin wound (average of both deformed edges around the middle of the incision)
  woundGap() {
    const S = this.S; if (!S.incision) return this.woundCentre();
    this.app.picker.ensure(['skin'], this.app.rig.Mfem, this.app.rig.Mtib);
    const m = S.incision.reduce((a, q) => a.add(q), new THREE.Vector3()).multiplyScalar(1 / S.incision.length);
    const pm = this.app.picker.byKey.skin; const rest = pm.userData.src.geometry.attributes.position, cur = pm.geometry.attributes.position;
    const out = new THREE.Vector3(); let n = 0;
    for (let i = 0; i < rest.count; i++) { const dx = rest.getX(i) - m.x, dy = rest.getY(i) - m.y, dz = rest.getZ(i) - m.z; if (dx * dx + dy * dy + dz * dz < 0.012 * 0.012) { out.x += cur.getX(i); out.y += cur.getY(i); out.z += cur.getZ(i); n++; } }
    return n ? out.multiplyScalar(1 / n) : this.woundCentre();
  },
  deformedSkin(rest) {
    const vi = this.skinNearest(rest); const pm = this.app.picker.list.find(x => x.userData.key === 'skin');
    return new THREE.Vector3().fromBufferAttribute(pm.geometry.attributes.position, vi);
  },
};
