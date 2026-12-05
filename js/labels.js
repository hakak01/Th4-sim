// Name labels that never sit on the anatomy.
// Each label floats beside the wound, in a column that the program has checked is clear of tissue from where you
// stand (it looks at drapes, table or floor behind it, never skin or the wound). A thin leader line runs from the
// label to the structure. Labels turn to face you and keep the same size as you move your head, and they are
// stacked so that they never overlap.
// "All labels" names every structure you can see in the wound; touching or pointing at a structure (or hovering on
// a computer) adds a label for it in the same style.
import * as THREE from 'three';
import { labelFor } from './structures.js';
import { C, F } from './panels.js';

const PXW = 640, PXH = 128, WM = 0.1, HM = WM * PXH / PXW; // label canvas and size (m) before scaling
const TW = 0.19, TH = TW * PXH / PXW, GAP = TH * 1.22;      // label width, height and row spacing as seen from the eye (tan of the angle)
const SKIP = new Set(['skin', 'fat']);
const SUPERFICIAL = new Set(['flata', 'itb', 'gmax', 'tfl', 'vl']);
const ROWS = [-0.15, -0.075, 0, 0.075, 0.15]; // heights (tan) at which a column must be clear
const DA = 0.03, AMAX = 0.75;                     // search outward from the wound edge for clear space, up to ~37°
const PER_COL = 7, YMAX = 0.16;                   // labels per column before a second column opens further out
const OUTER = ['skin', 'fat', 'flata', 'itb', 'gmax']; // the outer layers: what a label column must not cover
const now = () => performance.now();

class Callout {
  constructor() {
    this.canvas = document.createElement('canvas'); this.canvas.width = PXW; this.canvas.height = PXH; this.g = this.canvas.getContext('2d');
    this.tex = new THREE.CanvasTexture(this.canvas); this.tex.colorSpace = THREE.SRGBColorSpace;
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(WM, HM), new THREE.MeshBasicMaterial({ map: this.tex, transparent: true, depthTest: false, depthWrite: false }));
    this.mesh.renderOrder = 45; this.mesh.visible = false; this.key = ''; this.title = null; this.placed = false;
  }
  set(title, note, color) {
    const k = title + '|' + note + '|' + color; if (k === this.key) return; this.key = k;
    const g = this.g; g.clearRect(0, 0, PXW, PXH);
    g.fillStyle = 'rgba(8,15,18,0.88)'; const r = 20; g.beginPath(); g.moveTo(r, 0); g.arcTo(PXW, 0, PXW, PXH, r); g.arcTo(PXW, PXH, 0, PXH, r); g.arcTo(0, PXH, 0, 0, r); g.arcTo(0, 0, PXW, 0, r); g.closePath(); g.fill();
    g.fillStyle = color || C.accent; g.fillRect(0, 16, 8, PXH - 32);
    const fit = (s, w) => { let t = s; while (g.measureText(t).width > w && t.length > 4) t = t.slice(0, -2) + '…'; return t; };
    g.fillStyle = C.fg; g.font = `700 ${note ? 44 : 52}px ${F.display}`; g.fillText(fit(title, PXW - 44), 24, note ? 54 : 82);
    if (note) { g.fillStyle = '#b9c8cc'; g.font = `500 29px ${F.body}`; g.fillText(fit(note, PXW - 44), 24, 104); }
    this.tex.needsUpdate = true;
  }
}

export class Labels {
  constructor(app) {
    this.app = app; this.all = false; this.pool = []; this.group = new THREE.Group(); this.group.name = 'labels'; app.scene.add(this.group);
    const N = 14;
    for (let i = 0; i < N; i++) { const c = new Callout(); this.pool.push(c); this.group.add(c.mesh); }
    this.lineGeo = new THREE.BufferGeometry(); this.lineGeo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(N * 6), 3));
    this.lines = new THREE.LineSegments(this.lineGeo, new THREE.LineBasicMaterial({ color: 0xd6f3ee, transparent: true, opacity: 0.85, depthTest: false }));
    this.lines.renderOrder = 44; this.lines.frustumCulled = false; this.group.add(this.lines);
    this.dotGeo = new THREE.BufferGeometry(); this.dotGeo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(N * 3), 3));
    this.dots = new THREE.Points(this.dotGeo, new THREE.PointsMaterial({ color: 0x3fe0c8, size: 4, sizeAttenuation: false, depthTest: false })); this.dots.renderOrder = 44; this.dots.frustumCulled = false; this.group.add(this.dots);
    this.touch = {}; // 's0', 's1' (hands) or 'hover' (mouse) -> { key, rest, world, t }
    this.scan = { rays: [], i: 0, at: -9, cycle: 0 }; this.visible = []; this.sideOf = {};
    this.free = { side: { '-1': { a: 0.3, d: 9 }, '1': { a: 0.3, d: 9 } }, jobs: [], at: -9 };
    this._t = 0; this.ray = new THREE.Raycaster(); this.ray.far = 4;
  }
  setAll(on) { this.all = on; if (!on) this.visible = []; this.scan.rays = []; this.scan.at = -9; const v = this.app.vr; if (v) { v.drawWrist(); v.drawStructs(); } this.app.ui && this.app.ui.syncLabelButtons && this.app.ui.syncLabelButtons(); }
  // a structure named by touch (VR fingertip or pointer) or by hovering the mouse.
  // A hand's label stays 0.4 s after the finger leaves, so it does not flicker; the mouse label stays until the mouse moves off.
  show(who, hit, sticky) { if (!hit) { delete this.touch[who]; return; } this.touch[who] = { key: hit.key, rest: hit.rest.clone(), world: hit.point.clone(), t: sticky ? Infinity : this._t }; }
  // where you are looking into the wound
  // (worked out at most twice a second: finding the middle of the open wound needs the deformed skin)
  centre() {
    const P = this.app.proc;
    if (P.zoneKind) return P.zoneCentre(P.zoneKind).applyMatrix4(this.app.patient.matrixWorld); // the deep field the step works in
    const key = P.cur + ':' + (P.S.incision ? P.S.incision.length : 0);
    if (!this._cB || this._cK !== key || this._t - this._cT > 4) { this._cT = this._t; this._cK = key; this._cB = (P.S.incision ? P.woundGap() : P.woundCentre()).clone(); }
    return this._cB.clone().applyMatrix4(this.app.patient.matrixWorld);
  }
  // half-width of the open wound as seen from the eye (tan): label columns start outside it
  woundTan(E) { const P = this.app.proc; const R = this.app.retract; const half = R && R.charnley && R.charnley.placed ? 0.07 : (P.S.incision ? 0.055 : 0.03); return Math.max(0.06, half / E.dist); }
  // eye frame: forward to the wound, right and up as your head sees them
  frame(head) {
    const c = this.centre(); const f = c.clone().sub(head.position); const dist = Math.max(0.15, f.length()); f.normalize();
    const hu = new THREE.Vector3(0, 1, 0).applyQuaternion(head.quaternion);
    const r = new THREE.Vector3().crossVectors(f, hu); if (r.lengthSq() < 1e-6) r.set(1, 0, 0); r.normalize();
    const u = new THREE.Vector3().crossVectors(r, f).normalize();
    return { c, f, r, u, dist, o: head.position.clone() };
  }
  // first thing seen along a ray: is it tissue (rather than drape, table or empty space), and how far away
  seen(o, dir, keys) {
    const app = this.app; this.ray.ray.origin.copy(o); this.ray.ray.direction.copy(dir);
    const t = app.picker.hit(this.ray, keys, 'view')[0];
    if (!this._furn) { this._furn = []; app.scene.traverse(m => { if (m.isMesh) { let p = m; while (p && !p.userData.furniture) p = p.parent; if (p) this._furn.push(m); } }); }
    const f = this.ray.intersectObjects(this._furn, false)[0];
    if (t && (!f || t.distance < f.distance)) return { tissue: true, d: t.distance };
    return { tissue: false, d: f ? f.distance : 4 };
  }

  update(dt, head) {
    this._t += dt;
    for (const [w, t] of Object.entries(this.touch)) if (this._t - t.t > 0.4) delete this.touch[w];
    const items = [];
    for (const t of Object.values(this.touch)) { const lb = labelFor(t.key, t.rest, this.app); if (lb && !items.some(i => i.title === lb.title)) items.push({ title: lb.title, note: lb.note, world: t.world, color: C.warn, touch: true }); }
    if (this.all) { this.scanStep(head); for (const v of this.visible) if (!items.some(i => i.title === v.title)) items.push(v); }
    if (items.length || this.all) this.freeStep(head);
    this.layout(items.slice(0, this.pool.length), head, dt);
  }

  // "All labels": look into the wound a few rays per frame; every structure seen gets a label,
  // its leader pointing at the seen point nearest the middle of where that structure shows
  scanStep(head) {
    const sc = this.scan;
    if (!sc.rays.length) {
      if (this._t - sc.at < 0.5) return;
      // a 2 cm grid over the wound, shifted by half a step every other look so narrow structures are not missed
      const E = this.frame(head); const R = 0.08; const n = 5; sc.cycle++; const jit = (sc.cycle & 1) ? 0.5 : 0, jit2 = (sc.cycle & 2) ? 0.5 : 0;
      for (let i = -n - 1; i <= n; i++) for (let j = -n - 1; j <= n; j++) { const a = (i + jit) / n, b = (j + jit2) / n; if (a * a + b * b > 1.02) continue; sc.rays.push(E.c.clone().addScaledVector(E.r, a * R).addScaledVector(E.u, b * R)); }
      sc.o = E.o; sc.found = {}; sc.i = 0;
    }
    const app = this.app; const t0 = now();
    for (; sc.i < sc.rays.length && now() - t0 < 0.7; sc.i++) { // at most ~0.7 ms of looking per frame
      this.ray.ray.origin.copy(sc.o); this.ray.ray.direction.copy(sc.rays[sc.i].clone().sub(sc.o).normalize());
      const h = app.picker.hit(this.ray, null, 'view')[0]; if (!h || SKIP.has(h.key)) continue;
      const lb = labelFor(h.key, h.rest, app); if (!lb) continue;
      const e = sc.found[lb.title] || (sc.found[lb.title] = { title: lb.title, key: h.key, pts: [] });
      e.pts.push(h.point.clone());
    }
    if (sc.i >= sc.rays.length) {
      // what was seen over the last four looks (each look's grid is shifted, so together they cover ~1 cm spacing)
      sc.hist = (sc.hist || []).concat([sc.found]).slice(-4);
      const merged = {};
      sc.hist.forEach((f, h) => { for (const e of Object.values(f)) { const m = merged[e.title] || (merged[e.title] = { title: e.title, key: e.key, pts: [], recent: [] }); m.pts.push(...e.pts); if (h === sc.hist.length - 1) m.recent = e.pts; } });
      const list = Object.values(merged).filter(e => e.pts.length >= 2)
        .sort((a, b) => (SUPERFICIAL.has(a.key) - SUPERFICIAL.has(b.key)) || (b.pts.length - a.pts.length)).slice(0, 12);
      for (const e of list) if (e.recent.length) e.pts = e.recent; // point at where it is now
      const prev = {}; for (const v of this.visible) prev[v.title] = v;
      this.visible = list.map(e => {
        // keep the old pointing spot while the structure is still seen there, so leader lines do not jump about
        const old = prev[e.title]; if (old && e.pts.some(p => p.distanceTo(old.world) < 0.015)) return old;
        const m = e.pts.reduce((s, p) => s.add(p), new THREE.Vector3()).multiplyScalar(1 / e.pts.length);
        let best = e.pts[0]; for (const p of e.pts) if (p.distanceTo(m) < best.distanceTo(m)) best = p;
        return { title: e.title, note: '', world: best, color: C.accent };
      });
      sc.rays = []; sc.at = this._t;
    }
  }

  // find, on each side of the wound, how far out a column of labels must sit so that nothing behind it is tissue
  freeStep(head) {
    const fr = this.free;
    if (!fr.jobs.length) {
      if (this._t - fr.at < 0.35) return;
      fr.E = this.frame(head); fr.res = { '-1': [], '1': [] };
      fr.a0 = this.woundTan(fr.E);
      const S = this.app.structs; fr.keys = OUTER.filter(k => this.app.anat.items[k] && this.app.anat.items[k].visible && S.get(k).opacity > 0.12);
      if (!fr.keys.length) fr.keys = null; // bones view: anything shown counts
      for (const s of [-1, 1]) for (const b of ROWS) fr.jobs.push({ s, b, k: 0, run: 0, start: -1, dmin: 9 });
    }
    const E = fr.E; const t0 = now();
    while (fr.jobs.length && now() - t0 < 0.5) {
      const j = fr.jobs[0];
      const a = fr.a0 + j.k * DA;
      const dir = E.f.clone().addScaledVector(E.r, j.s * a).addScaledVector(E.u, j.b).normalize();
      const v = this.seen(E.o, dir, fr.keys);
      if (v.tissue) { j.run = 0; j.start = -1; j.dmin = 9; } else { if (j.start < 0) j.start = a; j.run++; j.dmin = Math.min(j.dmin, v.d * dir.dot(E.f)); }
      j.k++;
      const ok = j.run * DA >= TW + 0.02;
      if (ok || a >= AMAX) { fr.res[j.s].push(ok ? { a: j.start, d: j.dmin } : { a: Math.max(fr.a0, 0.42), d: 9 }); fr.jobs.shift(); }
    }
    if (!fr.jobs.length) {
      for (const s of [-1, 1]) { const L = fr.res[s]; if (!L.length) continue; fr.side[s] = { a: Math.max(...L.map(x => x.a)), d: Math.min(...L.map(x => x.d)) }; }
      fr.at = this._t;
    }
  }

  // columns beside the wound in clear space; labels sorted top to bottom so leader lines do not cross,
  // spaced so they never overlap, each turned to face you
  layout(items, head, dt) {
    const pos = this.lineGeo.attributes.position, dp = this.dotGeo.attributes.position;
    const used = new Set();
    if (!items.length) { for (const c of this.pool) { c.mesh.visible = false; c.title = null; c.placed = false; } this.lineGeo.setDrawRange(0, 0); this.dotGeo.setDrawRange(0, 0); return; }
    const E = this.frame(head);
    const a0 = this.woundTan(E);
    let lim = this.screenLimits(E); // on a computer screen: keep clear of the step list and the step card
    if (lim && lim[-1] === null && lim[1] === null) lim = null;
    const YM = lim ? lim.ymax : YMAX, PC = lim ? Math.max(PER_COL, Math.floor(2 * YM / GAP) + 1) : PER_COL;
    const sides = { '-1': [], '1': [] };
    for (const it of items) {
      const d = it.world.clone().sub(E.o); const z = Math.max(0.05, d.dot(E.f)); it.a = d.dot(E.r) / z; it.b = d.dot(E.u) / z;
      let s = it.a < 0 ? -1 : 1; const was = this.sideOf[it.title]; if (was && Math.abs(it.a) < 0.05) s = was; // no flipping for a structure near the middle
      if (lim && lim[s] === null) s = -s; // that side is behind a panel
      sides[s].push(it);
    }
    const take = (from, to, better) => to.push(from.splice(from.reduce((bi, x, i) => better(x, from[bi]) ? i : bi, 0), 1)[0]);
    if (!lim || (lim[-1] !== null && lim[1] !== null)) {
      while (sides[-1].length > sides[1].length + 2) take(sides[-1], sides[1], (x, y) => x.a > y.a);
      while (sides[1].length > sides[-1].length + 2) take(sides[1], sides[-1], (x, y) => x.a < y.a);
    }
    let k = 0; const lerp = Math.min(1, dt * 10);
    for (const s of [-1, 1]) {
      const all = sides[s]; if (!all.length) continue;
      all.sort((x, y) => Math.abs(x.a) - Math.abs(y.a)); // the most central structures get the inner column
      const fs = this.free.side[s];
      let a = Math.max(a0, fs.a); // inner edge of the column (tan)
      if (lim && lim[s] !== null) a = Math.max(0.02, Math.min(a, lim[s] - (TW + 0.02) * Math.ceil(all.length / PC) + 0.01));
      const D = Math.max(E.dist * 0.35, Math.min(E.dist * 0.85, fs.d - 0.04)); // in front of whatever is behind the column
      for (let c0 = 0; c0 < all.length; c0 += PC) {
        const col = all.slice(c0, c0 + PC).sort((x, y) => y.b - x.b);
        const ys = col.map(it => Math.max(-YM, Math.min(YM, it.b)));
        for (let i = 1; i < ys.length; i++) if (ys[i - 1] - ys[i] < GAP) ys[i] = ys[i - 1] - GAP;
        const low = ys[ys.length - 1]; if (low < -YM) { const sh = Math.min(-YM - low, YM + GAP - ys[0]); for (let i = 0; i < ys.length; i++) ys[i] += sh; }
        const ac = s * (a + (c0 / PC) * (TW + 0.02) + TW / 2); // centre of this column (tan)
        for (let i = 0; i < col.length && k < this.pool.length; i++) {
          const it = col[i];
          let cl = this.pool.find(c => c.title === it.title && !used.has(c));
          if (!cl) { cl = this.pool.find(c => !used.has(c) && !items.some(x => x.title === c.title)) || this.pool.find(c => !used.has(c)); cl.placed = false; }
          if (cl.side !== s) cl.placed = false; // changed side: jump there rather than sweep across the wound
          used.add(cl); cl.title = it.title; cl.side = s; this.sideOf[it.title] = s;
          cl.set(it.title, it.touch ? it.note : '', it.color);
          const p = E.o.clone().addScaledVector(E.f, D).addScaledVector(E.r, ac * D).addScaledVector(E.u, ys[i] * D);
          if (cl.placed) cl.mesh.position.lerp(p, lerp); else cl.mesh.position.copy(p);
          cl.placed = true;
          const z = E.o.clone().sub(cl.mesh.position).normalize(); const x = new THREE.Vector3().crossVectors(E.u, z).normalize(); const y = new THREE.Vector3().crossVectors(z, x);
          cl.mesh.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
          const sc = TW * cl.mesh.position.distanceTo(E.o) / WM; cl.mesh.scale.setScalar(sc); cl.mesh.visible = true;
          const edge = cl.mesh.position.clone().addScaledVector(x, -s * WM * sc / 2);
          pos.setXYZ(k * 2, edge.x, edge.y, edge.z); pos.setXYZ(k * 2 + 1, it.world.x, it.world.y, it.world.z); dp.setXYZ(k, it.world.x, it.world.y, it.world.z);
          k++;
        }
      }
    }
    for (const c of this.pool) if (!used.has(c)) { c.mesh.visible = false; c.title = null; c.placed = false; }
    pos.needsUpdate = true; dp.needsUpdate = true; this.lineGeo.setDrawRange(0, k * 2); this.dotGeo.setDrawRange(0, k);
  }
  // VR tags for what is in your hands (instrument numbers, leg angles): a row above the wound, over the far side of
  // the body, so they never sit between your eyes and your hands or the wound. tags: Tag objects (panels.js), left to right.
  hud(tags, head) {
    const list = tags.filter(t => t.mesh.visible); if (!list.length) return;
    const E = this.frame(head); const D = Math.max(0.25, E.dist * 0.8);
    const TWH = 0.21, GAPH = 0.015, B0 = YMAX + 0.08; // width of each tag (tan), gap between tags, bottom edge above the wound centre
    let a = -(list.length * TWH + (list.length - 1) * GAPH) / 2;
    for (const t of list) {
      const P = t.panel, th = TWH * P.hM / P.wM, m = t.mesh;
      const p = E.o.clone().addScaledVector(E.f, D).addScaledVector(E.r, (a + TWH / 2) * D).addScaledVector(E.u, (B0 + th / 2) * D);
      m.position.copy(p);
      const z = E.o.clone().sub(p).normalize(); const x = new THREE.Vector3().crossVectors(E.u, z).normalize(); const y = new THREE.Vector3().crossVectors(z, x);
      m.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z)); m.scale.setScalar(TWH * p.distanceTo(E.o) / P.wM);
      a += TWH + GAPH;
    }
  }
  // computer screen only: how far out (tan, from the wound) each column may reach before it goes behind the
  // step list (left) or the step card (right); null = that side is hidden
  screenLimits(E) {
    const app = this.app; if (app.renderer.xr.isPresenting || this.vrLayout) return null;
    const cam = app.camera; const W = innerWidth, H = innerHeight;
    const foc = (H / 2) / Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2);
    const cp = E.c.clone().project(cam); const cx = (cp.x + 1) / 2 * W;
    const box = (id) => { const el = document.getElementById(id); if (!el || el.hidden || !el.getClientRects().length) return null; return el.getBoundingClientRect(); };
    const rail = box('rail'), card = box('card');
    const left = (rail ? rail.right + 10 : 10), right = (card ? card.left - 10 : W - 10);
    // a side with no room for even one column is not used; otherwise the column is kept inside the free part of the screen
    const tl = (cx - left) / foc, tr = (right - cx) / foc; const need = TW + 0.03;
    return { '-1': tl > need ? tl : null, '1': tr > need ? tr : null, ymax: Math.max(YMAX, Math.min(0.32, (H / 2 - 90) / foc)) };
  }
}
