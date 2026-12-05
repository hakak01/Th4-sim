// Soft tissue by hand: skin marker landmarks (B1), the fat layer (B3), stay sutures (B5/B6), repair and closure.
// Part of HAND (hand.js); methods of Procedure.
import * as THREE from 'three';
import { tissueMaterial } from './mats.js';
import { setCutPath } from './deform.js';

const R2D = 180 / Math.PI;
const mm = (m) => (m * 1000).toFixed(0);

export const HAND_SOFT = {
  // ================= B1 landmarks with the skin marker =================
  markStroke(hits) {
    const S = this.S; const path = hits.filter(h => h.key === 'skin').map(h => h.rest); if (path.length < 2) return;
    const c = path.reduce((a, q) => a.add(q.clone()), new THREE.Vector3()).multiplyScalar(1 / path.length);
    const extent = Math.max(...path.map(q => q.distanceTo(c)));
    if (extent < 0.022) S.marks.gt = c; // a dot or a small circle: the greater trochanter
    else S.marks.shaft = this.simplify(this.resample(path, 0.005), 12); // a line: the femoral shaft
    this.drawMarks(); this.evalMarks();
  },
  drawMarks() {
    const S = this.S, app = this.app;
    if (this.markObj) { app.anat.group.remove(this.markObj); this.markObj = null; }
    if (!S.marks.gt && !S.marks.shaft) return;
    const g = new THREE.Group(); const mat = new THREE.LineBasicMaterial({ color: 0x6a3fa0 });
    const lift = (r) => this.deformedSkin(r).addScaledVector(new THREE.Vector3(-1, 0, 0), 0.0008);
    if (S.marks.gt) { const c = S.marks.gt; const pts = []; for (let k = 0; k <= 24; k++) { const a = k / 24 * Math.PI * 2; pts.push(lift(c.clone().add(new THREE.Vector3(0, Math.cos(a) * 0.012, Math.sin(a) * 0.012)))); } g.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), mat)); }
    if (S.marks.shaft) g.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(S.marks.shaft.map(lift)), mat));
    g.renderOrder = 6; this.markObj = g; app.anat.group.add(g);
  },
  evalMarks() {
    const S = this.S, fb = [];
    const gtSkin = this.projectToSkin(this.GT.clone());
    if (S.marks.gt) { const d = S.marks.gt.distanceTo(gtSkin); fb.push({ l: d < 0.015 ? 'good' : d < 0.025 ? 'warn' : 'bad', t: `Greater trochanter mark ${mm(d)} mm from the tip of the trochanter${d < 0.015 ? '.' : '. Feel the trochanter again: its tip is the key landmark for the incision.'}` }); }
    else fb.push({ l: 'info', t: 'Mark the greater trochanter: a small circle over its tip.' });
    if (S.marks.shaft) {
      const p = S.marks.shaft; const d = p[p.length - 1].clone().sub(p[0]).normalize(); const ang = Math.acos(Math.abs(d.dot(this.shaftD))) * R2D;
      const mid = p[Math.floor(p.length / 2)]; const axisSkin = this.projectToSkin(this.shaftP.clone().addScaledVector(this.shaftD, mid.clone().sub(this.shaftP).dot(this.shaftD)));
      const off = Math.abs(mid.y - axisSkin.y); // front-to-back distance from the true shaft line
      fb.push({ l: ang < 10 && off < 0.015 ? 'good' : 'warn', t: `Femoral shaft line ${ang.toFixed(0)}° from the true shaft axis${off ? `, ${mm(off)} mm off it` : ''}.` });
    } else fb.push({ l: 'info', t: 'Draw the line of the femoral shaft distal to the trochanter.' });
    this.setResult('plan', fb);
  },

  // ================= B3 fat layer =================
  applyFatCut() {
    const S = this.S, app = this.app; if (!S.fat || !this.fatFloor) return;
    setCutPath(app.cuts.fat, S.fat, S.fatN); const c = app.cuts.fat; c.uCMaxDepth.value = 0.07; c.uCW.value = 0.002; c.uCEdge.value = 0.008;
    app.retract.apply();
  },
  // a sheet of fat under the skin wound, at the level of the fascia; it opens when divided
  buildFatFloor(path) {
    const app = this.app;
    if (this.fatFloor) { app.anat.group.remove(this.fatFloor); this.fatFloor.geometry.dispose(); delete app.anat.items.fat; app.picker.remove('fat'); }
    const skin = app.anat.items.skin.geometry; const sp = skin.attributes.position, sn = skin.attributes.normal, sw = skin.attributes.skw, sf = skin.attributes.fat;
    const P = this.resample(path, 0.003); const n = P.length; const W = 9, half = 0.035;
    const pos = [], skw = [], idx = [];
    for (let i = 0; i < n; i++) {
      const vi = this.skinNearest(P[i]); const nr = new THREE.Vector3(); let cnt = 0;
      for (let k = 0; k < sp.count; k += 3) { const dx = sp.getX(k) - P[i].x, dy = sp.getY(k) - P[i].y, dz = sp.getZ(k) - P[i].z; if (dx * dx + dy * dy + dz * dz < 0.0002) { nr.add(new THREE.Vector3().fromBufferAttribute(sn, k)); cnt++; } }
      if (!cnt) nr.set(-1, 0, 0); nr.normalize();
      const t = (i < n - 1 ? P[i + 1].clone().sub(P[i]) : P[i].clone().sub(P[i - 1])).normalize(); const b = new THREE.Vector3().crossVectors(t, nr).normalize();
      const f = Math.max(0.006, sf.getX(vi)) * 0.92;
      for (let j = 0; j < W; j++) { const s = -half + 2 * half * j / (W - 1); const q = P[i].clone().addScaledVector(nr, -f).addScaledVector(b, s); pos.push(q.x, q.y, q.z); skw.push(sw.getX(vi) * 255, sw.getY(vi) * 255); }
    }
    for (let i = 0; i < n - 1; i++) for (let j = 0; j < W - 1; j++) { const a = i * W + j, b = a + 1, c = a + W, d = c + 1; idx.push(a, c, b, b, c, d); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('skw', new THREE.BufferAttribute(new Uint8Array(skw), 2, true)); g.setAttribute('ins', new THREE.BufferAttribute(new Uint8Array(pos.length / 3), 1, true));
    g.setIndex(idx); g.computeVertexNormals(); g.computeBoundingSphere();
    const mat = tissueMaterial('fat', { cut: app.cuts.fat, side: THREE.DoubleSide, roughness: 0.5, layerBit: 2, anchor: true });
    const m = new THREE.Mesh(g, mat); m.name = 'fat'; m.frustumCulled = false; m.userData = { key: 'fat', def: { kind: 'fat', lb: 2 } };
    app.anat.group.add(m); app.anat.items.fat = m; this.fatFloor = m;
    app.picker.addMesh('fat', m);
    app.structs && app.structs.apply();
  },
  evalFat(hits) {
    const S = this.S, fb = []; const path = hits.filter(h => h.key === 'fat').map(h => h.rest);
    const len = this.pathLen(path), skinLen = this.pathLen(S.incision);
    let md = 0; for (const p of path) md += this.distToPath(p, S.incision.map(q => q)); md /= Math.max(1, path.length);
    fb.push({ l: 'info', t: `Fat divided over ${mm(len)} mm of the ${mm(skinLen)} mm wound.` });
    if (len < skinLen * 0.6) fb.push({ l: 'warn', t: 'Divide the fat along most of the wound, or the fascia will be hard to see and close.' });
    else fb.push({ l: 'good', t: 'Fat divided down to the fascia along the wound.' });
    if (hits.some(h => h.key === 'flata' || h.key === 'itb')) fb.push({ l: 'warn', t: 'You went into the fascia while dividing the fat. Keep the fascia intact until you incise it deliberately.' });
    return fb;
  },

  // ================= B5/B6 stay sutures =================
  stumpPoint(k) { // released tendon end (only the released band of a partial release), body frame
    const g = this.app.anat.items[k].geometry; const pos = g.attributes.position, ins = g.attributes.ins; const a = new THREE.Vector3(); let n = 0;
    const z = this.S.relZ && this.S.relZ[k];
    for (let i = 0; i < pos.count; i++) if (ins.getX(i) > 0.85) { const v = new THREE.Vector3().fromBufferAttribute(pos, i); if (z && (v.z < z[0] || v.z > z[1])) continue; a.add(v); n++; }
    a.multiplyScalar(1 / Math.max(n, 1)); const U = this.mat(k); return a.addScaledVector(U.uRelV.value, U.uRel.value);
  },
  relOf(k) { const S = this.S; return S.released[k] || (S.relZ && S.relZ[k]); },
  capsuleFlapPoint() { const c = this.S.capsule; return c ? c[Math.floor(c.length / 2)].clone() : this.A.clone(); },
  tagTargets() { // tag name -> body point
    const S = this.S, t = {};
    if (this.relOf('piri')) t.piri = this.stumpPoint('piri');
    const cj = ['oint', 'sgem', 'igem'].find(k => this.relOf(k)); if (cj) t.conjoint = this.stumpPoint(cj);
    if (this.relOf('qf')) t.qf = this.stumpPoint('qf');
    if (this.relOf('oext')) t.oext = this.stumpPoint('oext');
    if (S.capsule) t.capsule = this.capsuleFlapPoint();
    return t;
  },
  tryTag(tipBody, only) {
    const S = this.S; const T = this.tagTargets(); let best = null, bd = 0.012;
    for (const [k, p] of Object.entries(T)) { if (only && !only.includes(k)) continue; if (S.tags[k]) continue; const d = p.distanceTo(tipBody); if (d < bd) { bd = d; best = k; } }
    if (!best) return null;
    S.tags[best] = true;
    if (best === 'capsule') { this.app.retract.capsuleFlap = 0.018; this.app.retract.apply(); }
    else this.foldOverNerve(best); // the tagged tendon is folded back over the sciatic nerve
    this.app.sound && this.app.sound.play('click');
    setTimeout(() => this.drawTags(), 950); this.drawTags();
    return best;
  },
  drawTags() {
    const S = this.S, app = this.app;
    if (this.tagObj) { app.anat.group.remove(this.tagObj); this.tagObj = null; }
    const T = this.tagTargets(); const g = new THREE.Group(); const mat = new THREE.LineBasicMaterial({ color: 0x2f9a5a });
    const out = S.incision ? this.woundNormal() : new THREE.Vector3(-1, 0, 0);
    for (const [k, p] of Object.entries(T)) {
      if (!S.tags[k]) continue;
      const repaired = S.repairs && S.repairs[k];
      const end = repaired ? this.GT.clone().applyMatrix4(this.app.rig.Mfem).addScaledVector(new THREE.Vector3(0, 1, 0), 0.008) : p.clone().addScaledVector(out, 0.055).add(new THREE.Vector3(0, 0.012, 0));
      const mid = p.clone().lerp(end, 0.5).addScaledVector(out, 0.008);
      g.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(new THREE.QuadraticBezierCurve3(p, mid, end).getPoints(16)), mat));
      if (!repaired) { const clip = new THREE.Mesh(new THREE.BoxGeometry(0.003, 0.0025, 0.009), new THREE.MeshStandardMaterial({ color: 0x8a9096, metalness: 0.8, roughness: 0.3 })); clip.position.copy(end); g.add(clip); }
    }
    this.tagObj = g; app.anat.group.add(g);
  },
  repairToTrochanter(byHand) {
    const S = this.S; if (S.repaired) return;
    if (this.app.retract.charnley.placed) { this.app.ui.toast('Remove the Charnley retractor first.'); return; }
    const tags = S.tags || {}; const done = []; const fb = [];
    for (const k of ['capsule', 'piri', 'conjoint', 'qf', 'oext']) if (tags[k]) { S.repairs[k] = true; done.push(k); }
    S.repaired = true;
    for (const k of ['piri', 'sgem', 'oint', 'igem', 'qf', 'oext']) if (this.relOf(k)) { this.animUniform(this.mat(k).uRel, 0.15, 0.8); this.animVec(this.mat(k).uRelV, new THREE.Vector3(), 0.8); }
    this.app.retract.capsuleFlap = 0; this.app.retract.apply(); this.drawTags();
    const names = { capsule: 'posterior capsule', piri: 'piriformis', conjoint: 'conjoint tendon', qf: 'quadratus femoris', oext: 'obturator externus' };
    if (done.length) fb.push({ l: 'good', t: `Repaired to the greater trochanter through drill holes: ${done.map(k => names[k]).join(', ')}.` });
    const missing = ['capsule', 'piri', 'conjoint'].filter(k => !tags[k] && (k === 'capsule' ? S.capsule : k === 'piri' ? S.released.piri : (S.released.oint || S.released.sgem)));
    if (missing.length) fb.push({ l: 'warn', t: `No stay suture on the ${missing.map(k => names[k]).join(' and ')}: the retracted tissue is hard to find and the repair is weaker. Tag tissue as you release it.` });
    this.setResult('close', [...((this.results.close || {}).fb || []).filter(f => !f.t.startsWith('Repaired') && !f.t.startsWith('No stay')), ...fb]);
  },
  closeLayer(key, byHand) {
    const S = this.S; const order = ['fascia', 'fat', 'skin']; const names = { fascia: 'fascia lata', fat: 'subcutaneous fat', skin: 'skin' };
    if (this.app.retract.charnley.placed) { this.app.ui.toast('Remove the Charnley retractor first.'); return; }
    if (S.closed[key]) return;
    const fb = ((this.results.close || {}).fb || []).slice();
    const before = order.slice(0, order.indexOf(key)).filter(k => !S.closed[k] && (k !== 'fat' || S.fat));
    if (before.length) fb.push({ l: 'warn', t: `You closed the ${names[key]} before the ${before.map(k => names[k]).join(' and ')}. Close from deep to superficial.` });
    if (key === 'fascia' && !S.repaired) fb.push({ l: 'warn', t: 'Fascia closed without repairing the posterior capsule and rotators.' });
    S.closed[key] = true; this.app.retract.apply(); this.app.structs && this.app.structs.apply();
    if (key === 'skin' && this.walls) this.walls.visible = false;
    fb.push({ l: 'good', t: `${names[key][0].toUpperCase() + names[key].slice(1)} closed${byHand ? ' with your sutures' : ''}.` });
    this.setResult('close', fb);
  },
};
