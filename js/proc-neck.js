// Neck osteotomy: the saddle, the cut plane, the saw and the cut faces. Methods of Procedure (proc.js).
import * as THREE from 'three';
import { sawMesh } from './implants.js';
import { boneFaceMaterial, bindFace, setKerfRow, KERF_W } from './mats.js';

const D2R = Math.PI / 180;
const mm = (m) => (m * 1000).toFixed(0);

export const NECK = {
  // lowest point of the superior neck between head and greater trochanter (where the neck cut meets the trochanter)
  findSaddle(neckC) {
    const pos = this.app.anat.items.femur.geometry.attributes.position; const bins = new Map();
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      if (Math.abs(y - neckC.y) > 0.01 || x > this.H.x - 0.012 || x < this.GT.x + 0.006) continue;
      const b = Math.round(x / 0.002); const cur = bins.get(b); if (!cur || z > cur.z) bins.set(b, new THREE.Vector3(x, y, z));
    }
    let best = null; for (const v of bins.values()) if (!best || v.z < best.z) best = v;
    return best || this.GT.clone().add(new THREE.Vector3(0.02, 0, -0.01));
  },

  // neck cut plane in femur rest frame
  neckPlane() {
    if (this.S.neck.useHand && this.S.neck.hand) return this.handNeckPlane();
    const S = this.S, up = this.shaftD;
    const e = this.neckAx.clone().sub(up.clone().multiplyScalar(this.neckAx.dot(up))).normalize();
    const a = S.neck.angle * D2R;
    const n = up.clone().multiplyScalar(Math.sin(a)).addScaledVector(e, Math.cos(a)).normalize();
    const p = this.LT.clone().addScaledVector(up, S.neck.level);
    // second (vertical) cut along the medial wall of the trochanter, through the saddle; normal points medially
    const sp = this.saddle.clone(); const sn = e.clone();
    return { p, n, e, sp, sn };
  },
  removedFem(q) { // is femur-rest point q in the resected head/neck? (the last cut, or an earlier, higher one)
    if (!this.S.neck.done) return false; const c = this.neckPlane();
    if (q.clone().sub(c.sp).dot(c.sn) <= 0) return false;
    return q.clone().sub(c.p).dot(c.n) > 0 || this.prevCuts().some(k => q.clone().sub(k.p).dot(k.n) > 0);
  },
  // earlier oblique cuts that a lower re-cut did not take away completely (normals point to the removed side)
  prevCuts() { return (this.S.neck.prev || []).map(k => ({ p: k.p.clone(), n: k.n.clone().multiplyScalar(k.n.dot(this.neckAx) < 0 ? -1 : 1) })); },
  // a re-cut: keep the cut it replaces unless the new one takes all of it away (a lower, parallel cut)
  keepPrevCut(newP, newN) {
    const S = this.S, old = this.neckPlane(); let n = newN.clone(); if (n.dot(this.neckAx) < 0) n.negate();
    const parallel = n.dot(old.n) > 0.9995 && old.p.clone().sub(newP).dot(n) >= 0;
    if (parallel) return; S.neck.prev = [...(S.neck.prev || []), { p: old.p.clone(), n: old.n.clone() }].slice(-3);
  },
  // saw kerfs on the femur (rest frame): each pass leaves its slot and a mark of bone dust and blood beside it
  setKerfs() {
    const U = this.mat('femur'); const K = (this.S.neck.kerfs || []).slice(-4); U.uKerfN.value = K.length;
    K.forEach((k, i) => { U.uKerfP.value[i].set(k.p.x, k.p.y, k.p.z, k.ext); U.uKerfNr.value[i].set(k.n.x, k.n.y, k.n.z, k.inCut ? 1 : 0); U.uKerfU.value[i].copy(k.u); });
    for (let i = 0; i < 4; i++) setKerfRow(i, K[i] ? K[i].prof || this.kerfProfFromExt(K[i]) : null);
    const c = this.S.neck.done ? this.neckPlane() : null; U.uNeckOnK.value = c ? 1 : 0; if (c) { U.uNeck2PK.value.copy(c.sp); U.uNeck2NK.value.copy(c.sn); }
  },
  // a kerf saved before kerfs kept their width: as wide as the blade (24 mm), from behind the start to how far it went
  kerfProfFromExt(k) { const p = []; for (let c = 0; c < KERF_W; c++) { const w = (c + 0.5 - KERF_W / 2) / 1000; p.push(Math.abs(w) < 0.012 ? k.ext : -1, Math.abs(w) < 0.012 ? -0.09 : 1); } return p; },
  // a kerf in the plane of a finished cut is now its cut face; only the part past the vertical cut (a notch in the
  // trochanter) still shows. A vertical kerf in the vertical cut goes.
  dropKerfsIn(planes) {
    const S = this.S; const on = (k, pl) => pl && Math.abs(k.n.dot(pl.n)) > 0.999 && Math.abs(k.p.clone().sub(pl.p).dot(pl.n)) < 0.0012;
    S.neck.kerfs = (S.neck.kerfs || []).filter(k => !on(k, planes[1])); for (const k of S.neck.kerfs) if (on(k, planes[0])) k.inCut = true;
    this.setKerfs();
  },
  // the cut faces of earlier cuts that still show (a re-cut at another angle can leave part of the first face)
  prevFace(i) {
    this.prevFaces = this.prevFaces || [];
    if (!this.prevFaces[i]) {
      const m = new THREE.Mesh(this.face.geometry, boneFaceMaterial(this.texF, this.vol.femur)); m.material.userData.U.uLTz.value = this.LT.z;
      m.visible = false; m.matrixAutoUpdate = false; this.app.femurGroup.add(m); bindFace(m, () => m.parent); this.prevFaces[i] = m;
    }
    return this.prevFaces[i];
  },
  setNk(U, planes, mode) { U.uNkN.value = Math.min(4, planes.length); U.uNkMode.value = planes.length || mode === 2 ? mode : 0; planes.slice(0, 4).forEach((k, i) => { U.uNkP.value[i].copy(k.p); U.uNkNr.value[i].copy(k.n); }); },
  placeSaw(markOnly) {
    this.clearTool();
    const { p, n } = this.neckPlane();
    this.sawMarkOnly = !!markOnly; // a line marked with the guide: no panel saw at all
    if (markOnly || this.sawInHand()) markOnly = true;
    const saw = sawMesh(); saw.matrixAutoUpdate = false; saw.children[2].visible = false; saw.visible = !markOnly;
    // blade plane = plane of the cut; edge pointing medially-anteriorly through the neck
    const ex = new THREE.Vector3(0, -1, 0).sub(n.clone().multiplyScalar(-n.y)).normalize(); // toward anterior within plane
    const ez = new THREE.Vector3().crossVectors(ex, n).normalize();
    const M = new THREE.Matrix4().makeBasis(ex, n, ez).setPosition(p.clone().addScaledVector(ex, -0.05));
    this.toolFem = M; saw.matrix.copy(M);
    this.app.femurGroup.add(saw); this.sawObj = saw;
    // preview plane
    const pl = new THREE.Mesh(new THREE.PlaneGeometry(0.07, 0.07), new THREE.MeshBasicMaterial({ color: 0x3fe0c8, transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false })); pl.visible = !markOnly;
    pl.matrixAutoUpdate = false; pl.matrix.copy(new THREE.Matrix4().makeBasis(ex, ez, n).setPosition(p));
    this.app.femurGroup.add(pl); this.sawPlane = pl;
    // diathermy mark on the bone where the saw will go (oblique cut medial to the saddle)
    const c = this.neckPlane(); const g = this.app.anat.items.femur.geometry; const P = g.attributes.position, I = g.index.array; const seg = [];
    const va = new THREE.Vector3(), vb = new THREE.Vector3(), vc = new THREE.Vector3();
    for (let t = 0; t < I.length; t += 3) {
      va.fromBufferAttribute(P, I[t]); vb.fromBufferAttribute(P, I[t + 1]); vc.fromBufferAttribute(P, I[t + 2]);
      const tri = [va, vb, vc]; const d = tri.map(v => v.clone().sub(c.p).dot(c.n)); const pts = [];
      for (let e = 0; e < 3; e++) { const a = tri[e], b = tri[(e + 1) % 3], da = d[e], db = d[(e + 1) % 3]; if ((da > 0) !== (db > 0)) pts.push(a.clone().lerp(b, da / (da - db))); }
      if (pts.length === 2 && pts.every(q => q.clone().sub(c.sp).dot(c.sn) > -0.001) && pts[0].distanceTo(this.H) < 0.07) seg.push(pts[0], pts[1]);
    }
    const lg = new THREE.BufferGeometry().setFromPoints(seg);
    const ln = new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color: 0x3fe0c8, depthTest: false, transparent: true, opacity: 0.95 }));
    ln.matrixAutoUpdate = false; ln.renderOrder = 12; this.app.femurGroup.add(ln); this.sawMark = ln;
  },
  // the panel saw and its plane (computer) are only a picture of the slider cut: hidden in VR and while the saw you
  // can hold is off the tray, so the only blade at the neck is the one in your hand
  sawInHand() {
    if (this.app.vr && this.app.vr.active) return true;
    const it = this.app.instruments && this.app.instruments.byId.saw; return !!(it && it.state !== 'tray');
  },
  clearTool() {
    while (this.tool.children.length) this.tool.remove(this.tool.children[0]);
    for (const k of ['sawObj', 'sawPlane', 'sawMark', 'reamerObj', 'introObj']) if (this[k]) { this[k].parent && this[k].parent.remove(this[k]); this[k] = null; }
    if (this.broachObj && !this.S.broach.done) { this.broachObj.parent && this.broachObj.parent.remove(this.broachObj); this.broachObj = null; }
  },
  applyNeckCut() {
    const c = this.neckPlane(); const { p, n } = c;
    const U = this.mat('femur'); U.uNeckOn.value = 1; U.uNeckP.value.copy(p); U.uNeckN.value.copy(n); U.uNeck2P.value.copy(c.sp); U.uNeck2N.value.copy(c.sn);
    const prev = this.prevCuts(); this.setNk(U, prev, 0);
    // cut faces: oblique neck cut (medial of the saddle) and vertical cut along the trochanter (above the neck cut)
    const ex = new THREE.Vector3(0, 1, 0).sub(n.clone().multiplyScalar(n.y)).normalize(); const ez = new THREE.Vector3().crossVectors(n, ex);
    this.face.matrix.copy(new THREE.Matrix4().makeBasis(ex, ez, n).setPosition(p)); this.face.visible = true;
    const FU = this.faceMat.userData.U; FU.uClipOn.value = 1; FU.uClipP.value.copy(c.sp); FU.uClipN.value.copy(c.sn);
    const sx = new THREE.Vector3(0, 1, 0).sub(c.sn.clone().multiplyScalar(c.sn.y)).normalize(); const sz2 = new THREE.Vector3().crossVectors(c.sn, sx);
    this.face2.matrix.copy(new THREE.Matrix4().makeBasis(sx, sz2, c.sn).setPosition(c.sp)); this.face2.visible = true;
    const FU2 = this.face2Mat.userData.U; FU2.uClipOn.value = 0; this.setNk(FU2, [{ p, n }, ...prev], 2); // the vertical face shows where any cut took bone away
    this.setNk(FU, prev, 1); // the last cut's face, except where an earlier, higher cut already took the bone
    const ex2 = new THREE.Vector3(0, 1, 0), all = [{ p, n }, ...prev];
    for (let i = 0; i < 3; i++) {
      const k = prev[i], m = k || this.prevFaces && this.prevFaces[i] ? this.prevFace(i) : null; if (!m) continue; m.visible = !!k; if (!k) continue;
      const x = ex2.clone().sub(k.n.clone().multiplyScalar(k.n.y)).normalize(), z = new THREE.Vector3().crossVectors(k.n, x);
      m.matrix.copy(new THREE.Matrix4().makeBasis(x, z, k.n).setPosition(k.p)); m.matrixWorldNeedsUpdate = true;
      const MU = m.material.userData.U; MU.uClipOn.value = 1; MU.uClipP.value.copy(c.sp); MU.uClipN.value.copy(c.sn); this.setNk(MU, all.filter(q => q !== k), 1);
    }
    this.dropKerfsIn([{ p, n }, { p: c.sp, n: c.sn }]);
    this.S.neck.done = true; this.show(['teres'], false);
    this.app.tissueChanged();
  },
  cutNeck() {
    const S = this.S; const c = this.neckPlane(); const { p, n } = c;
    this.applyNeckCut();
    this.clearTool();
    // evaluate
    const fb = []; const err = S.neck.level - this.plan.cutLevel;
    fb.push({ l: 'info', t: `Cut ${mm(S.neck.level)} mm above the lesser trochanter at ${S.neck.angle}° to the shaft (template ${mm(this.plan.cutLevel)} mm).` });
    if (Math.abs(err) <= 0.003) fb.push({ l: 'good', t: 'Level matches the template.' });
    else if (err > 0) fb.push({ l: err > 0.006 ? 'bad' : 'warn', t: `${mm(err)} mm higher than planned. A press-fit stem still seats where the canal grips it, so calcar is left above the stem shoulder and can impinge; a collared or cemented stem would sit high and lengthen the leg.` });
    else fb.push({ l: -err > 0.006 ? 'bad' : 'warn', t: `${mm(-err)} mm lower than planned. You lose calcar support; you may need to sink the stem or use a longer neck, and leg length and stability suffer.` });
    if (Math.abs(S.neck.angle - this.plan.cutAngle) > 8) fb.push({ l: 'warn', t: `Cut angle ${S.neck.angle}° differs from the planned ${this.plan.cutAngle}° (perpendicular to this patient's neck). The stem shoulder will not sit evenly on the calcar.` });
    if (S.neck.useHand && (S.neck.tilt || 0) > 10) fb.push({ l: 'warn', t: `The cut is tilted ${Math.round(S.neck.tilt)}° front to back. More calcar is left on one side: the stem shoulder meets the cut unevenly.` });
    const pr = this.cutPrediction(); if (pr) fb.push({ l: 'info', t: pr });
    // where the neck cut meets the trochanter, relative to the saddle
    const up = this.shaftD; const k = p.clone().sub(this.saddle).dot(n) / up.dot(n); // + = plane meets the saddle line above the saddle (as in vertOK)
    S.neck.saddleGap = k;
    if (k > 0.007) fb.push({ l: 'warn', t: `The cut meets the trochanter ${mm(k)} mm above the saddle, leaving a lateral wedge of neck. Remove it with the box chisel or the stem will be pushed into varus.` });
    else if (k < -0.012) fb.push({ l: 'bad', t: `The cut meets the trochanter ${mm(-k)} mm below the saddle, so the vertical cut runs deep along the trochanter. This weakens it and risks a trochanteric fracture.` });
    else fb.push({ l: 'good', t: 'The cut ends at the saddle and the greater trochanter is protected.' });
    this.setResult('neck', fb);
  },
};
