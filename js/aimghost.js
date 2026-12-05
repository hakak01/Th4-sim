// Ghost lines that show the angles of the reamer and the cup introducer (methods of Procedure, see proc.js).
// From the centre of the dome (or cup) they draw:
// - the line of the instrument, run on past the handle (white);
// - the long axis of the bed, toward the foot (grey, dashed): the 0° line for both angles;
// - the instrument seen from the foot (coronal plane) with its arc to the bed axis: "Bed" angle (blue);
// - the instrument seen from above (sagittal plane, the patient lies on the side) with its arc: "Sagittal" angle (orange);
// - the target cup line from the plan (green, dashed).
// The lines are drawn over the tissue (no depth test). In VR they follow the instrument in the hand;
// on a computer they sit on the reamer or cup placed with the sliders. "Angles" (wrist menu, step card) hides them.
import * as THREE from 'three';
import { Panel, F } from './panels.js';

const R2D = 180 / Math.PI, Y = new THREE.Vector3(0, 1, 0), FOOT = new THREE.Vector3(0, 0, -1);
export const GHOST_COL = { shaft: '#ffffff', bed: '#5ab4ff', sag: '#ffa040', target: '#56e08b', ref: '#c8d4d7' };
const RAD = 0.0012; // tube radius (m)
const L_SHAFT = 0.38, L_PROJ = 0.2, L_REF = 0.22, L_TARGET = 0.3, ARC_BED = 0.075, ARC_SAG = 0.11;

const mat = (hex, op) => new THREE.MeshBasicMaterial({ color: new THREE.Color(hex), transparent: true, opacity: op, depthTest: false, depthWrite: false });
// a line from the origin along +Y, `len` long: solid, or dashed (dash, gap)
function lineMesh(hex, op, len, dash) {
  const g = new THREE.Group(); const m = mat(hex, op);
  if (!dash) { const geo = new THREE.CylinderGeometry(RAD, RAD, len, 8); geo.translate(0, len / 2, 0); g.add(new THREE.Mesh(geo, m)); }
  else {
    const geo = new THREE.CylinderGeometry(RAD, RAD, dash[0], 8);
    for (let y = 0; y < len; y += dash[0] + dash[1]) { const s = new THREE.Mesh(geo, m); s.position.y = y + dash[0] / 2; g.add(s); }
  }
  g.traverse(o => { o.renderOrder = 38; o.frustumCulled = false; });
  return g;
}
// small number label (canvas), faces the viewer
function numLabel() {
  const P = new Panel('anglenum', 0.07, 0.07 * 96 / 300, 300, 96); P.mesh.material.depthTest = false; P.mesh.renderOrder = 41; P.key = ''; return P;
}
function drawNum(P, text, hex) {
  if (P.key === text + hex) return; P.key = text + hex; const g = P.g; g.clearRect(0, 0, P.W, P.H);
  g.fillStyle = 'rgba(10,18,22,0.82)'; P.round(0, 0, P.W, P.H, 18); g.fill(); g.strokeStyle = hex; g.lineWidth = 5; P.round(3, 3, P.W - 6, P.H - 6, 16); g.stroke();
  g.font = `700 58px ${F.display}`; g.fillStyle = hex; const w = g.measureText(text).width; g.fillText(text, (P.W - w) / 2, 68);
  P.tex.needsUpdate = true;
}

export const AIMGHOST = {
  ghostBuild() {
    const root = new THREE.Group(); root.name = 'aimGhost'; root.visible = false; this.app.patient.add(root);
    const z = {
      root, shaft: lineMesh(GHOST_COL.shaft, 0.55, L_SHAFT), ref: lineMesh(GHOST_COL.ref, 0.6, L_REF, [0.008, 0.006]),
      bed: lineMesh(GHOST_COL.bed, 0.85, L_PROJ), sag: lineMesh(GHOST_COL.sag, 0.85, L_PROJ), target: lineMesh(GHOST_COL.target, 0.8, L_TARGET, [0.012, 0.007]),
      bedArc: new THREE.Mesh(new THREE.BufferGeometry(), mat(GHOST_COL.bed, 0.9)), sagArc: new THREE.Mesh(new THREE.BufferGeometry(), mat(GHOST_COL.sag, 0.9)),
      labels: { bed: numLabel(), sag: numLabel(), target: numLabel() }, keys: {},
    };
    for (const k of ['shaft', 'ref', 'bed', 'sag', 'target', 'bedArc', 'sagArc']) { z[k].renderOrder = 38; z[k].frustumCulled = false; root.add(z[k]); }
    for (const P of Object.values(z.labels)) this.app.scene.add(P.mesh);
    this._ghost = z; return z;
  },
  // arc of radius r from the bed axis toward v (unit, in the plane), as a thin tube; rebuilt only when it changes
  ghostArc(mesh, key, v, r) {
    const z = this._ghost; const ang = FOOT.angleTo(v); const k = Math.round(ang * R2D * 2) + ':' + Math.round(v.x * 50) + ':' + Math.round(v.y * 50);
    if (z.keys[key] === k) return; z.keys[key] = k;
    const n = new THREE.Vector3().crossVectors(FOOT, v); if (n.lengthSq() < 1e-8) n.set(0, 1, 0); n.normalize();
    const N = Math.max(4, Math.ceil(ang * R2D / 3)), pts = [];
    for (let i = 0; i <= N; i++) pts.push(FOOT.clone().applyAxisAngle(n, ang * i / N).multiplyScalar(r));
    mesh.geometry.dispose(); mesh.geometry = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), N * 2, RAD * 1.6, 6, false);
  },
  // c: centre of the dome or cup, a: instrument axis from the tip toward the handle (both in the body frame)
  ghostShow(c, a, viewer) {
    const z = this._ghost || this.ghostBuild(); z.root.visible = true; z.root.position.copy(c);
    const T = this.S.targets, aim = this.aimAngles(a);
    const bedV = new THREE.Vector3(a.x, 0, a.z), sagV = new THREE.Vector3(0, a.y, a.z);
    if (bedV.lengthSq() < 1e-6) bedV.copy(FOOT); if (sagV.lengthSq() < 1e-6) sagV.copy(FOOT); bedV.normalize(); sagV.normalize();
    const tgt = this.cupAxis(T.incl, T.antev);
    z.shaft.position.copy(a).multiplyScalar(-0.03); z.shaft.quaternion.setFromUnitVectors(Y, a);
    z.ref.quaternion.setFromUnitVectors(Y, FOOT); z.bed.quaternion.setFromUnitVectors(Y, bedV); z.sag.quaternion.setFromUnitVectors(Y, sagV);
    z.target.quaternion.setFromUnitVectors(Y, tgt);
    this.ghostArc(z.bedArc, 'bed', bedV, ARC_BED); this.ghostArc(z.sagArc, 'sag', sagV, ARC_SAG);
    // numbers at the middle of each arc (just outside it) and at the end of the target line
    const P = this.app.patient; P.updateMatrixWorld(true); const vr = this.app.renderer.xr.isPresenting;
    const mid = (v, r) => c.clone().add(FOOT.clone().add(v).normalize().multiplyScalar(r));
    const put = (lab, posB, text, hex) => {
      drawNum(lab, text, hex); const w = P.localToWorld(posB.clone()); const m = lab.mesh;
      // in VR the same size whatever the distance; on a computer smaller (the camera is close to the wound)
      const s = vr ? Math.max(0.7, w.distanceTo(viewer) / 0.5) : w.distanceTo(viewer) / 0.9;
      m.position.copy(w); m.lookAt(viewer); m.scale.setScalar(s); m.visible = true;
    };
    put(z.labels.bed, mid(bedV, ARC_BED + 0.03), `Bed ${aim.bed.toFixed(0)}°`, GHOST_COL.bed);
    put(z.labels.sag, mid(sagV, ARC_SAG + 0.03), `Sag ${aim.sagView.toFixed(0)}°`, GHOST_COL.sag);
    put(z.labels.target, c.clone().addScaledVector(tgt, L_TARGET + 0.02), `Target ${T.incl}/${T.antev}°`, GHOST_COL.target);
    this._ghostT = performance.now();
  },
  ghostHide() { const z = this._ghost; if (!z || !z.root.visible) return; z.root.visible = false; for (const P of Object.values(z.labels)) P.mesh.visible = false; },
  // every frame: on a computer, show the ghost on the reamer / cup placed with the sliders; in VR, hide it when the
  // instrument is no longer in the hand
  ghostTick() {
    const app = this.app, S = this.S, st = this.steps && this.steps[this.cur];
    if (app.renderer.xr.isPresenting) { if (performance.now() - (this._ghostT || 0) > 120) this.ghostHide(); return; }
    const insp = app.inspect && app.inspect.open;
    if (!this.showAngles() || insp || !st) { this.ghostHide(); return; }
    const eye = app.camera.getWorldPosition(new THREE.Vector3());
    if (st.id === 'ream' && this.reamerObj && this.reamerObj.parent) this.ghostShow(this.reamCentre(), this.cupAxis(S.ream.incl, S.ream.antev), eye);
    else if (st.id === 'cup' && !S.cup.done && this.cupObj && this.cupC) this.ghostShow(this.cupC, this.cupAxis(S.cup.incl, S.cup.antev), eye);
    else this.ghostHide();
  },
};
