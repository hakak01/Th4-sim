// Page UI: step rail, step card, controls, drawing and tapping on the 3D view.
import * as THREE from 'three';
import { GROUPS, labelFor, nameOf } from './structures.js';
import { SYS, SYSTEMS, SYSTEM_LIST, HEAD_MATS, POWER_SOURCE, preferredSystemId, setPreferredSystem, branded } from './systems.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export class UI {
  constructor(app) {
    this.app = app; this.view = 'patient';
    $('btnNext').onclick = () => app.proc.next();
    $('btnBack').onclick = () => app.proc.back();
    $('btnReset').onclick = () => app.proc.redo();
    $('btnXray').onclick = () => app.xray.open('now');
    $('btnShot').onclick = () => app.shot.take();
    addEventListener('keydown', (e) => { if ((e.key === 'p' || e.key === 'P') && !e.ctrlKey && !e.metaKey && !e.altKey && !/INPUT|SELECT|TEXTAREA/.test(document.activeElement?.tagName || '')) app.shot.take(); });
    $('btnPelvis').onclick = () => app.inspect.toggle();
    $('btnBody').onclick = () => app.body.toggle();
    for (const [id, v] of [['vSkin', 'patient'], ['vDeep', 'deep'], ['vBone', 'bone']]) $(id).onclick = () => this.setView(v);
    $('btnStructs').onclick = () => { $('structs').hidden = !$('structs').hidden; this.buildStructs(); };
    $('sClose').onclick = () => { $('structs').hidden = true; };
    $('sAll').onclick = () => { app.structs.showAll(); this.buildStructs(); };
    $('sPoint').onclick = () => { app.structs.pointHide = !app.structs.pointHide; $('sPoint').classList.toggle('on', app.structs.pointHide); if (app.structs.pointHide) this.toast('Click a structure to hide it.'); };
    $('btnLabels').onclick = () => { app.labels.setAll(!app.labels.all); };
    $('btnNames').onclick = () => { app.structs.labels = !app.structs.labels; this.syncLabelButtons(); if (!app.structs.labels) app.labels.show('hover', null); app.vr && app.vr.drawWrist(); };
    $('btnMenu').onclick = () => app.session.showMenu(false);
    $('mContinue').onclick = () => {
      const ses = app.session;
      // no saved case and a different system chosen: start the new case with it
      if (!ses.saved && !this.restored && preferredSystemId() !== SYS().id && app.proc.cur === 0 && !app.proc.S.incision) { ses.newCase(ses.mode); return; }
      if (ses.saved && !this.restored) { this.restored = true; ses.restore(ses.saved); } this.hideMenu();
    };
    this.buildSystemPicker();
    $('brandSys').textContent = 'right hip · lateral decubitus' + (branded() ? ` · ${SYS().stem.name} + ${SYS().cup.name}` : '');
    $('mPractice').onclick = () => app.session.newCase('practice');
    $('mTest').onclick = () => app.session.newCase('test');
    // practise one step: a new case starts at the chosen step, with the earlier steps done to the plan
    if ($('mStep')) {
      $('mStep').innerHTML = app.proc.steps.map((s, i) => `<option value="${s.id}">${i + 1}. ${s.title}</option>`).join('');
      $('mStep').value = app.session.startAt || app.proc.steps[Math.min(1, app.proc.steps.length - 1)].id;
      $('mStepP').onclick = () => app.session.newCase('practice', $('mStep').value);
      $('mStepT').onclick = () => app.session.newCase('test', $('mStep').value);
    }
    $('mClose').onclick = () => this.hideMenu();
    // sound and vibration settings
    const snd = app.sound;
    if (snd && $('mVol')) { $('mVol').value = snd.vol; $('mMute').checked = snd.muted; $('mVib').value = snd.vib;
      $('mVol').oninput = () => { snd.set({ vol: +$('mVol').value }); snd.ensure(true); snd.play('knock', { pitch: 0.5 }); };
      $('mMute').onchange = () => snd.set({ muted: $('mMute').checked });
      $('mVib').oninput = () => snd.set({ vib: +$('mVib').value }); }
    for (const b of document.querySelectorAll('#leg button')) b.onclick = () => app.proc.legPreset(b.dataset.p);
    app.structs.listeners.push(() => { if (!$('structs').hidden) this.syncStructs(); });
    if (navigator.xr && navigator.xr.isSessionSupported) navigator.xr.isSessionSupported('immersive-vr').then((ok) => { if (ok) { $('btnVR').hidden = false; $('btnVR').onclick = () => app.vr.enter(); } }).catch(() => {});
    app.passthrough.check().then((ok) => { if (ok) { $('btnAR').hidden = false; $('btnAR').onclick = () => app.vr.enter(true); } });
    this.stroke = null; this.strokeLine = null;
    this.ray = new THREE.Raycaster();
    const el = app.renderer.domElement;
    el.addEventListener('pointerdown', (e) => this.down(e));
    el.addEventListener('pointermove', (e) => this.move(e));
    el.addEventListener('pointerup', (e) => this.up(e));
    el.addEventListener('pointercancel', () => { this.endStroke(false); });
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    el.addEventListener('pointerleave', () => { $('tip').hidden = true; app.labels && app.labels.show('hover', null); });
  }
  syncInspect() {
    const b = $('btnPelvis'); if (b) { const on = !!(this.app.inspect && this.app.inspect.open); b.classList.toggle('on', on); b.textContent = on ? 'Pelvis back' : 'Pelvis out'; }
    const c = $('btnBody'); if (c) { const on = !!(this.app.body && this.app.body.open); c.classList.toggle('on', on); c.textContent = on ? 'Body back' : 'Body out'; }
  }
  syncLabelButtons() { $('btnLabels').classList.toggle('on', !!(this.app.labels && this.app.labels.all)); $('btnNames').classList.toggle('on', this.app.structs.labels); }
  hideMenu() { $('menu').hidden = true; }
  // ---------- structures panel ----------
  buildStructs() {
    const S = this.app.structs; const box = $('sList'); box.innerHTML = '';
    for (const gr of GROUPS) {
      const d = document.createElement('details'); if (gr === 'Muscles' || gr === 'Fascia') d.open = false;
      d.innerHTML = `<summary>${esc(gr)}</summary>`;
      for (const st of S.itemsIn(gr)) {
        const row = document.createElement('div'); row.className = 'it'; row.dataset.key = st.key;
        row.innerHTML = `<span title="${esc(st.name)}">${esc(st.name)}</span><input type="checkbox" aria-label="Show ${esc(st.name)}"><input type="range" min="0.1" max="1" step="0.05" aria-label="See-through ${esc(st.name)}">`;
        const [cb, rg] = row.querySelectorAll('input');
        cb.onchange = () => S.set(st.key, { hidden: !cb.checked });
        rg.oninput = () => S.set(st.key, { opacity: +rg.value, hidden: false });
        d.appendChild(row);
      }
      box.appendChild(d);
    }
    this.syncStructs();
  }
  syncStructs() {
    const S = this.app.structs;
    for (const row of document.querySelectorAll('#sList .it')) {
      const s = S.get(row.dataset.key); const [cb, rg] = row.querySelectorAll('input');
      cb.checked = !s.hidden; rg.value = s.opacity; row.classList.toggle('off', !!s.hidden);
    }
  }
  legBox() {
    const p = this.app.rig.pose; const el = $('legAng');
    const t = `Hip  flexion ${p.flex.toFixed(0)}°  adduction ${p.add.toFixed(0)}°  int. rotation ${p.rot.toFixed(0)}°  ·  knee ${p.knee.toFixed(0)}°`;
    if (el.textContent !== t) el.textContent = t;
  }
  toast(t, ms = 3200) { const el = $('toast'); el.textContent = t; el.hidden = false; clearTimeout(this._tt); this._tt = setTimeout(() => el.hidden = true, ms); this.app.vr && this.app.vr.say(t); }

  setView(v) {
    this.view = v;
    $('vSkin').classList.toggle('on', v === 'patient'); $('vDeep').classList.toggle('on', v === 'deep'); $('vBone').classList.toggle('on', v === 'bone');
    this.app.structs.apply();
    this.app.vr && this.app.vr.refresh();
  }

  // ---------- step card ----------
  render() {
    const P = this.app.proc; const st = P.steps[P.cur];
    const ol = $('steps'); ol.innerHTML = '';
    P.steps.forEach((s, i) => {
      const li = document.createElement('li'); if (i === P.cur) li.className = 'cur';
      const r = P.results[s.id]; const hints = this.app.session.showHints || P.S.final;
      li.innerHTML = `<span class="n">${String(i + 1).padStart(2, '0')}</span><span>${esc(s.title)}</span>${r ? (hints ? `<span class="chip ${r.grade}">${{ good: 'OK', warn: 'CHECK', bad: 'ERROR' }[r.grade]}</span>` : '<span class="chip good">DONE</span>') : '<span></span>'}`;
      li.onclick = () => P.go(i); ol.appendChild(li);
    });
    $('cEyebrow').textContent = `Step ${P.cur + 1} of ${P.steps.length} · ${st.eyebrow}`;
    $('cTitle').textContent = st.title;
    $('cText').textContent = typeof st.text === 'function' ? st.text() : st.text;
    $('cInst').innerHTML = st.instruments && st.instruments.length ? `<b>Instruments</b>${esc(st.instruments.join(' · '))}` : '';
    $('cHow').textContent = st.how || '';
    const errs = (this.app.session.showHints && st.errors) ? st.errors : [];
    $('cErr').hidden = !errs.length; $('cErrList').innerHTML = errs.map(([e, f]) => `<li><b>${esc(e)}.</b> ${esc(f)}</li>`).join('');
    const box = $('cCtrls'); box.innerHTML = '';
    for (const c of [...(P.fixControls ? P.fixControls(st) : []), ...(st.controls ? st.controls() : [])]) box.appendChild(this.control(c));
    const fb = $('cFb'); fb.innerHTML = '';
    const all = P.results[st.id]?.fb || []; const shown = (this.app.session.showHints || P.S.final) ? all : this.app.session.visibleFeedback(all);
    for (const f of shown) { const d = document.createElement('div'); d.className = f.l; d.textContent = f.t; fb.appendChild(d); }
    const mb = $('modeBadge'); const m = this.app.session.mode; mb.textContent = m === 'test' ? 'TEST MODE' : 'PRACTICE'; mb.className = 'badge ' + m;
    $('btnBack').disabled = P.cur === 0; $('btnNext').disabled = P.cur === P.steps.length - 1;
    const ctl = this.app.controls;
    if (this.app.drawTarget || this.app.tapTarget) { ctl.mouseButtons = { LEFT: null, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.ROTATE }; ctl.touches = { ONE: null, TWO: THREE.TOUCH.DOLLY_ROTATE }; }
    else { ctl.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN }; ctl.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN }; }
  }
  control(c) {
    const wrap = document.createElement('div');
    if (c.type === 'slider') {
      wrap.className = 'row';
      const id = 'ctl_' + c.id;
      wrap.innerHTML = `<label for="${id}">${esc(c.label)}</label><input id="${id}" type="range" min="${c.min}" max="${c.max}" step="${c.step}"><output for="${id}"></output>`;
      const inp = wrap.querySelector('input'), out = wrap.querySelector('output');
      const fmt = c.fmt || ((v) => (Math.round(v * 10) / 10) + (c.unit ? (c.unit === '°' ? '°' : ' ' + c.unit) : ''));
      inp.value = c.get(); out.textContent = fmt(c.get());
      inp.oninput = () => { c.set(+inp.value); out.textContent = fmt(+inp.value); };
      c._sync = () => { inp.value = c.get(); out.textContent = fmt(c.get()); };
      (this._sync = this._sync || []).push(c);
    } else if (c.type === 'choice') {
      wrap.className = 'row';
      wrap.innerHTML = `<label>${esc(c.label)}</label><div class="seg" role="group" aria-label="${esc(c.label)}" style="grid-column: span 2"></div>`;
      const seg = wrap.querySelector('.seg');
      c.options.forEach((o, i) => { const b = document.createElement('button'); b.textContent = o; if (c.get() === i) b.classList.add('on'); b.onclick = () => { c.set(i); this.render(); }; seg.appendChild(b); });
    } else if (c.type === 'buttons') {
      wrap.className = 'btns';
      for (const it of c.items) { if (it.hidden) continue; const b = document.createElement('button'); b.textContent = it.label; if (it.primary) b.className = 'primary'; b.onclick = () => { it.onClick(); }; wrap.appendChild(b); }
    } else if (c.type === 'readout') {
      wrap.className = 'readout';
      wrap.innerHTML = c.items.map(it => `<div><span>${esc(it.label)}</span><b>${esc(it.value)}</b></div>`).join('');
    } else if (c.type === 'note') {
      wrap.className = 'fb'; wrap.innerHTML = `<div class="info">${esc(c.text)}</div>`;
    } else if (c.type === 'fix') { // "How to fix", "Fix it here" and "Show ideal"
      wrap.className = 'fixbox ' + (c.level || 'info') + (c.compact ? ' compact' : '');
      wrap.innerHTML = (c.title ? `<h4>${esc(c.title)}</h4>` : '') + (c.lines || []).map(t => `<p>${esc(t)}</p>`).join('');
      const bb = document.createElement('div'); bb.className = 'btns';
      for (const it of c.buttons || []) { if (it.hidden) continue; const b = document.createElement('button'); b.textContent = it.label; if (it.primary) b.className = 'primary'; b.onclick = () => { it.onClick(); this.render(); }; bb.appendChild(b); }
      wrap.appendChild(bb);
    }
    return wrap;
  }
  // implant system picker in the main menu, with what each system is and where the numbers come from
  buildSystemPicker() {
    const sel = $('mSys'); if (!sel) return;
    sel.innerHTML = SYSTEM_LIST.map(id => `<option value="${id}">${esc(SYSTEMS[id].label)}</option>`).join('');
    sel.value = preferredSystemId();
    const show = () => {
      const s = SYSTEMS[sel.value], st = s.stem;
      const range = (a) => `${a[0]}–${a[a.length - 1]}`;
      const lines = [];
      lines.push(`<span>${esc(s.blurb)}</span>`);
      lines.push(`<span><b>Stem: ${esc(st.name)}</b> (sizes ${esc(range(st.sizes))}, ${esc(st.taper)} taper). ${esc(st.desc)} Necks: ${esc(st.necks.map(n => n.name).join(', '))}.</span>`);
      lines.push(`<span><b>Cup: ${esc(s.cup.name)}</b> (${s.cup.min}–${s.cup.max} mm). ${esc(s.cup.desc)}${s.cup.liner && s.id !== 'generic' ? ' Liner: ' + esc(s.cup.liner) + '.' : ''}</span>`);
      lines.push(`<span><b>Heads: ${esc(s.heads.name)}</b> ${esc(s.heads.diams.join(' / '))} mm; ${esc(s.heads.mats.map(m => HEAD_MATS[m].name).join(', '))}.</span>`);
      for (const n of s.notes) lines.push(`<span class="note">${esc(n)}</span>`);
      if (s.sources.length) lines.push(`<span class="note">Sources:</span><ul>${[...s.sources, POWER_SOURCE].map(([t, u]) => `<li><a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(t)}</a></li>`).join('')}</ul>`);
      if (s.id !== 'generic') lines.push('<span class="note">Product names are trademarks of their owners. This trainer is not made or endorsed by them. Shapes are simplified from published size tables; check the current IFU before relying on any number.</span>');
      if (s.id !== SYS().id) lines.push(`<span class="note" style="color:var(--warn)">This case uses ${esc(SYS().label)}. Start a new case to use the system above.</span>`);
      $('mSysInfo').innerHTML = lines.join('');
    };
    sel.onchange = () => { setPreferredSystem(sel.value); show(); };
    show();
  }
  syncSliders() { for (const c of (this._sync || [])) c._sync && c._sync(); this.legBox(); }

  // ---------- drawing / tapping ----------
  setRay(e) {
    const r = this.app.renderer.domElement.getBoundingClientRect();
    const v = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    this.ray.setFromCamera(v, this.app.camera);
  }
  down(e) {
    const app = this.app; if (e.button !== 0 && e.pointerType === 'mouse') return;
    this.pdown = { x: e.clientX, y: e.clientY, t: performance.now() };
    if (app.drawTarget) {
      this.setRay(e); const h = app.picker.hit(this.ray, app.drawTarget.keys)[0];
      if (!h) return;
      this.stroke = [h]; this.app.renderer.domElement.setPointerCapture(e.pointerId);
      this.drawLine();
    }
  }
  hover(e) {
    const app = this.app; const tip = $('tip');
    tip.hidden = true;
    if (!app.structs.labels || e.pointerType === 'touch') { app.labels.show('hover', null); return; }
    const now = performance.now(); if (this._ht && now - this._ht < 70) return; this._ht = now;
    // hover-to-name uses the same callout as "All labels": beside the wound with a leader line
    this.setRay(e); const h = app.picker.hit(this.ray, null, 'view')[0];
    app.labels.show('hover', h && labelFor(h.key, h.rest, app) ? h : null, true);
  }
  move(e) {
    if (!this.stroke) { if (!this.pdown) this.hover(e); return; }
    this.setRay(e); const h = this.app.picker.hit(this.ray, this.app.drawTarget.keys)[0];
    if (!h) return;
    const last = this.stroke[this.stroke.length - 1];
    if (h.point.distanceTo(last.point) < 0.002) return;
    this.stroke.push(h); this.drawLine();
  }
  up(e) {
    const app = this.app; const pd = this.pdown; this.pdown = null;
    if (this.stroke) { this.endStroke(true); return; }
    if (app.structs.pointHide && pd && Math.hypot(e.clientX - pd.x, e.clientY - pd.y) < 6) {
      this.setRay(e); const h = app.picker.hit(this.ray, null, 'view')[0];
      if (h) { app.structs.set(h.key, { hidden: true }); this.toast(`Hidden: ${nameOf(h.key)}. "Show all" brings it back.`); return; }
    }
    this.pdown = pd;
    if (app.tapTarget && this.pdown && Math.hypot(e.clientX - this.pdown.x, e.clientY - this.pdown.y) < 6) {
      this.setRay(e); const h = app.picker.hit(this.ray, app.tapTarget.keys)[0];
      if (h) app.tapTarget.onTap(h);
    }
    this.pdown = null;
  }
  endStroke(apply) {
    const s = this.stroke; this.stroke = null;
    if (this.strokeLine) { this.app.scene.remove(this.strokeLine); this.strokeLine = null; }
    if (apply && s && s.length > 1 && this.app.drawTarget) this.app.drawTarget.onStroke(s);
  }
  drawLine() {
    if (this.strokeLine) this.app.scene.remove(this.strokeLine);
    const g = new THREE.BufferGeometry().setFromPoints(this.stroke.map(h => h.point));
    this.strokeLine = new THREE.Line(g, new THREE.LineBasicMaterial({ color: 0x3fe0c8, depthTest: false, transparent: true }));
    this.strokeLine.renderOrder = 20; this.app.scene.add(this.strokeLine);
  }
}
