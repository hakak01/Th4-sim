// Release of the short external rotators, quadratus femoris and obturator externus; tagged tendons folded
// over the sciatic nerve. Methods of Procedure (proc.js).
import * as THREE from 'three';
import { sampleVol } from './assets.js';
import { NAMES } from './scene.js';

const mm = (m) => (m * 1000).toFixed(0);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const ROTATORS = ['piri', 'sgem', 'oint', 'igem', 'qf', 'oext'];

export const RELEASE = {
  // Release of the short external rotators, quadratus femoris and obturator externus from the trochanter.
  // Each muscle can be released fully or partly: the part of its insertion (from superior to inferior) your cut
  // crossed is freed; cut again to free more. Released tendons retract a little; once tagged with a stay suture
  // they are folded back over the sciatic nerve to protect it.
  insExtent(k) {
    this._insExt = this._insExt || {}; if (this._insExt[k]) return this._insExt[k];
    const g = this.app.anat.items[k].geometry; const pos = g.attributes.position, ins = g.attributes.ins; let lo = 9, hi = -9;
    for (let i = 0; i < pos.count; i++) if (ins.getX(i) > 0.8) { const z = pos.getZ(i); lo = Math.min(lo, z); hi = Math.max(hi, z); }
    if (lo > hi) { lo = -9; hi = 9; }
    return (this._insExt[k] = [lo, hi]);
  },
  // how far each stroke point is from the sciatic nerve and from the medial circumflex femoral artery (mm)
  dangerDist(pts) {
    const P = this.app.picker; let sci = 99, mfca = 99, deepQF = 99;
    pts.forEach((p, i) => {
      if (i % 2 && i !== pts.length - 1) return;
      const w = p.point || p.rest.clone().applyMatrix4(this.app.patient.matrixWorld);
      const s = P.nearest(w, 0.015, ['sciatic'], 'surgery'); if (s) sci = Math.min(sci, s.distance * 1000);
      const m = P.nearest(w, 0.015, ['mfca'], 'surgery'); if (m) { mfca = Math.min(mfca, m.distance * 1000); if (p.key === 'qf' || p.key === 'oext') deepQF = Math.min(deepQF, m.distance * 1000); }
    });
    return { sci, mfca, deepQF };
  },
  doRelease(pts) {
    const app = this.app, S = this.S;
    S.relZ = S.relZ || {}; S.relFrac = S.relFrac || {};
    const fb = []; const byK = {};
    for (const p of pts) (byK[p.key] = byK[p.key] || []).push(p);
    const changed = [];
    for (const k of ROTATORS) {
      const hs = byK[k]; if (!hs || hs.length < 2 || S.released[k]) continue;
      const ext = this.insExtent(k); const zs = hs.map(h => h.rest.z);
      let z0 = Math.min(...zs) - 0.004, z1 = Math.max(...zs) + 0.004;
      const prev = S.relZ[k]; if (prev) { z0 = Math.min(z0, prev[0]); z1 = Math.max(z1, prev[1]); }
      const frac = clamp((Math.min(z1, ext[1]) - Math.max(z0, ext[0])) / Math.max(0.004, ext[1] - ext[0]), 0, 1);
      if (frac < 0.08) continue;
      if (frac >= 0.85) { S.released[k] = true; S.relFrac[k] = 1; delete S.relZ[k]; } else { S.relZ[k] = [z0, z1]; S.relFrac[k] = frac; }
      changed.push(k);
    }
    const danger = this.dangerDist(pts);
    if (!changed.length && !pts.some(p => p.key === 'sciatic' || p.key === 'gmed')) { app.ui.toast('Draw across the tendons near their insertion on the trochanter.'); return; }
    for (const k of changed) {
      const hits = byK[k];
      let dmin = 1e9; for (const h of hits) dmin = Math.min(dmin, Math.max(0, sampleVol(this.vol.femur, h.rest.x, h.rest.y, h.rest.z)));
      const name = NAMES[k]; const part = S.released[k] ? 'released' : `partly released (${Math.round(S.relFrac[k] * 100)}% of its insertion; ${this.relPartName(k)} part)`;
      if (k === 'qf') fb.push({ l: 'warn', t: `Quadratus femoris ${part}: branches of the medial circumflex femoral artery run in and deep to it. Coagulate as you go and stay close to bone.` });
      else if (dmin < 0.012) fb.push({ l: 'good', t: `${name} ${part} ${mm(dmin)} mm from the trochanter. Good tendon length for repair.` });
      else if (dmin < 0.025) fb.push({ l: 'warn', t: `${name} ${part} ${mm(dmin)} mm from bone. Closer to the trochanter leaves a longer stump for repair.` });
      else fb.push({ l: 'bad', t: `${name} ${part} ${mm(dmin)} mm from bone: the stump is short and you are working toward the sciatic nerve.` });
      this.applyRelease(k, true);
    }
    // danger: the sciatic nerve lies on the back of the rotators; the medial circumflex artery runs deep to quadratus femoris
    if (pts.some(p => p.key === 'sciatic') || danger.sci < 3) { fb.push({ l: 'bad', t: 'The cut touched the sciatic nerve. It lies on the back of the rotators, medial to your line: keep your cut on the trochanter.' }); this.alarm('sci'); }
    else if (danger.sci < 8) { fb.push({ l: 'warn', t: `Your cut came within ${danger.sci.toFixed(0)} mm of the sciatic nerve. Cut closer to the trochanter, away from it.` }); this.alarm('scinear'); }
    if (danger.deepQF < 4) { fb.push({ l: 'bad', t: `Deep in quadratus femoris, ${danger.deepQF.toFixed(0)} mm from the medial circumflex femoral artery: brisk bleeding. Stay on the posterior surface, close to bone.` }); this.alarm('mfca'); }
    else if (danger.deepQF < 8) fb.push({ l: 'warn', t: `Your cut is ${danger.deepQF.toFixed(0)} mm from the medial circumflex femoral artery in quadratus femoris. Do not go deeper.` });
    if (((byK.gmed || []).length + (byK.gmin || []).length) > 2) fb.push({ l: 'bad', t: 'You cut into gluteus medius/minimus above piriformis. Abductor damage causes a limp.' });
    const rid = this.steps[this.cur].id;
    const prev = (this.results[rid]?.fb || []).filter(f => f.l !== 'info');
    const all = [...prev, ...fb];
    const left = ['piri', 'oint'].filter(k => !S.released[k] && !(k === 'oint' && (S.released.sgem || S.released.igem)));
    const untagged = Object.keys(this.tagTargets()).filter(k => k !== 'capsule' && !S.tags[k]);
    all.push({ l: 'info', t: left.length ? 'Still attached: ' + left.map(k => NAMES[k]).join(', ') + '.' : untagged.length ? 'Now tag each released tendon with a stay suture: it is then folded back over the sciatic nerve.' : 'Released and tagged; the tendons lie folded over the sciatic nerve.' });
    this.setResult(rid, all);
  },
  relPartName(k) { const z = this.S.relZ[k]; if (!z) return 'whole'; const e = this.insExtent(k); const m = ((z[0] + z[1]) / 2 - e[0]) / Math.max(0.001, e[1] - e[0]); return m > 0.62 ? 'upper' : m < 0.38 ? 'lower' : 'middle'; },
  alarm(kind) { const s = this.app.sound; if (s) { s.play('warn'); s.buzz(1, 160); } },
  applyRelease(k, animate) {
    const U = this.mat(k); const S = this.S; const pos = this.app.anat.items[k].geometry.attributes.position, ins = this.app.anat.items[k].geometry.attributes.ins;
    const z = S.relZ && S.relZ[k]; U.uRelZ.value.set(z ? z[0] : -10, z ? z[1] : 10);
    const a = new THREE.Vector3(), b = new THREE.Vector3(); let na = 0, nb = 0;
    for (let i = 0; i < pos.count; i++) { const w = ins.getX(i); const v = new THREE.Vector3().fromBufferAttribute(pos, i); if (z && (v.z < z[0] || v.z > z[1]) && w > 0.85) continue; if (w > 0.85) { a.add(v); na++; } else if (w < 0.25) { b.add(v); nb++; } }
    let to = new THREE.Vector3();
    if (na && nb) { a.multiplyScalar(1 / na); b.multiplyScalar(1 / nb); to.copy(b.clone().sub(a).normalize().multiplyScalar(0.022)).add(new THREE.Vector3(-0.004, 0.006, 0)); }
    const fold = this.foldVector(k); if (fold) to = fold;
    if (animate) { this.animUniform(U.uRel, 1, 0.8); this.animVec(U.uRelV, to, 0.8); } else { U.uRel.value = 1; U.uRelV.value.copy(to); this.app.tissueChanged(); }
  },
  // a tagged tendon is folded back so that its end lies over the sciatic nerve, as a cushion between the nerve and the retractors
  tagOf(k) { return k === 'piri' ? 'piri' : ['sgem', 'oint', 'igem'].includes(k) ? 'conjoint' : k; },
  foldVector(k) {
    const S = this.S; if (!S.tags || !S.tags[this.tagOf(k)] || (S.repairs && S.repairs[this.tagOf(k)])) return null;
    const g = this.app.anat.items[k].geometry; const pos = g.attributes.position, ins = g.attributes.ins; const z = S.relZ && S.relZ[k];
    const a = new THREE.Vector3(); let n = 0; for (let i = 0; i < pos.count; i++) if (ins.getX(i) > 0.85) { const v = new THREE.Vector3().fromBufferAttribute(pos, i); if (z && (v.z < z[0] || v.z > z[1])) continue; a.add(v); n++; }
    if (!n) return null; a.multiplyScalar(1 / n);
    // nearest point of the sciatic nerve, then a little superficial to it (toward the wound) so the tendon lies on top
    const sc = this.app.anat.items.sciatic.geometry.attributes.position; let best = null, bd = 1e9; const v = new THREE.Vector3();
    for (let i = 0; i < sc.count; i += 2) { v.fromBufferAttribute(sc, i); const d = v.distanceToSquared(a); if (d < bd) { bd = d; best = v.clone(); } }
    if (!best) return null;
    const out = this.S.incision ? this.woundNormal() : new THREE.Vector3(-1, 0, 0);
    const target = best.addScaledVector(out, 0.007);
    const vec = target.sub(a); if (vec.length() > 0.07) vec.setLength(0.07);
    return vec;
  },
  foldOverNerve(tagKey) {
    const ks = tagKey === 'conjoint' ? ['sgem', 'oint', 'igem'] : [tagKey];
    for (const k of ks) { if (!(this.S.released[k] || (this.S.relZ && this.S.relZ[k]))) continue; const f = this.foldVector(k); if (f) this.animVec(this.mat(k).uRelV, f, 0.9); }
  },
  animVec(u, to, secs) {
    const from = u.value.clone(); let t = 0;
    const fn = (dt) => { t = Math.min(1, t + dt / secs); const e = t * t * (3 - 2 * t); u.value.lerpVectors(from, to, e); this.app.tissueChanged && this.app.tissueChanged(); if (t >= 1) this.anims.delete(fn); };
    this.anims.add(fn);
  },
  animUniform(u, to, secs) {
    const from = u.value; let t = 0;
    const fn = (dt) => { t = Math.min(1, t + dt / secs); u.value = from + (to - from) * t * t * (3 - 2 * t); this.app.tissueChanged && this.app.tissueChanged(); if (t >= 1) this.anims.delete(fn); };
    this.anims.add(fn);
  },
};
