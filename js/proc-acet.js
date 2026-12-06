// Acetabulum: exposure, reaming and the cup. Methods of Procedure (proc.js).
import * as THREE from 'three';
import { sampleVol } from './assets.js';
import { cupMesh, reamerMesh } from './implants.js';

const D2R = Math.PI / 180;
const mm1 = (m) => (m * 1000).toFixed(1);

export const ACET = {
  exposeAcetabulum() {
    const S = this.S; S.aexposed = true;
    this.show(['labrum', 'teres'], false);
    this.app.retract.capsuleFlap = 0.02; this.app.retract.apply();
    // femur retracted anteriorly, leg in slight flexion and internal rotation
    this.animatePose({ flex: 30, add: 0, rot: 30, knee: 60, shift: new THREE.Vector3(0.0, -0.055, -0.01) }, 1.0);
    this.setResult('aexpose', [{ l: 'good', t: 'Labrum excised, fossa cleared. The floor of the cotyloid fossa marks how far medially you can ream; the transverse ligament marks native version.' }]);
  },

  // ---------- reaming ----------
  cupAxis(incl, antev) { // radiographic definitions, right hip; axis points out of the opening
    const I = incl * D2R, A = antev * D2R;
    return new THREE.Vector3(-Math.cos(A) * Math.sin(I), -Math.sin(A), -Math.cos(A) * Math.cos(I)).normalize();
  },
  reamCentre() {
    const r = this.S.ream;
    return this.A.clone().add(new THREE.Vector3(r.depth, 0, r.sup));
  },
  placeReamer() {
    if (this.reamerObj) this.props.remove(this.reamerObj);
    const r = this.S.ream; const c = this.reamCentre(); const ax = this.cupAxis(r.incl, r.antev);
    const m = reamerMesh(r.size); m.position.copy(c); m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), ax);
    m.visible = !this.reamerInHand(); this.props.add(m); this.reamerObj = m;
  },
  // the panel reamer (computer) is only a picture: hide it in VR and while the reamer you can hold is off the tray,
  // so there is one reamer only and it is the one you can grab
  reamerInHand() {
    if (this.app.vr && this.app.vr.active) return true;
    const it = this.app.instruments && this.app.instruments.byId.reamer; return !!(it && it.state !== 'tray');
  },
  updateSpheres() {
    const U = this.mat('hip'); const S = this.S;
    const list = S.reams.slice(-12);
    for (let i = 0; i < 12; i++) {
      const g = this.cav[i];
      if (i < list.length) {
        const r = list[i]; U.uSph.value[i].set(r.c.x, r.c.y, r.c.z, r.size / 2000); U.uSphA.value[i].copy(r.ax);
        g.visible = true; g.position.copy(r.c); g.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), r.ax); g.scale.setScalar(r.size / 2000);
        g.children[1].scale.set(1, 0.05 / (r.size / 2000), 1); g.children[1].position.y = 0.025 / (r.size / 2000);
      } else g.visible = false;
    }
    U.uSphN.value = list.length;
    // labrum/capsule remnants removed by reaming
    for (const k of ['capsule', 'labrum']) { if (!this.app.anat.items[k]) continue; const u = this.mat(k); u.uSphN.value = list.length; for (let i = 0; i < 12; i++) { u.uSph.value[i].copy(U.uSph.value[i]); u.uSphA.value[i].copy(U.uSphA.value[i]); } }
  },
  doReam() {
    const S = this.S; const r = S.ream; const c = this.reamCentre(); const ax = this.cupAxis(r.incl, r.antev);
    S.reams.push({ size: r.size, c, ax, incl: r.incl, antev: r.antev, depth: r.depth, sup: r.sup });
    this.updateSpheres();
    this.setResult('ream', this.evalReam());
  },
  undoReam() { this.S.reams.pop(); this.updateSpheres(); this.setResult('ream', this.S.reams.length ? this.evalReam() : []); },
  // bone thickness remaining beyond the reamed surface along direction dir from centre
  // bone left beyond the reamed surface along dir: thickness, and the gap before bone starts (a gap means the reamer has not reached that wall)
  boneBeyond(c, dir, R) {
    const v = this.vol.hip; let inBone = false, start = null;
    for (let t = R - 0.0005; t < R + 0.03; t += 0.0004) {
      const p = c.clone().addScaledVector(dir, t);
      if (this.reamedAt(p)) continue;
      const sd = sampleVol(v, p.x, p.y, p.z);
      if (sd < 0) { if (!inBone) { inBone = true; start = t; } }
      else if (inBone) return { thick: t - start, gap: Math.max(0, start - R) };
    }
    return inBone ? { thick: 0.03 - (start - R), gap: Math.max(0, start - R) } : { thick: 0, gap: 0 };
  },
  reamedAt(p) {
    for (const r of this.S.reams) { const d = p.clone().sub(r.c); const R = r.size / 2000; if (d.lengthSq() < R * R) return true; const h = d.dot(r.ax); if (h > 0 && d.lengthSq() - h * h < R * R) return true; }
    return false;
  },
  evalReam() {
    const S = this.S, fb = []; const last = S.reams[S.reams.length - 1]; const R = last.size / 2000;
    // medial floor (cotyloid fossa / quadrilateral plate): bone left medial to the reamed surface
    const inward = last.ax.clone().negate();
    const floor = this.boneBeyond(last.c, new THREE.Vector3(1, 0, 0.12).normalize(), R);
    // anterior and posterior walls: directions on the equator toward anterior (-Y) and posterior (+Y)
    const eq = (v) => v.clone().sub(last.ax.clone().multiplyScalar(v.dot(last.ax))).normalize();
    const antW = this.boneBeyond(last.c, eq(new THREE.Vector3(0, -1, 0)).multiplyScalar(0.95).addScaledVector(inward, 0.3).normalize(), R);
    const postW = this.boneBeyond(last.c, eq(new THREE.Vector3(0, 1, 0)).multiplyScalar(0.95).addScaledVector(inward, 0.3).normalize(), R);
    S.floor = floor.thick; S.walls = { a: antW.thick, p: postW.thick };
    fb.push({ l: 'info', t: `Reamer ${last.size} mm. Floor left: ${mm1(floor.thick)} mm. Anterior wall: ${mm1(antW.thick)} mm, posterior wall: ${mm1(postW.thick)} mm.` });
    if (floor.thick < 0.0008) fb.push({ l: 'bad', t: 'Medial wall breached. The cup can migrate into the pelvis (protrusio); you would need bone graft and screws.' });
    else if (floor.thick < 0.002) fb.push({ l: 'warn', t: 'Medial floor very thin. Stop medialising.' });
    else if (floor.gap > 0.003 || floor.thick > 0.012) fb.push({ l: 'warn', t: 'The reamer has not reached the floor. A lateral cup has less coverage and a longer lever arm.' });
    else fb.push({ l: 'good', t: 'Reamed to the floor without breaching it.' });
    for (const [n, w] of [['Anterior', antW], ['Posterior', postW]]) {
      if (w.gap > 0.002) continue; // the reamer has not reached this wall yet
      if (w.thick < 0.0015) fb.push({ l: 'bad', t: `${n} wall reamed through. The cup loses rim support; ${n === 'Anterior' ? 'iliopsoas impingement' : 'posterior instability'} is likely.` });
      else if (w.thick < 0.004) fb.push({ l: 'warn', t: `${n} wall thin (${mm1(w.thick)} mm). Do not go larger in this direction.` });
    }
    if (last.size < this.plan.cup - 4) fb.push({ l: 'info', t: `Keep going up: template is ${this.plan.cup} mm.` });
    if (last.size > this.plan.cup + 4) fb.push({ l: 'warn', t: `${last.size} mm is well above the ${this.plan.cup} mm template. Check the walls.` });
    return fb;
  },

  // ---------- cup ----------
  placeCup() {
    if (this.introObj) this.props.remove(this.introObj);
    if (this.cupObj) { this.props.remove(this.cupObj); this.cupObj = null; }
    const S = this.S; const last = S.reams[S.reams.length - 1]; if (!last) return;
    const ax = this.cupAxis(S.cup.incl, S.cup.antev);
    const extra = Math.max(0, (S.cup.size - last.size) / 2000 - 0.001); // proud if oversized
    // a cup impacted off centre (the trainee chose "Impact where it is") stays where it was held
    const c = S.cup.done && S.cup.off ? last.c.clone().add(S.cup.off) : last.c.clone().addScaledVector(ax, extra);
    if (!S.cup.done) c.addScaledVector(ax, this.cupRest(c, ax)); // before impaction it rests where it touches bone
    const g = cupMesh(S.cup.size, this.S.trial.headD, { noLiner: !S.liner.done }); g.position.copy(c); g.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), ax);
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.32, 12), new THREE.MeshStandardMaterial({ color: 0x9aa0a6, metalness: 0.8, roughness: 0.35 }));
    shaft.position.y = 0.16; if (!S.cup.done) g.add(shaft);
    if (this.cupOnIntroducer()) g.visible = false; // the cup is on the introducer (in VR, or picked up / put in the wound)
    this.props.add(g); this.cupObj = g; this.cupC = c; this.cupAx = ax;
  },
  // before impaction the cup is shown on the introducer, not in the bed, when the introducer is off the tray (or in VR)
  cupOnIntroducer() {
    if (this.S.cup.done) return false; if (this.app.vr && this.app.vr.active) return true;
    const it = this.app.instruments && this.app.instruments.byId.introducer; return !!(it && it.state !== 'tray');
  },
  // change the size of a cup already impacted: the new shell goes into the same bed at the same angles
  resizeImpactedCup(size) {
    const S = this.S; if (!S.cup.done || size === S.cup.size) return;
    S.cup.size = size; this.impactCup(); if (this.screwObj) this.drawScrews(); this.showQuadrants(true);
    const I = this.app.instruments; I.rebuild('introducer'); I.rebuild('liner');
    this.note('cup', 'info', `Cup changed to ${size} mm in the same bed.`);
  },
  impactCup() {
    const S = this.S; const last = S.reams[S.reams.length - 1];
    S.cup.done = true; this.placeCup();
    const fb = []; const over = S.cup.size - last.size;
    fb.push({ l: 'info', t: `Cup ${S.cup.size} mm in ${last.size} mm reaming: ${S.cup.incl}° inclination, ${S.cup.antev}° anteversion.` });
    if (S.cup.off) { // impacted off the reamed centre
      const o = S.cup.off, lat = o.clone().sub(last.ax.clone().multiplyScalar(o.dot(last.ax))); const L = lat.length();
      const dirs = [[lat.z, 'superior', 'inferior'], [lat.y, 'posterior', 'anterior'], [lat.x, 'medial', 'lateral']].filter(d => Math.abs(d[0]) > 0.002).map(d => d[0] > 0 ? d[1] : d[2]).join(' and ');
      fb.push({ l: L > 0.008 ? 'bad' : 'warn', t: `Cup impacted ${(L * 1000).toFixed(0)} mm off the reamed centre${dirs ? ` (${dirs})` : ''}. Part of the shell sits on unreamed bone: less contact for press-fit, a gap behind the cup or a proud rim, and a higher risk of early loosening. The hip centre moves with the cup.` });
    }
    if (over <= 0) fb.push({ l: 'warn', t: 'No under-reaming: the cup may lack press-fit. Add screws or ream 1–2 mm smaller.' });
    else if (over > 2) fb.push({ l: 'bad', t: `${over} mm oversized: the cup sits proud and the rim can fracture. Stay within 1–2 mm.` });
    else fb.push({ l: 'good', t: `${over} mm press-fit.` });
    const inc = S.cup.incl, av = S.cup.antev;
    if (inc < 30) fb.push({ l: 'warn', t: `Inclination ${inc}° is low: limits abduction and raises impingement risk.` });
    else if (inc > 50) fb.push({ l: 'warn', t: `Inclination ${inc}° is high: edge loading, wear and less coverage.` });
    else fb.push({ l: 'good', t: `Inclination ${inc}° is within 30–50°.` });
    if (av < 5) fb.push({ l: av < 0 ? 'bad' : 'warn', t: `Anteversion ${av}° is low. After a posterior approach this invites posterior dislocation.` });
    else if (av > 25) fb.push({ l: 'warn', t: `Anteversion ${av}° is high: anterior instability in extension and external rotation.` });
    else fb.push({ l: 'good', t: `Anteversion ${av}° is within 5–25°.` });
    // coverage: fraction of outer hemisphere touching bone
    let n = 0, cov = 0; const R = S.cup.size / 2000; const ax = this.cupAx;
    const t1 = new THREE.Vector3(1, 0, 0).cross(ax).normalize(); const t2 = new THREE.Vector3().crossVectors(ax, t1);
    for (let i = 0; i < 14; i++) for (let j = 0; j < 28; j++) {
      const th = (i + 0.5) / 14 * Math.PI / 2, ph = j / 28 * Math.PI * 2;
      const d = ax.clone().multiplyScalar(-Math.cos(th)).addScaledVector(t1, Math.sin(th) * Math.cos(ph)).addScaledVector(t2, Math.sin(th) * Math.sin(ph));
      const p = this.cupC.clone().addScaledVector(d, R + 0.0015);
      const w = Math.sin(th); n += w; if (sampleVol(this.vol.hip, p.x, p.y, p.z) < 0.0005) cov += w;
    }
    S.coverage = cov / n;
    if (S.coverage < 0.7) fb.push({ l: 'warn', t: `Bone covers about ${(S.coverage * 100).toFixed(0)}% of the cup. Less than about 70% needs screws or a different position.` });
    else fb.push({ l: 'good', t: `Bone covers about ${(S.coverage * 100).toFixed(0)}% of the cup.` });
    this.setResult('cup', fb);
  },
};
