// Part 3 and the "Fix it here" request.
//  - Show ideal (A7): a see-through green "ghost" of the correct position for the step, with the target numbers and
//    how far you are from them.
//  - How to fix (A8): when a step has a problem, what is wrong, why it matters, how to correct it and which
//    instrument or step you need, with "Undo last action", "Show me the correction" and "Let me fix it".
//    Mistakes that cannot be undone in real surgery (neck cut too low, over-reaming, a perforation, a crack, a nerve
//    injury) get no simple undo in test mode: the real salvage options are offered instead and recorded in the report.
//  - Fix it here: opens the step that caused a problem (for example the neck cut, the broach or the cup), lets you
//    correct it, then brings you straight back to where you were (usually trial reduction). Nothing else is undone.
import * as THREE from 'three';
import { stemSize, stemMesh, headCentreStem, cupMesh } from './implants.js';
import { stemSizes, sizeLabel, stemLabel, necks, neckOk, neckName, neckIdx, headOffsets, nearestIdx, headLabel, SYS } from './systems.js';

const D2R = Math.PI / 180, R2D = 180 / Math.PI;
const mm = (m) => (m * 1000).toFixed(0);
const sgn = (v, d = 0) => (v >= 0 ? '+' : '−') + Math.abs(v).toFixed(d);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const GHOST = 0x56c28b, YOURS = 0xe8b04a;
// later steps built on a step: undoing the step resets these too (they are then done again in order)
const DEPENDS = {
  neck: ['head', 'box', 'canal', 'broach', 'calcar', 'trial', 'final'], head: [],
  ream: ['cup', 'liner', 'trial', 'final'], cup: ['liner', 'trial', 'final'], liner: ['trial', 'final'],
  box: ['canal', 'broach', 'calcar', 'trial', 'final'], canal: ['broach', 'calcar', 'trial', 'final'], broach: ['calcar', 'trial', 'final'], calcar: [], trial: ['final'],
};

function ghostMat(color = GHOST, opacity = 0.32) { return new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthTest: false, depthWrite: false }); }
function lineObj(pts, color = GHOST, dashed = true) {
  const g = new THREE.BufferGeometry().setFromPoints(pts);
  const m = dashed ? new THREE.LineDashedMaterial({ color, dashSize: 0.004, gapSize: 0.003, depthTest: false, transparent: true }) : new THREE.LineBasicMaterial({ color, depthTest: false, transparent: true });
  const l = new THREE.Line(g, m); if (dashed) l.computeLineDistances(); l.renderOrder = 26; return l;
}
function ghostify(obj, color = GHOST, opacity = 0.32) { obj.traverse(m => { if (m.isMesh) { m.material = ghostMat(color, opacity); m.renderOrder = 25; } }); return obj; }

export const FIX = {
  // ================= A7 Show ideal =================
  toggleIdeal(on) {
    this.idealOn = on === undefined ? !this.idealOn : on;
    this.updateIdeal(); this.app.ui && this.app.ui.render(); this.app.vr && this.app.vr.refresh();
  },
  clearIdeal() { if (this.idealG) { for (const g of this.idealG) g.parent && g.parent.remove(g); } this.idealG = []; this.idealAnim = null; },
  updateIdeal() {
    this.clearIdeal();
    if (!this.idealOn || !this.idealAllowed()) return;
    const st = this.steps[this.cur]; try { this.buildIdeal(st.id); } catch (e) { console.warn('ideal', e); }
  },
  idealAllowed() { const ses = this.app.session; return !ses || ses.showHints || this.S.final; },
  addGhost(obj, parent) { (parent || this.props).add(obj); this.idealG.push(obj); return obj; },
  idealNeckPlane(level, angle) {
    const up = this.shaftD; const e = this.neckAx.clone().sub(up.clone().multiplyScalar(this.neckAx.dot(up))).normalize();
    const a = angle * D2R; const n = up.clone().multiplyScalar(Math.sin(a)).addScaledVector(e, Math.cos(a)).normalize();
    return { p: this.LT.clone().addScaledVector(up, level), n };
  },
  planeDisc(p, n, r, color) {
    const m = new THREE.Mesh(new THREE.CircleGeometry(r, 40), ghostMat(color, 0.3)); m.renderOrder = 25;
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), n); m.position.copy(p); return m;
  },
  idealStemFit() { const sz = stemSize(this.plan.stem); return { sz, fit: this.fitBroach(sz, this.S.targets.version, 0, 0, true) }; }, // the template: intact bone, cut at the planned level
  // the best trial neck and head for the implants you have now: leg length and offset closest to before surgery
  bestTrial() {
    const S = this.S; if (!S.broach.M || !S.broach.sz) return null; let best = null;
    for (let high = 0; high < necks().length; high++) for (const hl of headOffsets(S.trial.headD)) {
      if (!neckOk(high, S.broach.sz.k)) continue;
      const r = this.reconstruction(S.broach.M, S.broach.sz, high, hl, this.cupC); const cost = Math.abs(r.lld) + 0.6 * Math.abs(r.offset);
      if (!best || cost < best.cost) best = { high, hl, r, cost };
    }
    return best;
  },
  buildIdeal(id) {
    const S = this.S, app = this.app, F = app.femurGroup;
    if (['plan', 'skin', 'fat', 'fascia'].includes(id)) {
      const pts = this.idealIncision().map(q => this.deformedSkin ? this.deformedSkin(q) : q);
      this.addGhost(lineObj(pts, GHOST, true));
      if (id === 'plan') { const gt = this.deformedSkin(this.projectToSkin(this.GT.clone())); const ring = new THREE.Mesh(new THREE.TorusGeometry(0.01, 0.0012, 6, 32), ghostMat(GHOST, 0.8)); ring.position.copy(gt); ring.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(-1, 0, 0)); this.addGhost(ring); }
    }
    if (id === 'rotators') { // release line on the posterior trochanter, close to bone
      const pts = []; for (const k of ['piri', 'sgem', 'oint', 'igem']) { const g = app.anat.items[k].geometry; const pos = g.attributes.position, ins = g.attributes.ins; const a = new THREE.Vector3(); let n = 0; for (let i = 0; i < pos.count; i++) if (ins.getX(i) > 0.9) { a.add(new THREE.Vector3().fromBufferAttribute(pos, i)); n++; } if (n) pts.push(a.multiplyScalar(1 / n)); }
      pts.sort((a, b) => b.z - a.z); const l = lineObj(pts.map(p => p.clone().applyMatrix4(app.rig.Mfem)), GHOST, false); this.addGhost(l);
    }
    if (id === 'capsule') { const c = this.A.clone(); const pts = []; for (let i = 0; i < 8; i++) pts.push(c.clone().add(new THREE.Vector3(-0.035 - i * 0.002, 0.02, 0.01 - i * 0.004))); this.addGhost(lineObj(pts, GHOST, false)); }
    if (['neck', 'head'].includes(id)) {
      const pl = this.idealNeckPlane(S.targets.neckLevel, this.plan.cutAngle);
      this.addGhost(this.planeDisc(pl.p.clone().add(this.neckCentre().clone().sub(pl.p).projectOnPlane(pl.n)), pl.n, 0.026), F);
      if (id === 'head') { const a = this.neckAx; const c = this.H.clone(); this.addGhost(lineObj([c.clone().addScaledVector(a, -0.03), c.clone().addScaledVector(a, 0.06)], GHOST, false), F); }
    }
    if (id === 'aexpose') { const T = this.idealRetractorTips(); const r = this.rim(); for (const k of Object.keys(T)) { const s = new THREE.Mesh(new THREE.SphereGeometry(0.004, 12, 8), ghostMat(GHOST, 0.8)); s.position.copy(T[k]); this.addGhost(s); const out = T[k].clone().sub(r.c).normalize().add(r.n.clone().multiplyScalar(1.2)).normalize(); this.addGhost(lineObj([T[k], T[k].clone().addScaledVector(out, 0.12)], GHOST, false)); } }
    if (['ream', 'cup', 'liner'].includes(id)) {
      const ax = this.cupAxis(S.targets.incl, S.targets.antev); const c = this.plan.cupC.clone();
      const cup = ghostify(cupMesh(id === 'ream' ? (S.ream.size || this.plan.cup) : (S.cup.size || this.plan.cup), 0));
      cup.position.copy(c); cup.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), ax); this.addGhost(cup);
      this.addGhost(lineObj([c, c.clone().addScaledVector(ax, 0.12)], GHOST, false));
    }
    if (['box', 'canal'].includes(id)) {
      const E = this.idealEntry(); const up = this.canalD;
      this.addGhost(lineObj([E.clone().addScaledVector(up, 0.03), E.clone().addScaledVector(up, -0.14)], GHOST, false), F);
      if (id === 'box') { const x = this.saddleN().clone().sub(up.clone().multiplyScalar(this.saddleN().dot(up))).normalize(); const z = new THREE.Vector3().crossVectors(x, up).normalize(); const b = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.02, 0.01), ghostMat()); b.matrixAutoUpdate = false; b.matrix.makeBasis(x, up, z).setPosition(E.clone().addScaledVector(up, -0.01 + 0.004)); this.addGhost(b, F); }
    }
    if (['broach', 'calcar', 'final', 'trial'].includes(id)) {
      const { sz, fit } = this.idealStemFit(); const best = id === 'trial' ? this.bestTrial() : null;
      const g = ghostify(stemMesh(sz, best ? best.high : this.plan.high, best ? best.hl : this.plan.headLen, id === 'trial' || id === 'final' ? S.trial.headD : 0, { broach: true }));
      g.matrixAutoUpdate = false; g.matrix.copy(fit.M); this.addGhost(g, F);
    }
  },
  // target numbers for the step and how far you are from them
  idealLines(id) {
    const S = this.S, T = S.targets, out = [];
    if (id === 'skin' && S.incision) out.push(`Incision ${mm(this.pathLen(S.incision))} mm long (aim 120–150 mm), centred on the posterior third of the greater trochanter.`);
    if (id === 'rotators') out.push(`Internal rotation ${this.app.rig.pose.rot.toFixed(0)}° (aim 20–30°). Release within 10 mm of the trochanter.`);
    if (id === 'capsule' && S.capsule) out.push(`Capsulotomy ${mm(this.pathLen(S.capsule))} mm (aim at least 25 mm, rim to neck).`);
    if (id === 'neck') { const L = S.neck.level, A = S.neck.angle; out.push(`Target: ${mm(T.neckLevel)} mm above the lesser trochanter, ${this.plan.cutAngle}° to the shaft.${S.neck.done || S.neck.mark ? ` Yours: ${mm(L)} mm (${sgn((L - T.neckLevel) * 1000)} mm), ${A}° (${sgn(A - this.plan.cutAngle)}°).` : ''}`); }
    if (id === 'ream') { const last = S.reams[S.reams.length - 1]; out.push(`Target: ${T.incl}° inclination, ${T.antev}° anteversion, down to the floor of the fossa.${last ? ` Yours: ${last.incl}° (${sgn(last.incl - T.incl)}°), ${last.antev}° (${sgn(last.antev - T.antev)}°).` : ''}`); }
    if (id === 'cup') out.push(`Target: ${T.incl}° ± ${T.tol}° inclination, ${T.antev}° ± ${T.tol}° anteversion.${S.cup.done ? ` Yours: ${S.cup.incl}° (${sgn(S.cup.incl - T.incl)}°), ${S.cup.antev}° (${sgn(S.cup.antev - T.antev)}°).` : ''} Centre ${mm(this.plan.cupC.clone().sub(this.A).x)} mm medial of the native centre.`);
    if (id === 'box' && S.box.pred) { const p = S.box.pred; out.push(`Target: entry at the piriformis fossa, in line with the canal. Yours: ${Math.abs(p.vv).toFixed(0)}° ${p.vv > 0 ? 'varus' : 'valgus'}, entry ${Math.abs(p.medOff).toFixed(0)} mm ${p.medOff > 0 ? 'medial' : 'lateral'}; stem would be leg ${sgn(p.lld)} mm, offset ${sgn(p.off)} mm.`); }
    if (['broach', 'final'].includes(id)) { const B = S.broach; out.push(`Target: ${stemLabel(this.plan.stem)}, ${T.version}° anteversion, neutral varus/valgus, shoulder level with the cut.${B.done ? ` Yours: size ${sizeLabel(B.size)}, ${B.version}°, ${B.varus ? Math.abs(B.varus) + '° ' + (B.varus > 0 ? 'varus' : 'valgus') : 'neutral'}, shoulder ${sgn((B.toCut || 0) * 1000)} mm from the cut.` : ''}`); }
    const p = this.app.rig.pose;
    if (id === 'disloc') out.push(`Target: flexion over 50°, some adduction, internal rotation over 40°, gently. Yours: flexion ${p.flex.toFixed(0)}°, adduction ${p.add.toFixed(0)}°, internal rotation ${p.rot.toFixed(0)}°.`);
    if (id === 'head') out.push('Target: corkscrew in the centre of the cut face, along the neck axis, about 30 mm deep (green line).');
    if (id === 'aexpose') out.push('Target: retractor tips on bone at the rim – anterior over the anterior wall, posterior on the ischium, inferior below the transverse ligament (green dots); all in the green zone.');
    if (id === 'liner') out.push('Target: liner square in the shell, its rim flush all round, then one firm blow.');
    if (id === 'fempos') out.push(`Target: flexion 60–110°, internal rotation over 70°, slight adduction, tibia vertical. Yours: flexion ${p.flex.toFixed(0)}°, internal rotation ${p.rot.toFixed(0)}°, adduction ${p.add.toFixed(0)}°.`);
    if (id === 'close') out.push('Order: repair the capsule and short rotators to the trochanter, then the fascia, the fat and the skin – deep to superficial.');
    if (id === 'trial') { const b = this.bestTrial(); if (b) out.push(`Best trial for these implants: ${neckName(b.high)} neck, head ${headLabel(b.hl)} mm → leg ${sgn(b.r.lld * 1000)} mm, offset ${sgn(b.r.offset * 1000)} mm. Yours: ${neckName(S.trial.high)}, ${headLabel(S.trial.headLen)} mm.`); }
    return out;
  },
  // "Show me the correction": the ghost blinks in and out three times
  showCorrection() {
    this.idealOn = true; this.updateIdeal(); let t = 0;
    const fn = (dt) => { t += dt; const k = 0.15 + 0.6 * (0.5 + 0.5 * Math.cos(t * 6)); for (const g of this.idealG || []) g.traverse(m => { if (m.material && m.material.opacity !== undefined) m.material.opacity = k; }); if (t > 3.2) { this.anims.delete(fn); for (const g of this.idealG || []) g.traverse(m => { if (m.material && m.material.opacity !== undefined) m.material.opacity = m.isLine ? 1 : 0.32; }); } };
    this.anims.add(fn);
  },

  // ================= A8 problems and how to fix them =================
  // Each problem: what is wrong, why it matters, how to correct it, the instrument or step, whether it can be
  // undone, a "Let me fix it" target (fix: steps to open, then return here) and, if it cannot be undone, salvage options.
  problems(id) {
    const S = this.S, out = []; const P = (o) => out.push(o);
    const fb = (this.results[id] && this.results[id].fb) || [];
    if (id === 'neck' && S.neck.done) {
      const err = S.neck.level - this.plan.cutLevel;
      if (err > 0.004) P({ key: 'neckhigh', l: 'warn', what: `Neck cut ${mm(S.neck.level)} mm above the lesser trochanter, ${mm(err)} mm higher than planned.`, why: 'Calcar left above the stem shoulder can impinge; if you size the stem up to reach the cut, the leg ends up long.', how: 'Re-cut lower, parallel to the first cut, with the saw.', tool: 'Oscillating saw', recut: true });
      if (err < -0.004) P({ key: 'necklow', l: 'bad', irreversible: true, what: `Neck cut ${mm(S.neck.level)} mm above the lesser trochanter, ${mm(-err)} mm lower than planned.`, why: 'Bone cannot be put back: the leg will be short and the hip lax unless you restore length with the implants.', how: 'At trial reduction use a longer head (+3.5 or +7) and a high-offset neck, or seat a stem one size up a little higher.', tool: 'Trial heads and necks', salvage: ['Longer head and high-offset neck at trial reduction', 'Stem one size up, seated higher', 'Calcar-replacing stem (not modelled here)'] });
      for (const f of fb) if (f.l === 'bad' && /trochanter/.test(f.t)) P({ key: 'gtnotch', l: 'bad', irreversible: true, what: f.t, why: 'A notched or undermined greater trochanter can fracture, and the abductors lose their anchor.', how: 'Protect it from now on; if it cracks, fix it with a cerclage wire or a trochanteric grip plate.', tool: 'Cerclage wire', salvage: ['Cerclage wire around the trochanter', 'Protected weight bearing after surgery'] });
    }
    if (id === 'ream') for (const f of fb) if (f.l === 'bad') P({ key: 'ream', l: 'bad', irreversible: /breach|through/.test(f.t), what: f.t, why: /Medial/.test(f.t) ? 'The cup can migrate into the pelvis (protrusio).' : 'The cup loses rim support and may be unstable.', how: /breach|through/.test(f.t) ? 'Do not ream further. Use a cup that gets rim fit, with screws, and bone graft for the floor.' : 'Ream back toward the centre at the target angles.', tool: 'Reamer', salvage: /breach|through/.test(f.t) ? ['Impaction bone graft on the floor', 'Cup one size up for rim fit, with two posterior-superior screws', 'Protected weight bearing'] : null, fix: /breach|through/.test(f.t) ? null : { steps: ['ream'] } });
    if (id === 'cup' && S.cup.done) {
      const T = S.targets; const di = S.cup.incl - T.incl, da = S.cup.antev - T.antev;
      if (Math.abs(di) > T.tol || Math.abs(da) > T.tol) P({ key: 'cuppos', l: 'warn', what: `Cup at ${S.cup.incl}° inclination and ${S.cup.antev}° anteversion (target ${T.incl}° and ${T.antev}°, ±${T.tol}°).`, why: Math.abs(da) > T.tol ? (da < 0 ? 'Too little anteversion: posterior dislocation and impingement in flexion.' : 'Too much anteversion: anterior dislocation and psoas irritation.') : (di > 0 ? 'Too steep: edge loading, wear and dislocation.' : 'Too flat: impingement and reduced range of motion.'), how: 'Take the cup out with the extractor and impact it again at the target angles (the reamed bed is unchanged).', tool: 'Cup introducer and alignment guide', fix: { steps: ['cup', 'liner'], prep: () => this.reviseCup() } });
    }
    if (id === 'box' && S.box.pred) { const p = S.box.pred; if (Math.abs(p.vv) > 4 || p.medOff > 4) P({ key: 'boxvarus', l: 'warn', what: `Box chisel ${Math.abs(p.vv).toFixed(0)}° ${p.vv > 0 ? 'varus' : 'valgus'}${p.medOff > 4 ? `, entry ${p.medOff.toFixed(0)} mm medial` : ''}.`, why: `The broach and stem follow this track: about ${Math.abs(p.varus).toFixed(0)}° ${p.varus > 0 ? 'varus' : 'valgus'}, leg ${sgn(p.lld)} mm, offset ${sgn(p.off)} mm, tip toward the ${p.varus > 0 ? 'lateral' : 'medial'} cortex.`, how: 'Redo the box cut from the piriformis fossa, in line with the shaft and the knee.', tool: 'Box chisel and mallet', fix: { steps: ['box'] }, undo: true }); }
    if (id === 'canal' && S.canal.perf) P({ key: 'perf', l: 'bad', irreversible: true, what: 'Cortical perforation by the canal finder.', why: 'A stem tip at the perforation fractures the femur.', how: 'Redirect along the canal; bypass the hole with a stem that is two cortical diameters longer, and protect it.', tool: 'Canal finder', salvage: ['Longer stem bypassing the perforation by two cortical diameters', 'Cerclage wire or strut graft', 'Protected weight bearing'] });
    if (id === 'broach' && S.broach.done) {
      const B = S.broach;
      if (S.bh && S.bh.cracked) P({ key: 'crack', l: 'bad', irreversible: true, what: 'Calcar crack from striking an oversized broach.', why: 'The crack can run down the shaft and the stem subsides.', how: 'Stop striking. Expose the crack, put a cerclage wire below it, then seat the stem.', tool: 'Cerclage wire', salvage: ['Cerclage wire around the calcar before the final stem', 'Consider one size smaller with the wire in place'] });
      if (B.toCut > 0.004) P({ key: 'proud', l: 'warn', what: `Broach size ${sizeLabel(B.size)} stops ${mm(B.toCut)} mm proud of the neck cut.`, why: `It is too big for this canal${Math.abs(B.varus) > 2 ? ` or off-axis (${Math.abs(B.varus)}° ${B.varus > 0 ? 'varus' : 'valgus'})` : ''}: the leg will be long and the calcar may crack.`, how: 'Go down one size, or correct the alignment, and broach again.', tool: 'Broaches and mallet', fix: { steps: ['broach'], prep: () => this.reBroach(-1) } });
      if (B.toCut < -0.008) P({ key: 'sunk', l: 'warn', what: `Broach size ${sizeLabel(B.size)} sits ${mm(-B.toCut)} mm below the cut.`, why: 'Probably undersized: poor proximal fit, subsidence and a short leg.', how: 'Go up one size and broach again.', tool: 'Broaches and mallet', fix: { steps: ['broach'], prep: () => this.reBroach(+1) } });
    }
    if (id === 'trial') out.push(...this.trialProblems());
    // any other error recorded in this step: undo by redoing the step
    if (!out.length && id !== 'trial') { const bad = fb.find(f => f.l === 'bad') || fb.find(f => f.l === 'warn'); if (bad) { const st = this.steps.find(s => s.id === id); const e = this.matchError(st, bad.t); P({ key: 'gen', l: bad.l, what: bad.t, why: '', how: e ? e[1] : 'Redo the step.', tool: (st.instruments || []).join(', '), undo: true, irreversible: /sciatic nerve|perforat|fractur|crack/i.test(bad.t) }); } }
    return out;
  },
  matchError(st, text) { if (!st || !st.errors) return null; const words = (s) => s.toLowerCase().split(/[^a-z]+/).filter(w => w.length > 4); const tw = new Set(words(text)); let best = null, bs = 0; for (const e of st.errors) { const s = words(e[0] + ' ' + e[1]).filter(w => tw.has(w)).length; if (s > bs) { bs = s; best = e; } } return best; },

  // ================= trial reduction: why it fails, with numbers =================
  reductionNumbers() {
    const S = this.S; const sz = S.broach.sz; if (!sz || !S.broach.M) return null;
    const r = this.reconstruction(S.broach.M, sz, S.trial.high, S.trial.headLen, this.cupC);
    const sh = this.shoulderHeight(S.broach.M, sz); const ideal = this.idealStemFit(); const shI = this.shoulderHeight(ideal.fit.M, ideal.sz);
    const cupD = this.cupC.clone().sub(this.A);
    return { r, L: r.lld * 1000, O: r.offset * 1000, tension: r.lld * 800 + r.offset * 300 - this.softRelease(), sh: sh * 1000, shI: shI * 1000, toCut: this.shoulderToCut(S.broach.M, sz) * 1000, cut: S.neck.level * 1000, cutT: S.targets.neckLevel * 1000, cupSup: cupD.z * 1000, cupMed: cupD.x * 1000 };
  },
  softRelease() { return (this.S.trial.softRel || 0); },
  reductionReport(N) {
    const S = this.S, lines = [];
    lines.push(`Neck cut: ${N.cut.toFixed(0)} mm above the lesser trochanter (target ${N.cutT.toFixed(0)} mm, ${sgn(N.cut - N.cutT)} mm).`);
    lines.push(`Stem (broach): ${stemLabel(S.broach.size)} (template ${sizeLabel(this.plan.stem)}), shoulder ${N.sh.toFixed(0)} mm above the lesser trochanter, ${sgn(N.toCut)} mm from the cut; ${S.broach.varus ? Math.abs(S.broach.varus) + '° ' + (S.broach.varus > 0 ? 'varus' : 'valgus') : 'neutral'}, ${S.broach.version}° anteversion.`);
    lines.push(`Trial: ${neckName(S.trial.high)} neck, ${SYS().heads.name} head ${headLabel(S.trial.headLen)} mm, ${S.trial.headD} mm diameter.`);
    lines.push(`Leg length ${sgn(N.L)} mm and offset ${sgn(N.O)} mm compared with before surgery.`);
    lines.push(`Cup: centre ${Math.abs(N.cupSup).toFixed(0)} mm ${N.cupSup >= 0 ? 'above' : 'below'} and ${Math.abs(N.cupMed).toFixed(0)} mm ${N.cupMed >= 0 ? 'medial to' : 'lateral to'} the native centre; ${S.cup.incl}° inclination, ${S.cup.antev}° anteversion.`);
    const soft = []; if (!S.released.piri) soft.push('piriformis still attached'); if (!(S.released.oint || S.released.sgem)) soft.push('conjoint tendon still attached'); if (S.capsule && this.pathLen(S.capsule) < 0.025) soft.push('short capsulotomy'); if (!S.acet.labrumOut && !S.aexposed) soft.push('labrum and rim osteophytes not excised');
    if (S.trial.softRel) soft.push(`gluteus maximus tendon partly released (${S.trial.softRel} mm gained)`);
    lines.push(`Soft tissue and osteophytes: ${soft.length ? soft.join(', ') : 'released; no rim osteophytes left'}.`);
    return lines;
  },
  // problems at trial reduction, with the step that causes each and how to fix it there
  trialProblems() {
    const S = this.S, out = []; const N = this.reductionNumbers(); if (!N) return out;
    const failed = S.trial.failed; const tight = N.tension > 8; const loose = N.L < -6;
    const stemHigh = N.sh - N.shI;
    if (failed || tight || N.L > 8) {
      if (stemHigh > 4 && N.cut - N.cutT > 4) out.push({ key: 'cuthigh', l: 'bad', what: `Neck cut ${N.cut.toFixed(0)} mm above the lesser trochanter (${(N.cut - N.cutT).toFixed(0)} mm too high) and the stem sized up to reach it: it sits ${stemHigh.toFixed(0)} mm higher than planned.`, why: `The leg is ${N.L.toFixed(0)} mm long and the hip too tight to reduce safely.`, how: `Re-cut the neck lower (to about ${N.cutT.toFixed(0)} mm), then broach again with size ${this.plan.stem}.`, tool: 'Saw, then broaches', fix: { steps: ['neck', 'broach'], prep: () => this.prepRecut() }, undoStep: 'neck' });
      else if (stemHigh > 4 || N.toCut > 4) out.push({ key: 'stemhigh', l: 'bad', what: `The broach (size ${sizeLabel(S.broach.size)}) sits ${Math.max(stemHigh, N.toCut).toFixed(0)} mm higher than planned${Math.abs(S.broach.varus) > 2 ? `, ${Math.abs(S.broach.varus)}° ${S.broach.varus > 0 ? 'varus' : 'valgus'}` : ''}.`, why: `Leg ${sgn(N.L)} mm: too tight to reduce safely.`, how: Math.abs(S.broach.varus) > 3 ? 'Re-broach in line with the canal (redo the box cut if it was in varus).' : 'Re-broach one size smaller so it seats lower.', tool: 'Broaches and mallet', fix: { steps: ['broach'], prep: () => this.reBroach(Math.abs(S.broach.varus) > 3 ? 0 : -1) }, undoStep: Math.abs(S.broach.varus) > 3 ? 'box' : 'broach' });
      { const ho = headOffsets(S.trial.headD), hi = nearestIdx(ho, S.trial.headLen); if (hi > 0 || neckIdx(S.trial.high) !== 0) out.push({ key: 'headlong', l: 'warn', what: `Trial ${neckName(S.trial.high)} neck with a ${headLabel(S.trial.headLen)} mm head adds length.`, why: 'Each longer head (about 3.5–5 mm more neck) adds about 3 mm of leg length and offset.', how: hi > 0 ? `Choose a shorter head (${ho.slice(0, hi).map(headLabel).join(' or ')}) here.` : `Choose the ${neckName(0)} neck here.`, tool: 'Trial heads', here: true, noUndo: true, apply: () => { if (hi > 0) S.trial.headLen = ho[hi - 1]; else S.trial.high = 0; this.reduceTrial(false); } }); }
      if (N.cupSup < -4) out.push({ key: 'cuplow', l: 'warn', what: `Cup centre ${(-N.cupSup).toFixed(0)} mm below the native centre.`, why: 'A low cup lengthens the leg.', how: 'Re-position the cup at the level of the native centre (teardrop and transverse ligament).', tool: 'Cup introducer', fix: { steps: ['cup', 'liner'], prep: () => this.reviseCup() }, undoStep: 'cup' });
      if (!S.trial.softRel) out.push({ key: 'soft', l: 'info', what: 'Tight posterior soft tissues.', why: 'A tight gluteus maximus tendon or remaining capsule adds tension; releasing it gains a few millimetres, not centimetres.', how: 'Release the gluteus maximus tendon insertion partly and the rest of the posterior capsule (here).', tool: 'Diathermy', here: true, noUndo: true, apply: () => { S.trial.softRel = 3; this.note('trial', 'info', 'Gluteus maximus tendon partly released and the posterior capsule freed: about 3 mm less tension.'); this.app.session && this.app.session.log('fix', 'Partial release of the gluteus maximus tendon and posterior capsule at trial reduction'); } });
    }
    if (loose || (S.trial.reduced && N.O < -5)) {
      if (N.cut - N.cutT < -4) out.push({ key: 'cutlow', l: 'bad', irreversible: true, what: `Neck cut ${N.cut.toFixed(0)} mm above the lesser trochanter (${(N.cutT - N.cut).toFixed(0)} mm too low).`, why: `Leg ${sgn(N.L)} mm and offset ${sgn(N.O)} mm: a lax hip that dislocates. Bone cannot be added back.`, how: `Restore length and offset with the implants: a longer head (${headOffsets(S.trial.headD).slice(-2).map(headLabel).join(' or ')} mm), ${necks().length > 1 ? `the ${necks()[1].name} neck` : 'a high-offset neck'}, or a stem one size up seated higher.`, tool: 'Trial heads and necks', here: true, undoStep: 'neck', salvage: [`Longer head (${headOffsets(S.trial.headD).slice(-2).map(headLabel).join(' or ')} mm)`, necks().length > 1 ? `${necks()[1].name} neck` : 'High-offset neck', 'Stem one size up, seated higher'], apply: () => { const b = this.bestTrial(); if (b) { S.trial.high = b.high; S.trial.headLen = b.hl; this.reduceTrial(false); } } });
      else if (N.sh - N.shI < -4) out.push({ key: 'stemlow', l: 'warn', what: `The broach (size ${sizeLabel(S.broach.size)}) sits ${(N.shI - N.sh).toFixed(0)} mm lower than planned.`, why: 'Undersized: a short leg, poor proximal fit and subsidence.', how: 'Broach one size up.', tool: 'Broaches', fix: { steps: ['broach'], prep: () => this.reBroach(+1) }, undoStep: 'broach' });
      out.push({ key: 'headshort', l: 'warn', what: `Leg ${sgn(N.L)} mm, offset ${sgn(N.O)} mm with this trial.`, why: 'A short leg or low offset makes the hip lax and unstable, and weakens the abductors.', how: 'Choose a longer head and/or a high-offset neck here (see "Show ideal").', tool: 'Trial heads and necks', here: true, noUndo: true, apply: () => { const b = this.bestTrial(); if (b) { S.trial.high = b.high; S.trial.headLen = b.hl; this.reduceTrial(false); } } });
    }
    const st = S.stab || {};
    for (const k of ['post', 'ant']) { const s = st[k]; if (s && s.disAt !== undefined && s.disAt < 20) {
      const why = k === 'post' ? `Cup ${S.cup.antev}° and stem ${S.broach.version}° anteversion (combined ${S.cup.antev + S.broach.version}°), offset ${sgn(N.O)} mm, leg ${sgn(N.L)} mm${s.imp === 'bone' ? ', bone impingement' : ''}.` : `Cup ${S.cup.antev}° and stem ${S.broach.version}° anteversion (combined ${S.cup.antev + S.broach.version}°).`;
      out.push({ key: 'unstable' + k, l: 'bad', what: `${k === 'post' ? 'Posterior' : 'Anterior'} instability: dislocates at ${s.disAt}° ${k === 'post' ? 'internal' : 'external'} rotation.`, why, how: s.imp === 'bone' ? 'Remove the impinging bone (posterior osteophytes, calcar) and recheck.' : k === 'post' ? (S.cup.antev < 10 ? 'Re-position the cup with more anteversion.' : S.broach.version < 8 ? 'Re-broach with more stem anteversion.' : 'Restore offset and length, or use a larger head.') : 'Reduce the anteversion of the cup or stem.', tool: '', fix: s.imp === 'bone' ? null : (k === 'post' && S.cup.antev < 10) || (k === 'ant' && S.cup.antev > 25) ? { steps: ['cup', 'liner'], prep: () => this.reviseCup() } : (k === 'post' && S.broach.version < 8) || (k === 'ant' && S.broach.version > 25) ? { steps: ['broach'], prep: () => this.reBroach(0) } : null });
    } }
    return out;
  },

  // ================= Fix it here: open the causing step, then come back =================
  startFix(pr) {
    const S = this.S; const back = this.steps[this.cur].id;
    if (!pr.fix || !pr.fix.steps.length) return;
    this.app.session && this.app.session.log('fix', `Fix it here: ${pr.what} → ${pr.fix.steps.map(id => this.steps.find(s => s.id === id).title).join(', then ')}`);
    if (pr.fix.steps[0] === back) { // the fix is in this step: get it ready to do again, and carry on as normal
      if (pr.fix.prep) pr.fix.prep(); else this.redo();
      this.app.ui.toast('Do it again now: ' + pr.how); this.app.ui.render(); this.app.vr && this.app.vr.refresh(); return;
    }
    if (S.trial.reduced && back === 'trial') this.dislocateTrial();
    S.fixMode = { back, steps: pr.fix.steps.slice(), i: 0, what: pr.what, how: pr.how };
    if (pr.fix.prep) pr.fix.prep();
    this.go(this.steps.findIndex(s => s.id === S.fixMode.steps[0]));
  },
  fixNext() {
    const S = this.S, F = S.fixMode; if (!F) return;
    const cur = this.steps[this.cur]; if (cur.canNext && !cur.canNext()) { this.app.ui.toast(cur.blockMsg || 'Finish this first.'); return; }
    F.i++;
    if (F.i < F.steps.length) { this.go(this.steps.findIndex(s => s.id === F.steps[F.i])); return; }
    S.fixMode = null; const back = this.steps.findIndex(s => s.id === F.back);
    this.app.session && this.app.session.log('fix', `Back to ${this.steps[back].title} after the fix.`);
    this.go(back);
  },
  cancelFix() { const F = this.S.fixMode; if (!F) return; this.S.fixMode = null; this.go(this.steps.findIndex(s => s.id === F.back)); },
  // ---------- practice: anything can be undone and tried again ----------
  // Even mistakes that could never be undone in real surgery (neck cut too low, over-reaming, a perforation, a crack).
  // The step is reset together with the later steps that were built on it; if you were further on, those steps are
  // opened in order and you are brought back to where you were. Everything else is kept.
  stepDone(id) {
    const S = this.S;
    switch (id) {
      case 'head': return S.head.removed; case 'box': return !!S.box.entry; case 'canal': return !!S.canal.entry;
      case 'broach': return S.broach.done || !!S.bh; case 'calcar': return S.calcar.done; case 'trial': return S.trial.onTrunnion || S.trial.reduced;
      case 'final': return S.fin.stem || S.fin.head; case 'cup': return S.cup.done || S.cup.seat > 0; case 'liner': return S.liner.done;
      case 'ream': return S.reams.length > 0; default: return !!this.results[id];
    }
  },
  resetStep(id) {
    const S = this.S, app = this.app; const st = this.steps.find(s => s.id === id); if (!st) return;
    if (id === 'trial') { S.trial.onTrunnion = false; S.trial.reduced = false; S.trial.failed = false; S.stab = {}; S.stabHand = null; if (this.trialObj) { app.femurGroup.remove(this.trialObj); this.trialObj = null; } }
    else if (id === 'cup') { this.reviseCup(); st.reset && st.reset(); }
    else if (id === 'calcar') S.calcar.done = false;
    else { st.reset && st.reset(); }
    if (id === 'broach') { if (this.broachObj) { app.femurGroup.remove(this.broachObj); this.broachObj = null; } if (this.trialObj) { app.femurGroup.remove(this.trialObj); this.trialObj = null; } S.broach.toCut = 0; }
    this.results[id] = null;
  },
  practiceUndo(id, opt = {}) {
    const S = this.S; const idx = (k) => this.steps.findIndex(s => s.id === k);
    const curId = this.steps[this.cur].id, ci = this.cur, ti = idx(id); if (ti < 0) return;
    // a neck cut with the head already out: the bone is put back and you cut again (the head stays out)
    const softNeck = id === 'neck' && !opt.full && S.neck.done && S.head.removed;
    const deps = (DEPENDS[id] || []).filter(d => !(softNeck && d === 'head') && this.stepDone(d));
    if (S.trial.reduced || S.fin.reduced) this.dislocateTrial();
    const keepFix = opt.full && S.fixMode && S.fixMode.steps.includes(id); // "Redo step" inside a fix keeps the way back
    if (!keepFix) S.fixMode = null; this.app.sound && this.app.sound.stopAll();
    for (const d of [...deps].sort((a, b) => idx(b) - idx(a))) this.resetStep(d);
    if (softNeck) { S.neck.recut = true; S.neck.anyLevel = true; this.results.neck = null; } else this.resetStep(id);
    const names = deps.map(d => this.steps[idx(d)].title);
    this.app.session && this.app.session.log('restart', `Undo and try again: ${this.steps[ti].title}${names.length ? ' (also reset: ' + names.join(', ') + ')' : ''}.`);
    const chain = [id, ...deps.filter(d => idx(d) < ci)].sort((a, b) => idx(a) - idx(b));
    if (ti < ci && !keepFix) S.fixMode = { back: curId, steps: chain, i: 0, what: `Undo and try again: ${this.steps[ti].title}${chain.length > 1 ? ', then ' + chain.slice(1).map(d => this.steps[idx(d)].title).join(', ') : ''}.`, how: softNeck ? 'The bone is back as it was before the cut: cut the neck again at the level you choose.' : 'Do it again. Your other steps are kept.' };
    this.app.ui.toast(softNeck ? 'Undone: the bone is back. Cut the neck again.' : `Undone: ${this.steps[ti].title}${names.length ? ' and the steps that depended on it' : ''}. Try again.`);
    this.go(ti);
  },
  // preparing a step to be done again, keeping everything else
  prepRecut() { this.S.neck.recut = true; },
  recutNeck(level, plane) {
    const S = this.S; level = Math.max(0.004, level);
    if (level >= S.neck.level - 0.0005 && !S.neck.anyLevel) { this.app.ui.toast('A re-cut can only go lower: bone cannot be added back.'); return; }
    const d = S.neck.level - level;
    if (S.neck.anyLevel) S.neck.prev = []; // practice: the bone was put back, so earlier cuts are gone
    else if (plane) this.keepPrevCut(plane.p, plane.n); // an angled re-cut can leave part of the first cut
    if (plane) { S.neck.hand = { p: plane.p, n: plane.n }; S.neck.useHand = true; S.neck.angle = plane.angle; }
    else if (S.neck.useHand && S.neck.hand) S.neck.hand.p.addScaledVector(this.shaftD, -d);
    if (S.neck.vertHand) S.neck.vertHand.p.addScaledVector(this.shaftD, -d);
    const practice = !!S.neck.anyLevel; S.neck.level = level; S.neck.recut = false; S.neck.anyLevel = false;
    this.applyNeckCut(); this.cutNeck();
    this.note('neck', 'info', practice ? `Cut again (practice): now ${mm(level)} mm above the lesser trochanter.` : `Re-cut ${mm(d)} mm lower, parallel to the first cut: now ${mm(level)} mm above the lesser trochanter.`);
    this.reBroach(0); S.broach.size = Math.min(S.broach.size, this.plan.stem); // the stem no longer needs to be sized up to reach the cut
    this.app.instruments && this.app.instruments.rebuild && this.app.instruments.rebuild('broach');
    this.app.sound && this.app.sound.play('good');
    if (this.steps[this.cur].id !== 'neck') this.app.ui.toast(`Neck cut again: now ${mm(level)} mm above the lesser trochanter (${mm(d)} mm lower).`);
    this.app.session && this.app.session.log('fix', practice ? `Neck cut again in practice at ${mm(level)} mm above the lesser trochanter` : `Neck re-cut ${mm(d)} mm lower (now ${mm(level)} mm above the lesser trochanter)`);
    this.app.ui.render(); this.app.vr && this.app.vr.refresh();
  },
  reBroach(dSize) {
    const S = this.S, app = this.app;
    if (S.trial.reduced) this.dislocateTrial();
    S.broach.done = false; S.bh = null; S.broach.useHand = false; S.broach.size = clamp(S.broach.size + dSize, 1, stemSizes()); S.calcar.done = false;
    S.trial.reduced = false; S.trial.onTrunnion = false; S.trial.failed = false; S.stab = {}; S.stabHand = null;
    if (this.broachObj) { app.femurGroup.remove(this.broachObj); this.broachObj = null; }
    if (this.trialObj) { app.femurGroup.remove(this.trialObj); this.trialObj = null; }
    app.instruments && app.instruments.rebuild && app.instruments.rebuild('broach');
    this.results.broach = null; this.syncUsedInstruments && this.syncUsedInstruments();
  },
  reviseCup() {
    const S = this.S, app = this.app;
    if (S.trial.reduced) this.dislocateTrial();
    S.cup.done = false; S.cup.seat = 0; S.cup.trialDone = false; S.cup.hold = null; S.cup.screws = []; S.liner.done = false; S.trial.reduced = false; S.trial.failed = false; S.stab = {};
    if (this.cupObj) { this.props.remove(this.cupObj); this.cupObj = null; } if (this.screwObj) { app.patient.remove(this.screwObj); this.screwObj = null; }
    this.results.cup = null; this.results.liner = null; this.syncUsedInstruments && this.syncUsedInstruments();
  },
  recutButtons() {
    const S = this.S, T = S.targets.neckLevel; const any = !!S.neck.anyLevel;
    const to = any ? T : Math.min(T, S.neck.level - 0.002);
    const b = [{ label: `${any ? 'Cut' : 'Re-cut'} at ${mm(to)} mm`, primary: true, onClick: () => this.recutNeck(to) }, { label: '2 mm lower', onClick: () => this.recutNeck(S.neck.level - 0.002) }];
    if (any) b.push({ label: '2 mm higher', onClick: () => this.recutNeck(S.neck.level + 0.002) });
    return b;
  },
  recordSalvage(pr, choice) {
    const S = this.S; S.salvage = S.salvage || []; S.salvage.push({ step: this.steps[this.cur].id, what: pr.what, choice });
    this.app.session && this.app.session.log('salvage', `${pr.what} Salvage chosen: ${choice}.`);
    this.note(this.steps[this.cur].id, 'info', `Salvage recorded: ${choice}.`);
    this.app.ui.render(); this.app.vr && this.app.vr.refresh();
  },

  // ================= stability tests after reduction =================
  // shuck test: pull along the femur and see how far the head comes out of the cup
  shuckTest() {
    const S = this.S, app = this.app; if (!S.trial.reduced && !S.fin.reduced) { app.ui.toast('Reduce first.'); return; }
    const N = this.reductionNumbers(); const piston = clamp(2 - 0.4 * N.tension, 0, 15);
    const id = this.steps[this.cur].id; const fb = (this.results[id]?.fb || []).filter(f => !f.t.startsWith('Shuck test'));
    fb.push(piston > 5 ? { l: 'warn', t: `Shuck test: the head pistons ${piston.toFixed(0)} mm out of the cup. The hip is lax: restore length and offset (longer head or high-offset neck).` } : piston < 1 ? { l: 'warn', t: 'Shuck test: no movement at all – the hip is tight. Check leg length.' } : { l: 'good', t: `Shuck test: ${piston.toFixed(0)} mm of piston. Good soft-tissue tension.` });
    this.setResult(id, fb); S.shuck = piston;
    const d = this.shaftD.clone().transformDirection(app.rig.Mfem).negate().multiplyScalar(piston / 1000);
    this.animatePose({ flex: 20, add: 0, rot: 0, knee: 30 }, 0.6, () => this.animatePose({ shift: d }, 0.4, () => setTimeout(() => this.animatePose({ shift: new THREE.Vector3() }, 0.4), 500)));
    app.sound && app.sound.play(piston > 5 ? 'warn' : 'clunk', { gain: 0.6 });
  },
  // leg length against the other side: knees stacked with both hips flexed, as in the lateral position
  legLengthTest() {
    const S = this.S, app = this.app; if (!S.trial.reduced && !S.fin.reduced) { app.ui.toast('Reduce first.'); return; }
    const N = this.reductionNumbers(); const L = N.L;
    const id = this.steps[this.cur].id; const fb = (this.results[id]?.fb || []).filter(f => !f.t.startsWith('Leg length check'));
    fb.push(Math.abs(L) <= 5 ? { l: 'good', t: `Leg length check: with the knees stacked, the operated knee is level with the other within ${Math.abs(L).toFixed(0)} mm.` } : { l: Math.abs(L) > 10 ? 'bad' : 'warn', t: `Leg length check: the operated knee sits ${Math.abs(L).toFixed(0)} mm ${L > 0 ? 'beyond' : 'short of'} the other knee – the leg is ${Math.abs(L).toFixed(0)} mm ${L > 0 ? 'longer' : 'shorter'}.` });
    this.setResult(id, fb); S.llCheck = L;
    this.animatePose({ flex: 40, add: 0, rot: 0, knee: 60 }, 0.9);
  },

  // ================= the controls on the step card (screen and VR) =================
  fixControls(st) {
    const S = this.S, ses = this.app.session; const practice = !ses || ses.showHints; const out = [];
    if (this.app.inspect && this.app.inspect.open) out.push(this.app.inspect.control()); // the pelvis taken out to look at
    if (this.app.body && this.app.body.open) out.push(this.app.body.control()); // the whole body lifted out of the bed
    // fixing for another step: a banner with the way back
    if (S.fixMode && S.fixMode.steps.includes(st.id)) {
      const F = S.fixMode; const last = F.i >= F.steps.length - 1; const backT = this.steps.find(s => s.id === F.back).title;
      const items = [];
      if (st.id === 'neck' && S.neck.done) items.push(...this.recutButtons());
      items.push({ label: last ? `Return to ${backT}` : `Next: ${this.steps.find(s => s.id === F.steps[F.i + 1]).title}`, primary: !(st.id === 'neck' && S.neck.recut), onClick: () => this.fixNext() }, { label: 'Cancel the fix', onClick: () => this.cancelFix() });
      if (this.idealAllowed()) items.push({ label: this.idealOn ? 'Hide ideal' : 'Show ideal', onClick: () => this.toggleIdeal() });
      out.push({ type: 'fix', level: 'info', title: `Fix it here (${F.i + 1} of ${F.steps.length})`, lines: [F.what, F.how, st.id === 'neck' && S.neck.recut ? (S.neck.anyLevel ? 'Cut with the saw at any level, or use a button below.' : 'Cut again with the saw, parallel to the first cut and lower, or use a button below.') : 'Your other steps are kept.'].filter(Boolean), buttons: items });
      return out;
    }
    // practice: the neck bone was put back, cut it again
    if (st.id === 'neck' && S.neck.recut && S.neck.done) out.push({ type: 'fix', level: 'info', title: 'Cut the neck again', lines: [S.neck.anyLevel ? 'Practice: the bone is back as it was. Cut with the saw at the level you choose, or use a button.' : 'Re-cut lower, parallel to the first cut, with the saw or a button.'], buttons: this.recutButtons() });
    const probs = this.problems(st.id);
    // test mode: hidden until the end, except what you must deal with now – a failed reduction, or a mistake that
    // cannot be undone (its salvage options are offered and your choice goes in the report)
    const showFix = practice || S.final || (st.id === 'trial' && (S.trial.failed || probs.some(p => p.l === 'bad'))) || (probs[0] && probs[0].irreversible);
    const idealB = this.idealAllowed() ? [{ label: this.idealOn ? 'Hide ideal' : 'Show ideal', onClick: () => this.toggleIdeal() }] : [];
    if (probs.length && showFix) {
      const pr = probs[0]; const lines = [pr.what, pr.why && 'Why it matters: ' + pr.why, 'How to correct it: ' + pr.how + (pr.tool ? ` (${pr.tool})` : '')].filter(Boolean);
      if (probs.length > 1) lines.push(`Also: ${probs.slice(1, 3).map(p => p.what).join(' ')}`);
      if (st.id === 'trial' && (S.trial.failed || pr.l === 'bad')) { const N = this.reductionNumbers(); if (N) lines.push(...this.reductionReport(N)); }
      const b = [];
      // practice: everything can be undone and tried again – you learn by making the mistake. Test mode: no simple
      // undo for what cannot be undone in surgery; the real salvage options are offered instead.
      if (practice && !pr.noUndo) { const u = pr.undoStep || st.id; b.push({ label: u === st.id ? 'Undo and try again' : `Undo and try again: ${this.steps.find(s => s.id === u).title}`, primary: !pr.fix && !pr.here, onClick: () => this.practiceUndo(u) }); }
      else if (!practice && pr.undo && !pr.irreversible) b.push({ label: 'Undo last action', onClick: () => { this.app.session.log('restart', `Undo: ${pr.what}`); this.redo(); } });
      if (pr.irreversible && practice && pr.salvage) lines.push(`Practice mode: you can undo it and try again. In real surgery it cannot be undone and you would salvage it: ${pr.salvage.join('; ')}.`);
      if (this.idealAllowed()) b.push({ label: 'Show me the correction', onClick: () => this.showCorrection() });
      if (pr.fix) b.push({ label: pr.fix.steps.length && pr.fix.steps[0] !== st.id ? `Fix it here: ${this.steps.find(s => s.id === pr.fix.steps[0]).title}` : 'Let me fix it', primary: true, onClick: () => this.startFix(pr) });
      if (pr.here && pr.apply) b.push({ label: 'Fix it here', primary: !pr.fix, onClick: () => { pr.apply(); this.app.session && this.app.session.log('fix', `${pr.what} → ${pr.how}`); this.app.ui.render(); this.app.vr && this.app.vr.refresh(); } });
      if (pr.salvage && (pr.irreversible)) for (const sv of pr.salvage.slice(0, 2)) b.push({ label: 'Salvage: ' + sv, onClick: () => this.recordSalvage(pr, sv) });
      out.push({ type: 'fix', level: pr.l, title: pr.irreversible ? (practice ? 'In real surgery this cannot be undone' : 'Cannot be undone – salvage') : 'How to fix', lines, buttons: [...b, ...idealB] });
    } else if (idealB.length) {
      const lines = this.idealOn ? this.idealLines(st.id) : [];
      out.push({ type: 'fix', level: 'good', title: '', lines, buttons: idealB, compact: true });
    }
    return out;
  },
};
