// What each instrument does when you use it by hand (Part 2, Section B).
// Every mechanic also has a panel backup so the case can be finished on a computer.
import * as THREE from 'three';
import { sampleVol } from './assets.js';
import { stemSize, stemFrame, seatBroach, stemMesh, headCentreStem, stemUniforms, cupMesh, cortexT, NECK_ANGLE } from './implants.js';
import { stemLabel, cupRange } from './systems.js';
import { tissueMaterial, boneFaceMaterial, bindFace, G } from './mats.js';
import { setCutPath } from './deform.js';
import { NAMES } from './scene.js';
import { FEM_SHIFT, ACET_SHIFT } from './proc.js';

const V3 = (a) => new THREE.Vector3(a[0], a[1], a[2]);
const D2R = Math.PI / 180, R2D = 180 / Math.PI;
const mm = (m) => (m * 1000).toFixed(0);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const _m = new THREE.Matrix4();
const BOX_HX = 0.008, BOX_HZ = 0.005; // box chisel half-size: 16 mm medial-lateral, 10 mm front-back

export const HAND = {
  // ---------- frames ----------
  toBody(w) { return this.app.patient.worldToLocal(w.clone()); },
  dirToBody(d) { return d.clone().transformDirection(_m.copy(this.app.patient.matrixWorld).invert()).normalize(); },
  femInv() { return this.app.rig.Mfem.clone().invert(); },
  toFemur(w) { return this.toBody(w).applyMatrix4(this.femInv()); },
  dirToFemur(d) { return this.dirToBody(d).transformDirection(this.femInv()).normalize(); },
  instFrameFemur(it) { // instrument local -> femur rest
    return this.femInv().multiply(_m.copy(this.app.patient.matrixWorld).invert()).multiply(it.obj.matrixWorld);
  },
  femurSD(f) { return this.removedFem(f) ? 0.02 : sampleVol(this.vol.femur, f.x, f.y, f.z); },
  hipSD(b) { return this.reamedAt(b) ? 0.02 : sampleVol(this.vol.hip, b.x, b.y, b.z); },

  // ---------- running feedback ----------
  note(id, l, t) {
    const r = this.results[id] || { fb: [], grade: 'good' };
    const fb = r.fb.filter(f => f.t !== t); fb.push({ l, t });
    this.setResult(id, fb.slice(-8));
  },
  warnOnce(key, text, l = 'warn') {
    this._warned = this._warned || {};
    const now = performance.now(); if (this._warned[key] && now - this._warned[key] < 4000) return;
    this._warned[key] = now; this.app.ui.toast(text);
    const st = this.steps[this.cur]; this.note(st.id, l, text);
    this.app.session && this.app.session.log(l === 'bad' ? 'error' : 'warning', text);
    if (this.app.vr) for (const s of this.app.vr.slots) if (this.app.vr.hold[s.i]) s.pulse(l === 'bad' ? 1 : 0.7, l === 'bad' ? 180 : 90);
    if (this.app.sound) this.app.sound.play('warn', { gain: l === 'bad' ? 1 : 0.55 });
  },
  // a blade in the wound near the sciatic nerve or deep in quadratus femoris by the medial circumflex artery
  bladeNearNerve(it, d) {
    const now = performance.now(); if (this._bnT && now - this._bnT < 150) return; this._bnT = now;
    const P = this.app.picker; const s = P.nearest(d.tip, 0.012, ['sciatic'], 'surgery');
    if (s && s.distance < 0.005) this.warnOnce('bladeSci', `The blade is ${Math.max(0, Math.round(s.distance * 1000))} mm from the sciatic nerve. Move back onto the trochanter.`, 'bad');
    else if (s && s.distance < 0.009) this.pulseHeld(it, 0.45, 40);
    const m = P.nearest(d.tip, 0.008, ['mfca'], 'surgery');
    if (m && m.distance < 0.005) this.warnOnce('bladeMfca', 'The blade is deep in quadratus femoris, next to the medial circumflex femoral artery: it will bleed. Stay on the posterior surface, close to bone.', 'warn');
  },
  pulseHeld(it, strength, ms) { const vr = this.app.vr; if (!vr) return; for (const s of vr.slots) { const h = vr.hold[s.i]; if (h && h.it === it) s.pulse(strength, ms); } },

  // called every frame for an instrument in the hand
  onTool(it, d) {
    const st = this.steps[this.cur]; if (st && st.onTool) st.onTool(it, d);
    if (it.id === 'saw') this.sawFrame(it, d);
  },
  // a mallet blow on an instrument
  // a mallet blow on an instrument: a knock you hear (its note rises as the instrument seats) and feel in both hands
  onStrike(it, speed) {
    const st = this.steps[this.cur];
    let r = null;
    if (st && st.onStrike) r = st.onStrike(it, speed);
    else this.app.ui.toast('Nothing to strike in this step.');
    const snd = this.app.sound; if (snd) { snd.strike(it, r && r.pitch !== undefined ? r.pitch : 0.45, { gain: r && r.miss ? 0.5 : 1 }); if (r && r.crack) setTimeout(() => snd.play('crack'), 60); }
    else this.pulseHeld(it, 0.9, 50);
  },
  toolLines(it) { const st = this.steps[this.cur]; return st && st.toolLines ? st.toolLines(it) : null; },
  // an instrument let go of (tip in body frame) or picked up
  onDrop(it, tipB) { const st = this.steps[this.cur]; if (st && st.onDrop) st.onDrop(it, tipB); },
  onPick(it) { const st = this.steps[this.cur]; if (st && st.onPick) st.onPick(it); if (it.kind === 'hohmann' || it.kind === 'pin') this.unseatRetractor(it); },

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

  // ================= B7 dislocation force =================
  legMoved(info) {
    const S = this.S; const st = this.steps[this.cur]; if (!info) return;
    const p = this.app.rig.pose;
    if (!S.dislocated && st && st.id === 'disloc') {
      const freed = S.capsule && S.released.piri && (S.released.oint || S.released.sgem);
      if (info.end > 0.045 && p.flex > 35 && p.rot > 25) {
        this._force = (this._force || 0) + info.dt;
        if (this._force > 0.6) this.warnOnce('fract', freed ? 'Too much force on the leg: you can fracture the femoral shaft or the posterior wall. Flex, adduct and internally rotate gently.' : 'The hip is still held by the capsule and rotators. Forcing it risks a femoral fracture; complete the release first.', 'bad');
      } else this._force = 0;
      if (info.speed > 260) this.warnOnce('rough', 'Rough, fast manoeuvre. Dislocate slowly and smoothly.', 'warn');
    }
    if (st && st.legMoved) st.legMoved(info);
  },

  // ================= B8 neck cut by hand =================
  // general neck planes: the oblique cut and the vertical cut along the medial trochanter
  handNeckPlane() {
    const S = this.S; if (!S.neck.hand) return null;
    const up = this.shaftD; const e = this.neckAx.clone().sub(up.clone().multiplyScalar(this.neckAx.dot(up))).normalize();
    let n = S.neck.hand.n.clone(); if (n.dot(this.neckAx) < 0) n.negate();
    const sp = S.neck.vertHand ? S.neck.vertHand.p.clone() : this.saddle.clone();
    let sn = S.neck.vertHand ? S.neck.vertHand.n.clone() : e.clone(); if (sn.dot(e) < 0) sn.negate();
    return { p: S.neck.hand.p.clone(), n, e, sp, sn };
  },
  neckFromPlane(p, n) { // level above LT and angle to shaft for a plane
    const up = this.shaftD; const e = this.neckAx.clone().sub(up.clone().multiplyScalar(this.neckAx.dot(up))).normalize();
    const level = p.clone().sub(this.LT).dot(n) / (up.dot(n) || 1e-6);
    const angle = Math.atan2(Math.abs(n.dot(up)), Math.abs(n.dot(e))) * R2D;
    const ap = new THREE.Vector3().crossVectors(up, e).normalize();
    const tilt = Math.asin(Math.min(1, Math.abs(n.dot(ap)))) * R2D;
    return { level, angle, tilt };
  },
  sawFrame(it, d) {
    const S = this.S, st = this.steps[this.cur]; if (!st || st.id !== 'neck' || (S.neck.done && !S.neck.recut)) { this.sawPass = null; return; }
    const now = performance.now() / 1000;
    // once a cut has started, the kerf holds the blade: it slides forward, back and sideways in the plane of the
    // cut, but small movements of your hand cannot tilt it or move it out of that plane
    if (this.sawPass && !this.holdSawInKerf(it)) return;
    const M = this.instFrameFemur(it); const Minv = M.clone().invert();
    const n = new THREE.Vector3(1, 0, 0).transformDirection(M).normalize(), fwd = new THREE.Vector3(0, -1, 0).transformDirection(M).normalize();
    const teeth = [-0.01, -0.005, 0, 0.005, 0.01].map(z => new THREE.Vector3(0, 0.001, z).applyMatrix4(M));
    const inBone = teeth.some(q => this.femurSD(q) < 0);
    const powered = d.isHand ? inBone : d.trigger;
    if (this.sawPass) { // the blade leaves the cut only when you draw it back out of the bone
      const ps = this.sawPass;
      // still in the cut: teeth or blade in bone, or the teeth not drawn back behind where the cut began
      const inKerf = inBone || teeth[2].clone().sub(ps.p).dot(ps.u) > -0.004 || [0.01, 0.025, 0.04].some(y => [-0.008, 0, 0.008].some(z => this.femurSD(new THREE.Vector3(0, y, z).applyMatrix4(M)) < 0));
      if (inKerf) ps.inT = now;
      if (now - ps.inT > 0.3) { this.endSawPass(); return; }
      if (!powered) { if (now - ps.last > 0.4 && this.sawCoverage() >= 0.9) this.endSawPass(); return; }
    } else if (!powered || !inBone) return;
    // the saw: louder and higher on the hard cortex than in the soft cancellous bone; the hand feels it
    const hard = teeth.some(q => { const sd = this.femurSD(q); return sd < 0 && sd > -0.004; }) ? 1 : 0.25;
    if (inBone) { if (this.app.sound) this.app.sound.loop('saw', hard, it); else this.pulseHeld(it, 0.35, 30); }
    if (!this.sawPass) {
      const type = Math.abs(n.dot(this.shaftD)) > 0.35 ? 'neck' : 'vert';
      const p0 = teeth[2].clone();
      const a = new THREE.Vector3().crossVectors(n, Math.abs(n.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0)).normalize(), b = new THREE.Vector3().crossVectors(n, a);
      const c0 = this.neckCentre().clone().sub(n.clone().multiplyScalar(this.neckCentre().clone().sub(p0).dot(n)));
      const neckS = [], gtS = [];
      for (let i = -14; i <= 14; i++) for (let j = -14; j <= 14; j++) {
        const q = c0.clone().addScaledVector(a, i * 0.0025).addScaledVector(b, j * 0.0025);
        if (sampleVol(this.vol.femur, q.x, q.y, q.z) >= 0) continue;
        const lat = q.clone().sub(this.saddle).dot(this.saddleN());
        if (type === 'neck') { if (lat > -0.001) neckS.push(q); else if (lat < -0.003) gtS.push(q); }
        else if (q.clone().sub(this.LT).dot(this.shaftD) > S.neck.level - 0.01) neckS.push(q);
      }
      this.sawPass = { type, p: p0, n: n.clone(), u: fwd.clone().sub(n.clone().multiplyScalar(fwd.dot(n))).normalize(), neckS, gtS, cov: new Uint8Array(neckS.length), gcov: 0, last: now, inT: now, seen: now };
      this.pulseHeld(it, 0.6, 40);
    }
    const ps = this.sawPass; ps.last = now;
    const _l = this._sawL || (this._sawL = new THREE.Vector3());
    const inBlade = (q) => { const l = _l.copy(q).applyMatrix4(Minv); return Math.abs(l.x) < 0.003 && l.y > -0.001 && l.y < 0.09 && Math.abs(l.z) < 0.012; };
    let ext = ps.ext || 0;
    for (let k = 0; k < ps.neckS.length; k++) if (!ps.cov[k] && inBlade(ps.neckS[k])) { ps.cov[k] = 1; ext = Math.max(ext, ps.neckS[k].clone().sub(ps.p).dot(ps.u)); }
    if (ps.type === 'neck') for (const q of ps.gtS) if (inBlade(q)) ps.gcov++;
    ps.ext = ext;
    if (ps.type === 'neck') { const U = this.mat('femur'); U.uKerfOn.value = 1; U.uKerfP.value.copy(ps.p); U.uKerfN.value.copy(ps.n); U.uKerfU.value.copy(ps.u); U.uKerfExt.value = ext + 0.001; }
    if (ps.gcov > 6) this.warnOnce('notch', 'The saw is cutting into the greater trochanter. Stop at the saddle: notching weakens the trochanter and it can fracture.', 'bad');
    // the sciatic nerve behind the neck
    const tipW = new THREE.Vector3(0, 0, 0).applyMatrix4(it.obj.matrixWorld); const nv = this.app.picker.nearest(tipW, 0.015, ['sciatic'], 'surgery');
    if (nv && nv.distance < 0.006) this.warnOnce('sawsci', 'The saw blade touched the sciatic nerve.', 'bad');
    else if (nv) this.warnOnce('sawsci2', 'The saw is close to the sciatic nerve. Protect it with a retractor behind the neck.');
  },
  // keep the held saw in the plane of the cut it has started (femur frame). Returns false if the pass ended because
  // the hand was pulled clearly away (more than 3 cm off the plane or 25° tilted): then the blade comes out of the cut.
  holdSawInKerf(it) {
    const ps = this.sawPass; const now = performance.now() / 1000;
    if (ps.seen && now - ps.seen > 0.5) { this.endSawPass(); return false; } // the saw was put down: a new cut starts afresh
    ps.seen = now; const M = this.instFrameFemur(it);
    const o = new THREE.Vector3().setFromMatrixPosition(M);
    const x = new THREE.Vector3(1, 0, 0).transformDirection(M).normalize(), y = new THREE.Vector3(0, 1, 0).transformDirection(M).normalize();
    const off = o.clone().sub(ps.p).dot(ps.n), tilt = Math.acos(Math.min(1, Math.abs(x.dot(ps.n)))) * R2D;
    ps.handOff = off; ps.handTilt = tilt;
    if (Math.abs(off) > 0.03 || tilt > 25) { this.endSawPass(); this.app.ui.toast('Saw pulled out of the cut.'); return false; }
    const nx = x.dot(ps.n) < 0 ? ps.n.clone().negate() : ps.n.clone();
    const ny = y.sub(nx.clone().multiplyScalar(y.dot(nx))); if (ny.lengthSq() < 1e-8) return true; ny.normalize();
    const nz = new THREE.Vector3().crossVectors(nx, ny);
    const Mf = new THREE.Matrix4().makeBasis(nx, ny, nz).setPosition(o.addScaledVector(ps.n, -off));
    const W = _m.copy(this.app.patient.matrixWorld).multiply(this.app.rig.Mfem).multiply(Mf);
    const obj = it.obj; if (obj.parent) { obj.parent.updateMatrixWorld(); W.premultiply(obj.parent.matrixWorld.clone().invert()); }
    obj.matrix.copy(W); obj.matrix.decompose(obj.position, obj.quaternion, obj.scale); obj.updateMatrixWorld(true);
    return true;
  },
  neckCentre() { return V3(this.L.neck_center); },
  saddleN() { const up = this.shaftD; return this.neckAx.clone().sub(up.clone().multiplyScalar(this.neckAx.dot(up))).normalize(); },
  sawCoverage() { const ps = this.sawPass; if (!ps || !ps.neckS.length) return 0; let c = 0; for (const v of ps.cov) c += v; return c / ps.neckS.length; },
  endSawPass() {
    const ps = this.sawPass; this.sawPass = null; if (!ps) return; const S = this.S;
    const cov = ps.neckS.length ? ps.cov.reduce((a, b) => a + b, 0) / ps.neckS.length : 0;
    if (ps.type === 'vert') {
      S.neck.vertHand = { p: ps.p.clone(), n: ps.n.clone() };
      const lat = ps.p.clone().sub(this.saddle).dot(this.saddleN());
      if (lat < -0.003) this.warnOnce('vnotch', `The vertical cut is ${mm(-lat)} mm into the greater trochanter. It notches the trochanter.`, 'bad');
      else this.note('neck', 'good', 'Vertical cut along the medial wall of the trochanter frees the neck without notching it.');
      return;
    }
    if (S.neck.done && S.neck.recut) { // a second, lower cut (Fix it here)
      const f = this.neckFromPlane(ps.p, ps.n);
      if (cov < 0.9) { this.note('neck', 'warn', `Re-cut ${Math.round(cov * 100)}% through: finish it in the same plane.`); return; }
      if (f.level > S.neck.level - 0.001 && !S.neck.anyLevel) { this.warnOnce('recuthigh', 'The new cut must be lower than the first one.'); return; }
      this.recutNeck(f.level, { p: ps.p.clone(), n: ps.n.clone(), angle: Math.round(f.angle) });
      return;
    }
    S.neck.hand = { p: ps.p.clone(), n: ps.n.clone() };
    const f = this.neckFromPlane(ps.p, ps.n); S.neck.level = f.level; S.neck.angle = Math.round(f.angle); S.neck.tilt = f.tilt;
    S.neck.complete = Math.max(S.neck.sameAs && S.neck.sameAs.n.dot(ps.n) > 0.99 ? S.neck.complete : 0, cov); S.neck.sameAs = { n: ps.n.clone() };
    if (cov >= 0.9) this.finishNeckCut();
    else this.note('neck', 'warn', `Neck cut ${Math.round(cov * 100)}% through. Finish the cut in the same plane; an incomplete cut leaves the head attached.`);
  },
  finishNeckCut(fromPanel) {
    const S = this.S; const U = this.mat('femur'); U.uKerfOn.value = 0;
    if (!fromPanel && S.neck.hand) S.neck.useHand = true;
    S.neck.complete = 1;
    this.cutNeck();
    this.makeFragment();
  },

  // ================= B9 head removal =================
  makeFragment() {
    const app = this.app, S = this.S;
    if (this.frag) { app.anat.group.remove(this.frag.mesh); app.patient.remove(this.frag.faces); }
    const src = app.anat.items.femur; const mat = tissueMaterial('bone', { roughness: 0.6 });
    const U = mat.userData.U; const FU = this.mat('femur');
    U.uFem = { value: app.rig.Mfem.clone() }; U.uNeckOn.value = 1; U.uNeckKeep.value = 1;
    for (const k of ['uNeckP', 'uNeckN', 'uNeck2P', 'uNeck2N']) U[k].value.copy(FU[k].value);
    mat.customProgramCacheKey = () => 'headfragment';
    const mesh = new THREE.Mesh(src.geometry, mat); mesh.frustumCulled = false; mesh.name = 'headFragment';
    const faces = new THREE.Group(); faces.matrixAutoUpdate = false;
    for (const f of [this.face, this.face2]) {
      const m2 = boneFaceMaterial(this.texF, this.vol.femur); const src = f.material.userData.U, dst = m2.userData.U;
      dst.uLTz.value = src.uLTz.value; dst.uClipOn.value = src.uClipOn.value; dst.uClipP.value.copy(src.uClipP.value); dst.uClipN.value.copy(src.uClipN.value);
      const c = new THREE.Mesh(f.geometry, m2); c.matrixAutoUpdate = false; c.matrix.copy(f.matrix); faces.add(c); bindFace(c, faces);
    }
    app.anat.group.add(mesh); app.patient.add(faces);
    this.frag = { mesh, faces, U, pose: app.rig.Mfem.clone(), held: null };
    S.head.cut = true; this.updateFragment();
  },
  updateFragment() {
    const f = this.frag; if (!f) return; const S = this.S, app = this.app;
    if (S.head.removed && !f.held) { f.mesh.visible = false; f.faces.visible = false; if (this.teresBand) this.teresBand.visible = false; return; }
    if (f.held) { // on the corkscrew
      const it = f.held;
      if (it.state === 'tray') { f.mesh.visible = false; f.faces.visible = false; return; } // handed to the scrub nurse
      it.obj.updateMatrixWorld(true);
      f.pose.copy(_m.copy(app.patient.matrixWorld).invert().multiply(it.obj.matrixWorld).multiply(f.offset));
    } else f.pose.copy(app.rig.Mfem);
    f.U.uFem.value.copy(f.pose); f.faces.matrix.copy(f.pose); f.faces.matrixWorldNeedsUpdate = true;
    const fem = app.anat.items.femur; f.mesh.visible = fem.visible; f.faces.visible = fem.visible; f.U.uFade.value = fem.material.userData.U.uFade.value;
    if (f.mesh.material.transparent !== fem.material.transparent) { f.mesh.material.transparent = fem.material.transparent; f.mesh.material.depthWrite = fem.material.depthWrite; f.mesh.material.needsUpdate = true; }
  },
  headCentreBody() { return this.H.clone().applyMatrix4(this.frag ? this.frag.pose : this.app.rig.Mfem); },
  // stretched ligamentum teres from the fovea to the cotyloid fossa (when it did not tear at dislocation)
  updateTeres() {
    const S = this.S, app = this.app;
    const show = S.dislocated && S.head.teresIntact && !S.head.teresCut && !S.head.removed;
    if (!show) { if (this.teresBand) this.teresBand.visible = false; return; }
    if (!this.teresBand) { this.teresBand = new THREE.Mesh(new THREE.CylinderGeometry(0.0035, 0.005, 1, 10), tissueMaterial('labrum', { roughness: 0.4 })); this.teresBand.material.userData.U.uFade.value = 1; app.anat.group.add(this.teresBand); }
    const pose = this.frag ? this.frag.pose : app.rig.Mfem;
    const a = this.H.clone().addScaledVector(this.neckAx, this.headR * 0.92).applyMatrix4(pose);
    const b = this.fossaPoint();
    const m = this.teresBand; m.visible = true; m.position.copy(a).lerp(b, 0.5); m.scale.set(1, a.distanceTo(b), 1);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
    this.teresA = a; this.teresB = b;
  },
  fossaPoint() { const r = this.rim(); return this.A.clone().addScaledVector(r.n, -this.L.acet_r * 0.72); },
  corkscrew(it, d) {
    const S = this.S; if (!this.frag || S.head.removed) return;
    const tipB = this.toBody(d.tip); const axB = this.dirToBody(d.ax); // axis points tip -> handle
    const H = this.headCentreBody(); const R = this.headR;
    const inside = tipB.distanceTo(H) < R - 0.001;
    const ck = this.cork || (this.cork = { depth: 0, turns: 0, lastQ: null, engaged: false, entry: null });
    // twisting about the corkscrew axis drives it in
    const q = it.obj.getWorldQuaternion(new THREE.Quaternion());
    if (ck.lastQ && inside) {
      const dq = ck.lastQ.clone().invert().multiply(q); const ang = 2 * Math.acos(Math.min(1, Math.abs(dq.w)));
      const axisL = new THREE.Vector3(dq.x, dq.y, dq.z); if (axisL.lengthSq() > 1e-10) ck.turns += ang * Math.abs(axisL.normalize().y) / (Math.PI * 2); // only the twist about its own axis drives it in
    }
    ck.lastQ = q;
    if (d.trigger) ck.turns += d.dt * 1.2; // controller backup: trigger turns it
    const pen = ck.entry ? Math.max(0, ck.entry.clone().sub(tipB).dot(ck.entryAx)) : 0;
    if (ck.engaged && !this.frag.held && (!inside || pen < ck.depth - 0.004)) { this.tryExtract(it, d); return; } // pulling back: the head comes with it
    if (inside) {
      if (!ck.entry) { ck.entry = tipB.clone(); ck.entryAx = axB.clone(); }
      const p2 = Math.max(0, ck.entry.clone().sub(tipB).dot(ck.entryAx));
      ck.depth = Math.max(ck.depth, d.isHand ? p2 : Math.min(p2, ck.turns * 0.0035 + 0.002)); // the thread advances as you turn it (hand tracking: as you push and twist)
      const toAxis = H.clone().sub(tipB); ck.offC = toAxis.sub(axB.clone().multiplyScalar(toAxis.dot(axB))).length();
      const neckB = this.neckAx.clone().transformDirection(this.frag.pose); ck.offAx = Math.acos(Math.min(1, Math.abs(axB.dot(neckB)))) * R2D;
      if (ck.depth > 0.008) ck.engaged = true;
    } else if (!ck.engaged) { ck.entry = null; ck.turns = 0; ck.depth = 0; }
  },
  tryExtract(it, d) {
    const S = this.S, ck = this.cork; const why = [];
    if ((S.neck.complete || 0) < 0.9) why.push(['bad', 'The head does not move: the neck cut is incomplete. Complete the cut with the saw.']);
    if (ck.depth < 0.012) why.push(['warn', 'The corkscrew pulled out: it was not deep enough. Screw it in further, along the neck axis.']);
    else if (ck.offC > 0.008) why.push(['warn', `The corkscrew spun in the head: it was ${mm(ck.offC)} mm off centre. Re-insert it centrally.`]);
    if (S.head.teresIntact && !S.head.teresCut) why.push(['warn', 'The ligamentum teres still tethers the head. Divide it with the scalpel or diathermy.']);
    if (why.length) { for (const [l, t] of why) this.warnOnce('ex' + t.slice(0, 12), t, l); ck.engaged = false; ck.entry = null; ck.turns = 0; ck.depth = 0; return; }
    // out it comes, on the corkscrew
    const f = this.frag; it.obj.updateMatrixWorld(true);
    const tipB = this.toBody(d.tip); const pIn = ck.entry.clone().addScaledVector(ck.entryAx, -ck.depth); // where the screw tip sits inside the head
    f.pose.premultiply(new THREE.Matrix4().makeTranslation(tipB.x - pIn.x, tipB.y - pIn.y, tipB.z - pIn.z));
    f.offset = it.obj.matrixWorld.clone().invert().multiply(this.app.patient.matrixWorld).multiply(f.pose);
    f.held = it; S.head.removed = true;
    const skid = this.app.instruments.items.find(x => x.kind === 'skid' && x.state !== 'tray' && this.app.instruments.tipWorld(x).distanceTo(d.tip) < 0.07);
    this.note('head', 'good', `Head removed on the corkscrew (${mm(ck.depth)} mm deep, ${mm(ck.offC)} mm off centre).`);
    this.note('head', skid ? 'good' : 'info', skid ? 'Bone skid used to lever the head out.' : 'A bone skid under the head helps lever it out without straining the soft tissues.');
    this.pulseHeld(it, 0.8, 120);
  },
  gauge(it, d) {
    const S = this.S; if (S.head.measured) return;
    const H = this.headCentreBody(); const tipB = this.toBody(d.tip);
    if (Math.abs(tipB.distanceTo(H) - this.headR) < 0.008) {
      S.head.measured = Math.round(this.headR * 2000);
      this.note('head', 'info', `Head gauge: ${S.head.measured} mm. Start reaming about ${S.head.measured - 4} mm and expect a cup near ${this.plan.cup} mm.`);
      this.pulseHeld(it, 0.4, 40);
    }
  },
  cutTeres(tipB) {
    const S = this.S; if (!this.teresA || S.head.teresCut || !S.head.teresIntact) return false;
    const c = new THREE.Line3(this.teresA, this.teresB).closestPointToPoint(tipB, true, new THREE.Vector3());
    if (c.distanceTo(tipB) < 0.006) { S.head.teresCut = true; this.updateTeres(); this.note('head', 'good', 'Ligamentum teres divided.'); return true; }
    return false;
  },
  removeHeadForMe() {
    const S = this.S; if (!S.neck.done) { this.app.ui.toast('Cut the neck first.'); return; }
    S.head.teresCut = true; S.head.removed = true; if (this.frag) this.frag.held = null; this.updateFragment(); this.updateTeres();
    this.note('head', 'info', 'Head removed for you (panel).');
  },

  // ================= B10 acetabular exposure =================
  rim() { // acetabular rim frame from the labrum ring fitted when the anatomy loaded
    if (this._rim) return this._rim;
    const t = this.app.anat.items.tal; const r = t && t.userData.rim;
    if (r) this._rim = { c: r.mean.clone(), n: r.nrm.clone(), u: r.u.clone(), v: r.v.clone(), R: r.R, notch: r.notchDir.clone() };
    else this._rim = { c: this.A.clone(), n: new THREE.Vector3(-0.7, -0.3, -0.6).normalize(), u: new THREE.Vector3(0, 1, 0), v: new THREE.Vector3(0, 0, 1), R: this.L.acet_r, notch: new THREE.Vector3(0, 0, -1) };
    return this._rim;
  },
  // where a retractor tip sits around the acetabulum
  classifyRetractor(tipB) {
    const r = this.rim(); const rel = tipB.clone().sub(r.c); const h = rel.dot(r.n); const inPlane = rel.clone().sub(r.n.clone().multiplyScalar(h));
    const rad = inPlane.length(); const dir = inPlane.clone().normalize();
    const proj = (v) => v.clone().sub(r.n.clone().multiplyScalar(v.dot(r.n))).normalize();
    const dirs = { anterior: proj(new THREE.Vector3(0, -1, 0)), posterior: proj(new THREE.Vector3(0, 1, -0.4)), inferior: proj(r.notch), superior: proj(r.notch.clone().negate()) };
    let pos = null, best = -1; for (const [k, v] of Object.entries(dirs)) { const c = v.dot(dir); if (c > best) { best = c; pos = k; } }
    return { pos, rad, out: rad - r.R, h };
  },
  dangerAt(tipB) { // distance (m) from the nearest pelvic surface point to a nerve or major vessel
    const D = this.danger; if (!D) return 1;
    let bi = -1, bd = 1e9; for (let k = 0; k < D.idx.length; k++) { const i = D.idx[k]; const dx = D.pos[i * 3] - tipB.x, dy = D.pos[i * 3 + 1] - tipB.y, dz = D.pos[i * 3 + 2] - tipB.z; const d2 = dx * dx + dy * dy + dz * dz; if (d2 < bd) { bd = d2; bi = i; } }
    return bi < 0 || bd > 0.0004 ? 1 : D.dist[bi];
  },
  seatRetractor(it, tipB) {
    const S = this.S, st = this.steps[this.cur];
    if (!['aexpose', 'ream', 'cup', 'liner'].includes(st.id)) return;
    const sd = this.hipSD(tipB); const c = this.classifyRetractor(tipB); const dz = this.dangerAt(tipB) * 1000 * (S.small ? 0.8 : 1);
    const zone = dz < 10 ? 'red' : dz < 15 ? 'yellow' : 'green';
    const rec = { id: it.id, pos: c.pos, ok: false, zone, out: c.out };
    if (sd > 0.004) { this.warnOnce('rt' + it.id, `The ${it.name.toLowerCase()} tip is ${mm(sd)} mm off bone. Its tip must sit on bone close to the rim, or it slips.`); }
    else if (c.out < -0.004) this.warnOnce('rt' + it.id, `The ${it.name.toLowerCase()} is inside the acetabulum. Seat it outside the rim on the wall.`);
    else if (c.out > 0.018) this.warnOnce('rt' + it.id, `The ${it.name.toLowerCase()} is ${mm(c.out)} mm from the rim. Keep the tip close to the rim.`);
    else rec.ok = true;
    if (zone === 'red') this.warnOnce('rz' + it.id, c.pos === 'anterior' ? 'Anterior retractor in the red zone: closest to the femoral nerve and vessels. Move it along the rim.' : `Retractor in the red zone: within ${dz.toFixed(0)} mm of a nerve or major vessel.`, 'bad');
    else if (zone === 'yellow') this.note(st.id, 'warn', `${it.name} (${c.pos}) in the caution zone, ${dz.toFixed(0)} mm from a nerve or vessel.`);
    else if (rec.ok) this.note(st.id, 'good', `${it.name} seated ${c.pos}ly on bone, close to the rim, in the safe zone.`);
    S.acet.retr[it.id] = rec;
    if (rec.ok && c.pos === 'anterior' && !S.acet.femurForward) { S.acet.femurForward = true; this.animatePose({ flex: 30, add: 0, rot: 30, knee: 60, shift: ACET_SHIFT.clone() }, 0.9); this.app.ui.toast('The anterior Hohmann levers the femur forward.'); }
    this.updateExposure();
  },
  unseatRetractor(it) { if (this.S.acet && this.S.acet.retr[it.id]) { delete this.S.acet.retr[it.id]; this.updateExposure(); } },
  exposureCount() { const S = this.S; const pos = new Set(); for (const r of Object.values(S.acet.retr || {})) if (r.ok && r.pos !== 'superior') pos.add(r.pos); return pos.size; },
  updateExposure() { // the deep tissue held back grows with each well-placed retractor
    const n = this.exposureCount(); this.S.acet.exposure = n;
    if (this.zoneKind === 'acet') this.applyView(this.steps[this.cur], false);
  },
  idealRetractorTips() {
    const r = this.rim(); const out = {};
    const surf = (p) => { const pos = this.app.anat.items.hip.geometry.attributes.position; let bi = 0, bd = 1e9; for (let i = 0; i < pos.count; i += 2) { const d = (pos.getX(i) - p.x) ** 2 + (pos.getY(i) - p.y) ** 2 + (pos.getZ(i) - p.z) ** 2; if (d < bd) { bd = d; bi = i; } } return new THREE.Vector3().fromBufferAttribute(pos, bi); };
    const proj = (v) => v.clone().sub(r.n.clone().multiplyScalar(v.dot(r.n))).normalize();
    const at = (dir, outM, h) => surf(r.c.clone().addScaledVector(dir, r.R + outM).addScaledVector(r.n, h));
    out.anterior = at(proj(new THREE.Vector3(0, -1, 0.6)), 0.006, -0.004);
    out.posterior = at(proj(new THREE.Vector3(0, 1, -0.4)), 0.008, -0.006);
    out.inferior = at(proj(r.notch), 0.006, -0.004);
    out.superior = at(proj(r.notch.clone().negate()), 0.014, -0.004);
    return out;
  },
  placeRetractorsForMe() {
    const S = this.S, I = this.app.instruments; const tips = this.idealRetractorTips(); const r = this.rim();
    const assign = [['hohmann1', 'anterior'], ['hohmann2', 'posterior'], ['hohmann3', 'inferior'], ['pin1', 'superior']];
    for (const [id, pos] of assign) {
      const it = I.byId[id]; const tip = tips[pos]; const outward = tip.clone().sub(r.c).normalize().add(r.n.clone().multiplyScalar(1.2)).normalize();
      const y = outward; let x = new THREE.Vector3(0, 0, 1).cross(y).normalize(); if (x.lengthSq() < 1e-6) x.set(1, 0, 0); const z = new THREE.Vector3().crossVectors(x, y);
      const mB = new THREE.Matrix4().makeBasis(x, y, z).setPosition(tip);
      this.app.patient.add(it.obj); it.obj.matrixAutoUpdate = true; it.obj.matrix.copy(mB); it.obj.matrix.decompose(it.obj.position, it.obj.quaternion, it.obj.scale);
      it.state = 'placed'; it.parentKind = 'patient'; it.obj.updateMatrixWorld(true);
      this.seatRetractor(it, tip);
      if (it.kind === 'hohmann') I.seatHohmann(it, tip);
    }
  },
  // danger map: distance from each pelvic vertex near the acetabulum to the nearest nerve or major vessel
  buildDanger() {
    const app = this.app; const hip = app.anat.items.hip.geometry; const pos = hip.attributes.position;
    const keys = ['femn', 'fa', 'fv', 'sciatic', 'sgn', 'sga', 'sgv', 'obn', 'oba', 'iga'];
    const cell = 0.008, grid = new Map(); const kf = (x, y, z) => `${Math.floor(x / cell)},${Math.floor(y / cell)},${Math.floor(z / cell)}`;
    for (const k of keys) { const m = app.anat.items[k]; if (!m) continue; const p = m.geometry.attributes.position; for (let i = 0; i < p.count; i += 2) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i); const key = kf(x, y, z); let a = grid.get(key); if (!a) grid.set(key, a = []); a.push(x, y, z); } }
    const A = this.A; const n = pos.count; const dist = new Float32Array(n).fill(1); const attr = new Float32Array(n * 2); const idx = [];
    // the anterior rim point 90 degrees round from the line ASIS -> acetabular centre, on the femoral nerve side
    const r = this.rim(); const asis = V3(this.L.ASIS_R).sub(r.c); const a0 = asis.sub(r.n.clone().multiplyScalar(asis.dot(r.n))).normalize();
    const c1 = a0.clone().applyAxisAngle(r.n, Math.PI / 2), c2 = a0.clone().applyAxisAngle(r.n, -Math.PI / 2);
    const fem = app.anat.items.femn ? (() => { const p = app.anat.items.femn.geometry.attributes.position; const c = new THREE.Vector3(); let m = 0; for (let i = 0; i < p.count; i++) { const q = new THREE.Vector3().fromBufferAttribute(p, i); if (q.distanceTo(A) < 0.08) { c.add(q); m++; } } return m ? c.multiplyScalar(1 / m) : r.c.clone().add(new THREE.Vector3(0, -0.05, 0)); })() : null;
    const redDir = !fem || r.c.clone().addScaledVector(c1, r.R).distanceTo(fem) < r.c.clone().addScaledVector(c2, r.R).distanceTo(fem) ? c1 : c2;
    const redPt = r.c.clone().addScaledVector(redDir, r.R + 0.004); this.redRim = { pt: redPt, dir: redDir };
    for (let i = 0; i < n; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i); const dA = Math.hypot(x - A.x, y - A.y, z - A.z);
      if (dA > 0.055) continue;
      let best = 0.03 * 0.03; const cx = Math.floor(x / cell), cy = Math.floor(y / cell), cz = Math.floor(z / cell);
      for (let a = -3; a <= 3; a++) for (let b = -3; b <= 3; b++) for (let c = -3; c <= 3; c++) {
        const arr = grid.get(`${cx + a},${cy + b},${cz + c}`); if (!arr) continue;
        for (let k = 0; k < arr.length; k += 3) { const d = (arr[k] - x) ** 2 + (arr[k + 1] - y) ** 2 + (arr[k + 2] - z) ** 2; if (d < best) best = d; }
      }
      let d = Math.sqrt(best);
      const dr = Math.hypot(x - redPt.x, y - redPt.y, z - redPt.z); if (dr < 0.012) d = Math.min(d, 0.004 + dr * 0.3);
      dist[i] = d; attr[i * 2] = d; attr[i * 2 + 1] = THREE.MathUtils.smoothstep(dA, this.L.acet_r * 0.85, this.L.acet_r * 1.02) * (1 - THREE.MathUtils.smoothstep(dA, 0.042, 0.055)); idx.push(i);
    }
    hip.setAttribute('dng', new THREE.BufferAttribute(attr, 2));
    this.danger = { dist, idx, pos: pos.array };
  },

  // labrum, pulvinar
  buildPulvinar() {
    const app = this.app; if (app.anat.items.pulvinar) return;
    const r = this.rim(); const c = this.fossaPoint().addScaledVector(r.n, 0.002);
    const g = new THREE.SphereGeometry(1, 20, 14); const p = g.attributes.position; const t = r.notch.clone(); const b = new THREE.Vector3().crossVectors(r.n, t);
    for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i); const q = c.clone().addScaledVector(t, x * 0.011).addScaledVector(b, y * 0.008).addScaledVector(r.n, z * 0.0035); p.setXYZ(i, q.x, q.y, q.z); }
    g.computeVertexNormals(); g.setAttribute('skw', new THREE.BufferAttribute(new Uint8Array(p.count * 2), 2, true)); g.setAttribute('ins', new THREE.BufferAttribute(new Uint8Array(p.count), 1, true)); g.computeBoundingSphere();
    const m = new THREE.Mesh(g, tissueMaterial('fat', { roughness: 0.5, layerBit: 1024 })); m.name = 'pulvinar'; m.frustumCulled = false; m.userData = { key: 'pulvinar', def: { kind: 'fat', lb: 1024 } };
    app.anat.group.add(m); app.anat.items.pulvinar = m; app.picker.addMesh('pulvinar', m); app.structs && app.structs.apply();
  },
  clearFossa(tipB) {
    const S = this.S; if (S.acet.pulvinarOut) return false;
    if (tipB.distanceTo(this.fossaPoint()) < 0.012) { S.acet.pulvinarOut = true; this.show(['pulvinar', 'teres'], false); this.note('aexpose', 'good', 'Pulvinar and the stump of the ligamentum teres cleared from the cotyloid fossa: you can see its floor.'); return true; }
    return false;
  },

  // ================= B11 reaming by hand =================
  reamFrame(it, d) {
    const S = this.S; const R = S.ream.size / 2000;
    const tipB = this.toBody(d.tip), axB = this.dirToBody(d.ax); const c = tipB.clone().addScaledVector(axB, R);
    // contact: apex and a ring of points on the dome
    const pts = [tipB]; const a = new THREE.Vector3().crossVectors(axB, new THREE.Vector3(0.3, 0.5, 0.8).normalize()).normalize(), b = new THREE.Vector3().crossVectors(axB, a);
    for (let k = 0; k < 8; k++) { const t = k / 8 * Math.PI * 2; pts.push(c.clone().addScaledVector(axB, -R * 0.7).addScaledVector(a, Math.cos(t) * R * 0.71).addScaledVector(b, Math.sin(t) * R * 0.71)); }
    const cutting = pts.some(p => sampleVol(this.vol.hip, p.x, p.y, p.z) < 0 && !this.reamedAt(p));
    const powered = d.isHand ? cutting : d.trigger;
    if (!powered || !cutting) { if (this._reamPending) { this._reamPending = false; this.liveReamCheck(); } return; }
    // grinding: the note rises when the reamer reaches the hard subchondral bone of the floor or the walls
    const hard = pts.some(p => { const sd = sampleVol(this.vol.hip, p.x, p.y, p.z); return sd < 0 && sd > -0.0025; }) ? 1 : 0.3;
    if (this.app.sound) this.app.sound.loop('ream', hard, it); else this.pulseHeld(it, 0.45, 30);
    const last = S.reams[S.reams.length - 1];
    const incl = Math.atan2(-axB.x, -axB.z) * R2D, antev = Math.asin(clamp(-axB.y, -1, 1)) * R2D;
    this._reamPending = true;
    if (!last || last.size !== S.ream.size || last.c.distanceTo(c) > 0.0012 || last.ax.angleTo(axB) > 3 * D2R) {
      const covers = (r) => { const d = r.c.clone().sub(c); const h = d.dot(axB); const rad = Math.sqrt(Math.max(0, d.lengthSq() - h * h)); return h > -(R - r.size / 2000) - 0.0003 && rad <= R - r.size / 2000 + 0.0006 && r.ax.angleTo(axB) < 6 * D2R; };
      S.reams = S.reams.filter(r => !covers(r));
      if (S.reams.length >= 12) S.reams.splice(S.reams.reduce((bi, r, i, a) => r.size < a[bi].size ? i : bi, 0), 1);
      S.reams.push({ size: S.ream.size, c: c.clone(), ax: axB.clone(), incl: Math.round(incl), antev: Math.round(antev), depth: c.x - this.A.x, sup: c.z - this.A.z });
      S.ream.lastUsedSize = S.ream.size; S.ream.incl = Math.round(incl); S.ream.antev = Math.round(antev);
      this.updateSpheres();
      if (!this._reT || performance.now() - this._reT > 400) { this._reT = performance.now(); this.liveReamCheck(); }
    }
  },
  liveReamCheck() {
    const S = this.S; if (!S.reams.length) return;
    const fb = this.evalReam(); const bad = fb.find(f => f.l === 'bad');
    if (bad) this.warnOnce('ream' + bad.t.slice(0, 10), bad.t, 'bad');
    this.results.ream = null; this.setResult('ream', fb);
  },
  nextReamer(delta) {
    const S = this.S; const to = clamp(S.ream.size + delta, Math.min(40, cupRange()[0] - 2), Math.max(66, cupRange()[1]));
    if (Math.abs(to - S.ream.size) > 2) this.warnOnce('skip', 'Go up one reamer size (2 mm) at a time.');
    S.ream.size = to; this.app.instruments.rebuild('reamer'); this.app.ui.render(); this.app.vr && this.app.vr.refresh();
  },

  // ================= B12 cup by hand =================
  cupFrame(it, d) {
    const S = this.S; if (S.cup.done || !S.reams.length) return;
    const R = S.cup.size / 2000; const tipB = this.toBody(d.tip), axB = this.dirToBody(d.ax); const c = tipB.clone().addScaledVector(axB, R);
    const last = S.reams[S.reams.length - 1]; const off = c.clone().sub(last.c); const lateral = off.clone().sub(last.ax.clone().multiplyScalar(off.dot(last.ax))).length();
    S.cup.hold = { c, ax: axB, lateral, depth: off.dot(last.ax) };
    const now = performance.now();
    if (!S.cup.trialDone && lateral < 0.004 && Math.abs(off.dot(last.ax)) < 0.006) {
      this._cupStill = this._cupStill || now; if (now - this._cupStill > 900) { S.cup.trialDone = true; this.trialCupFeedback(axB); }
    } else this._cupStill = null;
  },
  trialCupFeedback(axB) {
    const S = this.S; const incl = Math.atan2(-axB.x, -axB.z) * R2D, antev = Math.asin(clamp(-axB.y, -1, 1)) * R2D; const T = S.targets;
    this.note('cup', Math.abs(incl - T.incl) <= T.tol && Math.abs(antev - T.antev) <= T.tol ? 'good' : 'warn', `Cup sits in the reamed bed at ${incl.toFixed(0)}° inclination, ${antev.toFixed(0)}° anteversion. Hold it there and strike the introducer with the mallet.`);
  },
  cupStrike(speed) {
    const S = this.S, h = S.cup.hold; if (!h) { this.app.ui.toast('Bring the cup into the reamed acetabulum first.'); return; }
    if (h.lateral > 0.005) { this.warnOnce('cupoff', `The cup is ${mm(h.lateral)} mm off the reamed centre. Centre it before you strike.`); return; }
    const axB = h.ax; if (S.cup.lastAx && S.cup.lastAx.angleTo(axB) > 5 * D2R) this.warnOnce('cupmove', 'The introducer moved between blows: the cup can seat tilted. Hold the guide steady.');
    S.cup.lastAx = axB.clone(); S.cup.seat = (S.cup.seat || 0) + clamp(speed / 2.5, 0.25, 0.5);
    S.cup.incl = Math.round(Math.atan2(-axB.x, -axB.z) * R2D); S.cup.antev = Math.round(Math.asin(clamp(-axB.y, -1, 1)) * R2D);
    if (S.cup.seat >= 1) { this.impactCup(); const I = this.app.instruments; I.rebuild('introducer'); I.home(I.byId.introducer); return { pitch: 0.95 }; }
    this.note('cup', 'info', `Cup ${Math.round(S.cup.seat * 100)}% seated. Keep striking along the introducer.`);
    return { pitch: 0.25 + 0.6 * S.cup.seat }; // the note rises as the cup seats against the bone
  },
  // Wasielewski quadrants: line from the ASIS through the acetabular centre, and its perpendicular
  screwQuadrant(dirB) {
    const r = this.rim(); const asis = V3(this.L.ASIS_R).sub(this.cupC || r.c); const a = asis.sub(r.n.clone().multiplyScalar(asis.dot(r.n))).normalize();
    const p = new THREE.Vector3().crossVectors(r.n, a).normalize(); const pp = p.y > 0 ? p : p.negate(); // toward posterior
    const dd = dirB.clone().sub(r.n.clone().multiplyScalar(dirB.dot(r.n))); if (dd.lengthSq() < 1e-8) return 'central';
    const post = dd.dot(pp) > 0, sup = dd.dot(a) > 0;
    return (post ? 'posterior' : 'anterior') + '-' + (sup ? 'superior' : 'inferior');
  },
  screwFrame(it, d) {
    const S = this.S; if (!S.cup.done) return;
    const tipB = this.toBody(d.tip), axB = this.dirToBody(d.ax); const dirIn = axB.clone().negate();
    const inCup = tipB.distanceTo(this.cupC) < S.cup.size / 2000 + 0.002;
    this.showQuadrants(true);
    if (!inCup) { this._scrT = null; return; }
    let go = d.trigger;
    if (d.isHand) { this._scrT = this._scrT || performance.now(); go = performance.now() - this._scrT > 1200; }
    if (!go || (S.cup.screws || []).length >= 3) return;
    if (this._lastScrew && performance.now() - this._lastScrew < 1500) return; this._lastScrew = performance.now(); this._scrT = null;
    const q = this.screwQuadrant(dirIn); S.cup.screws = S.cup.screws || []; S.cup.screws.push({ p: tipB.clone(), d: dirIn.clone(), q });
    this.drawScrews();
    const safe = q.startsWith('posterior');
    this.note('cup', safe ? 'good' : 'bad', safe ? `Screw in the ${q} quadrant: safe${q.endsWith('inferior') ? ', keep it short (sciatic nerve and inferior gluteal vessels)' : ''}.` : `Screw in the ${q} quadrant: unsafe. Anterior screws can injure the external iliac or obturator vessels.`);
    if (!safe) this.app.session && this.app.session.log('error', `Cup screw in the ${q} quadrant`);
  },
  showQuadrants(on) {
    const app = this.app; if (!on) { if (this.quadObj) this.quadObj.visible = false; return; }
    if (!this.cupC) return;
    if (!this.quadObj) {
      const r = this.rim(); const c = this.cupC; const R = this.S.cup.size / 2000 * 0.95;
      const asis = V3(this.L.ASIS_R).sub(c); const a = asis.sub(r.n.clone().multiplyScalar(asis.dot(r.n))).normalize(); const p = new THREE.Vector3().crossVectors(r.n, a).normalize();
      const pts = [], cols = []; const cGood = new THREE.Color(0x56c28b), cBad = new THREE.Color(0xec6a5e);
      for (let k = 0; k < 64; k++) { for (const t of [k / 64, (k + 1) / 64]) { const ang = t * Math.PI * 2; const v = a.clone().multiplyScalar(Math.cos(ang)).addScaledVector(p, Math.sin(ang)); pts.push(c.clone().addScaledVector(v, R).addScaledVector(r.n, -R * 0.15)); const post = v.y > 0; cols.push(post ? cGood : cBad); } }
      for (const v of [a, p]) for (const s of [1, -1]) { pts.push(c.clone().addScaledVector(r.n, -R * 0.15), c.clone().addScaledVector(v, s * R).addScaledVector(r.n, -R * 0.15)); cols.push(new THREE.Color(0xffffff), new THREE.Color(0xffffff)); }
      const g = new THREE.BufferGeometry().setFromPoints(pts); g.setAttribute('color', new THREE.Float32BufferAttribute(cols.flatMap(c => [c.r, c.g, c.b]), 3));
      this.quadObj = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ vertexColors: true, depthTest: false })); this.quadObj.renderOrder = 15; app.patient.add(this.quadObj);
    }
    this.quadObj.visible = true;
  },
  drawScrews() {
    const app = this.app; if (this.screwObj) app.patient.remove(this.screwObj); const g = new THREE.Group();
    for (const s of this.S.cup.screws || []) { const m = new THREE.Mesh(new THREE.CylinderGeometry(0.0032, 0.0014, 0.025, 10), new THREE.MeshStandardMaterial({ color: 0xc8a14a, metalness: 0.8, roughness: 0.35 })); m.position.copy(s.p).addScaledVector(s.d, 0.012); m.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), s.d); g.add(m); }
    this.screwObj = g; app.patient.add(g);
    app.inspect && app.inspect.rebuild();
  },

  // ================= B13 liner =================
  linerFrame(it, d) {
    const S = this.S; if (!S.cup.done || S.liner.done) return;
    const R = S.cup.size / 2000 - 0.0035; const tipB = this.toBody(d.tip), axB = this.dirToBody(d.ax); const c = tipB.clone().addScaledVector(axB, R);
    S.liner.hold = { dist: c.distanceTo(this.cupC), tilt: axB.angleTo(this.cupAx) * R2D };
  },
  linerStrike() {
    const S = this.S, h = S.liner.hold;
    if (!h || h.dist > 0.008) { this.app.ui.toast('Place the liner in the cup first.'); return; }
    if (h.tilt > 10) { this.warnOnce('lintilt', `The liner is tilted ${h.tilt.toFixed(0)}° in the shell. Square it up before impacting, or it will not lock and can dissociate.`, 'bad'); return; }
    this.seatLiner(h.tilt);
  },
  seatLiner(tilt = 0) {
    const S = this.S; S.liner.done = true; S.liner.tilt = tilt; this.placeCup();
    this.syncUsedInstruments();
    this.note('liner', 'good', `Liner seated and locked${tilt > 4 ? ` (${tilt.toFixed(0)}° from square; check the rim is flush all round)` : ''}.`);
  },

  // ================= B15 box chisel =================
  // The box osteotome cuts a 16 x 10 mm box of bone from the lateral part of the cut neck at the piriformis fossa,
  // in line with the femoral canal. Each mallet blow drives it 2-4 mm deeper; when you draw it back out, the box of
  // bone comes out inside it. While you hold it near the femur, two lines show the canal axis (green) and the track
  // of the chisel (white, orange or red), and if the chisel is off-axis a see-through stem shows where the stem would go.
  idealEntry() { // lateral part of the neck cut, at the piriformis fossa
    const c = this.neckPlane(); const sad = this.saddle.clone(); const n = c.n;
    const onCut = sad.clone().sub(n.clone().multiplyScalar(sad.clone().sub(c.p).dot(n)));
    return onCut.addScaledVector(this.saddleN(), 0.004);
  },
  chiselFrame(it, d) {
    const S = this.S; const ch = S.box;
    if (ch.engaged && this.app.instruments.byId.boxchisel === it) {
      // stays in its track; pull it out by drawing your hand back along the axis – the box of bone comes out with it
      const F = ch.frame; const tipF = this.toFemur(d.tip); const back = tipF.clone().sub(ch.entry).dot(F.up);
      if (back - (-ch.depth) > 0.03) { this.withdrawChisel(it); return; }
      this.poseChisel(it);
    }
    this.chiselGuide(it);
  },
  // the chisel sitting in its track at the current depth (in the hand, or left in the bone)
  poseChisel(it) {
    const ch = this.S.box, F = ch.frame, app = this.app; if (!F) return;
    const mF = new THREE.Matrix4().makeBasis(F.x, F.up, F.z).setPosition(ch.entry.clone().addScaledVector(F.up, -ch.depth));
    const o = it.obj;
    if (it.held) { const m = app.femurGroup.matrixWorld.clone().multiply(mF); o.matrix.copy(m); }
    else { if (o.parent !== app.femurGroup) app.femurGroup.attach(o); o.matrix.copy(mF); it.state = 'placed'; it.parentKind = 'femur'; }
    o.matrix.decompose(o.position, o.quaternion, o.scale); o.updateMatrixWorld(true);
  },
  chiselStrike(it, speed) {
    const S = this.S, ch = S.box; const M = this.instFrameFemur(it);
    const tipF = new THREE.Vector3(0, 0, 0).applyMatrix4(M); const upF = new THREE.Vector3(0, 1, 0).transformDirection(M).normalize();
    if (!ch.engaged) {
      const cut = this.neckPlane(); const above = tipF.clone().sub(cut.p).dot(cut.n);
      const again = ch.entry && tipF.distanceTo(ch.entry.clone().addScaledVector(ch.frame.up, -ch.depth)) < 0.006 && upF.angleTo(ch.frame.up) < 8 * D2R;
      if (!again && (!this.S.neck.done || sampleVol(this.vol.femur, tipF.x, tipF.y, tipF.z) > 0.003 || above > 0.008)) { this.app.ui.toast('Put the chisel tip on the cut neck, at the piriformis fossa, before you strike.'); return { pitch: 0.9, miss: true }; }
      if (!again) {
        const x0 = new THREE.Vector3(1, 0, 0).transformDirection(M).normalize(); const z = new THREE.Vector3().crossVectors(x0, upF).normalize(); const x = new THREE.Vector3().crossVectors(upF, z).normalize();
        Object.assign(ch, { entry: tipF.clone(), frame: { up: upF.clone(), x, z }, depth: 0, out: false, strikes: 0 }); this.evalChiselEntry();
      }
      ch.engaged = true; ch.out = false;
    }
    const step = clamp(speed / 2.5, 0.3, 0.55) * 0.008; // 2.4-4.4 mm a blow
    ch.depth = Math.min(0.04, ch.depth + step); ch.strikes = (ch.strikes || 0) + 1; ch.done = ch.depth > 0.015;
    this.applyBox(); this.poseChisel(it); this.updatePlug(it);
    if (ch.depth > 0.03) this.warnOnce('boxdeep', `Box chisel ${mm(ch.depth)} mm deep: too deep. It undermines the greater trochanter and can fracture it.`, 'bad');
    else this.note('box', ch.done ? 'good' : 'info', ch.done ? `Box chisel ${mm(ch.depth)} mm deep: enough. Draw it straight back out – the box of bone comes out with it.` : `Box chisel ${mm(ch.depth)} mm deep. Keep striking in line with the canal (about 20 mm).`);
    return { pitch: clamp(ch.depth / 0.03, 0, 1) * 0.85 }; // the note rises as it goes deeper into denser bone
  },
  withdrawChisel(it) {
    const ch = this.S.box; ch.engaged = false; ch.out = true;
    this.updatePlug(it, true); this.applyBox();
    this.app.sound && this.app.sound.play('snap'); this.pulseHeld(it, 0.6, 60);
    this.note('box', ch.done ? 'good' : 'warn', ch.done ? `Box chisel withdrawn: a ${mm(ch.depth)} mm deep box of bone came out with it. The canal entry is now open in line with the shaft.` : `Box chisel withdrawn after only ${mm(ch.depth)} mm: the lateral neck is not cleared. Put it back in the same track and strike again.`);
  },
  // the box of bone: inside the chisel while it is in the femur, and carried out with it when withdrawn
  updatePlug(it, out) {
    const ch = this.S.box, app = this.app; if (!ch.entry || !ch.frame) return;
    const F = ch.frame; const H = ch.depth + 0.006; const hx = BOX_HX - 0.0006, hz = BOX_HZ - 0.0006;
    if (!this.plug) {
      const mat = boneFaceMaterial(this.texF, this.vol.femur); mat.userData.U.uLTz.value = this.LT.z;
      this.plugFrame = new THREE.Group(); this.plugFrame.matrixAutoUpdate = false;
      this.plug = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), mat); this.plug.matrixAutoUpdate = false; this.plugFrame.add(this.plug); bindFace(this.plug, this.plugFrame);
    }
    const U = this.plug.material.userData.U; const np = this.neckPlane(); U.uClipOn.value = 1; U.uClipP.value.copy(np.p); U.uClipN.value.copy(np.n).negate();
    this.plug.matrix.makeBasis(F.x, F.up, F.z).setPosition(ch.entry.clone().addScaledVector(F.up, 0.006 - H / 2)).multiply(new THREE.Matrix4().makeScale(hx * 2, H, hz * 2));
    if (out && it) { // fix the plug inside the chisel blade: femur rest frame as seen from the chisel sitting in its track
      const mF = new THREE.Matrix4().makeBasis(F.x, F.up, F.z).setPosition(ch.entry.clone().addScaledVector(F.up, -ch.depth));
      it.obj.add(this.plugFrame); this.plugFrame.matrix.copy(mF.invert());
    } else if (!out && this.plugFrame.parent !== app.femurGroup) { app.femurGroup.add(this.plugFrame); this.plugFrame.matrix.identity(); }
    this.plugFrame.visible = true; this.plugFrame.matrixWorldNeedsUpdate = true;
  },
  removePlug() { if (this.plugFrame && this.plugFrame.parent) this.plugFrame.parent.remove(this.plugFrame); if (this.boxWalls) this.boxWalls.visible = false; },
  applyBox() {
    const ch = this.S.box; if (!ch.entry) return; const F = ch.frame;
    const Mbox = new THREE.Matrix4().makeBasis(F.x, F.up, F.z).setPosition(ch.entry).invert();
    for (const U of [this.mat('femur'), this.faceMat.userData.U, this.face2Mat.userData.U]) { U.uBoxOn.value = 1; U.uBoxM.value.copy(Mbox); U.uBoxH.value.set(BOX_HX, ch.depth, BOX_HZ); }
    // the walls and floor of the hole, in cancellous bone (shown once the chisel is out)
    if (!this.boxWalls) {
      const mat = boneFaceMaterial(this.texF, this.vol.femur); mat.userData.U.uLTz.value = this.LT.z;
      const FU = this.mat('femur'); for (const k of ['uCylOn', 'uCylA', 'uCylB', 'uCylR', 'uCavOn', 'uCavM', 'uCavA', 'uCavB']) if (FU[k] && mat.userData.U[k]) mat.userData.U[k] = FU[k];
      const g = new THREE.BoxGeometry(1, 1, 1); const idx = Array.from(g.index.array); g.setIndex(idx.slice(0, 12).concat(idx.slice(18))); // no top face
      this.boxWalls = new THREE.Mesh(g, mat); this.boxWalls.matrixAutoUpdate = false; this.app.femurGroup.add(this.boxWalls); bindFace(this.boxWalls, () => this.app.femurGroup);
    }
    const U = this.boxWalls.material.userData.U; const np = this.neckPlane(); U.uClipOn.value = 1; U.uClipP.value.copy(np.p); U.uClipN.value.copy(np.n).negate();
    const H = ch.depth + 0.004;
    this.boxWalls.matrix.makeBasis(F.x, F.up, F.z).setPosition(ch.entry.clone().addScaledVector(F.up, 0.004 - H / 2)).multiply(new THREE.Matrix4().makeScale(BOX_HX * 2 + 0.0004, H + 0.0002, BOX_HZ * 2 + 0.0004));
    this.boxWalls.visible = !ch.engaged && ch.depth > 0.001;
  },
  // where the stem would go if the canal is opened along this chisel track: varus/valgus, tip position, leg length and offset
  chiselPrediction(entry, up) {
    const S = this.S; const E = this.idealEntry(); const ca = this.canalD; const med = this.saddleN();
    const medOff = entry.clone().sub(E).dot(med); // + = medial of the ideal entry
    const vv = Math.atan2(up.dot(med), up.dot(ca)) * R2D; // + = handle toward medial = tip lateral = varus
    const ap = new THREE.Vector3().crossVectors(ca, med).normalize(); const fl = Math.atan2(up.dot(ap), up.dot(ca)) * R2D;
    const varus = clamp(vv + Math.max(0, medOff * 1000) * 0.5, -12, 15); // a medial entry adds varus too
    const sz = stemSize(this.plan.stem); const tip = Math.tan(varus * D2R) * sz.L * 500; // the stem tilts about its middle
    // the ideal stem (seated in line with the canal) and the stem as this track would place it: how far its head centre moves
    const fi = this.fitBroachFull(sz, S.targets.version, 0, 0, 0), fp = this.fitBroachFull(sz, S.targets.version, varus, clamp(fl, -8, 8), clamp(-medOff, -0.006, 0.006));
    const hc = headCentreStem(sz, false, 0).centre; const hi = hc.clone().applyMatrix4(fi.M), hp = hc.clone().applyMatrix4(fp.M);
    const lld = (hp.z - hi.z) * 1000, off = (hp.x - hi.x) * 1000; this._predM = fp.M; this._predSz = sz; this._predFit = fp;
    return { vv, fl, medOff: medOff * 1000, varus, tip, lld, off };
  },
  chiselGuide(it) {
    const app = this.app, S = this.S, ch = S.box; if (!S.neck.done) return;
    const M = this.instFrameFemur(it); const tipF = new THREE.Vector3(0, 0, 0).applyMatrix4(M); const upF = new THREE.Vector3(0, 1, 0).transformDirection(M).normalize();
    const entry = ch.engaged ? ch.entry : tipF, up = ch.engaged ? ch.frame.up : upF;
    const near = ch.engaged || tipF.distanceTo(this.idealEntry()) < 0.06;
    if (!this.chGuide) {
      const g = new THREE.Group(); g.matrixAutoUpdate = false;
      const line = (c) => { const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, -1, 0)]), new THREE.LineBasicMaterial({ color: c, depthTest: false, transparent: true })); l.renderOrder = 30; l.matrixAutoUpdate = false; return l; };
      this.chGuide = { g, canal: line(0x56c28b), track: line(0xffffff), stem: null };
      g.add(this.chGuide.canal, this.chGuide.track); app.femurGroup.add(g);
    }
    const G2 = this.chGuide; G2.g.visible = near;
    if (!near) { if (G2.stem) G2.stem.visible = false; return; }
    const setLine = (l, p, dir, len) => { const y = dir.clone().negate(); const x = new THREE.Vector3().crossVectors(y, Math.abs(y.x) < 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 0, 1)).normalize(); const z = new THREE.Vector3().crossVectors(x, y); l.matrix.makeBasis(x.multiplyScalar(len), y.clone().multiplyScalar(-len), z).setPosition(p); };
    setLine(G2.canal, this.idealEntry(), this.canalD, 0.15);
    setLine(G2.track, entry, up, 0.15);
    const now = performance.now();
    if (!this._predT || now - this._predT > 300) {
      this._predT = now; const pr = this.chiselPrediction(entry, up); ch.pred = pr;
      const bad = Math.abs(pr.varus) > 6 || Math.abs(pr.medOff) > 6, warn = Math.abs(pr.varus) > 3 || Math.abs(pr.medOff) > 4 || Math.abs(pr.fl) > 6;
      G2.track.material.color.set(bad ? 0xec6a5e : warn ? 0xe8b04a : 0xffffff);
      // a see-through stem where this track would put it
      if (warn && this._predM) {
        if (!G2.stem || G2.stemK !== this._predSz.k) { if (G2.stem) app.femurGroup.remove(G2.stem); G2.stem = stemMesh(this._predSz, false, 0, 0, { broach: true }); G2.stemK = this._predSz.k; G2.stem.traverse(m => { if (m.isMesh) { m.material = new THREE.MeshBasicMaterial({ color: 0xe8b04a, transparent: true, opacity: 0.3, depthTest: false }); m.renderOrder = 29; } }); G2.stem.matrixAutoUpdate = false; app.femurGroup.add(G2.stem); }
        G2.stem.matrix.copy(this._predM); G2.stem.visible = true;
      } else if (G2.stem) G2.stem.visible = false;
    }
  },
  chiselLines(it) {
    const ch = this.S.box; const pr = ch.pred; const out = [];
    out.push(ch.engaged ? `Depth ${mm(ch.depth)} mm (aim about 20)` : ch.out ? `Box of bone out (${mm(ch.depth)} mm)` : 'Tip on the lateral cut neck, then strike');
    if (pr) {
      const al = Math.abs(pr.vv) < 3 && Math.abs(pr.fl) < 5 ? 'in line with the canal' : `${Math.abs(pr.vv).toFixed(0)}° ${pr.vv > 0 ? 'varus' : 'valgus'}${Math.abs(pr.fl) >= 5 ? `, ${Math.abs(pr.fl).toFixed(0)}° ${pr.fl > 0 ? 'flexed' : 'extended'}` : ''}`;
      out.push(`Track: ${al}${Math.abs(pr.medOff) > 3 ? `, entry ${Math.abs(pr.medOff).toFixed(0)} mm ${pr.medOff > 0 ? 'medial' : 'lateral'}` : ''}`);
      if (Math.abs(pr.varus) > 3) out.push(`Stem would sit ${Math.abs(pr.varus).toFixed(0)}° ${pr.varus > 0 ? 'varus' : 'valgus'}: tip ${Math.abs(pr.tip).toFixed(0)} mm toward the ${pr.varus > 0 ? 'lateral' : 'medial'} cortex, leg ${pr.lld >= 0 ? '+' : ''}${pr.lld.toFixed(0)} mm, offset ${pr.off >= 0 ? '+' : ''}${pr.off.toFixed(0)} mm`);
    }
    return out;
  },
  evalChiselEntry() {
    const ch = this.S.box; const pr = this.chiselPrediction(ch.entry, ch.frame.up); ch.pred = pr;
    const fb = [];
    if (pr.medOff > 6) fb.push({ l: 'bad', t: `Entry ${pr.medOff.toFixed(0)} mm too medial: the stem will follow it into varus. Start at the piriformis fossa, against the trochanter.` });
    else fb.push({ l: 'good', t: 'Entry at the lateral neck, at the piriformis fossa.' });
    const E = this.idealEntry(); const ap = new THREE.Vector3().crossVectors(this.canalD, this.saddleN()).normalize(); const apOff = ch.entry.clone().sub(E).dot(ap);
    if (Math.abs(apOff) > 0.005) fb.push({ l: 'warn', t: `Entry ${mm(Math.abs(apOff))} mm too ${apOff > 0 ? 'posterior' : 'anterior'}.` });
    if (Math.abs(pr.vv) > 6) fb.push({ l: 'bad', t: `Chisel ${Math.abs(pr.vv).toFixed(0)}° ${pr.vv > 0 ? 'varus' : 'valgus'} to the canal. The stem would follow: ${Math.abs(pr.varus).toFixed(0)}° ${pr.varus > 0 ? 'varus' : 'valgus'}, tip ${Math.abs(pr.tip).toFixed(0)} mm toward the ${pr.varus > 0 ? 'lateral' : 'medial'} cortex, leg ${pr.lld >= 0 ? '+' : ''}${pr.lld.toFixed(0)} mm and offset ${pr.off >= 0 ? '+' : ''}${pr.off.toFixed(0)} mm. Withdraw and line it up with the shaft and the knee.` });
    else if (Math.abs(pr.vv) > 3) fb.push({ l: 'warn', t: `Chisel ${Math.abs(pr.vv).toFixed(0)}° ${pr.vv > 0 ? 'varus' : 'valgus'} to the canal (leg ${pr.lld >= 0 ? '+' : ''}${pr.lld.toFixed(0)} mm, offset ${pr.off >= 0 ? '+' : ''}${pr.off.toFixed(0)} mm if the stem follows).` });
    else fb.push({ l: 'good', t: `Chisel in line with the canal (${Math.abs(pr.vv).toFixed(0)}°).` });
    if (Math.abs(pr.fl) > 6) fb.push({ l: 'warn', t: `Chisel ${Math.abs(pr.fl).toFixed(0)}° ${pr.fl > 0 ? 'flexed' : 'extended'}: the stem tip would head for the ${pr.fl > 0 ? 'anterior' : 'posterior'} cortex.` });
    this.setResult('box', fb);
  },

  // ================= B16 canal finder =================
  awlFrame(it, d) {
    const S = this.S, cn = S.canal; if (!S.neck.done) return;
    const tipF = this.toFemur(d.tip); const axF = this.dirToFemur(d.ax);
    const below = tipF.clone().sub(this.neckPlane().p).dot(this.neckPlane().n) < 0;
    const sd = sampleVol(this.vol.femur, tipF.x, tipF.y, tipF.z);
    if (!cn.entry) { if (below && sd < 0 && !this.removedFem(tipF)) { cn.entry = tipF.clone(); this.evalAwlEntry(axF); } else return; }
    const depth = cn.entry.clone().sub(tipF).dot(axF);
    if (depth > (cn.depth || 0)) { cn.depth = depth; cn.tip = tipF.clone(); cn.dir = axF.clone().negate(); this.applyCanalHole(); }
    const ct = this.cortexAt(tipF);
    if (depth > 0.02 && sd > -0.0005) { if (!cn.perf) { cn.perf = true; this.warnOnce('perf', 'The canal finder has gone through the cortex: cortical perforation. Withdraw and redirect along the canal.', 'bad'); } }
    else if (depth > 0.015 && sd > -ct - 0.0005) this.warnOnce('cortex', 'Tip against the inner cortex: redirect along the canal.');
    if (depth > 0.06 && !cn.done) { cn.done = true; this.note('canal', cn.perf ? 'bad' : 'good', cn.perf ? 'Canal opened, but with a perforation.' : `Canal opened ${mm(depth)} mm along the femoral canal.`); }
  },
  cortexAt(q) { return cortexT(q, this.LT.z); },
  evalAwlEntry(axF) {
    const cn = this.S.canal; const E = this.idealEntry(); const off = cn.entry.clone().sub(E); const med = off.dot(this.saddleN());
    const a = axF.clone().negate(); const vv = Math.atan2(-a.dot(this.saddleN()), -a.dot(this.canalD)) * R2D;
    const fb = [];
    if (med > 0.005) fb.push({ l: 'bad', t: `Canal entry ${mm(med)} mm too medial: varus entry.` }); else fb.push({ l: 'good', t: 'Canal entry lateral, in line with the canal.' });
    if (Math.abs(vv) > 6) fb.push({ l: 'warn', t: `Canal finder ${Math.abs(vv).toFixed(0)}° from the canal axis (${vv > 0 ? 'varus' : 'valgus'}).` });
    this.setResult('canal', fb);
  },
  applyCanalHole() {
    const cn = this.S.canal; for (const U of [this.mat('femur'), this.faceMat.userData.U]) { U.uCylOn.value = 1; U.uCylA.value.copy(cn.entry); U.uCylB.value.copy(cn.tip); U.uCylR.value = 0.0045; }
  },

  // ================= B17 broaching by hand =================
  broachAxesFromHand(it) { // femur frame of the held broach: up = its axis, med = its medial side
    const M = this.instFrameFemur(it); const up = new THREE.Vector3(0, 1, 0).transformDirection(M).normalize(); const med = new THREE.Vector3(1, 0, 0).transformDirection(M).normalize();
    const tip = new THREE.Vector3(0, 0, 0).applyMatrix4(M); return { up, med, tip };
  },
  anglesOf(up, med) { // version, varus, flexion relative to the canal
    const ca = this.canalD; const pc = this.pcAxis.clone().sub(ca.clone().multiplyScalar(this.pcAxis.dot(ca))).normalize(); const ap = new THREE.Vector3().crossVectors(pc, ca).normalize();
    const varus = Math.atan2(up.dot(pc), up.dot(ca)) * R2D; const flex = Math.atan2(up.dot(ap), up.dot(ca)) * R2D;
    const m = med.clone().sub(up.clone().multiplyScalar(med.dot(up))).normalize(); const pcu = pc.clone().sub(up.clone().multiplyScalar(pc.dot(up))).normalize();
    const version = Math.atan2(new THREE.Vector3().crossVectors(m, pcu).dot(up), pcu.dot(m)) * R2D;
    return { version, varus, flex };
  },
  bhTip(bh, dd) { return bh.ref.clone().addScaledVector(bh.up, -dd - bh.L); },
  broachFrame(it, d) {
    const S = this.S, bh = S.bh; if (!bh || !bh.engaged) return;
    const sz = stemSize(S.broach.size);
    const tipF = this.toFemur(d.tip); const back = tipF.clone().sub(this.bhTip(bh, bh.depth)).dot(bh.up);
    if (back > 0.04) { bh.engaged = false; this.note('broach', 'info', 'Broach withdrawn.'); return; }
    const Mf = stemFrame(bh.up, bh.med, bh.ref.clone().addScaledVector(bh.up, -bh.depth));
    const m = this.app.femurGroup.matrixWorld.clone().multiply(Mf).multiply(new THREE.Matrix4().makeTranslation(0, -sz.L, 0));
    it.obj.matrix.copy(m); it.obj.matrix.decompose(it.obj.position, it.obj.quaternion, it.obj.scale);
  },
  // the track prepared by the box chisel and canal finder: the broach follows it (within about 2°)
  trackAngles() {
    const S = this.S; let up = null;
    if (S.canal && S.canal.dir && S.canal.depth > 0.02) up = S.canal.dir.clone().negate();
    else if (S.box && S.box.frame && S.box.depth > 0.005) up = S.box.frame.up.clone();
    if (!up) return { varus: 0, flex: 0 };
    const pc = this.pcAxis.clone(); const a = this.anglesOf(up.normalize(), pc.sub(up.clone().multiplyScalar(pc.dot(up))).normalize());
    const box = S.box && S.box.pred; const extra = box ? Math.max(0, box.medOff) * 0.5 : 0; // a medial box entry forces varus
    return { varus: a.varus + extra, flex: a.flex };
  },
  broachStrike(it, speed) {
    const S = this.S; const sz = stemSize(S.broach.size);
    if (!S.canal.done && !S.canal.entry) { this.app.ui.toast('Open the canal first (box chisel and canal finder).'); return { miss: true }; }
    let bh = S.bh;
    if (!bh || !bh.engaged || bh.size !== S.broach.size) {
      const h = this.broachAxesFromHand(it);
      const tipBelow = h.tip.clone().sub(this.neckPlane().p).dot(this.neckPlane().n) < 0.004;
      const nearCanal = (() => { const t = h.tip.clone().sub(this.canalP); return t.sub(this.canalD.clone().multiplyScalar(t.dot(this.canalD))).length(); })();
      if (!tipBelow || nearCanal > 0.014) { this.app.ui.toast('Put the broach tip into the opened canal, in line with the femur, before you strike.'); return { miss: true }; }
      const t = this.LT.clone().sub(this.canalP).dot(this.canalD); const lvl = this.canalP.clone().addScaledVector(this.canalD, t + 0.015);
      const med0 = h.med.clone().sub(h.up.clone().multiplyScalar(h.med.dot(h.up))).normalize();
      const refH = h.tip.clone().addScaledVector(h.up, lvl.clone().sub(h.tip).dot(h.up));
      const lat = clamp(-refH.clone().sub(lvl).dot(med0), -0.006, 0.006);
      // the hand sets version; varus/valgus and flexion follow the prepared track, within about 2° of the hand
      const ang = this.anglesOf(h.up, med0); const tr = this.trackAngles();
      const varus = tr.varus + clamp(ang.varus - tr.varus, -2, 2), flex = tr.flex + clamp(ang.flex - tr.flex, -2, 2);
      const fit = this.fitBroachFull(sz, ang.version, varus, flex, lat);
      const up = fit.up.clone(), med = fit.med.clone(); const O = new THREE.Vector3().setFromMatrixPosition(fit.M);
      const ref = O.clone().addScaledVector(up, fit.d); // so that ref - up * fit.d is the seated shoulder
      const shoulder0 = h.tip.clone().addScaledVector(h.up, sz.L); const d0 = Math.min(fit.d - 0.004, ref.clone().sub(shoulder0).dot(up));
      bh = S.bh = { engaged: true, up, med, ref, depth: d0, size: S.broach.size, strikes: 0, lat, L: sz.L, fit };
      S.broach.version = Math.round(ang.version); S.broach.varus = Math.round(varus); S.broach.flex = Math.round(flex); S.broach.lat = lat;
      if (Math.abs(ang.varus - tr.varus) > 4) this.note('broach', 'info', `Your hand is ${Math.abs(ang.varus - tr.varus).toFixed(0)}° off the prepared track; the broach follows the track that the box chisel and canal finder made.`);
    }
    const fit = bh.fit;
    bh.strikes++;
    const step = clamp(speed / 2.5, 0.35, 0.6) * 0.012;
    if (bh.depth >= fit.d - 0.0005 && fit.seated) {
      bh.extra = (bh.extra || 0) + 1;
      const toCut = this.shoulderToCut(fit.M, sz);
      if (toCut > 0.004 && bh.extra >= 2) { this.warnOnce('crack', 'Calcar crack: the broach is too big and you kept striking it proud of the cut. Listen: the note of the blows changed suddenly. Stop, check for a fracture and consider a cerclage wire.', 'bad'); bh.cracked = true; return { pitch: 0.35, crack: true }; }
      this.note('broach', 'info', 'The broach no longer advances: the blows all sound the same now. It is stable.');
      return { pitch: 0.95 }; // fully seated: every blow has the same high, solid note
    }
    bh.depth = Math.min(bh.depth + step, fit.d);
    const prog = clamp(1 - (fit.d - bh.depth) / 0.03, 0, 1);
    if (bh.depth >= fit.d - 0.0005 || !fit.seated && bh.depth > 0.04) { this.seatBroachHand(fit, sz); return { pitch: 0.9 }; }
    this.note('broach', 'info', `${stemLabel(sz.k)} broach: advancing.`);
    return { pitch: 0.2 + 0.6 * prog };
  },
  seatBroachHand(fit, sz) {
    const S = this.S; S.broach.useHand = true; S.broach.handFit = fit; S.broach.size = sz.k; this.placeBroach(true, fit);
    const it = this.app.instruments.byId.broach; if (this.app.vr) { /* the instrument stays where it is, in the canal */ }
  },
  // ================= B18 calcar =================
  planeCalcar() { const S = this.S; if (!S.broach.done) { this.app.ui.toast('Seat a broach first.'); return; } S.calcar.done = true; const above = S.broach.toCut < 0 ? -S.broach.toCut : 0; this.note('calcar', 'good', `Calcar planed flush with the broach${above > 0.001 ? `: ${mm(above)} mm of bone removed` : ''}.`); },

  // ================= B19/B20 reduction by hand =================
  reduceByHand(info) {
    const S = this.S, st = this.steps[this.cur]; const p = this.app.rig.pose;
    if (info && info.end > 0.02) this._tractT = performance.now(); // pulling the leg beyond where it can go = traction
    const ready = st.id === 'trial' ? S.trial.onTrunnion && !S.trial.reduced : st.id === 'final' ? S.fin.head && !S.fin.reduced : false;
    if (ready && p.rot > 45) this._armed = true; // the head is out, over the posterior rim
    if (ready && p.flex < 55 && p.rot < 40 && (this._armed || info?.panel)) {
      this._armed = false;
      const traction = this._tractT && performance.now() - this._tractT < 2000;
      if (st.id === 'trial') this.reduceTrial(true, true, traction); else this.reduceFinal(true);
      this.pulseAll(0.9, 120);
    }
    if ((st.id === 'trial' && S.trial.reduced) || (st.id === 'final' && S.fin.reduced)) this.liveStability();
  },
  // ================= more by-hand actions and their panel backups =================
  // neck cut guide: its lower edge marks the cut line; the plane through that edge, perpendicular to the plate
  guideFrame(it, d) {
    const S = this.S; if (S.neck.done) return;
    const M = this.instFrameFemur(it); const p = new THREE.Vector3(0, 0, 0).applyMatrix4(M); let n = new THREE.Vector3(0, 1, 0).transformDirection(M).normalize();
    if (n.dot(this.neckAx) < 0) n.negate();
    const nearNeck = p.distanceTo(this.neckCentre()) < 0.045;
    const f = this.neckFromPlane(p, n); this._guide = { p, n, ...f, nearNeck };
    const still = this._gPrev && this._gPrev.distanceTo(p) < 0.0015; this._gPrev = p.clone();
    this._gStill = still ? (this._gStill || 0) + d.dt : 0;
    if (nearNeck && (d.trigger || (d.isHand && this._gStill > 1.0))) {
      if (!this._gMarkT || performance.now() - this._gMarkT > 1500) {
        this._gMarkT = performance.now(); this._gStill = 0;
        S.neck.level = f.level; S.neck.angle = Math.round(f.angle); S.neck.mark = { p: p.clone(), n: n.clone() };
        this.placeSaw(true); this.pulseHeld(it, 0.5, 60);
        const T = S.targets.neckLevel; const err = f.level - T;
        this.note('neck', Math.abs(err) <= 0.003 ? 'good' : 'warn', `Cut line marked ${mm(f.level)} mm above the lesser trochanter (target ${mm(T)} mm), ${f.angle.toFixed(0)}° to the shaft${f.tilt > 8 ? `, tilted ${f.tilt.toFixed(0)}° front-to-back` : ''}.`);
      }
    }
  },
  protectedNeck() { // a Hohmann or skid near the neck shields the soft tissues and the sciatic nerve from the saw
    const I = this.app.instruments; const c = this.neckCentre().applyMatrix4(this.app.rig.Mfem);
    return I.items.some(x => (x.kind === 'hohmann' || x.kind === 'skid') && x.state === 'placed' && this.toBody(I.tipWorld(x)).distanceTo(c) < 0.05);
  },
  // labrum: bites with the rongeur (or a blade) around the rim
  biteLabrum(tipB) {
    const S = this.S, r = this.rim(); if (S.acet.labrumOut) return false;
    const rel = tipB.clone().sub(r.c); const h = rel.dot(r.n); const inPl = rel.clone().sub(r.n.clone().multiplyScalar(h));
    if (Math.abs(inPl.length() - r.R) > 0.009 || Math.abs(h) > 0.012) return false;
    const ang = Math.atan2(inPl.dot(r.v), inPl.dot(r.u)); const bin = ((Math.floor((ang + Math.PI) / (Math.PI * 2) * 12) % 12) + 12) % 12;
    const bins = S.acet.bins || (S.acet.bins = []); if (bins.includes(bin)) return false;
    bins.push(bin); S.acet.bites.push(tipB.clone()); this.applyLabrumBites();
    const nAng = Math.atan2(r.notch.dot(r.v), r.notch.dot(r.u)); const nBin = ((Math.floor((nAng + Math.PI) / (Math.PI * 2) * 12) % 12) + 12) % 12;
    const need = [...Array(12).keys()].filter(b => b !== nBin);
    if (need.every(b => bins.includes(b))) this.excise();
    else this.note('aexpose', 'info', `Labrum: ${bins.length} of 11 sections excised.`);
    return true;
  },
  applyLabrumBites() {
    const U = this.mat('labrum'); const B = this.S.acet.bites.slice(-12);
    for (let i = 0; i < 12; i++) if (i < B.length) { U.uSph.value[i].set(B[i].x, B[i].y, B[i].z, 0.012); U.uSphA.value[i].set(0, 0, 0); }
    U.uSphN.value = B.length; this.app.tissueChanged();
  },
  excise() {
    const S = this.S; S.acet.labrumOut = true; this.show(['labrum'], false);
    this.note('aexpose', 'good', 'Labrum excised all round: you can see the true bony rim. Leave the transverse acetabular ligament: it guides cup depth and version.');
  },
  // screws from the panel, aimed at the centre of a quadrant
  addScrewQuadrant(q) {
    const S = this.S; if (!S.cup.done) { this.app.ui.toast('Impact the cup first.'); return; }
    const r = this.rim(); const asis = V3(this.L.ASIS_R).sub(this.cupC); const a = asis.sub(r.n.clone().multiplyScalar(asis.dot(r.n))).normalize();
    let p = new THREE.Vector3().crossVectors(r.n, a).normalize(); if (p.y < 0) p.negate();
    const sup = q.endsWith('superior') ? 1 : -1, post = q.startsWith('posterior') ? 1 : -1;
    const lat = a.clone().multiplyScalar(sup).addScaledVector(p, post).normalize();
    const dir = r.n.clone().negate().multiplyScalar(0.75).addScaledVector(lat, 0.66).normalize();
    const R0 = S.cup.size / 2000; const tip = this.cupC.clone().addScaledVector(dir, R0 * 0.9);
    const qq = this.screwQuadrant(dir); S.cup.screws = S.cup.screws || []; if (S.cup.screws.length >= 3) { this.app.ui.toast('Three screws are enough.'); return; }
    S.cup.screws.push({ p: tip, d: dir, q: qq }); this.drawScrews(); this.showQuadrants(true);
    const safe = qq.startsWith('posterior');
    this.note('cup', safe ? 'good' : 'bad', safe ? `Screw in the ${qq} quadrant: safe${qq.endsWith('inferior') ? ', keep it short (sciatic nerve and inferior gluteal vessels)' : ''}.` : `Screw in the ${qq} quadrant: unsafe. Anterior screws can injure the external iliac or obturator vessels.`);
    if (!safe) this.app.session && this.app.session.log('error', `Cup screw in the ${qq} quadrant`);
  },
  // femoral steps for the panel
  boxForMe() {
    const S = this.S; const E = this.idealEntry(); const up = this.canalD.clone(); const x = this.saddleN().clone().sub(up.clone().multiplyScalar(this.saddleN().dot(up))).normalize(); const z = new THREE.Vector3().crossVectors(x, up).normalize();
    Object.assign(S.box, { engaged: false, entry: E, frame: { up, x, z }, depth: 0.02, done: true, out: true }); this.applyBox(); this.evalChiselEntry();
  },
  canalForMe() {
    const S = this.S; const E = (S.box.entry || this.idealEntry()).clone(); const dir = this.canalD.clone().negate();
    Object.assign(S.canal, { entry: E, tip: E.clone().addScaledVector(dir, 0.08), dir, depth: 0.08, done: true, perf: false }); this.applyCanalHole();
    this.setResult('canal', [{ l: 'good', t: 'Canal opened along its axis from a lateral entry.' }]);
  },
  // final stem and head by hand
  stemFinalStrike(it, speed) {
    const S = this.S, fin = S.fin; if (fin.stem) { this.app.ui.toast('The stem is already seated.'); return; }
    const h = this.broachAxesFromHand(it);
    const rad = (() => { const t = h.tip.clone().sub(this.canalP); return t.sub(this.canalD.clone().multiplyScalar(t.dot(this.canalD))).length(); })();
    if (rad > 0.012 || h.tip.clone().sub(this.neckPlane().p).dot(this.neckPlane().n) > 0.004) { this.app.ui.toast('Put the stem tip into the prepared canal before you strike.'); return; }
    const ang = this.anglesOf(h.up, h.med.clone().sub(h.up.clone().multiplyScalar(h.med.dot(h.up))).normalize());
    fin.stemSeat += clamp(speed / 2.5, 0.25, 0.5);
    if (Math.abs(ang.version - S.broach.version) > 8) this.warnOnce('stemver', `The stem is ${Math.abs(ang.version - S.broach.version).toFixed(0)}° away from the broach version. It will follow the broached track, but forcing a different version can fracture the calcar.`);
    if (fin.stemSeat >= 1) { this.seatFinalStem(); return { pitch: 0.95 }; }
    this.note('final', 'info', `Stem ${Math.round(fin.stemSeat * 100)}% seated. Keep striking along the stem.`);
    return { pitch: 0.25 + 0.6 * fin.stemSeat };
  },
  seatFinalStem() {
    const S = this.S; S.fin.stem = true; S.fin.stemSeat = 1; this.showFinalStem(); this.syncUsedInstruments();
    const I = this.app.instruments; for (const id of ['broach', 'trialhead']) { const it = I.byId[id]; if (it && !it.held && it.state !== 'tray') I.home(it, false); }
    this.note('final', 'good', `Final ${stemLabel(S.broach.size)} stem seated at the level of the last broach.`);
  },
  trunnionWorld() { // where the head goes on the stem, world frame
    const S = this.S; const nk = headCentreStem(S.broach.sz || stemSize(S.broach.size), S.trial.high, S.trial.headLen);
    return nk.centre.clone().applyMatrix4(this.stemM()).applyMatrix4(this.app.rig.Mfem).applyMatrix4(this.app.patient.matrixWorld);
  },
  headOnTrunnion(it) { const I = this.app.instruments; const c = I.tipWorld(it).addScaledVector(I.axisWorld(it), (this.S.trial.headD / 2000)); return c.distanceTo(this.trunnionWorld()) < 0.03; },
  dislocateTrial() {
    const S = this.S, app = this.app; if (!S.trial.reduced) return;
    S.trial.reduced = false; S.fin.reduced = false; app.rig.headF.copy(this.H); app.rig.joint.copy(this.H);
    this.animatePose({ flex: 85, add: 10, rot: 88, knee: 90, shift: FEM_SHIFT.clone() }, 0.9);
    this.note(this.steps[this.cur].id, 'info', 'Hip dislocated again for the next step.');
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
  pulseAll(s, ms) { const vr = this.app.vr; if (vr) for (const sl of vr.slots) if (vr.hold[sl.i]) sl.pulse(s, ms); },
  liveStability() {
    const S = this.S; const p = this.app.rig.pose; const key = `${Math.round(p.flex / 2)},${Math.round(p.add / 2)},${Math.round(p.rot / 2)}`; if (key === this._stKey) return; this._stKey = key; // only when the leg has moved
    const what = this.impingeAt(p);
    const kind = p.flex > 60 && p.rot > 0 ? 'post' : p.flex < 15 && p.rot < 0 ? 'ant' : null;
    S.stabHand = S.stabHand || { post: { max: 0 }, ant: { max: 0 } };
    if (kind) {
      const r = S.stabHand[kind]; const ang = Math.abs(p.rot); r.max = Math.max(r.max, ang);
      if (what && !r.impAt) { r.impAt = Math.round(ang); r.what = what; this.note(this.steps[this.cur].id, 'info', `${kind === 'post' ? 'Posterior' : 'Anterior'} test by hand: ${what === 'bone' ? 'bone' : 'neck-on-rim'} impingement at ${r.impAt}° ${kind === 'post' ? 'internal' : 'external'} rotation.`); this.pulseAll(0.6, 60); }
      const reserve = 8 + clamp(S.tension || 0, 0, 8) * 0.8 + (S.repaired ? 6 : 0);
      if (r.impAt && ang > r.impAt + reserve && !r.disAt) {
        r.disAt = Math.round(ang); S.stab = S.stab || {}; S.stab[kind] = { impAt: r.impAt, disAt: r.disAt, imp: r.what };
        const lvl = r.disAt >= (kind === 'post' ? 40 : 35) ? 'good' : r.disAt >= (kind === 'post' ? 25 : 20) ? 'warn' : 'bad';
        this.note(this.steps[this.cur].id, lvl, `${kind === 'post' ? 'Posterior' : 'Anterior'} test by hand: the hip dislocates at ${r.disAt}°.`);
        this.app.ui.toast('The hip dislocated. Bring the leg back to neutral; it reduces.'); this.pulseAll(1, 200);
      }
    }
  },
};
