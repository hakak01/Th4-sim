// Case session: practice or test mode, saving progress so a case can be continued later,
// the record of restarts and warnings, and the main menu on the page.
import * as THREE from 'three';
import { SYS } from './systems.js';

const KEY = 'thaTrainer.case.v3'; // Part 2: 22 steps (older saved cases are not compatible)
const $ = (id) => document.getElementById(id);

// Vector3 / Matrix4 aware copy for saving the case state
export function pack(x) {
  if (x === null || x === undefined) return x;
  if (x.isVector3) return { __v: [x.x, x.y, x.z] };
  if (x.isVector4) return { __v4: [x.x, x.y, x.z, x.w] };
  if (x.isMatrix4) return { __m: Array.from(x.elements) };
  if (Array.isArray(x)) return x.map(pack);
  if (typeof x === 'object') { const o = {}; for (const [k, v] of Object.entries(x)) if (typeof v !== 'function' && !(v && v.isObject3D)) o[k] = pack(v); return o; }
  return x;
}
export function unpack(x) {
  if (x === null || x === undefined) return x;
  if (Array.isArray(x)) return x.map(unpack);
  if (typeof x === 'object') {
    if (x.__v) return new THREE.Vector3(...x.__v);
    if (x.__v4) return new THREE.Vector4(...x.__v4);
    if (x.__m) return new THREE.Matrix4().fromArray(x.__m);
    const o = {}; for (const [k, v] of Object.entries(x)) o[k] = unpack(v); return o;
  }
  return x;
}

export class Session {
  constructor(app) {
    this.app = app; this.log_ = []; this.mode = 'practice';
    const q = new URLSearchParams(location.search);
    this.testRun = q.has('test');
    if (q.get('mode') === 'test' || q.get('mode') === 'practice') this.mode = q.get('mode');
    this.fresh = q.has('new');
    this.startAt = this.fresh ? q.get('start') : null; // a new case that starts at this step id
    this.saved = this.fresh ? null : this.read();
    if (this.fresh) this.clear();
    setInterval(() => this.save(), 15000);
    addEventListener('pagehide', () => this.save());
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.save(); });
  }
  // saving is cheap but not free: during cutting and reaming it is batched
  requestSave() { if (this._saveT) return; this._saveT = setTimeout(() => { this._saveT = null; this.save(); }, 1500); }
  read() { try { const s = localStorage.getItem(KEY); return s ? JSON.parse(s) : null; } catch (e) { return null; } }
  clear() { try { localStorage.removeItem(KEY); } catch (e) { } }
  // ---------- saving ----------
  save() {
    const app = this.app, P = app.proc; if (!P || P.restoring || this.blockSave) return;
    const rig = app.rig;
    const data = {
      v: 2, t: Date.now(), sys: SYS().id, mode: this.mode, cur: P.cur, results: P.results, log: this.log_,
      S: pack(P.S), rig: pack({ pose: rig.pose, shift: rig.shift, headF: rig.headF, joint: rig.joint }),
      retract: { ...app.retract.serialize(), auto: app.retract.auto || {} },
      structs: app.structs.serialize(), inst: app.instruments.serialize(), view: app.ui.view,
    };
    try { localStorage.setItem(KEY, JSON.stringify(data)); this.lastSave = Date.now(); } catch (e) { }
  }
  restore(d) {
    const app = this.app, P = app.proc; if (!d) return false;
    try {
      this.mode = d.mode || 'practice'; this.log_ = d.log || [];
      P.restoreCase(unpack(d.S), d.results || {}, unpack(d.rig), d.retract, d.cur || 0);
      app.instruments.restore(d.inst); app.structs.restore(d.structs);
      if (d.view) app.ui.setView(d.view);
      app.ui.toast(`Case restored at step ${P.cur + 1}: ${P.steps[P.cur].title}.`);
      return true;
    } catch (e) { console.error(e); app.ui.toast('The saved case could not be restored; starting a new one.'); return false; }
  }
  // ---------- record ----------
  log(kind, text) {
    const P = this.app.proc; const last = this.log_[this.log_.length - 1];
    if (last && last.text === text && Date.now() - last.t < 5000) return;
    this.log_.push({ kind, text, step: P ? P.cur : 0, title: P ? P.steps[P.cur].title : '', t: Date.now() });
  }
  restartStep() {
    const P = this.app.proc; const st = P.steps[P.cur];
    P.redo(); this.save(); // the undo itself is written to the report
  }
  // a new case; with startId, every step before that step is done to the plan so you can practise that step
  newCase(mode, startId) {
    this.blockSave = true; this.clear();
    const u = new URL(location.href); u.searchParams.set('mode', mode); u.searchParams.set('new', '1'); u.searchParams.delete('test');
    if (startId) u.searchParams.set('start', startId); else u.searchParams.delete('start');
    const s = this.app.renderer.xr.getSession(); if (s) s.end().catch(() => {});
    setTimeout(() => { location.href = u.toString(); }, 150);
  }
  // ---------- what the trainee sees ----------
  visibleFeedback(fb) {
    if (this.mode !== 'test') return fb;
    return fb.length ? [{ l: 'info', t: 'Recorded. In test mode all feedback is shown in the report at the end.' }] : [];
  }
  get showHints() { return this.mode !== 'test'; }
  report() {
    const P = this.app.proc; const items = [];
    for (const st of P.steps) {
      const r = P.results[st.id]; if (!r) continue;
      for (const f of r.fb) if (f.l === 'bad' || f.l === 'warn') items.push({ l: f.l, t: `${st.title}: ${f.t}` });
    }
    for (const e of this.log_) items.push({ l: e.kind === 'restart' || e.kind === 'salvage' ? 'warn' : 'info', t: `${e.title}: ${e.kind === 'fix' ? 'Fix – ' : e.kind === 'salvage' ? 'Salvage – ' : ''}${e.text}` });
    return items;
  }
  onEnterVR() { this.app.ui.hideMenu && this.app.ui.hideMenu(); }
  onExitVR() { this.save(); this.app.ui.toast('You left VR. Your progress is saved; press Enter VR or Passthrough to continue.'); this.app.ui.render(); }

  // ---------- main menu on the page ----------
  showMenu(first) {
    const el = $('menu'); if (!el) return;
    const P = this.app.proc; const s = this.saved;
    $('mContinue').hidden = !(first ? s : true);
    $('mContinue').textContent = first && s ? `Continue saved case (step ${s.cur + 1}: ${P.steps[s.cur] ? P.steps[s.cur].title : ''}, ${s.mode} mode)` : 'Continue this case';
    $('mClose').hidden = first;
    el.hidden = false;
  }
}
