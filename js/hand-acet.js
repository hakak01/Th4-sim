// Acetabulum by hand: exposure and retractors (B10), labrum and pulvinar, reaming (B11), cup and screws (B12), liner (B13).
// Part of HAND (hand.js); methods of Procedure.
import * as THREE from 'three';
import { sampleVol } from './assets.js';
import { cupRange } from './systems.js';
import { tissueMaterial } from './mats.js';
import { ACET_SHIFT } from './proc.js';

const V3 = (a) => new THREE.Vector3(a[0], a[1], a[2]);
const D2R = Math.PI / 180, R2D = 180 / Math.PI;
const mm = (m) => (m * 1000).toFixed(0);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export const HAND_ACET = {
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

  // ================= B11 reaming by hand =================
  reamFrame(it, d) {
    const S = this.S; const R = S.ream.size / 2000;
    // bone stops the reamer; running, it cuts its way in slowly (acetaim.js)
    { const t0 = this.toBody(d.tip), a0 = this.dirToBody(d.ax); const need = this.domeClear(t0, a0, R - 0.0002);
      const hard0 = need > 0 && sampleVol(this.vol.hip, t0.x, t0.y, t0.z) > -0.0025;
      this.boneStop(it, d, R, this.reamAllow(d, d.isHand || d.trigger, hard0, need)); }
    this.aimShow(it, d);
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
    if (!last || last.size !== S.ream.size || last.c.distanceTo(c) > 0.0004 || last.ax.angleTo(axB) > 3 * D2R) {
      this._reamAdv = 0; // the bed has moved to where the reamer is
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
    S.ream.size = to; this.app.instruments.rebuild('reamer'); if (this.reamerObj && this.reamerObj.parent) this.placeReamer(); this.app.ui.render(); this.app.vr && this.app.vr.refresh();
  },

  // ================= B12 cup by hand =================
  cupFrame(it, d) {
    const S = this.S; if (S.cup.done) return;
    this.cupStop(it, d); this.aimShow(it, d); // the cup stops where it touches bone; the mallet drives it into the bed (acetaim.js)
    if (!S.reams.length) return;
    const R = S.cup.size / 2000; const tipB = this.toBody(d.tip), axB = this.dirToBody(d.ax); const c = tipB.clone().addScaledVector(axB, R);
    const last = S.reams[S.reams.length - 1]; const off = c.clone().sub(last.c); const lateral = off.clone().sub(last.ax.clone().multiplyScalar(off.dot(last.ax))).length();
    S.cup.hold = { c, ax: axB, lateral, depth: off.dot(last.ax) };
    const now = performance.now();
    if (!S.cup.trialDone && lateral < 0.004 && off.dot(last.ax) > -0.003 && off.dot(last.ax) < 0.01) {
      this._cupStill = this._cupStill || now; if (now - this._cupStill > 900) { S.cup.trialDone = true; this.trialCupFeedback(axB); }
    } else this._cupStill = null;
  },
  trialCupFeedback(axB) {
    const S = this.S; const incl = Math.atan2(-axB.x, -axB.z) * R2D, antev = Math.asin(clamp(-axB.y, -1, 1)) * R2D; const T = S.targets;
    this.note('cup', Math.abs(incl - T.incl) <= T.tol && Math.abs(antev - T.antev) <= T.tol ? 'good' : 'warn', `Cup sits in the reamed bed at ${incl.toFixed(0)}° inclination, ${antev.toFixed(0)}° anteversion. Hold it there and strike the introducer with the mallet.`);
  },
  cupStrike(speed) {
    const S = this.S, h = S.cup.hold; if (!h) { this.app.ui.toast('Bring the cup into the reamed acetabulum first.'); return; }
    if (h.lateral > 0.005) { this.offerCupChoice(h.lateral, true); return; }
    const axB = h.ax; if (S.cup.lastAx && S.cup.lastAx.angleTo(axB) > 5 * D2R) this.warnOnce('cupmove', 'The introducer moved between blows: the cup can seat tilted. Hold the guide steady.');
    S.cup.lastAx = axB.clone(); S.cup.seat = (S.cup.seat || 0) + clamp(speed / 2.5, 0.25, 0.5);
    S.cup.incl = Math.round(Math.atan2(-axB.x, -axB.z) * R2D); S.cup.antev = Math.round(Math.asin(clamp(-axB.y, -1, 1)) * R2D);
    if (S.cup.seat >= 1) { this.impactCup(); const I = this.app.instruments; I.rebuild('introducer'); I.home(I.byId.introducer); return { pitch: 0.95 }; }
    this.note('cup', 'info', `Cup ${Math.round(S.cup.seat * 100)}% seated. Keep striking along the introducer.`);
    return { pitch: 0.25 + 0.6 * S.cup.seat }; // the note rises as the cup seats against the bone
  },
  // the cup on the introducer as it is now (in the hand or put down in the wound): null if the introducer is
  // on the tray or the cup is not near the reamed bed
  introducerCup() {
    const S = this.S, I = this.app.instruments, it = I.byId.introducer; const last = S.reams[S.reams.length - 1];
    if (!it || !last || it.state === 'tray' || !it.obj.visible) return null;
    it.obj.updateMatrixWorld(true);
    const axB = this.dirToBody(I.axisWorld(it)); const c = this.toBody(I.tipWorld(it)).addScaledVector(axB, S.cup.size / 2000);
    const off = c.clone().sub(last.c); if (off.length() > 0.02) return null;
    const lateral = off.clone().sub(last.ax.clone().multiplyScalar(off.dot(last.ax))).length();
    return { ax: axB, off, lateral, incl: Math.round(Math.atan2(-axB.x, -axB.z) * R2D), antev: Math.round(Math.asin(clamp(-axB.y, -1, 1)) * R2D) };
  },
  // "Impact cup" button: a cup held in the bed on the introducer is impacted at the angle it is held, not at the
  // slider angles; with the introducer on the tray the sliders set the angles.
  // how: undefined = ask first if the cup is off the reamed centre; 'centre' = move it to the reamed centre
  // (angles kept) and impact; 'here' = impact it where it is held, off centre
  impactCupButton(how) {
    const S = this.S, I = this.app.instruments, h = this.introducerCup();
    S.cup.off = null;
    if (h) {
      if (h.lateral > 0.005 && !how) { this.offerCupChoice(h.lateral); return; }
      S.cup.incl = h.incl; S.cup.antev = h.antev;
      if (h.lateral > 0.005 && how === 'here') S.cup.off = h.off.clone();
    }
    const centred = h && h.lateral > 0.005 && how === 'centre';
    this.cupChoice = null; this.impactCup(); I.rebuild('introducer'); if (h && !I.byId.introducer.held) I.home(I.byId.introducer);
    if (centred) this.note('cup', 'info', `The cup was ${mm(h.lateral)} mm off the reamed centre and was centred for you before impaction.`);
    this.app.ui.render(); this.app.vr && this.app.vr.refresh();
  },
  // the cup is off the reamed centre: offer two choices on the panel (centre it for me / impact it where it is)
  offerCupChoice(lateral, strike) {
    const first = !this.cupChoice; this.cupChoice = mm(lateral);
    const t = `The cup is ${mm(lateral)} mm off the reamed centre. Centre it in the reamed bed, or choose on the panel: "Centre the cup and impact" or "Impact where it is".`;
    if (strike) this.warnOnce('cupoff', t); else this.app.ui.toast(t);
    if (first) { this.app.ui.render(); this.app.vr && this.app.vr.refresh(); }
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
};
