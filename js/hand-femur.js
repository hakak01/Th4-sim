// Femur by hand: box chisel (B15), canal finder (B16), broaching (B17), calcar (B18), final stem and head,
// with their panel backups. Part of HAND (hand.js); methods of Procedure.
import * as THREE from 'three';
import { stemSize, stemFrame, stemMesh, headCentreStem, cortexT } from './implants.js';
import { stemLabel } from './systems.js';
import { boneFaceMaterial, bindFace } from './mats.js';
import { BOX_HX, BOX_HZ } from './femtrack.js';

const D2R = Math.PI / 180, R2D = 180 / Math.PI;
const mm = (m) => (m * 1000).toFixed(0);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export const HAND_FEMUR = {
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
    } else this.trackHand('box', it); // its aim for the first blow is the steady hand (femtrack.js)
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
    const S = this.S, ch = S.box;
    if (!ch.engaged) {
      // aim = the steady hand over the last 0.25 s (not the jolt of the blow); the box starts where that line meets the bone
      const A = this.chiselAim(it); const cut = this.neckPlane();
      const again = ch.entry && ch.frame && this.distToTrack(A.tip, ch.entry, ch.frame.up.clone().negate(), ch.depth) < 0.006 && A.up.angleTo(ch.frame.up) < 8 * D2R;
      const h = A.entry ? A.entry.clone().sub(cut.p).dot(cut.n) : 1; // height of the entry above the cut plane
      if (!again && (!S.neck.done || !A.entry || h > 0.008 || h < -0.012)) { this.app.ui.toast('Put the chisel tip on the cut neck, at the piriformis fossa, before you strike.'); return { pitch: 0.9, miss: true }; }
      if (!again) {
        const upF = A.up; const z = new THREE.Vector3().crossVectors(A.x, upF).normalize(); const x = new THREE.Vector3().crossVectors(upF, z).normalize();
        Object.assign(ch, { entry: A.entry.clone(), frame: { up: upF.clone(), x, z }, depth: 0, out: false, strikes: 0 }); this.evalChiselEntry();
      }
      ch.engaged = true; ch.out = false; this.clearHand('box');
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
    // not yet in the bone: the line shows where the box would start and go if you struck now (steady hand, bone surface)
    const A = ch.engaged ? null : this.chiselAim(it); const tipF = A ? A.tip : ch.entry;
    const entry = ch.engaged ? ch.entry : (A.entry || A.tip), up = ch.engaged ? ch.frame.up : A.up;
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

  // ================= B16 canal finder (awlFrame is in femtrack.js) =================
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
  // femoral steps for the panel
  boxForMe() {
    const S = this.S; const E = this.idealEntry(); const up = this.canalD.clone(); const x = this.saddleN().clone().sub(up.clone().multiplyScalar(this.saddleN().dot(up))).normalize(); const z = new THREE.Vector3().crossVectors(x, up).normalize();
    Object.assign(S.box, { engaged: false, entry: E, frame: { up, x, z }, depth: 0.02, done: true, out: true }); this.applyBox(); this.evalChiselEntry();
  },
  canalForMe() {
    const S = this.S; const E = (S.box.entry || this.idealEntry()).clone(); const dir = this.canalD.clone().negate();
    this.awlLock = null; Object.assign(S.canal, { entry: E, tip: E.clone().addScaledVector(dir, 0.08), dir, depth: 0.08, done: true, perf: false }); this.applyCanalHole();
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
};
