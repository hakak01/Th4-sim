// Quest 3 / WebXR. Works with controllers and with hand tracking:
//  - grip (or a fist / pinch near it) picks up an instrument from the tray; it follows the hand
//  - grip on a wound edge pulls it open; grip on deep tissue pushes it aside; grip on thigh, knee or foot moves the leg
//  - trigger cuts with a held scalpel or diathermy (hand tracking: touch the tissue with the blade)
//  - touching a structure (fingertip, pointer, or instrument tip) shows its name
//  - left wrist menu (X button, or turn the left palm toward you): labels, structures, leg positions, restart, main menu, exit
import * as THREE from 'three';
import { XRHandModelFactory } from 'three/addons/webxr/XRHandModelFactory.js';
import { XRControllerModelFactory } from 'three/addons/webxr/XRControllerModelFactory.js';
import { solveGrabMulti } from './rig.js';
import { Slot, STEADY } from './xrinput.js';
import { Panel, Tag, C, F } from './panels.js';
import { GROUPS, labelFor, nameOf, STRUCT } from './structures.js';
import { sampleVol } from './assets.js';
import { PULL_LIMIT } from './retract.js';
import { holdOffset } from './instruments.js';
import { shaftGrab, steerByShaft } from './acetaim.js';

// move matrix a part of the way (k, 0..1) toward matrix b: position lerp, rotation slerp
function blendMat(a, b, k) {
  const pa = new THREE.Vector3(), qa = new THREE.Quaternion(), pb = new THREE.Vector3(), qb = new THREE.Quaternion(), sc = new THREE.Vector3();
  a.decompose(pa, qa, sc); b.decompose(pb, qb, new THREE.Vector3());
  return new THREE.Matrix4().compose(pa.lerp(pb, k), qa.slerp(qb, k), sc);
}

const PW = 1024, PH = 1500;
const DEEP_KEYS = ['gmed', 'gmin', 'tfl', 'piri', 'sgem', 'oint', 'igem', 'qf', 'oext', 'capsule', 'vl'];
const NERVE_KEYS = ['sciatic', 'femn', 'sgn', 'obn', 'fa', 'fv', 'sga', 'iga'];
const R2D = 180 / Math.PI;
const BLADES = ['scalpel', 'diathermy'];

export class VRControls {
  constructor(app) {
    this.app = app; const r = app.renderer;
    this.slots = [new Slot(0, r.xr), new Slot(1, r.xr)];
    this.hold = [null, null]; this.steadyMode = 'off'; this.ray = new THREE.Raycaster(); this.msg = '';
    this.sim = false; this._t = 0; this._lastPanel = 0;
    // visuals: pointer rays, hand and controller models
    const hf = new XRHandModelFactory(), cf = new XRControllerModelFactory();
    for (const s of this.slots) {
      app.scene.add(s.ray, s.gripSpace, s.handSpace);
      const lineG = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 0, -1)]);
      s.line = new THREE.Line(lineG, new THREE.LineBasicMaterial({ color: 0x3fe0c8, transparent: true, opacity: 0.65 }));
      s.line.scale.z = 0.6; s.line.visible = false; s.line.matrixAutoUpdate = false; app.scene.add(s.line);
      try { s.handSpace.add(hf.createHandModel(s.handSpace, 'mesh')); } catch (e) { }
      try { s.ctrlModel = cf.createControllerModel(s.gripSpace); s.gripSpace.add(s.ctrlModel); } catch (e) { }
      s.label = new Tag(); s.read = new Tag(0.15, 600, 260); app.scene.add(s.label.mesh, s.read.mesh);
      s.label.hide(); s.read.hide();
    }
    this.legTag = new Tag(0.13, 520, 120); app.scene.add(this.legTag.mesh); this.legTag.hide();
    // panels
    this.main = new Panel('main', 0.56, 0.56 * PH / PW, PW, PH);
    this.main.mesh.position.set(-0.78, 1.32, -0.18); this.main.mesh.rotation.y = 0.75; app.scene.add(this.main.mesh);
    this.wrist = new Panel('wrist', 0.2, 0.275, 800, 1100); app.scene.add(this.wrist.mesh);
    this.structs = new Panel('structs', 0.48, 0.624, 1000, 1300); app.scene.add(this.structs.mesh);
    this.menu = new Panel('menu', 0.5, 0.48, 1000, 960); app.scene.add(this.menu.mesh);
    this.panels = [this.main, this.wrist, this.structs, this.menu];
    this.xpanel = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.5), new THREE.MeshBasicMaterial({ color: 0xffffff }));
    this.xpanel.position.set(0.72, 1.4, -0.3); this.xpanel.rotation.y = -0.6; this.xpanel.visible = false; app.scene.add(this.xpanel);
    this.wristOpen = false; this.wristPage = 'main'; this.confirm = null; this.structGroup = 'Muscles'; this.structPage = 0;
    this.stroke = null; this.sLine = null;
    r.xr.addEventListener('sessionstart', () => { app.sound && app.sound.ensure(true); this.main.visible = true; app.instruments.tray.visible = true; this.refresh(); app.session && app.session.onEnterVR(); });
    r.xr.addEventListener('sessionend', () => { app.sound && app.sound.stopAll(); for (const p of this.panels) p.visible = false; this.xpanel.visible = false; this.releaseAll(); app.instruments.tray.visible = false; for (const s of this.slots) { s.label.hide(); s.read.hide(); } this.legTag.hide(); app.session && app.session.onExitVR(); });
  }
  get active() { return this.app.renderer.xr.isPresenting || this.sim; }
  // ar = true: passthrough (your real room stays visible around the table), see passthrough.js
  async enter(ar = false) {
    if (!navigator.xr) return;
    try {
      const s = await navigator.xr.requestSession(ar ? 'immersive-ar' : 'immersive-vr', { optionalFeatures: ['local-floor', 'bounded-floor', 'hand-tracking'] });
      this.app.renderer.xr.setReferenceSpaceType('local-floor');
      await this.app.renderer.xr.setSession(s);
    } catch (e) { this.app.ui.toast(`${ar ? 'Passthrough' : 'VR'} could not start here. Open this trainer from your own web address in the Quest browser.`); }
  }
  exitVR() { this.app.session && this.app.session.save(); const s = this.app.renderer.xr.getSession(); if (s) s.end(); else this.app.session && this.app.session.onExitVR(); }
  say(t) { this.msg = t; this.refresh(); }
  head() { const cam = this.app.renderer.xr.isPresenting ? this.app.renderer.xr.getCamera() : this.app.camera; const p = new THREE.Vector3(), q = new THREE.Quaternion(); cam.matrixWorld.decompose(p, q, new THREE.Vector3()); return { position: p, quaternion: q }; }

  // ================= main step panel =================
  refresh() {
    const app = this.app; if (!app.proc) return; this.dirtyMain = false;
    const P = app.proc, st = P.steps[P.cur], M = this.main, g = M.begin();
    let y = 60;
    const mode = app.session ? app.session.mode : 'practice';
    M.text(`STEP ${P.cur + 1} OF ${P.steps.length} · ${st.eyebrow.toUpperCase()}`, 40, y, `600 26px ${F.mono}`, C.accent);
    g.font = `700 24px ${F.mono}`; const badge = mode === 'test' ? 'TEST MODE' : 'PRACTICE'; const bw = g.measureText(badge).width + 28;
    g.fillStyle = mode === 'test' ? '#5a3a10' : '#123c36'; M.round(PW - 40 - bw, y - 30, bw, 40, 8); g.fill(); M.text(badge, PW - 26 - bw, y - 1, `700 24px ${F.mono}`, mode === 'test' ? C.warn : C.accent);
    y += 58; g.font = `700 50px ${F.display}`; g.fillStyle = C.fg; y = M.wrap(st.title, 40, y, PW - 80, 54) - 30;
    // while a problem is being fixed, the step description folds away to leave room for "How to fix" and the controls
    const fixC = P.fixControls ? P.fixControls(st) : []; const busy = fixC.some(c => c.title) && !this.showText;
    if (busy) { y += 22; M.btn(40, y, 380, 58, 'Show step instructions', () => { this.showText = true; this.refresh(); }, { size: 24 }); y += 66; }
    else {
      g.font = `400 29px ${F.body}`; g.fillStyle = '#c8d4d7';
      y = M.wrap(typeof st.text === 'function' ? st.text() : st.text, 40, y + 30, PW - 80, 37);
      if (st.instruments && st.instruments.length) { g.fillStyle = C.accent; g.font = `600 24px ${F.body}`; y = M.wrap('Instruments: ' + st.instruments.join(' · '), 40, y + 14, PW - 80, 30); }
      g.fillStyle = C.muted; g.font = `400 25px ${F.body}`;
      y = M.wrap(this.vrHow(st), 40, y + 16, PW - 80, 32); y += 18;
      if (this.showText && fixC.some(c => c.title)) { M.btn(40, y, 380, 58, 'Hide step instructions', () => { this.showText = false; this.refresh(); }, { size: 24 }); y += 66; }
    }
    const errs = app.session && app.session.showHints && st.errors && st.errors.length ? st.errors : null;
    if (errs) { M.btn(40, y, 380, 58, this.showErrors ? 'Hide common errors' : 'Common errors and fixes', () => { this.showErrors = !this.showErrors; this.refresh(); }, { on: this.showErrors, size: 24 }); y += 72; }
    if (errs && this.showErrors) {
      for (const [e, f] of errs) { if (y > PH - 380) break; g.fillStyle = C.warn; g.font = `600 25px ${F.body}`; y = M.wrap(e, 40, y + 26, PW - 80, 31); g.fillStyle = '#dfe8ea'; g.font = `400 24px ${F.body}`; y = M.wrap(f, 40, y + 4, PW - 80, 30) + 10; }
    } else for (const c of [...fixC, ...(st.controls ? st.controls() : [])]) { if (y > PH - 420) break; y = this.drawControl(c, y); }
    const fb = app.session ? app.session.visibleFeedback(P.results[st.id]?.fb || []).slice(-5) : (P.results[st.id]?.fb || []).slice(-5);
    g.font = `400 25px ${F.body}`;
    for (const f of fb) {
      if (y > PH - (this.msg ? 380 : 330)) break;
      g.fillStyle = { good: C.good, warn: C.warn, bad: C.bad, info: C.accent }[f.l]; g.fillRect(40, y + 4, 6, 30); g.fillStyle = '#dfe8ea';
      y = M.wrap(f.t, 58, y + 28, PW - 100, 31) + 10;
    }
    if (this.msg) { g.fillStyle = C.warn; g.font = `600 25px ${F.body}`; M.wrap(this.msg, 40, PH - 300, PW - 80, 30); }
    const p = app.rig.pose; M.text(`Hip: flexion ${p.flex.toFixed(0)}°  adduction ${p.add.toFixed(0)}°  int. rotation ${p.rot.toFixed(0)}°  knee ${p.knee.toFixed(0)}°`, 40, PH - 222, `500 24px ${F.mono}`, C.muted);
    const by = PH - 200; let x = 40;
    for (const [lab, fn] of [['Back', () => P.back()], ['Restart step', () => this.ask('Restart this step?', () => app.session.restartStep())], ['Next', () => P.next()]]) { M.btn(x, by, 300, 80, lab, fn, { on: lab === 'Next' }); x += 316; }
    const view = app.ui.view;
    x = 40; const b2 = by + 96;
    M.btn(x, b2, 170, 76, 'X-ray', () => app.xray.open('now')); x += 182;
    M.btn(x, b2, 230, 76, view === 'patient' ? 'See inside' : view === 'deep' ? 'Bones' : 'Patient', () => app.ui.setView(view === 'patient' ? 'deep' : view === 'deep' ? 'bone' : 'patient')); x += 242;
    M.btn(x, b2, 230, 76, 'Structures', () => this.openStructs()); x += 242;
    M.btn(x, b2, 280, 76, 'Exit VR', () => this.ask('Exit VR? Your progress is saved.', () => this.exitVR()), { kind: 'danger' });
    if (this.confirm && this.confirm.panel === 'main') this.drawConfirm(M);
    M.end();
  }
  vrHow(st) {
    if (st.hand) return st.hand;
    if (this.app.drawTarget) return `Pick up the ${this.app.drawTarget.tool === 'diathermy' ? 'diathermy (or scalpel)' : 'scalpel'} from the tray with the grip button. Hold the trigger and draw with its tip on the tissue. Hand tracking: make a fist or pinch to hold it, then just touch and draw. Grab a wound edge to retract it.`;
    if (this.app.tapTarget) return 'Touch a structure with your fingertip, or point and pull the trigger. Grab the thigh, knee or foot to move the leg.';
    return 'Use the buttons below for this step. Grab the leg to move it at any time. Pick up instruments with the grip button. Left wrist menu: X button, or turn your left palm toward you.';
  }
  drawControl(c, y) {
    const M = this.main, g = M.g; g.font = `500 27px ${F.display}`;
    if (c.type === 'slider') {
      g.fillStyle = C.muted; g.fillText(c.label, 40, y + 46);
      const v = c.get(); const s = c.step || 1;
      M.btn(400, y, 90, 66, '−', () => { c.set(Math.max(c.min, +(c.get() - s).toFixed(4))); this.refresh(); });
      g.fillStyle = C.fg; g.font = `600 30px ${F.mono}`; g.fillText(c.fmt ? c.fmt(v) : `${Math.round(v * 10) / 10}${c.unit ? (c.unit === '°' ? '°' : ' ' + c.unit) : ''}`, 510, y + 46);
      M.btn(700, y, 90, 66, '+', () => { c.set(Math.min(c.max, +(c.get() + s).toFixed(4))); this.refresh(); });
      M.btn(806, y, 80, 66, '−5', () => { c.set(Math.max(c.min, c.get() - 5 * s)); this.refresh(); }, { size: 24 });
      M.btn(896, y, 80, 66, '+5', () => { c.set(Math.min(c.max, c.get() + 5 * s)); this.refresh(); }, { size: 24 });
      return y + 78;
    }
    if (c.type === 'choice') {
      g.fillStyle = C.muted; g.fillText(c.label, 40, y + 46);
      let x = 330; const w = Math.min(160, (PW - 370) / c.options.length - 10);
      c.options.forEach((o, i) => { M.btn(x, y, w, 66, o, () => { c.set(i); this.refresh(); this.app.ui.render(); }, { on: c.get() === i }); x += w + 10; });
      return y + 78;
    }
    if (c.type === 'buttons') {
      let x = 40; for (const it of c.items) { if (it.hidden) continue; const w = Math.max(200, it.label.length * 17 + 40); if (x + w > PW - 40) { x = 40; y += 84; } M.btn(x, y, w, 70, it.label, () => { it.onClick(); this.refresh(); }, { on: it.primary }); x += w + 14; }
      return y + 88;
    }
    if (c.type === 'readout') {
      let i = 0; for (const it of c.items) { const x = 40 + (i % 2) * 480, yy = y + Math.floor(i / 2) * 70; M.text(it.label.toUpperCase(), x, yy + 22, `500 22px ${F.display}`, C.muted); M.text(it.value, x, yy + 56, `600 30px ${F.mono}`, C.fg); i++; }
      return y + Math.ceil(c.items.length / 2) * 70 + 14;
    }
    if (c.type === 'note') { g.fillStyle = C.accent; g.font = `500 27px ${F.body}`; return M.wrap(c.text, 40, y + 30, PW - 80, 33) + 14; }
    if (c.type === 'fix') { // "How to fix", "Fix it here" and "Show ideal"
      const col = { bad: C.bad, warn: C.warn, good: C.good, info: C.accent }[c.level] || C.accent; const y0 = y;
      if (c.title) { g.fillStyle = col; g.font = `700 27px ${F.display}`; g.fillText(c.title.toUpperCase(), 58, y + 30); y += 40; }
      g.font = `400 24px ${F.body}`; g.fillStyle = '#dfe8ea';
      g.font = `400 22px ${F.body}`; for (const t of (c.lines || []).slice(0, c.title ? 5 : 2)) { if (y > PH - 560) break; y = M.wrap(t, 58, y + 24, PW - 100, 26) + 3; }
      g.fillStyle = col; g.fillRect(40, y0 + 6, 6, y - y0 - 6);
      let x = 40; y += 8;
      for (const it of c.buttons || []) { if (it.hidden) continue; const w = Math.min(PW - 80, Math.max(190, it.label.length * 15 + 40)); if (x + w > PW - 40) { x = 40; y += 78; } M.btn(x, y, w, 66, it.label, () => { it.onClick(); this.refresh(); this.app.ui.render(); }, { on: it.primary, size: 24 }); x += w + 12; }
      return y + 84;
    }
    return y;
  }
  ask(question, yes, panel) {
    this.confirm = { q: question, yes, panel: panel || (this.wristOpen ? 'wrist' : 'main') };
    this.refresh(); this.drawWrist(); this.drawMenu();
  }
  drawConfirm(P) {
    const g = P.g; const w = P.W - 80, h = 300, x = 40, y = (P.H - h) / 2;
    g.fillStyle = 'rgba(5,10,12,0.75)'; g.fillRect(0, 0, P.W, P.H);
    g.fillStyle = '#1b2a31'; P.round(x, y, w, h, 20); g.fill(); g.strokeStyle = C.warn; g.lineWidth = 3; g.stroke();
    P.buttons = [];
    g.font = `700 38px ${F.display}`; g.fillStyle = C.fg; P.wrap(this.confirm.q, x + 30, y + 70, w - 60, 44);
    const bw = (w - 90) / 2;
    P.btn(x + 30, y + h - 110, bw, 80, 'Yes', () => { const f = this.confirm.yes; this.confirm = null; f(); this.refresh(); this.drawWrist(); this.drawMenu(); }, { on: true });
    P.btn(x + 60 + bw, y + h - 110, bw, 80, 'No', () => { this.confirm = null; this.refresh(); this.drawWrist(); this.drawMenu(); });
  }

  // ================= wrist menu =================
  drawWrist() {
    const W = this.wrist, app = this.app; if (!W.visible && !this.sim) { W.dirty = true; return; }
    const g = W.begin(); const S = app.structs; const I = app.instruments; let y = 30;
    W.text('MENU', 30, y + 30, `700 30px ${F.mono}`, C.accent);
    const bw = 236, bh = 82, gap = 14; const row = (labels, yy) => { let x = 24; const w = labels.length > 3 ? (752 - gap * 3) / 4 : bw; for (const [l, fn, o] of labels) { W.btn(x, yy, w, bh, l, fn, o || {}); x += w + gap; } return yy + bh + gap; };
    y = 80;
    const L = app.labels;
    y = row([['All labels', () => L.setAll(!L.all), { on: L.all }], ['Touch labels', () => { S.labels = !S.labels; this.drawWrist(); this.drawStructs(); app.ui.syncLabelButtons(); }, { on: S.labels }], ['Structures', () => this.openStructs()]], y);
    W.text('LEG POSITION', 30, y + 30, `600 24px ${F.mono}`, C.muted); y += 44;
    y = row([['Neutral', () => app.proc.legPreset('neutral')], ['Dislocate', () => app.proc.legPreset('disloc')], ['Acetabulum', () => app.proc.legPreset('acet')]], y);
    y = row([['Femur prep', () => app.proc.legPreset('femur')], ['Stability', () => app.proc.legPreset('stab')], ['Table −', () => this.table(-0.03)]], y);
    y = row([['Tray to me', () => app.instruments.trayToUser(this.head())], ['Tools to tray', () => app.instruments.returnAll()], ['Table +', () => this.table(0.03)]], y);
    y = row([['Release pulls', () => this.ask('Let all hand-pulled edges fall back?', () => app.retract.releaseAll(), 'wrist')], [`Steady: ${this.steadyMode}`, () => { this.steadyMode = { off: 'low', low: 'high', high: 'off' }[this.steadyMode]; for (const s of this.slots) s.reset(); this.drawWrist(); }, { on: this.steadyMode !== 'off' }], ['Main menu', () => this.openMenu()]], y);
    y = row([[app.body && app.body.open ? 'Body back' : 'Body out', () => { app.body.toggle(); this.drawWrist(); }, { on: app.body && app.body.open }], [app.inspect && app.inspect.open ? 'Pelvis back' : 'Pelvis out', () => { app.inspect.toggle(); this.drawWrist(); }, { on: app.inspect && app.inspect.open }], ['Screenshot', () => app.shot && app.shot.take()]], y);
    const pt = app.passthrough, ptBtn = pt && pt.inAR ? [['Passthrough', () => { pt.toggle(); this.drawWrist(); }, { on: pt.on }]] : [];
    y = row([['Restart step', () => this.ask('Restart this step?', () => app.session.restartStep(), 'wrist')], ['Exit VR', () => this.ask('Exit VR? Your progress is saved.', () => this.exitVR(), 'wrist'), { kind: 'danger' }], ['Angles', () => { app.proc.toggleAngles(); this.drawWrist(); }, { on: app.proc.showAngles() }], ...ptBtn], y);
    const p = app.rig.pose; g.font = `500 26px ${F.mono}`; g.fillStyle = C.fg;
    W.wrap(`Flex ${p.flex.toFixed(0)}°  Add ${p.add.toFixed(0)}°  IR ${p.rot.toFixed(0)}°  Knee ${p.knee.toFixed(0)}°`, 30, y + 30, 740, 30); y += 56;
    const sel = I.selected;
    if (sel) {
      W.text(`FINE ADJUST: ${sel.name.toUpperCase()}`, 30, y + 26, `600 22px ${F.mono}`, C.accent); y += 38;
      const sw = 176, sh = 72; let x = 24;
      const nb = (l, k, a) => { W.btn(x, y, sw, sh, l, () => { if (sel.kind === 'charnley' && sel.seated && k === 'x') { app.retract.setCharnley(true, app.retract.charnley.width + a * 0.001); I.poseCharnley(); } else I.nudge(k, a); }, { size: 26 }); x += sw + 12; };
      nb('◀ 1 mm', 'x', -1); nb('1 mm ▶', 'x', 1); nb('▲ 1 mm', 'z', -1); nb('1 mm ▼', 'z', 1); y += sh + 12; x = 24;
      nb('In 1 mm', 'axis', 1); nb('Out 1 mm', 'axis', -1); nb('Tilt −1°', 'tilt', -1); nb('Tilt +1°', 'tilt', 1); y += sh + 12; x = 24;
      nb('Turn −1°', 'turn', -1); nb('Turn +1°', 'turn', 1);
    }
    if (this.confirm && this.confirm.panel === 'wrist') this.drawConfirm(W);
    W.end();
  }
  placeWrist(dt) {
    const s = this.slots.find(q => q.connected && q.side === 'left'); const W = this.wrist;
    if (!s) { W.visible = false; return; }
    const head = this.head();
    if (s.isHand) { // palm toward the face opens it
      const toHead = head.position.clone().sub(s.pos).normalize(); const facing = s.palmN.dot(toHead);
      this._palmT = (this._palmT || 0) + (facing > 0.6 ? dt : -dt);
      this._palmT = Math.max(-0.6, Math.min(0.6, this._palmT));
      if (this._palmT > 0.25 && !this.wristOpen) { this.wristOpen = true; this.drawWrist(); }
      if (this._palmT < -0.4 && this.wristOpen && !this.confirm) this.wristOpen = false;
    } else if (s.btnEdge.x) { this.wristOpen = !this.wristOpen; if (this.wristOpen) this.drawWrist(); }
    W.visible = this.wristOpen;
    if (!W.visible) return;
    const up = new THREE.Vector3(0, 1, 0);
    const pos = s.isHand ? s.pos.clone().addScaledVector(s.palmN, 0.1).addScaledVector(up, 0.06) : s.pos.clone().addScaledVector(up, 0.17);
    W.mesh.position.lerp(pos, W._placed ? Math.min(1, dt * 10) : 1); W._placed = true;
    W.mesh.lookAt(head.position);
    if (W.dirty) this.drawWrist();
  }

  // ================= structures panel =================
  openStructs() { const P = this.structs; const h = this.head(); this.spawnInFront(P, h, 0.6, 0.18); P.visible = true; this.drawStructs(); }
  spawnInFront(P, h, dist, side) {
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(h.quaternion); fwd.y = 0; fwd.normalize();
    const right = new THREE.Vector3().crossVectors(fwd, new THREE.Vector3(0, 1, 0));
    P.mesh.position.copy(h.position).addScaledVector(fwd, dist).addScaledVector(right, side); P.mesh.position.y = h.position.y - 0.12;
    P.mesh.lookAt(h.position.x, P.mesh.position.y, h.position.z);
  }
  drawStructs() {
    const P = this.structs, app = this.app, S = app.structs; if (!P.visible && !this.sim) return;
    const g = P.begin(); let y = 30;
    P.text('STRUCTURES', 34, y + 34, `700 34px ${F.mono}`, C.accent);
    P.btn(P.W - 210, 22, 180, 64, 'Close', () => { P.visible = false; });
    y = 100; let x = 24; const tw = 308;
    GROUPS.forEach((gr, i) => { P.btn(x, y, tw, 64, gr, () => { this.structGroup = gr; this.structPage = 0; this.drawStructs(); }, { on: gr === this.structGroup, size: 25 }); x += tw + 12; if ((i + 1) % 3 === 0) { x = 24; y += 76; } });
    y += 10;
    const items = S.itemsIn(this.structGroup); const per = 8; const pages = Math.max(1, Math.ceil(items.length / per)); this.structPage = Math.min(this.structPage, pages - 1);
    for (const st of items.slice(this.structPage * per, this.structPage * per + per)) {
      const s = S.get(st.key);
      g.font = `600 28px ${F.display}`; g.fillStyle = s.hidden ? C.muted : C.fg; let nm = st.name; while (g.measureText(nm).width > 330 && nm.length > 4) nm = nm.slice(0, -2) + '…'; g.fillText(nm, 30, y + 48);
      P.btn(380, y + 6, 160, 62, s.hidden ? 'Hidden' : 'Shown', () => { S.set(st.key, { hidden: !s.hidden }); this.drawStructs(); }, { on: !s.hidden, size: 25 });
      let bx = 556; for (const [lab, op] of [['100%', 1], ['50%', 0.5], ['20%', 0.2]]) { P.btn(bx, y + 6, 130, 62, lab, () => { S.set(st.key, { opacity: op, hidden: false }); this.drawStructs(); }, { on: Math.abs(s.opacity - op) < 0.01 && !s.hidden, size: 25 }); bx += 142; }
      y += 80;
    }
    y = P.H - 190;
    if (pages > 1) { P.btn(24, y, 160, 70, '◀', () => { this.structPage = Math.max(0, this.structPage - 1); this.drawStructs(); }); P.text(`${this.structPage + 1} / ${pages}`, 210, y + 48, `600 30px ${F.mono}`, C.fg); P.btn(330, y, 160, 70, '▶', () => { this.structPage = Math.min(pages - 1, this.structPage + 1); this.drawStructs(); }); }
    y += 90;
    P.btn(24, y, 300, 76, 'Show all', () => { S.showAll(); this.drawStructs(); });
    P.btn(340, y, 330, 76, `Point & hide: ${S.pointHide ? 'on' : 'off'}`, () => { S.pointHide = !S.pointHide; this.drawStructs(); }, { on: S.pointHide });
    P.btn(686, y, 290, 76, `All labels: ${app.labels.all ? 'on' : 'off'}`, () => { app.labels.setAll(!app.labels.all); this.drawStructs(); }, { on: app.labels.all });
    P.end();
  }

  // ================= main menu =================
  openMenu() { const P = this.menu; this.spawnInFront(P, this.head(), 0.6, 0); P.visible = true; this.drawMenu(); }
  drawMenu() {
    const P = this.menu, app = this.app; if (!P.visible && !this.sim) return;
    const g = P.begin(); const ses = app.session;
    P.text('POSTERIOR THA TRAINER', 40, 70, `700 40px ${F.display}`, C.fg);
    P.text(`${ses.mode === 'test' ? 'Test' : 'Practice'} mode · now at step ${app.proc.cur}: ${app.proc.steps[app.proc.cur].title}`, 40, 116, `500 26px ${F.body}`, C.muted);
    let y = 160;
    P.btn(40, y, 920, 92, 'Continue this case', () => { P.visible = false; }, { on: true }); y += 108;
    P.btn(40, y, 450, 92, 'New case: Practice', () => this.ask('Start a new practice case? This case will be lost.', () => ses.newCase('practice'), 'menu'));
    P.btn(510, y, 450, 92, 'New case: Test', () => this.ask('Start a new test case? This case will be lost.', () => ses.newCase('test'), 'menu')); y += 108;
    g.font = `400 24px ${F.body}`; g.fillStyle = C.muted; y = P.wrap('Practice: hints, the reference line and feedback after each action. Test: no hints or feedback until the end; the final report lists every error and every restart.', 40, y + 30, 920, 30);
    // sound and vibration settings
    const snd = app.sound; y += 20;
    if (snd) {
      P.text(`SOUND ${snd.muted ? 'OFF' : Math.round(snd.vol * 100) + '%'}`, 40, y + 48, `600 28px ${F.mono}`, C.fg);
      P.btn(330, y, 120, 72, '−', () => { snd.set({ vol: Math.max(0, +(snd.vol - 0.1).toFixed(2)) }); snd.play('knock', { pitch: 0.5 }); });
      P.btn(462, y, 120, 72, '+', () => { snd.set({ vol: Math.min(1, +(snd.vol + 0.1).toFixed(2)) }); snd.ensure(true); snd.play('knock', { pitch: 0.5 }); });
      P.btn(600, y, 200, 72, snd.muted ? 'Unmute' : 'Mute', () => { snd.set({ muted: !snd.muted }); }, { on: snd.muted }); y += 88;
      P.text(`VIBRATION ${Math.round(snd.vib * 100)}%`, 40, y + 48, `600 28px ${F.mono}`, C.fg);
      P.btn(330, y, 120, 72, '−', () => { snd.set({ vib: Math.max(0, +(snd.vib - 0.25).toFixed(2)) }); for (const s of this.slots) s.pulse(0.6 * snd.vib, 60); });
      P.btn(462, y, 120, 72, '+', () => { snd.set({ vib: Math.min(1, +(snd.vib + 0.25).toFixed(2)) }); for (const s of this.slots) s.pulse(0.6 * snd.vib, 60); }); y += 88;
    }
    P.btn(40, P.H - 120, 450, 88, 'Exit VR', () => this.ask('Exit VR? Your progress is saved.', () => this.exitVR(), 'menu'), { kind: 'danger' });
    P.btn(510, P.H - 120, 450, 88, 'Close', () => { P.visible = false; });
    if (this.confirm && this.confirm.panel === 'menu') this.drawConfirm(P);
    P.end();
  }

  showXray(canvas, overlay) {
    if (!canvas || !this.active) { this.xpanel.visible = false; return; }
    const c = document.createElement('canvas'); c.width = c.height = 1024; const g = c.getContext('2d');
    g.drawImage(canvas, 0, 0, 1024, 1024); if (overlay) g.drawImage(overlay, 0, 0, 1024, 1024);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    this.xpanel.material.map = t; this.xpanel.material.needsUpdate = true; this.xpanel.visible = true;
    const items = this.app.xray.items || []; this.say(items.map(i => i.t).slice(0, 3).join(' '));
  }
  table(d) { const app = this.app; app.patient.matrix.elements[13] += d; app.patient.matrixWorldNeedsUpdate = true; for (const o of app.scene.children) if (o.userData.furniture && o.name !== 'tray') o.position.y += d; }

  // ================= per-frame =================
  tick(dt) {
    if (!this.active) return;
    const app = this.app; this._t += dt;
    const steady = STEADY[this.steadyMode];
    for (const s of this.slots) s.update(dt, steady);
    const head = this.head();
    this.placeWrist(dt);
    // panels first: a fingertip touching a button, or a pointer + trigger/pinch
    const used = [false, false];
    for (const s of this.slots) {
      if (!s.connected) continue;
      if (this.hold[s.i]) { s.line.visible = false; continue; }
      let best = null;
      if (s.isHand) for (const P of this.panels) { const b = P.pokeAt('s' + s.i, s.tip); if (b) { this.press(P, b, s); used[s.i] = true; } }
      this.ray.ray.origin.copy(s.rayO); this.ray.ray.direction.copy(s.rayD); this.ray.far = 3;
      for (const P of this.panels) { const h = P.rayHit(this.ray); if (h && (!best || h.dist < best.h.dist)) best = { P, h }; }
      for (const P of this.panels) P.showHL(best && best.P === P ? best.h.b : (P.poke['s' + s.i] && P.poke['s' + s.i].near ? P.buttonAt(P.poke['s' + s.i].px || { x: -1, y: -1 }) : null));
      const clickEdge = s.isHand ? s.pinchEdge === 1 : s.trigEdge === 1;
      if (best) {
        s.line.matrix.compose(s.rayO, new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, -1), s.rayD), new THREE.Vector3(1, 1, best.h.dist)); s.line.visible = true;
        if (clickEdge && best.h.b) { this.press(best.P, best.h.b, s); used[s.i] = true; }
        s.pointingPanel = true;
      } else { s.pointingPanel = false; s.line.visible = false; }
      if (this.xpanel.visible && clickEdge && this.ray.intersectObject(this.xpanel)[0]) { this.xpanel.visible = false; used[s.i] = true; }
    }
    // grabs
    for (const s of this.slots) {
      if (!s.connected) continue;
      const startGrab = s.isHand ? ((s.gripEdge === 1) || (s.pinchEdge === 1 && !s.pointingPanel)) : s.gripEdge === 1;
      const endGrab = s.isHand ? (!s.grip && !s.pinch) : !s.grip;
      if (!this.hold[s.i] && startGrab && !used[s.i]) this.beginGrab(s);
      else if (this.hold[s.i] && endGrab) this.endGrab(s);
    }
    this.updateHolds(dt);
    this.detectStrikes(dt);
    // touching, pointing, tapping, labels
    for (const s of this.slots) if (s.connected && !used[s.i]) this.touch(s, head, dt);
    if (this.legTagFor !== undefined && !this.hold.some(h => h && h.type === 'leg')) { this.legTag.hide(); this.legTagFor = undefined; }
    // tags for what each hand holds: in a row above the body, never over the hands
    if (app.labels) { const [l, r] = this.slots[0].side === 'right' ? [this.slots[1], this.slots[0]] : this.slots; app.labels.hud([l.read, this.legTag, r.read], head); }
    if (this.dirtyMain && this._t - (this._lastRefresh || -1) > 0.35) { this._lastRefresh = this._t; this.refresh(); if (this.wrist.visible) this.drawWrist(); }
  }
  press(P, b, s) { this.msg = ''; b.fn(); s.pulse(0.3, 25); if (P === this.main) this.refresh(); else if (P === this.wrist) this.drawWrist(); else if (P === this.structs) this.drawStructs(); else if (P === this.menu) this.drawMenu(); }

  // what is within reach of this hand
  handPoint(s) { return s.isHand && s.pinch && !s.fist ? s.tip.clone().add(s.thumb).multiplyScalar(0.5) : s.pos.clone(); }
  beginGrab(s) {
    const app = this.app, I = app.instruments, R = app.retract, P = app.proc;
    const p = this.handPoint(s); const reach = s.isHand ? 0.05 : 0.065;
    // 0. the pelvis taken out for inspection: it follows the hand, so you can turn it all the way round
    if (app.inspect && app.inspect.near(p)) { const G = app.inspect.g; G.updateMatrixWorld(true); this.hold[s.i] = { type: 'inspect', off: s.pose.clone().invert().multiply(G.matrixWorld) }; s.pulse(0.4, 30); this.say(''); return; }
    // the whole body out of the bed: grab it near the hip and it turns with your hand
    if (app.body && app.body.near(p)) { const B = app.body.pivot; B.updateMatrix(); this.hold[s.i] = { type: 'body', off: s.pose.clone().invert().multiply(B.matrix) }; s.pulse(0.4, 30); this.say(''); return; }
    // 0b. the trolley's push handle (an instrument lying over it is taken first)
    if (I.tray.visible && I.nearTrayHandle(p) && !I.nearest(p, reach)) { this.hold[s.i] = { type: 'tray', off: s.pose.clone().invert().multiply(I.tray.matrixWorld) }; s.pulse(0.4, 30); this.say(''); return; }
    // 0b. a blade (or the arm above it) of the seated Charnley: open or close it. Grab the curved bow to lift or move it.
    const ch = I.byId.charnley;
    if (ch && ch.seated && ch.obj.visible) {
      ch.obj.updateMatrixWorld(true); const lp = ch.obj.worldToLocal(p.clone()); const bx = R.charnley.width + 0.006;
      if (Math.abs(lp.x) > 0.012 && Math.abs(Math.abs(lp.x) - bx) < (s.isHand ? 0.02 : 0.025) && lp.y > -0.08 && lp.y < 0.05 && lp.z > -0.04 && lp.z < 0.09) {
        this.hold[s.i] = { type: 'chBlade', side: Math.sign(lp.x), bx: ch.frameB.bx.clone(), start: app.patient.worldToLocal(p.clone()), w0: R.charnley.width, notch: Math.round(R.charnley.width * 500) };
        s.pulse(0.4, 30); this.say('Move the blade outward to open the Charnley, inward to close it. Grab the curved bow to move or remove it.'); return;
      }
    }
    // 1. the shaft of the reamer or cup introducer held in the other hand: two hands on it
    if (shaftGrab(this, s, p)) return;
    // 1b. an instrument
    const it = I.nearest(p, reach);
    if (it) {
      I.pick(it); const off = s.pose.clone().invert().multiply(it.obj.matrixWorld);
      // the instrument turns into its in-hand position (tip out of the front, or shaft out of the tail) over 0.15 s
      const goal = holdOffset(it, s);
      this.hold[s.i] = { type: 'inst', it, off, goal, t: goal ? 0 : 1 }; s.pulse(0.5, 30);
      if (s.ctrlModel) s.ctrlModel.visible = false;
      this.say(''); return;
    }
    const body = app.patient.worldToLocal(p.clone());
    // the instrument trolley: grab its top (away from the instruments) to move it
    { const T = app.instruments.tray; const lp = T.worldToLocal(p.clone()); if (T.visible && Math.abs(lp.x) < 0.5 && Math.abs(lp.z) < 0.29 && lp.y > -0.06 && lp.y < 0.12) {
      this.hold[s.i] = { type: 'tray', off: s.pose.clone().invert().multiply(T.matrixWorld) }; s.pulse(0.4, 30); return; } }
    // 2. a wound edge
    const edgeKeys = ['skin', 'fat', 'flata', 'itb', 'gmax', 'capsule'];
    const near = app.picker.nearest(p, 0.025, edgeKeys, 'surgery');
    if (near) {
      const key = near.key === 'skin' ? 'skin' : near.key === 'capsule' ? 'capsule' : near.key === 'fat' ? 'fat' : 'fascia';
      if (R.isCut(key)) {
        const loc = R.locate(key, near.rest);
        if (loc && loc.s > 0.04 && loc.s < 0.96 && Math.abs(loc.sd) < R.openAt(key, loc.s, loc.side) + 0.03) {
          const rec = R.pull(key, loc.s, loc.side);
          this.hold[s.i] = { type: 'edge', key, rec, b: loc.b.clone().multiplyScalar(loc.side), start: body.clone(), a0: rec.amount };
          s.pulse(0.4, 30); return;
        }
      }
    }
    // 3. the leg (thigh, knee, foot) unless the hand is in the wound
    const wc = P.S.incision ? P.woundCentre() : null;
    const leg = this.legPoint(body);
    if (leg && (!wc || body.distanceTo(wc) > 0.06)) { this.startLeg(s, leg, body); return; }
    // 4. deep soft tissue in the wound
    const deep = app.picker.nearest(p, 0.02, DEEP_KEYS, 'surgery');
    if (deep && P.S.fascia) {
      const h = R.deepHandle(deep.rest, 0.025); this.hold[s.i] = { type: 'deep', h, start: body.clone(), d0: h.d.clone() }; s.pulse(0.4, 30); return;
    }
    if (leg) { this.startLeg(s, leg, body); return; }
    this.say(s.isHand ? 'Nothing within reach. Close your hand on an instrument, a wound edge or the leg.' : 'Nothing within reach. Squeeze on an instrument, a wound edge or the leg.');
  }
  legPoint(body) {
    const pm = this.app.picker.byKey.skin; const pos = pm.geometry.attributes.position; const w = pm.userData.src.geometry.attributes.skw;
    let bi = -1, bd = 0.11 * 0.11;
    for (let i = 0; i < pos.count; i += 3) { const dx = pos.getX(i) - body.x, dy = pos.getY(i) - body.y, dz = pos.getZ(i) - body.z; const d = dx * dx + dy * dy + dz * dz; if (d < bd && (w.getX(i) > 0.6 || w.getY(i) > 0.6)) { bd = d; bi = i; } }
    if (bi < 0) return null;
    return { rest: new THREE.Vector3().fromBufferAttribute(pm.userData.src.geometry.attributes.position, bi), tibia: w.getY(bi) > 0.5, at: new THREE.Vector3().fromBufferAttribute(pos, bi) };
  }
  startLeg(s, leg, body) {
    this.hold[s.i] = { type: 'leg', rest: leg.rest, onTibia: leg.tibia, offset: body.clone().sub(leg.at) };
    this.app.proc.anim = null; s.pulse(0.5, 40);
  }
  endGrab(s) {
    const h = this.hold[s.i]; this.hold[s.i] = null; if (!h) return;
    const app = this.app;
    if (h.type === 'shaft') { if (s.ctrlModel) s.ctrlModel.visible = true; s.pulse(0.2, 20); return; }
    if (h.type === 'inst') {
      for (const o of this.slots) { const g = this.hold[o.i]; if (g && g.type === 'shaft' && g.it === h.it) { this.hold[o.i] = null; if (o.ctrlModel) o.ctrlModel.visible = true; } } // the steering hand lets go too
      if (this.stroke && this.stroke.slot === s.i) this.finishStroke();
      if (h.it.engaged) { app.retract.fallBack(null, [h.it.engaged.rec]); h.it.engaged = null; } // a hand-held retractor put down: its edge falls back
      app.instruments.drop(h.it); s.read.hide(); if (s.ctrlModel) s.ctrlModel.visible = true;
      this.drawWrist();
    }
    if (h.type === 'edge' || h.type === 'deep') { app.retract.apply(); app.session && app.session.save(); }
    if (h.type === 'chBlade') { app.retract.setCharnley(true, app.retract.charnley.width); app.instruments.poseCharnley(); app.ui.toast(`Charnley open ${Math.round((app.retract.charnley.width * 2 + 0.012) * 1000)} mm between the blades.`); app.session && app.session.save(); }
    if (h.type === 'leg') { app.ui.syncSliders(); this.refresh(); if (this.wrist.visible) this.drawWrist(); }
    s.pulse(0.2, 20);
  }
  releaseAll() { for (const s of this.slots) if (this.hold[s.i]) this.endGrab(s); }

  updateHolds(dt) {
    const app = this.app, R = app.retract, P = app.proc;
    const legGrabs = [];
    for (const s of this.slots) {
      const h = this.hold[s.i]; if (!h) continue;
      const body = app.patient.worldToLocal(this.handPoint(s));
      if (h.type === 'inst') {
        if (h.t < 1) { h.t = Math.min(1, h.t + dt / 0.15); const e = h.t * h.t * (3 - 2 * h.t); h.off = blendMat(h.off, h.goal, h.t >= 1 ? 1 : e); }
        const o = h.it.obj; o.matrix.multiplyMatrices(s.pose, h.off); o.matrix.decompose(o.position, o.quaternion, o.scale); o.updateMatrixWorld(true);
        steerByShaft(this, s, h); // a second hand on the shaft sets its line
        this.useInstrument(s, h.it, dt);
      } else if (h.type === 'tray') {
        const T = app.instruments.tray; const m = s.pose.clone().multiply(h.off); const pos = new THREE.Vector3(), q = new THREE.Quaternion(); m.decompose(pos, q, new THREE.Vector3());
        const e = new THREE.Euler().setFromQuaternion(q, 'YXZ'); T.position.copy(pos); T.position.y = Math.max(0.6, Math.min(1.3, pos.y)); T.rotation.set(0, e.y, 0); T.updateMatrixWorld(true);
      } else if (h.type === 'leg') {
        legGrabs.push({ s, rest: h.rest, onTibia: h.onTibia, target: body.clone().sub(h.offset) });
      } else if (h.type === 'edge') {
        const a = h.a0 + body.clone().sub(h.start).dot(h.b);
        h.rec.amount = Math.max(-0.02, Math.min(0.07, a));
        if (!h._t || this._t - h._t > 0.05) { R.apply(); h._t = this._t; }
        if (R.excess(h.key, h.rec)) this.warn(s, h.key === 'skin' ? 'Too much pull on the skin edge: risk of skin edge necrosis.' : h.key === 'capsule' ? 'Too much pull on the capsular flap: it may tear off before repair.' : 'Too much pull on the fascia and gluteus maximus: muscle crush and bleeding.');
      } else if (h.type === 'body') {
        const B = app.body.pivot; s.pose.clone().multiply(h.off).decompose(B.position, B.quaternion, new THREE.Vector3()); app.body.apply();
      } else if (h.type === 'inspect') {
        const G = app.inspect.g; if (G) { s.pose.clone().multiply(h.off).decompose(G.position, G.quaternion, new THREE.Vector3()); }
      } else if (h.type === 'chBlade') {
        // one blade follows the hand; the ratchet clicks every 2 mm
        const w = THREE.MathUtils.clamp(h.w0 + body.clone().sub(h.start).dot(h.bx) * h.side, 0.02, 0.065);
        if (Math.abs(w - R.charnley.width) > 0.0003) { R.charnley.width = w; app.instruments.poseCharnley(); if (!h._t || this._t - h._t > 0.05) { R.apply(); h._t = this._t; } }
        const notch = Math.round(w * 500); if (notch !== h.notch) { h.notch = notch; app.sound.play('click'); app.sound.pulseSlot(s, 0.3, 15); }
        if (w > 0.06) this.warn(s, 'Charnley opened very wide: the skin edges and gluteus maximus are crushed. Close it a little.');
      } else if (h.type === 'deep') {
        const d = h.d0.clone().add(body.clone().sub(h.start)); if (d.length() > PULL_LIMIT.deep) { d.setLength(PULL_LIMIT.deep); this.warn(s, 'Too much retraction on the deep muscle: crush injury.'); }
        h.h.d.copy(d); if (!h._t || this._t - h._t > 0.05) { R.apply(); h._t = this._t; }
      }
    }
    if (legGrabs.length) {
      const lim = P.jointLimits(); const p0 = { ...app.rig.pose };
      const end = solveGrabMulti(app.rig, legGrabs, lim, 4); app.poseDirty = true; app.ui.syncSliders();
      const pp = app.rig.pose; const speed = Math.max(Math.abs(pp.flex - p0.flex), Math.abs(pp.add - p0.add), Math.abs(pp.rot - p0.rot)) / Math.max(dt, 1e-3);
      const s0 = legGrabs[0].s; const p = app.rig.pose;
      this.legTag.set([`Flex ${p.flex.toFixed(0)}°  Add ${p.add.toFixed(0)}°`, `IR ${p.rot.toFixed(0)}°  Knee ${p.knee.toFixed(0)}°`], end > 0.05 ? C.warn : C.accent);
      this.legTag.mesh.visible = true; this.legTagFor = s0.i; // placed above the body (labels.hud)
      if (end > 0.05) { if (!this._limT || this._t - this._limT > 0.4) { for (const g of legGrabs) g.s.pulse(0.6, 40); this._limT = this._t; } }
      P.legMoved && P.legMoved({ end, speed, dt });
    }
  }
  warn(s, text) { if (!this._warnT || this._t - this._warnT > 2.5) { this.app.ui.toast(text); s.pulse(0.9, 120); this._warnT = this._t; this.app.session && this.app.session.log('warning', text); } }

  // instrument in hand: cutting, retracting, live numbers
  useInstrument(s, it, dt) {
    const app = this.app, P = app.proc, I = app.instruments;
    const tip = I.tipWorld(it), ax = I.axisWorld(it);
    // drawing on tissue: cutting with a blade, marking the skin, suturing with the needle holder
    if (app.drawTarget && (app.drawTarget.tools || BLADES).includes(it.id)) {
      const touch = app.picker.nearest(tip, 0.004, app.drawTarget.keys, 'surgery');
      if (touch) this._touchT = this._t;
      const active = s.isHand ? (touch || (this.stroke && this._t - (this._touchT || 0) < 0.25)) : s.trigger;
      if (active) {
        this.ray.ray.origin.copy(tip).addScaledVector(ax, 0.03); this.ray.ray.direction.copy(ax).negate(); this.ray.far = 0.06;
        const hit = app.picker.hit(this.ray, app.drawTarget.keys)[0]; this.ray.far = Infinity;
        if (!this.stroke) this.stroke = { slot: s.i, pts: [] };
        if (hit) { const last = this.stroke.pts[this.stroke.pts.length - 1]; if (!last || hit.point.distanceTo(last.point) > 0.002) { this.stroke.pts.push(hit); s.pulse(0.15, 12); this.drawStroke(); } if (it.id === 'diathermy') app.sound.loop('buzz', 0, it); }
      } else if (this.stroke && this.stroke.slot === s.i) this.finishStroke();
    }
    // hand-held retractor hooks a wound edge
    if (it.kind === 'retractor') this.langenbeck(s, it, tip);
    // what this instrument does in this step (saw, reamer, corkscrew, introducer, broach...)
    P.onTool && P.onTool(it, { tip, ax, isHand: s.isHand, trigger: s.trigger, dt, slot: s });
    // controllers: B or Y gives a mallet blow to the instrument in this hand
    if (!s.isHand && (s.btnEdge.b || s.btnEdge.y) && it.strikeY) { P.onStrike(it, 1.6); this.refresh(); }
    // backup for a swing: the trigger on the hand holding the mallet strikes the instrument in your other hand (or the one left in the bone)
    if (it.kind === 'mallet' && !s.isHand && s.trigEdge === 1) {
      let target = null; for (const o of this.slots) { const h = this.hold[o.i]; if (o !== s && h && h.it && h.it.strikeY) target = h.it; }
      if (!target) { let bd = 0.5; const mp = I.gripWorld(it); for (const x of I.items) if (x.strikeY && x !== it && x.state === 'placed' && x.obj.visible) { const d = I.strikeWorld(x).distanceTo(mp); if (d < bd) { bd = d; target = x; } } }
      if (target) { P.onStrike(target, 1.6); this.dirtyMain = true; } else this.app.ui.toast('Nothing to strike: hold the chisel, broach or introducer in your other hand.');
    }
    // live numbers next to the instrument
    if (!it._rt || this._t - it._rt > 0.12) { it._rt = this._t; const r = this.readout(it, tip, ax); const extra = P.toolLines ? P.toolLines(it) : null; if (extra) r.lines.push(...extra); s.read.set(r.lines.slice(0, 6), r.color); }
    s.read.mesh.visible = true; // placed above the body with the other hand tags (labels.hud)
  }
  langenbeck(s, it, tip) {
    const app = this.app, R = app.retract; const body = app.patient.worldToLocal(tip.clone());
    if (it.engaged) {
      const e = it.engaged; const a = e.a0 + body.clone().sub(e.start).dot(e.b);
      e.rec.amount = Math.max(-0.02, Math.min(0.07, a)); R.apply();
      const loc = R.locate(e.key, body);
      if (!loc || Math.abs(Math.abs(loc.sd) - R.openAt(e.key, e.rec.s, e.rec.side)) > 0.03) { it.engaged = null; R.fallBack(null, [e.rec]); s.pulse(0.3, 30); } // slipped off: the edge falls back
      if (R.excess(e.key, e.rec)) this.warn(s, 'Too much pull with the retractor: tissue damage.');
      return;
    }
    for (const key of ['skin', 'fat', 'fascia', 'capsule']) {
      if (!R.isCut(key)) continue; const loc = R.locate(key, body); if (!loc || loc.s < 0.05 || loc.s > 0.95) continue;
      const edge = R.openAt(key, loc.s, loc.side) + 0.006;
      if (Math.abs(Math.abs(loc.sd) - edge) < 0.012 && Math.abs(loc.z) < 0.04) {
        const rec = R.pull(key, loc.s, loc.side); it.engaged = { key, rec, b: loc.b.clone().multiplyScalar(loc.side), start: body.clone(), a0: rec.amount };
        s.pulse(0.5, 30); this.app.ui.toast(`Retractor on the ${key === 'skin' ? 'skin' : key === 'capsule' ? 'capsule' : 'fascia'} edge. Pull to open; take the retractor away and the edge falls back.`); return;
      }
    }
  }
  drawStroke() {
    if (this.sLine) this.app.scene.remove(this.sLine);
    const g = new THREE.BufferGeometry().setFromPoints(this.stroke.pts.map(h => h.point));
    this.sLine = new THREE.Line(g, new THREE.LineBasicMaterial({ color: 0x3fe0c8, depthTest: false })); this.sLine.renderOrder = 20; this.app.scene.add(this.sLine);
  }
  finishStroke() {
    const st = this.stroke; this.stroke = null; if (this.sLine) { this.app.scene.remove(this.sLine); this.sLine = null; }
    if (st && st.pts.length > 1 && this.app.drawTarget) this.app.drawTarget.onStroke(st.pts);
  }

  // numbers shown next to the instrument in your hand
  readout(it, tip, ax) {
    const app = this.app, P = app.proc, L = app.assets.L; const lines = [it.name]; let color = C.accent;
    const body = app.patient.worldToLocal(tip.clone()); const axB = ax.clone().transformDirection(new THREE.Matrix4().copy(app.patient.matrixWorld).invert()).normalize();
    const Finv = app.rig.Mfem.clone().invert(); const fem = body.clone().applyMatrix4(Finv); const axF = axB.clone().transformDirection(Finv).normalize();
    const touch = app.picker.nearest(tip, 0.005, null, 'view');
    const nerve = () => { const n = app.picker.nearest(tip, 0.04, NERVE_KEYS, 'surgery'); if (!n) return null; const mm = n.distance * 1000; return { mm, key: n.key }; };
    const boneD = () => Math.min(sampleVol(app.assets.vols.hip, body.x, body.y, body.z), P.removedFem(fem) ? 1 : sampleVol(app.assets.vols.femur, fem.x, fem.y, fem.z));
    if (['blade'].includes(it.kind)) {
      lines.push(touch ? `Touching: ${labelFor(touch.key, touch.rest, app).title}` : 'Not touching tissue');
      const n = nerve(); if (n) { lines.push(`${nameOf(n.key)}: ${n.mm.toFixed(0)} mm`); if (n.mm < 10) color = C.warn; }
    } else if (['retractor', 'hohmann', 'pin', 'skid'].includes(it.kind)) {
      const bd = boneD(); lines.push(bd < 0.0015 ? 'Tip on bone' : `Tip ${(bd * 1000).toFixed(0)} mm from bone`);
      const n = nerve(); if (n) { lines.push(`${nameOf(n.key)}: ${n.mm.toFixed(0)} mm`); if (n.mm < 6) { color = C.bad; this.warnNerve(n); } else if (n.mm < 12) color = C.warn; }
      if (it.engaged) lines.push(`Holding the ${it.engaged.key} edge open ${(it.engaged.rec.amount * 1000).toFixed(0)} mm`);
    } else if (it.kind === 'saw') {
      const n = new THREE.Vector3(1, 0, 0).transformDirection(it.obj.matrixWorld).transformDirection(new THREE.Matrix4().copy(app.patient.matrixWorld).invert()).transformDirection(Finv).normalize();
      const up = P.shaftD, e = P.neckAx.clone().sub(up.clone().multiplyScalar(P.neckAx.dot(up))).normalize();
      const s1 = n.dot(up), c1 = n.dot(e); const ang = Math.atan2(Math.abs(s1), Math.abs(c1)) * R2D; const tilt = Math.asin(Math.min(1, Math.abs(n.dot(new THREE.Vector3().crossVectors(up, e).normalize())))) * R2D;
      const lvl = fem.clone().sub(P.LT).dot(n) / (up.dot(n) || 1e-6);
      lines.push(`Angle to shaft ${ang.toFixed(0)}° (plan ${P.plan.cutAngle}°)`, `Level above LT ${(lvl * 1000).toFixed(0)} mm (plan ${(P.plan.cutLevel * 1000).toFixed(0)})`, `Front-back tilt ${tilt.toFixed(0)}°`);
      if (boneD() < 0) lines.push('Blade in bone');
    } else if (it.kind === 'reamer' || it.kind === 'cup') {
      const a = axB; const A = Math.asin(Math.max(-1, Math.min(1, -a.y))) * R2D, I2 = Math.atan2(-a.x, -a.z) * R2D;
      const R0 = it.id === 'reamer' ? P.S.ream.size / 2000 : (it.id === 'introducer' ? P.S.cup.size / 2000 : P.plan.cup / 2000);
      const c = body.clone().addScaledVector(axB, R0); const off = c.clone().sub(P.A);
      const T = P.S.targets; lines.push(`Inclination ${I2.toFixed(0)}° (target ${T.incl} ± ${T.tol})`, `Anteversion ${A.toFixed(0)}° (target ${T.antev} ± ${T.tol})`, `Centre ${(off.length() * 1000).toFixed(0)} mm from the native centre`);
      if (Math.abs(I2 - T.incl) > T.tol || Math.abs(A - T.antev) > T.tol) color = C.warn;
    } else if (it.kind === 'femoral' || it.kind === 'broach') {
      const up = P.canalD; const pc = P.pcAxis.clone().sub(up.clone().multiplyScalar(P.pcAxis.dot(up))).normalize(); const ap = new THREE.Vector3().crossVectors(pc, up).normalize();
      const a = axF; const vv = Math.atan2(a.dot(pc), a.dot(up)) * R2D; const fl = Math.atan2(a.dot(ap), a.dot(up)) * R2D;
      const vers = it.kind === 'broach' ? (() => { const med = new THREE.Vector3(1, 0, 0).transformDirection(it.obj.matrixWorld).transformDirection(new THREE.Matrix4().copy(app.patient.matrixWorld).invert()).transformDirection(Finv); const m = med.sub(up.clone().multiplyScalar(med.dot(up))).normalize(); return Math.atan2(new THREE.Vector3().crossVectors(pc, m).dot(up), pc.dot(m)) * R2D; })() : null;
      lines.push(`${vv >= 0 ? 'Varus' : 'Valgus'} ${Math.abs(vv).toFixed(0)}°  ·  tilted ${fl >= 0 ? 'anterior' : 'posterior'} ${Math.abs(fl).toFixed(0)}°`);
      if (vers !== null) lines.push(`Anteversion ${(-vers).toFixed(0)}° (target ${P.S.targets.version}°)`);
      if (Math.abs(vv) > 3) color = C.warn;
      const cut = P.S.neck.done ? P.neckPlane() : null; if (cut) lines.push(`Tip ${((-fem.clone().sub(cut.p).dot(cut.n)) * 1000).toFixed(0)} mm below the neck cut`);
    } else if (it.kind === 'corkscrew') {
      const d = fem.distanceTo(P.H) * 1000; const ang = Math.acos(Math.min(1, Math.abs(axF.dot(P.neckAx)))) * R2D;
      lines.push(`${d.toFixed(0)} mm from the head centre`, `${ang.toFixed(0)}° off the neck axis`);
    }
    return { lines, color };
  }
  // a mallet blow: the mallet head swept through the striking end of an instrument fast enough
  detectStrikes(dt) {
    const app = this.app, I = app.instruments, P = app.proc;
    for (const s of this.slots) {
      const h = this.hold[s.i]; if (!h || h.type !== 'inst' || h.it.kind !== 'mallet') { if (h === null) s._mPrev = null; continue; }
      const m = h.it.obj.matrixWorld; const a = new THREE.Vector3(-0.04, 0.285, 0).applyMatrix4(m), b = new THREE.Vector3(0.04, 0.285, 0).applyMatrix4(m);
      const c = a.clone().add(b).multiplyScalar(0.5); const prev = s._mPrev; s._mPrev = c.clone();
      if (s._mCool > 0) { s._mCool -= dt; continue; }
      if (!prev) continue;
      const v = c.distanceTo(prev) / Math.max(dt, 1e-3); if (v < 0.5) continue;
      let best = null, bd = 0.04;
      for (const it of I.items) {
        if (!it.strikeY || it === h.it || it.state === 'tray' || !it.obj.visible) continue;
        const q = I.strikeWorld(it);
        // closest approach of the swept mallet face (previous to current centre, and across the face)
        const swept = new THREE.Line3(prev, c).closestPointToPoint(q, true, new THREE.Vector3()).distanceTo(q);
        const face = new THREE.Line3(a, b).closestPointToPoint(q, true, new THREE.Vector3()).distanceTo(q);
        const d = Math.min(swept, face); if (d < bd && c.clone().sub(prev).dot(q.clone().sub(prev)) > 0) { bd = d; best = it; }
      }
      if (best) { s._mCool = 0.3; P.onStrike(best, v); this.dirtyMain = true; }
    }
  }
  warnNerve(n) { if (!this._nT || this._t - this._nT > 3) { this._nT = this._t; this.app.ui.toast(`Retractor on or next to the ${nameOf(n.key).toLowerCase()} – move it.`); for (const s of this.slots) if (this.hold[s.i]) s.pulse(1, 150); this.app.session && this.app.session.log('warning', `Retractor within ${n.mm.toFixed(0)} mm of the ${nameOf(n.key).toLowerCase()}`); } }

  // fingertip / pointer: tapping structures, labels, point-and-hide
  touch(s, head, dt) {
    const app = this.app, S = app.structs; const h = this.hold[s.i];
    s.lt = (s.lt || 0) + dt;
    if (h || s.pointingPanel) return; // the label for this hand fades out by itself
    let hit = null, where = null;
    if (s.isHand) {
      if (s.lt > 0.1) { s.lt = 0; s._near = app.picker.nearest(s.tip, 0.009, null, 'view'); }
      if (s._near) { hit = s._near; where = s.tip; }
      // tapping for the identification questions
      if (hit && app.tapTarget && app.tapTarget.keys.includes(hit.key) && (!s._tapT || this._t - s._tapT > 0.9)) { s._tapT = this._t; app.tapTarget.onTap(hit); s.pulse(0.4, 40); }
    } else {
      if (s.lt > 0.1 || s.trigEdge === 1) { s.lt = 0; this.ray.ray.origin.copy(s.rayO); this.ray.ray.direction.copy(s.rayD); this.ray.far = 2; s._ray = app.picker.hit(this.ray, null, 'view')[0] || null; this.ray.far = Infinity; }
      if (s._ray) { hit = s._ray; where = hit.point; s.line.matrix.compose(s.rayO, new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, -1), s.rayD), new THREE.Vector3(1, 1, s._ray.distance)); s.line.visible = S.labels || S.pointHide || !!app.tapTarget; }
      if (s.trigEdge === 1 && app.tapTarget) { this.ray.set(s.rayO, s.rayD); const t = app.picker.hit(this.ray, app.tapTarget.keys)[0]; if (t) { app.tapTarget.onTap(t); s.pulse(0.4, 40); } }
    }
    const click = s.isHand ? s.pinchEdge === 1 : s.trigEdge === 1;
    if (S.pointHide && click) {
      let target = hit;
      if (s.isHand) { this.ray.ray.origin.copy(s.rayO); this.ray.ray.direction.copy(s.rayD); target = app.picker.hit(this.ray, null, 'view')[0] || null; }
      if (target) { S.set(target.key, { hidden: true }); app.ui.toast(`Hidden: ${nameOf(target.key)}. Show all brings it back.`); s.pulse(0.4, 40); this.drawStructs(); return; }
    }
    // touch-to-name: the same callout as "All labels" – beside the wound, with a leader line to the touched point
    if (hit && S.labels) app.labels.show('s' + s.i, hit);
  }
}
