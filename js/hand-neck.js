// Neck cut by hand (B8) with the saw held in its kerf, the neck cut guide, and the cut head (B9; the corkscrew is in corkscrew.js).
// Part of HAND (hand.js); methods of Procedure.
import * as THREE from 'three';
import { sampleVol } from './assets.js';
import { tissueMaterial, boneFaceMaterial, bindFace, KERF_W } from './mats.js';

const V3 = (a) => new THREE.Vector3(a[0], a[1], a[2]);
const R2D = 180 / Math.PI;
const mm = (m) => (m * 1000).toFixed(0);
const _m = new THREE.Matrix4();
const LATE_RECUT = ['head', 'fempos', 'box', 'canal', 'broach', 'calcar', 'trial']; // steps where the neck can be cut again (lower)

export const HAND_NECK = {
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
  // the neck can be cut in its own step, and cut again lower in the later femoral steps once the head is out
  lateRecut() { const S = this.S, st = this.steps[this.cur]; return !!st && S.neck.done && S.head.removed && LATE_RECUT.includes(st.id) && !S.fin.stem; },
  sawStepOK() { const S = this.S, st = this.steps[this.cur]; return !!st && ((st.id === 'neck' && (!S.neck.done || S.neck.recut)) || this.lateRecut()); },
  // the line where the blade plane meets the bone, shown while you hold the saw near the femur
  showBladeLine(it) {
    const U = this.mat('femur'), M = this.instFrameFemur(it);
    const tip = new THREE.Vector3(0, 0.001, 0).applyMatrix4(M); const near = this.femurSD(tip) < 0.035;
    U.uBladeOn.value = near ? 1 : 0; this._bladeT = performance.now() / 1000;
    if (near) { U.uBladeP.value.copy(tip); U.uBladeN.value.set(1, 0, 0).transformDirection(M).normalize(); U.uBladeU.value.set(0, -1, 0).transformDirection(M).normalize(); }
  },
  bladeOff() { if (this._bladeT && performance.now() / 1000 - this._bladeT > 0.2) { this._bladeT = 0; this.mat('femur').uBladeOn.value = 0; } },
  sawFrame(it, d) {
    const S = this.S; if (!this.sawStepOK()) { this.sawPass = null; return; }
    this.showBladeLine(it);
    const now = performance.now() / 1000;
    // once a cut has started, the kerf holds the blade: it slides forward, back and sideways in the plane of the
    // cut, but small movements of your hand cannot tilt it or move it out of that plane
    if (this.sawPass && !this.holdSawInKerf(it)) return;
    const M = this.instFrameFemur(it); const Minv = M.clone().invert();
    const n = new THREE.Vector3(1, 0, 0).transformDirection(M).normalize(), fwd = new THREE.Vector3(0, -1, 0).transformDirection(M).normalize();
    const teeth = [-0.01, -0.005, 0, 0.005, 0.01].map(z => new THREE.Vector3(0, 0.001, z).applyMatrix4(M));
    const tsd = teeth.map(q => this.femurSD(q)); const inB = tsd.filter(v => v < 0).length, inBone = inB > 0;
    // teeth through the far cortex: out of the bone again, with the bone they have just cut right behind them
    // gap: with every tooth through, how far the whole blade front is past the bone (a plunge)
    let thr = 0, gap = 1;
    if (this.sawPass) {
      const back = new THREE.Vector3(0, 1, 0).transformDirection(M).normalize();
      teeth.forEach((q, j) => { if (tsd[j] < 0) return; for (let s = 0.002; s <= 0.04; s += 0.002) if (this.femurSD(q.clone().addScaledVector(back, s)) < 0) { thr++; gap = Math.min(gap, s); return; } });
    }
    if (thr < teeth.length) gap = 0;
    const powered = d.isHand ? inBone || thr > 0 : d.trigger;
    if (this.sawPass) { // the blade leaves the cut only when you draw it back out of the bone
      const ps = this.sawPass;
      // still in the cut: teeth or blade in bone, or the teeth not drawn back behind where the cut began
      const inKerf = inBone || teeth[2].clone().sub(ps.p).dot(ps.u) > -0.004 || [0.01, 0.025, 0.04].some(y => [-0.008, 0, 0.008].some(z => this.femurSD(new THREE.Vector3(0, y, z).applyMatrix4(M)) < 0));
      if (inKerf) ps.inT = now;
      if (now - ps.inT > 0.3) { this.endSawPass(); return; }
      ps.thr = thr; ps.gap = gap;
      if (!powered) { if (now - ps.last > 0.4 && this.sawCoverage() >= 0.9) this.endSawPass(); return; }
    } else if (!powered || !inBone) return;
    // the saw: louder and higher on the hard cortex than in the soft cancellous bone; the hand feels it. With most of
    // the teeth through the far cortex it runs free: the vibration almost goes and the note drops.
    const hard = teeth.some((q, j) => tsd[j] < 0 && tsd[j] > -0.004) ? 1 : 0.25;
    const biting = inB >= 3 || (inBone && thr < 3);
    if (biting || this.sawPass) { if (this.app.sound) this.app.sound.loop('saw', biting ? hard : -1, it); else if (biting) this.pulseHeld(it, 0.35, 30); }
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
        if (type === 'neck') { if (this.medialOfVert(q) > -0.001) neckS.push(q); else if (lat < -0.003) gtS.push(q); }
        else neckS.push(q); // vertical limb: what counts is the part between the saddle and the oblique cut (vertOK)
      }
      this.sawPass = { type, p: p0, n: n.clone(), u: fwd.clone().sub(n.clone().multiplyScalar(fwd.dot(n))).normalize(), neckS, gtS, cov: new Uint8Array(neckS.length), gcov: 0, last: now, inT: now };
      // the kerf this pass leaves in the bone (kept, with the earlier ones: at most four are drawn); prof: where the
      // blade has been, column by column across the kerf (see setKerfRow in mats.js)
      const prof = []; for (let c = 0; c < KERF_W; c++) prof.push(-1, 1);
      this.sawPass.kerf = { p: p0.clone(), n: n.clone(), u: this.sawPass.u.clone(), ext: 0, prof }; S.neck.kerfs = [...(S.neck.kerfs || []), this.sawPass.kerf].slice(-4);
      this.pulseHeld(it, 0.6, 40);
    }
    const ps = this.sawPass; ps.last = now;
    const _l = this._sawL || (this._sawL = new THREE.Vector3());
    const inBlade = (q) => { const l = _l.copy(q).applyMatrix4(Minv); return Math.abs(l.x) < 0.003 && l.y > -0.001 && l.y < 0.09 && Math.abs(l.z) < 0.012; };
    let ext = ps.ext || 0;
    for (let k = 0; k < ps.neckS.length; k++) if (!ps.cov[k] && inBlade(ps.neckS[k])) { ps.cov[k] = 1; ext = Math.max(ext, ps.neckS[k].clone().sub(ps.p).dot(ps.u)); }
    if (ps.type === 'neck') for (const q of ps.gtS) if (inBlade(q)) ps.gcov++;
    ps.ext = ext;
    if (ps.kerf) { const tipU = teeth[2].clone().sub(ps.p).dot(ps.u); ps.kerf.ext = Math.max(ps.kerf.ext, ext + 0.001, inBone ? tipU : 0); this.sweepKerf(ps.kerf, M); this.setKerfs(); }
    // through the far cortex: you feel the give (the vibration goes) and are told to stop pushing
    if (thr >= 3 && ps.ext > 0.006 && !ps.broke) { ps.broke = true; this.farCortex(it, ps); }
    if (gap > 0.01 && !ps.plunged) { ps.plunged = true; this.warnOnce('plunge', `The blade is ${mm(gap)} mm past the far cortex of the neck. ${this.beyondNeck(ps)} Do not plunge: once through, ease off and sweep only as far as the cortex.`, 'bad'); }
    if (ps.gcov > 6) this.warnOnce('notch', 'The saw is cutting into the greater trochanter. Stop at the saddle: notching weakens the trochanter and it can fracture.', 'bad');
    // the sciatic nerve behind the neck
    const tipW = new THREE.Vector3(0, 0, 0).applyMatrix4(it.obj.matrixWorld); const nv = this.app.picker.nearest(tipW, 0.015, ['sciatic'], 'surgery');
    if (nv && nv.distance < 0.006) this.warnOnce('sawsci', 'The saw blade touched the sciatic nerve.', 'bad');
    else if (nv) this.warnOnce('sawsci2', 'The saw is close to the sciatic nerve. Protect it with a retractor behind the neck.');
  },
  // the part of the kerf the blade has swept this frame: for each 1 mm column across the kerf, how far forward and
  // back along it the blade (24 mm wide, 90 mm long) has reached. Only there is the slot drawn.
  sweepKerf(k, M) {
    const W = new THREE.Vector3().crossVectors(k.n, k.u);
    const o = new THREE.Vector3().setFromMatrixPosition(M).sub(k.p), by = new THREE.Vector3(0, 1, 0).transformDirection(M), bz = new THREE.Vector3(0, 0, 1).transformDirection(M);
    const ow = o.dot(W), ou = o.dot(k.u), yw = by.dot(W), yu = by.dot(k.u), zw = bz.dot(W), zu = bz.dot(k.u), pr = k.prof;
    for (let y = 0.001; y <= 0.0905; y += 0.003) for (let z = -0.011; z <= 0.0111; z += 0.001) {
      const c = Math.floor((ow + y * yw + z * zw) * 1000 + KERF_W / 2); if (c < 0 || c >= KERF_W) continue;
      const u = ou + y * yu + z * zu; if (u > pr[2 * c]) pr[2 * c] = u; if (u < pr[2 * c + 1]) pr[2 * c + 1] = u;
    }
  },
  // what lies beyond the far cortex, from the direction the blade is going (femur frame: -Y is anterior)
  beyondNeck(ps) {
    const a = -ps.u.y;
    if (a > 0.5) return 'In front of the neck are the anterior capsule and iliopsoas, and in front of and medial to them the femoral nerve, artery and vein.';
    if (a < -0.5) return 'Behind the neck is the sciatic nerve.';
    return 'Beyond the bone are soft tissues and vessels.';
  },
  farCortex(it, ps) {
    const t = `Through the far cortex: the resistance and the vibration have gone. Stop pushing. ${this.beyondNeck(ps)}`;
    this.app.ui.toast(t); this.note(this.steps[this.cur].id, 'info', t);
    if (this.app.sound) this.app.sound.play('warn', { gain: 0.45 });
    this.pulseHeld(it, 0.9, 60); // one short jolt as the blade breaks through, then it runs free
  },
  // keep the held saw in the plane of the cut it has started (femur frame). Returns false if the pass ended because
  // the hand was pulled clearly away (more than 3 cm off the plane or 25° tilted): then the blade comes out of the cut.
  holdSawInKerf(it) {
    const ps = this.sawPass; const M = this.instFrameFemur(it);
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
      if (S.neck.done) { this.note('neck', 'info', 'A vertical cut after the neck is cut only marks the trochanter: re-cut with an oblique cut.'); return; }
      S.neck.vertHand = { p: ps.p.clone(), n: ps.n.clone() };
      this._vertPass = this.samePlanePass(this._vertPass, ps);
      const lat = ps.p.clone().sub(this.saddle).dot(this.saddleN());
      if (lat < -0.003) this.warnOnce('vnotch', `The vertical cut is ${mm(-lat)} mm into the greater trochanter. It notches the trochanter.`, 'bad');
      else this.note('neck', 'good', `Vertical limb cut ${lat > 0.004 ? mm(lat) + ' mm medial to the saddle' : 'along the medial wall of the trochanter'}.`);
      // the oblique limb may already be through as far as this vertical limb: then the two cuts meet and free the head
      const ob = this._oblPass; if (ob && !S.neck.done) {
        const c = this.limbCoverage(ob), v = this.vertOK(ob);
        if (c >= 0.9 && v.ok) { this.note('neck', 'good', 'The oblique and vertical limbs meet: the head and neck are free.'); this.finishNeckCut(); }
        else if (c < 0.9) this.note('neck', 'info', `The oblique limb is ${Math.round(c * 100)}% through as far as the vertical limb.`);
        else this.note('neck', 'warn', `The vertical limb is ${Math.round(v.cov * 100)}% of the way down to the oblique cut: cut on down, in the same plane, until it meets it.`); }
      else if (!S.neck.done) this.note('neck', 'info', 'Now the oblique limb: cut up to meet this vertical cut.');
      return;
    }
    if (S.neck.done && (S.neck.recut || this.lateRecut())) { // a second, lower cut (Fix it here, or later to shorten)
      const f = this.neckFromPlane(ps.p, ps.n);
      if (cov < 0.9) { this.note(this.steps[this.cur].id, 'warn', `Re-cut ${Math.round(cov * 100)}% through: finish it in the same plane.`); return; }
      if (f.level > S.neck.level - 0.001 && !S.neck.anyLevel) { this.warnOnce('recuthigh', `The new cut is not lower than the first one at the calcar (${mm(f.level)} mm above the lesser trochanter, now ${mm(S.neck.level)} mm). Cut lower: bone cannot be put back.`); return; }
      this.recutNeck(f.level, { p: ps.p.clone(), n: ps.n.clone(), angle: Math.round(f.angle) });
      return;
    }
    S.neck.hand = { p: ps.p.clone(), n: ps.n.clone() };
    const f = this.neckFromPlane(ps.p, ps.n); S.neck.level = f.level; S.neck.angle = Math.round(f.angle); S.neck.tilt = f.tilt;
    // the oblique limb: what counts is how far it is through up to the vertical limb (or the saddle if none was cut)
    this._oblPass = this.samePlanePass(this._oblPass, ps);
    const c2 = this.limbCoverage(this._oblPass);
    S.neck.complete = c2; S.neck.sameAs = { n: ps.n.clone() };
    const v = c2 >= 0.9 ? this.vertOK(this._oblPass) : null;
    if (v && v.ok) this.finishNeckCut();
    else if (v) { S.neck.complete = 0.89; this.note('neck', 'warn', `The oblique cut is through, but it meets the trochanter ${mm(-v.k)} mm below the saddle, so the head is still joined to the trochanter above your cut. Cut a vertical limb down from the saddle, along the medial wall of the trochanter, to meet it${v.cov > 0 ? ` (now ${Math.round(v.cov * 100)}% of the way)` : ''}.`); }
    else this.note('neck', 'warn', `Neck cut ${Math.round(c2 * 100)}% through. Finish the cut in the same plane, or cut a vertical limb down from the saddle to meet it; an incomplete cut leaves the head attached.`);
  },
  // a pass in the same plane as the last one of its limb carries on that cut: what either has cut counts
  samePlanePass(prev, ps) {
    const same = prev && prev.n.dot(ps.n) > 0.99 && Math.abs(prev.p.clone().sub(ps.p).dot(ps.n)) < 0.0015;
    if (same) ps.neckS.forEach((q, k) => { if (!ps.cov[k] && prev.neckS.some((r, j) => prev.cov[j] && r.distanceToSquared(q) < 2e-6)) ps.cov[k] = 1; });
    return { p: ps.p.clone(), n: ps.n.clone(), neckS: ps.neckS, cov: ps.cov };
  },
  // is the head free on the lateral side? Only if the oblique cut meets the trochanter at the saddle (within 3 mm
  // below it), or a vertical limb has been cut down from the saddle through the bone between the saddle and the
  // oblique cut. k: where the oblique cut meets the saddle line (+ above the saddle); cov: how much of that bone
  // the vertical limb has cut.
  vertOK(ob) {
    const n = ob.n.clone(); if (n.dot(this.neckAx) < 0) n.negate(); const up = this.shaftD;
    const k = ob.p.clone().sub(this.saddle).dot(n) / (up.dot(n) || 1e-6);
    if (k > -0.003) return { ok: true, k, cov: 1 };
    const v = this._vertPass; if (!v) return { ok: false, k, cov: 0 };
    const top = this.saddle.dot(up) + 0.003; let all = 0, cut = 0;
    v.neckS.forEach((q, j) => { if (q.clone().sub(ob.p).dot(n) > 0.001 && q.dot(up) < top) { all++; cut += v.cov[j]; } });
    const cov = all ? cut / all : 1; return { ok: cov >= 0.85, k, cov };
  },
  // how far from the vertical limb (or the saddle) a point lies, medially (+)
  medialOfVert(q) { const v = this.S.neck.vertHand; if (!v) return q.clone().sub(this.saddle).dot(this.saddleN()); const sn = v.n.clone(); if (sn.dot(this.saddleN()) < 0) sn.negate(); return q.clone().sub(v.p).dot(sn); },
  // share of the oblique limb's samples, medial to the vertical limb, that the saw has gone through
  limbCoverage(ob) { let n = 0, c = 0; ob.neckS.forEach((q, k) => { if (this.medialOfVert(q) > -0.001) { n++; c += ob.cov[k]; } }); return n ? c / n : 0; },
  finishNeckCut(fromPanel) {
    const S = this.S; this._oblPass = null; this._vertPass = null;
    if (!fromPanel && S.neck.hand) S.neck.useHand = true;
    S.neck.complete = 1;
    this.cutNeck();
    this.makeFragment();
  },
  // ================= neck cut guide =================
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
      dst.uNkN.value = src.uNkN.value; dst.uNkMode.value = src.uNkMode.value; for (let i = 0; i < 4; i++) { dst.uNkP.value[i].copy(src.uNkP.value[i]); dst.uNkNr.value[i].copy(src.uNkNr.value[i]); }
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
  cutTeres(tipB) {
    const S = this.S; if (!this.teresA || S.head.teresCut || !S.head.teresIntact) return false;
    const c = new THREE.Line3(this.teresA, this.teresB).closestPointToPoint(tipB, true, new THREE.Vector3());
    if (c.distanceTo(tipB) < 0.006) { S.head.teresCut = true; this.updateTeres(); this.note('head', 'good', 'Ligamentum teres divided.'); return true; }
    return false;
  },
  removeHeadForMe() {
    const S = this.S; if (!S.neck.done) { this.app.ui.toast('Cut the neck first.'); return; }
    S.head.teresCut = true; S.head.removed = true; if (this.frag) this.frag.held = null; this.updateFragment(); this.updateTeres(); this.specimenOut(null);
    this.note('head', 'info', 'Head removed for you (panel). It is on the instrument tray, next to the head gauge.');
  },
};
