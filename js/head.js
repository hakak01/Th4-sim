// The removed femoral head: an object you can hold, put down, and measure with the head gauge.
// Once it is out it sits on the instrument tray (VR). The head gauge is a plate with holes from 40 to 58 mm:
// pass the head through the holes; the smallest hole it passes through gives its size (the next smaller one stops it).
// Practice: the head can be given another size (set or random) to practise sizing; the pelvis does not change.
// Methods of Procedure (proc.js), plus the gauge mesh used by instruments.js.
import * as THREE from 'three';
import { tissueMaterial, boneFaceMaterial, bindFace } from './mats.js';

const mm = (m) => (m * 1000).toFixed(0);

// ---------- the head gauge: a long steel plate with two columns of holes, the size engraved under each hole ----------
// local frame: the plate's far end is at y = 0, the handle at the top (+Y); holes 40–48 mm on the left, 50–58 on the right
const COLS = [[40, 42, 44, 46, 48], [50, 52, 54, 56, 58]], COL_X = [-0.031, 0.032];
const PW = 0.135, LAB = 0.015, MARG = 0.006;
export const GAUGE_HOLES = (() => {
  const out = []; COLS.forEach((col, c) => { let y = MARG; for (const d of col) { y += LAB + d / 2000; out.push({ d, x: COL_X[c], y }); y += d / 2000; } });
  return out;
})();
const PH = Math.max(...GAUGE_HOLES.map(h => h.y + h.d / 2000)) + MARG;
export const GAUGE_GRIP = PH + 0.05;
export function headGaugeMesh() {
  const g = new THREE.Group(); const px = 560, py = Math.round(px * PH / PW), k = px / PW;
  const c = document.createElement('canvas'); c.width = px; c.height = py; const x = c.getContext('2d');
  x.fillStyle = '#c3c9ce'; x.fillRect(0, 0, px, py);
  const gr = x.createLinearGradient(0, 0, px, py); gr.addColorStop(0, 'rgba(255,255,255,0.18)'); gr.addColorStop(1, 'rgba(0,0,0,0.12)'); x.fillStyle = gr; x.fillRect(0, 0, px, py);
  x.font = '700 46px "JetBrains Mono", monospace'; x.textBaseline = 'middle';
  for (const h of GAUGE_HOLES) {
    const cx = (h.x + PW / 2) * k, cy = (PH - h.y) * k, r = h.d / 2000 * k;
    x.strokeStyle = '#4c555b'; x.lineWidth = 6; x.beginPath(); x.arc(cx, cy, r + 3, 0, Math.PI * 2); x.stroke();
    x.save(); x.globalCompositeOperation = 'destination-out'; x.beginPath(); x.arc(cx, cy, r, 0, Math.PI * 2); x.fill(); x.restore();
    x.fillStyle = '#1d2327'; const t = String(h.d); x.fillText(t, cx - x.measureText(t).width / 2, cy + r + LAB * k / 2); // the size, just below its hole
  }
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  const plate = new THREE.Mesh(new THREE.PlaneGeometry(PW, PH), new THREE.MeshStandardMaterial({ map: tex, alphaTest: 0.5, side: THREE.DoubleSide, metalness: 0.55, roughness: 0.35 }));
  plate.position.y = PH / 2; g.add(plate);
  const h = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.1, 0.01), new THREE.MeshStandardMaterial({ color: 0x2a2f33, roughness: 0.6 })); h.position.y = PH + 0.05; g.add(h);
  return g;
}
// the removed head as an instrument: empty until the head comes out (meshes are added by fillSpecimen)
export function specimenGroup() { const g = new THREE.Group(); const p = new THREE.Mesh(new THREE.SphereGeometry(0.02, 8, 6), new THREE.MeshBasicMaterial({ visible: false })); p.userData.proxy = true; g.add(p); return g; }

export const HEAD = {
  headTrueD() { return this.S.head.practiceD || Math.round(this.headR * 2000 * 10) / 10; }, // mm
  headScale() { return this.S.head.practiceD ? this.S.head.practiceD / (this.headR * 2000) : 1; },
  // build the head object from the cut femur: the bone above the cut, and its cut faces (femur rest frame, centred on the head)
  fillSpecimen() {
    const I = this.app.instruments; const it = I && I.byId.femhead; if (!it) return null;
    const o = it.obj; for (const c of [...o.children]) if (!c.userData.proxy) o.remove(c);
    const rest = new THREE.Group(); rest.name = 'rest'; o.add(rest); it.rest = rest;
    const mat = tissueMaterial('bone', { roughness: 0.6 }); const U = mat.userData.U, FU = this.mat('femur');
    U.uFem = { value: new THREE.Matrix4() }; U.uNeckOn.value = 1; U.uNeckKeep.value = 1;
    for (const k of ['uNeckP', 'uNeckN', 'uNeck2P', 'uNeck2N']) U[k].value.copy(FU[k].value);
    mat.customProgramCacheKey = () => 'headspecimen';
    const m = new THREE.Mesh(this.specimenGeometry(), mat); m.frustumCulled = false; m.userData.inst = 'femhead'; rest.add(m);
    for (const f of [this.face, this.face2]) {
      // the cut face only where it belongs to the head piece (inside the spheres around it)
      const f5 = (x) => x.toFixed(5), lim = `{ bool inS=false; ${this._specS.map(([c, r]) => `inS=inS||distance(vRest,vec3(${f5(c.x)},${f5(c.y)},${f5(c.z)}))<${f5(r)};`).join(' ')} if(!inS) discard; }`;
      const m2 = boneFaceMaterial(this.texF, this.vol.femur, lim); m2.customProgramCacheKey = () => 'specface' + lim; const src = f.material.userData.U, dst = m2.userData.U;
      dst.uLTz.value = src.uLTz.value; dst.uClipOn.value = src.uClipOn.value; dst.uClipP.value.copy(src.uClipP.value); dst.uClipN.value.copy(src.uClipN.value);
      dst.uNkN.value = src.uNkN.value; dst.uNkMode.value = src.uNkMode.value; for (let i = 0; i < 4; i++) { dst.uNkP.value[i].copy(src.uNkP.value[i]); dst.uNkNr.value[i].copy(src.uNkNr.value[i]); }
      const c = new THREE.Mesh(f.geometry, m2); c.matrixAutoUpdate = false; c.matrix.copy(f.matrix); c.frustumCulled = false; c.userData.inst = 'femhead'; rest.add(c); bindFace(c, rest);
    }
    this.scaleSpecimen();
    // lying on the tray with its cut face down
    const n = this.neckPlane().n.clone(); const q = new THREE.Quaternion().setFromUnitVectors(n.clone().negate(), new THREE.Vector3(0, -1, 0));
    const h = this.H.clone().sub(this.neckPlane().p).dot(n);
    it.home = { pos: new THREE.Vector3(it.spot.pos[0], 0.014 + Math.max(0.006, h) * this.headScale(), it.spot.pos[2]), quat: q };
    it.filled = true; return it;
  },
  // the part of the femur mesh that came off: triangles above the cut, only the piece joined to the head
  // (the cut can also leave small islands of bone above its planes elsewhere; they are not part of the head)
  specimenGeometry() {
    const src = this.app.anat.items.femur.geometry, pos = src.attributes.position, idx = src.index; const nT = (idx ? idx.count : pos.count) / 3;
    const vi = (t, k) => idx ? idx.getX(t * 3 + k) : t * 3 + k;
    // vertices joined by position (a mesh can repeat a vertex for its normals or UVs)
    const key = new Int32Array(pos.count), map = new Map(), v = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) { const h = `${Math.round(pos.getX(i) * 1e5)},${Math.round(pos.getY(i) * 1e5)},${Math.round(pos.getZ(i) * 1e5)}`; let k = map.get(h); if (k === undefined) { k = map.size; map.set(h, k); } key[i] = k; }
    const out = new Uint8Array(map.size); for (let i = 0; i < pos.count; i++) if (this.removedFem(v.fromBufferAttribute(pos, i))) out[key[i]] = 1;
    const cand = []; const byV = new Map();
    for (let t = 0; t < nT; t++) { let any = 0; for (let k = 0; k < 3; k++) any |= out[key[vi(t, k)]]; if (!any) continue; cand.push(t); for (let k = 0; k < 3; k++) { const kk = key[vi(t, k)]; let l = byV.get(kk); if (!l) byV.set(kk, l = []); l.push(t); } }
    // start from the vertex nearest the top of the head and flood across shared vertices
    const top = this.H.clone().addScaledVector(this.neckAx, this.headR); let seed = -1, bd = 1e9;
    for (const t of cand) { const d = v.fromBufferAttribute(pos, vi(t, 0)).distanceToSquared(top); if (d < bd) { bd = d; seed = t; } }
    const keep = new Set(seed >= 0 ? [seed] : []); const stack = seed >= 0 ? [seed] : [];
    while (stack.length) { const t = stack.pop(); for (let k = 0; k < 3; k++) for (const u of byV.get(key[vi(t, k)]) || []) if (!keep.has(u)) { keep.add(u); stack.push(u); } }
    const ii = [], pts = []; for (const t of keep) for (let k = 0; k < 3; k++) { ii.push(vi(t, k)); if (k === 0) pts.push(new THREE.Vector3().fromBufferAttribute(pos, vi(t, k))); }
    // the piece's room, as 32 spheres around its surface: its cut faces are drawn only inside them
    const C = [pts[0]]; const dmin = pts.map(q => q.distanceTo(pts[0]));
    while (C.length < 32 && pts.length) { let bi = 0; for (let i = 1; i < pts.length; i++) if (dmin[i] > dmin[bi]) bi = i; C.push(pts[bi]); for (let i = 0; i < pts.length; i++) dmin[i] = Math.min(dmin[i], pts[i].distanceTo(pts[bi])); }
    const R = C.map(() => 0); for (const q of pts) { let bk = 0, bd2 = 1e9; C.forEach((c, k) => { const d = q.distanceTo(c); if (d < bd2) { bd2 = d; bk = k; } }); R[bk] = Math.max(R[bk], bd2); }
    this._specS = C.map((c, k) => [c, R[k] + 0.0015]);
    const g = new THREE.BufferGeometry(); for (const n in src.attributes) g.setAttribute(n, src.attributes[n]); g.setIndex(ii); return g;
  },
  scaleSpecimen() { const it = this.app.instruments && this.app.instruments.byId.femhead; if (!it || !it.rest) return; const k = this.headScale(); it.rest.scale.setScalar(k); it.rest.position.copy(this.H).multiplyScalar(-k); },
  // the head comes off the femur: on the corkscrew (it stays on it until you take it off or the corkscrew goes back to the tray)
  // or straight onto the tray
  specimenOut(onTool) {
    const I = this.app.instruments, it = this.fillSpecimen(); if (!it) return;
    if (onTool && this.frag) {
      const o = it.obj; this.app.patient.updateMatrixWorld(true);
      const W = this.app.patient.matrixWorld.clone().multiply(this.frag.pose).multiply(new THREE.Matrix4().makeTranslation(this.H.x, this.H.y, this.H.z));
      onTool.obj.updateMatrixWorld(true); onTool.obj.add(o); o.matrixAutoUpdate = true; o.userData.keep = true;
      o.matrix.copy(onTool.obj.matrixWorld.clone().invert().multiply(W)); o.matrix.decompose(o.position, o.quaternion, o.scale);
      it.state = 'placed'; it.parentKind = 'tool'; it.onTool = onTool;
    } else I.home(it, false);
    if (this.frag) { this.frag.held = null; this.frag.mesh.visible = false; this.frag.faces.visible = false; }
  },
  // every frame: shown once the head is out; a corkscrew put back on the tray leaves the head beside it
  specimenTick() {
    const I = this.app.instruments; const it = I && I.byId.femhead; if (!it) return;
    const S = this.S, out = S.head.removed && it.filled; const hidden = this.app.structs && this.app.structs.get('inst_femhead').hidden;
    it.obj.visible = !!out && !hidden;
    if (out && it.onTool && it.obj.parent === it.onTool.obj && it.onTool.state === 'tray') { it.onTool = null; it.obj.userData.keep = false; I.home(it); }
    if (out && it.held && it.onTool) { it.onTool = null; it.obj.userData.keep = false; }
  },
  specimenReset() {
    const I = this.app.instruments; const it = I && I.byId.femhead; if (!it) return;
    if (it.held && this.app.vr) this.app.vr.releaseAll();
    it.onTool = null; it.filled = false; it.obj.userData.keep = false; for (const c of [...it.obj.children]) if (!c.userData.proxy) it.obj.remove(c); it.rest = null; I.home(it, false); it.obj.visible = false;
  },
  // ---------- measuring ----------
  // a try of one hole: does the head pass? Records it and says what it shows
  tryHole(d, how = 'hand') {
    const S = this.S, D = this.headTrueD(); const pass = D <= d + 0.15; S.head.tries = S.head.tries || {};
    const was = S.head.tries[d]; S.head.tries[d] = pass ? 'pass' : 'no';
    if (was !== S.head.tries[d] || how === 'panel') this.note('head', 'info', pass ? `The head passes the ${d} mm hole${d - D > 2.2 ? ' easily: try a smaller hole' : ''}.` : `The head does not pass the ${d} mm hole.`);
    // the size: the smallest hole it passes, when the next smaller hole stops it (or there is none)
    const sizes = Object.keys(S.head.tries).map(Number).sort((a, b) => a - b);
    const p = sizes.find(s => S.head.tries[s] === 'pass');
    if (p && (S.head.tries[p - 2] === 'no' || p === 40) && S.head.measured !== p) {
      S.head.measured = p; const prac = !!S.head.practiceD && this.app.session && this.app.session.mode === 'practice';
      this.note('head', 'good', `Head size: passes ${p} mm${p > 40 ? `, not ${p - 2} mm` : ''} – about ${p - 1}–${p} mm.${prac ? ` (Practice head: true size ${D.toFixed(1)} mm.)` : ''} Start reaming about ${p - 4} mm and expect a cup near ${prac ? p + 6 : this.plan.cup} mm.`);
      this.app.sound && this.app.sound.play && this.app.sound.play('good');
    }
    return pass;
  },
  // the gauge in your hand and the head in the other hand (or on the tray, or on the corkscrew)
  gauge(it, d) {
    const S = this.S, I = this.app.instruments; const sp = I.byId.femhead; if (!S.head.removed || !sp || !sp.obj.visible) return;
    const hc = new THREE.Vector3().setFromMatrixPosition(sp.obj.matrixWorld); it.obj.updateMatrixWorld(true);
    const l = it.obj.worldToLocal(hc.clone()); const R = this.headTrueD() / 2000;
    let best = null, bd = 1e9; for (const h of GAUGE_HOLES) { const r = Math.hypot(l.x - h.x, l.y - h.y); if (r < h.d / 2000 + 0.004 && r < bd) { bd = r; best = h; } }
    this._gaugeAt = null; if (!best || Math.abs(l.z) > R + 0.004) return;
    const pass = this.headTrueD() <= best.d + 0.15; this._gaugeAt = { d: best.d, pass };
    if (!pass && Math.abs(l.z) < R * 0.85) { // pushing a head into a hole that is too small: it stops at the rim
      if (!this._gaugeHit || performance.now() - this._gaugeHit > 350) { this._gaugeHit = performance.now(); this.pulseHeld(it, 0.7, 60); this.pulseHeld(sp, 0.7, 60); }
      this.tryHole(best.d);
    } else if (pass && Math.abs(l.z) < 0.004) { this.pulseHeld(it, 0.25, 25); this.tryHole(best.d); } // through the hole
  },
  gaugeLines() {
    const S = this.S, g = this._gaugeAt; const out = [];
    out.push(g ? (g.pass ? `${g.d} mm hole: the head passes` : `${g.d} mm hole: too small, the head stops`) : 'Pass the head through the holes');
    if (S.head.measured) out.push(`Measured: ${S.head.measured} mm`);
    return out;
  },
  // practice: give the removed head another size (mm), or null for its real size
  setPracticeHead(D, quiet) {
    const S = this.S; S.head.practiceD = D ? Math.round(D * 10) / 10 : 0; S.head.measured = 0; S.head.tries = {};
    this.scaleSpecimen(); const it = this.app.instruments && this.app.instruments.byId.femhead;
    if (it && it.state === 'tray' && it.filled) { const n = this.neckPlane().n; const h = this.H.clone().sub(this.neckPlane().p).dot(n); it.home.pos.y = 0.014 + Math.max(0.006, h) * this.headScale(); this.app.instruments.home(it, false); }
    if (!quiet) this.note('head', 'info', D ? 'Practice head size set (its size is hidden): measure it with the gauge.' : 'The head is back to its real size.');
  },
};
