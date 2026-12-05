// Retraction state: how far each incision is held open (Charnley, hand pulls, hand-held retractors),
// local retraction handles on deep tissue, and the deep retraction held by the assistant.
// An edge pulled by hand stays where it is left. Taking a retractor out lets what it held fall back: the Charnley
// (every superficial pull), a hand-held retractor (its own pull), a Hohmann (its deep handle).
import * as THREE from 'three';
import { G } from './mats.js';
import { MAX_CUT_HANDLES, MAX_HANDLES, cutData, cutQueryJS, DEEP_MASK, LAYER } from './deform.js';

export const PULL_LIMIT = { skin: 0.06, fat: 0.06, fascia: 0.065, capsule: 0.025, deep: 0.045 };
const BASE_GAPE = { skin: 0.003, fat: 0.004, fascia: 0.008, capsule: 0.002 };

export class Retraction {
  constructor(app) {
    this.app = app;
    this.charnley = { placed: false, width: 0.046 };
    this.pulls = { skin: [], fat: [], fascia: [], capsule: [] };
    this.capsuleFlap = 0;        // stay-suture retraction of the capsular flap
    this.deep = [];              // [{a: Vector3 rest, r, d: Vector3 rest, mask, id}]
    this.zone = { on: false };   // deep retractors held by the assistant (set per step)
    this.listeners = [];
  }
  cutOf(key) { return this.app.cuts[key]; }
  isCut(key) { return this.cutOf(key).uCN.value > 1; }
  // incision line data for CPU queries
  data(key) { return cutData(this.cutOf(key)); }

  // where along a cut a rest-frame point lies: { s, side, sd, d, z, cd }
  locate(key, rest) {
    const cd = this.data(key); if (!cd) return null;
    const q = {}; if (!cutQueryJS(cd, rest.x, rest.y, rest.z, q)) return null;
    if (q.s <= 0 || q.s >= 1) return null;
    return { s: q.s, side: q.sd >= 0 ? 1 : -1, sd: q.sd, d: q.d, z: q.z, b: new THREE.Vector3(q.bx, q.by, q.bz), cd };
  }
  // opening of one edge at s (m)
  openAt(key, s, side) {
    const cd = this.data(key); if (!cd) return 0;
    let o = cd.spread * Math.pow(Math.max(Math.sin(Math.PI * s), 0), 0.6);
    for (const h of this.layerPulls(key)) if (h.side * side > 0) { const w = (s - h.s) * cd.tot / h.w; o += h.amount * Math.exp(-w * w); }
    return Math.max(0, o);
  }
  // start or continue a pull on an edge; returns the pull record
  pull(key, s, side, w = 0.025) {
    const list = this.pulls[key]; const cd = this.data(key);
    let h = list.find(p => p.side === side && Math.abs(p.s - s) * cd.tot < 0.015);
    if (!h) {
      if (list.length >= MAX_CUT_HANDLES) list.shift();
      h = { s, side, amount: 0, w }; list.push(h);
    }
    return h;
  }
  deepHandle(anchor, r = 0.025, mask = DEEP_MASK) {
    let h = this.deep.find(x => x.a.distanceTo(anchor) < 0.012 && x.mask === mask);
    if (!h) {
      if (this.deep.length >= MAX_HANDLES) this.deep.shift();
      h = { a: anchor.clone(), r, d: new THREE.Vector3(), mask }; this.deep.push(h);
    }
    return h;
  }
  releaseAll() {
    for (const k of Object.keys(this.pulls)) this.pulls[k] = [];
    this.deep = [];
    this.apply();
  }
  // let pulled edges fall back over 0.3 s (a retractor taken out). recs: these pull records; else every pull on these layers.
  // An edge a hand is still holding is left alone.
  fallBack(keys, recs) {
    const app = this.app, held = new Set((app.vr && app.vr.hold || []).filter(h => h && h.rec).map(h => h.rec));
    const list = (recs || keys.flatMap(k => this.pulls[k] || [])).filter(h => h && !held.has(h)); if (!list.length) return;
    const drop = () => { for (const k of Object.keys(this.pulls)) this.pulls[k] = this.pulls[k].filter(h => !list.includes(h)); };
    const P = app.proc; if (!P || !P.anims || P.restoring) { drop(); this.apply(); return; }
    const a0 = list.map(h => h.amount); let t = 0;
    const fn = (dt) => { t = Math.min(1, t + dt / 0.3); const e = t * t * (3 - 2 * t); list.forEach((h, i) => { h.amount = a0[i] * (1 - e); }); if (t >= 1) { drop(); P.anims.delete(fn); app.session && app.session.save(); } this.apply(); };
    P.anims.add(fn);
  }
  setCharnley(placed, width, at) {
    this.charnley.placed = placed; if (width) this.charnley.width = THREE.MathUtils.clamp(width, 0.02, 0.065);
    if (at) { this.charnley.at = at.clone(); this.charnley.s = {}; }
    this.apply();
    this.app.proc && this.app.proc.refreshAnchor && this.app.proc.refreshAnchor();
    this.app.structs && this.app.structs.apply();
  }
  // write everything to the shader uniforms
  apply() {
    const app = this.app, S = app.proc ? app.proc.S : {};
    const ch = this.charnley.placed ? this.charnley.width : 0;
    const C = S.closed || {};
    for (const key of ['skin', 'fat', 'fascia', 'capsule']) {
      const cut = this.cutOf(key); if (cut.uCN.value < 2) { cut.uCHN.value = 0; cut.uCC.value.set(0, 0, 0, 0); continue; }
      let base = BASE_GAPE[key];
      if (key === 'capsule') base = Math.max(base, this.capsuleFlap);
      const closed = !!C[key] || (key === 'capsule' && !!S.repaired);
      if (closed) base = key === 'skin' ? 0.0012 : 0;
      cut.uCSpread.value = base;
      // the Charnley blades hold every superficial layer (skin, fat, fascia lata and the split gluteus maximus) apart over their whole length
      const sC = ch && !closed && key !== 'capsule' ? this.charnleyS(key) : null;
      if (sC !== null) cut.uCC.value.set(sC, ch * (key === 'fascia' ? 1.06 : 1), 0.03, 0.035); else cut.uCC.value.set(0, 0, 0, 0);
      const list = closed ? [] : this.layerPulls(key);
      list.forEach((h, i) => cut.uCH.value[i].set(h.s, h.side, h.amount, h.w));
      cut.uCHN.value = list.length;
    }
    // the assistant's blunt retractor holds gluteus medius and minimus up while the Charnley is in
    const hooks = this.charnley.placed && !C.fascia && app.proc && app.proc.assistHandles ? app.proc.assistHandles() : [];
    const list = C.fascia ? [] : [...hooks, ...this.deep.slice(-(MAX_HANDLES - hooks.length))];
    for (let i = 0; i < list.length; i++) { const h = list[i]; G.uHA.value[i].set(h.a.x, h.a.y, h.a.z, h.r); G.uHD.value[i].set(h.d.x, h.d.y, h.d.z, h.mask); }
    G.uHN.value = list.length;
    app.proc && app.proc.showAssist && app.proc.showAssist(hooks.length > 0);
    app.tissueChanged && app.tissueChanged();
    for (const f of this.listeners) f();
  }
  // where the Charnley sits along one incision (0..1), from the skin point it was seated at
  charnleyS(key) {
    const c = this.charnley; if (!c.at) return 0.5;
    c.s = c.s || {}; if (c.s[key] !== undefined) return c.s[key];
    const loc = this.locate(key, c.at.clone ? c.at : new THREE.Vector3(c.at.x, c.at.y, c.at.z));
    let s = loc ? loc.s : null;
    if (s === null) { // the deep incision may lie a little away from the skin point: use the nearest point along it
      const cd = this.data(key); if (!cd) return 0.5; let best = 1e9; s = 0.5;
      for (const g of cd.seg) for (let t = 0; t <= 1; t += 0.1) { const q = g.a.clone().addScaledVector(g.ab, t); const d = Math.hypot(q.y - c.at.y, q.z - c.at.z); if (d < best) { best = d; s = (g.l0 + t * (g.l1 - g.l0)) / cd.tot; } }
    }
    c.s[key] = Math.min(0.85, Math.max(0.15, s)); return c.s[key];
  }
  // Skin, fat and fascia are retracted together: a pull on one edge drags the layers above and below it.
  layerPulls(key) {
    if (key === 'capsule') return this.pulls.capsule;
    const share = { skin: { fat: 1, fascia: 0.85 }, fat: { skin: 1, fascia: 0.9 }, fascia: { skin: 0.95, fat: 1 } };
    const out = this.pulls[key].map(h => ({ ...h }));
    const C = this.app.proc ? this.app.proc.S.closed || {} : {};
    for (const other of ['skin', 'fat', 'fascia']) {
      if (other === key || C[other] || !this.isCut(other)) continue;
      for (const h of this.pulls[other]) {
        const a = h.amount * share[other][key];
        const near = out.find(q => q.side === h.side && Math.abs(q.s - h.s) < 0.08);
        if (near) near.amount = Math.max(near.amount, a); else out.push({ s: h.s, side: h.side, amount: a, w: h.w });
      }
    }
    return out.sort((a, b) => b.amount - a.amount).slice(0, MAX_CUT_HANDLES);
  }
  // total pull at one place, for warnings
  excess(key, h) { return h.amount + (key === 'skin' ? (this.charnley.placed ? this.charnley.width : 0) : 0) > PULL_LIMIT[key]; }

  serialize() {
    const v = (x) => [x.x, x.y, x.z];
    const ch = { ...this.charnley, at: this.charnley.at ? [this.charnley.at.x, this.charnley.at.y, this.charnley.at.z] : null, s: { ...(this.charnley.s || {}) } };
    return { charnley: ch, pulls: JSON.parse(JSON.stringify(this.pulls)), capsuleFlap: this.capsuleFlap, deep: this.deep.map(h => ({ a: v(h.a), r: h.r, d: v(h.d), mask: h.mask })) };
  }
  restore(o) {
    if (!o) return;
    this.charnley = { ...this.charnley, ...(o.charnley || {}) };
    if (Array.isArray(this.charnley.at)) this.charnley.at = new THREE.Vector3(...this.charnley.at);
    this.pulls = { skin: [], fat: [], fascia: [], capsule: [], ...(o.pulls || {}) };
    this.capsuleFlap = o.capsuleFlap || 0;
    this.deep = (o.deep || []).map(h => ({ a: new THREE.Vector3(...h.a), r: h.r, d: new THREE.Vector3(...h.d), mask: h.mask }));
    this.apply();
  }
}
export { LAYER };
