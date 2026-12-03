// Flat panels drawn on a canvas and shown in VR. Press a button by touching it with a fingertip,
// or point at it and pull the trigger (controllers) or pinch (hand tracking).
import * as THREE from 'three';

export const C = { bg: 'rgba(14,24,28,0.95)', panel: '#16232a', line: '#2c4149', fg: '#e2eaec', muted: '#8fa4aa', accent: '#3fb8a8', ink: '#06201c', warn: '#e8b04a', bad: '#ec6a5e', good: '#56c28b' };
export const F = { display: '"Barlow Semi Condensed", "Arial Narrow", sans-serif', body: 'Barlow, sans-serif', mono: '"JetBrains Mono", monospace' };

export class Panel {
  constructor(name, wM, hM, pxW, pxH) {
    this.name = name; this.W = pxW; this.H = pxH; this.wM = wM; this.hM = hM;
    this.canvas = document.createElement('canvas'); this.canvas.width = pxW; this.canvas.height = pxH;
    this.g = this.canvas.getContext('2d');
    this.tex = new THREE.CanvasTexture(this.canvas); this.tex.colorSpace = THREE.SRGBColorSpace; this.tex.anisotropy = 4;
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(wM, hM), new THREE.MeshBasicMaterial({ map: this.tex, transparent: true, depthWrite: true }));
    this.mesh.name = 'panel_' + name; this.mesh.visible = false; this.mesh.renderOrder = 30;
    this.hl = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: 0x3fe0c8, transparent: true, opacity: 0.22, depthWrite: false }));
    this.hl.position.z = 0.0008; this.hl.visible = false; this.hl.renderOrder = 31; this.mesh.add(this.hl);
    this.buttons = []; this.poke = {}; this.dirty = true;
  }
  get visible() { return this.mesh.visible; }
  set visible(v) { this.mesh.visible = v; if (!v) this.hl.visible = false; }
  begin() { const g = this.g; g.clearRect(0, 0, this.W, this.H); this.buttons = []; g.fillStyle = C.bg; this.round(0, 0, this.W, this.H, 26); g.fill(); return g; }
  end() { this.tex.needsUpdate = true; this.dirty = false; }
  round(x, y, w, h, r) { const g = this.g; g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
  btn(x, y, w, h, label, fn, opts = {}) {
    const g = this.g; const on = opts.on, kind = opts.kind;
    g.fillStyle = kind === 'danger' ? '#5a1f1b' : on ? C.accent : C.panel; this.round(x, y, w, h, 12); g.fill();
    g.strokeStyle = kind === 'danger' ? C.bad : C.line; g.lineWidth = 2; g.stroke();
    const size = opts.size || 28; g.fillStyle = on ? C.ink : C.fg; g.font = `600 ${size}px ${F.display}`;
    let t = label; while (g.measureText(t).width > w - 16 && t.length > 3) t = t.slice(0, -2) + '…';
    const tw = g.measureText(t).width; g.fillText(t, x + (w - tw) / 2, y + h / 2 + size * 0.36);
    this.buttons.push({ x, y, w, h, fn, id: opts.id || label });
  }
  text(t, x, y, font, color) { this.g.font = font; this.g.fillStyle = color; this.g.fillText(t, x, y); }
  wrap(text, x, y, w, lh) {
    const g = this.g; const words = String(text).split(' '); let line = '';
    for (const wd of words) { const t = line ? line + ' ' + wd : wd; if (g.measureText(t).width > w && line) { g.fillText(line, x, y); y += lh; line = wd; } else line = t; }
    if (line) { g.fillText(line, x, y); y += lh; }
    return y;
  }
  // panel pixel from a point in the panel's local frame
  pix(local) { return { x: (local.x / this.wM + 0.5) * this.W, y: (0.5 - local.y / this.hM) * this.H }; }
  buttonAt(px) { return this.buttons.find(b => px.x >= b.x && px.x <= b.x + b.w && px.y >= b.y && px.y <= b.y + b.h) || null; }
  showHL(b) {
    if (!b) { this.hl.visible = false; return; }
    this.hl.visible = true; this.hl.scale.set(b.w / this.W * this.wM, b.h / this.H * this.hM, 1);
    this.hl.position.x = ((b.x + b.w / 2) / this.W - 0.5) * this.wM; this.hl.position.y = (0.5 - (b.y + b.h / 2) / this.H) * this.hM;
  }
  rayHit(ray) {
    if (!this.mesh.visible) return null; const h = ray.intersectObject(this.mesh, false)[0]; if (!h) return null;
    const local = this.mesh.worldToLocal(h.point.clone()); return { dist: h.distance, px: this.pix(local), b: this.buttonAt(this.pix(local)) };
  }
  // fingertip poke: returns the button pressed this frame, if any
  pokeAt(slotKey, tipWorld) {
    if (!this.mesh.visible) { this.poke[slotKey] = null; return null; }
    const l = this.mesh.worldToLocal(tipWorld.clone());
    const inside = Math.abs(l.x) < this.wM / 2 && Math.abs(l.y) < this.hM / 2;
    const st = this.poke[slotKey] || (this.poke[slotKey] = { armed: true, z: l.z });
    let pressed = null;
    if (inside && st.armed && l.z < 0.006 && l.z > -0.02 && st.z >= 0.006) { const b = this.buttonAt(this.pix(l)); if (b) { pressed = b; st.armed = false; } }
    if (!inside || l.z > 0.02) st.armed = true;
    st.z = l.z; st.near = inside && l.z < 0.05 && l.z > -0.02; st.px = inside ? this.pix(l) : null;
    return pressed;
  }
}

// Text label floating next to what was touched or next to a held instrument.
export class Tag {
  constructor(wM = 0.14, pxW = 560, pxH = 210) {
    this.panel = new Panel('tag', wM, wM * pxH / pxW, pxW, pxH); this.mesh = this.panel.mesh; this.mesh.renderOrder = 40;
    this.mesh.material.depthTest = false; this.key = '';
  }
  set(lines, color) {
    const k = JSON.stringify(lines) + color; if (k === this.key) return; this.key = k;
    const P = this.panel, g = P.g; g.clearRect(0, 0, P.W, P.H);
    g.fillStyle = 'rgba(10,18,22,0.88)'; P.round(0, 0, P.W, P.H, 20); g.fill();
    g.fillStyle = color || C.accent; g.fillRect(0, 18, 8, P.H - 36);
    let y = 54; g.fillStyle = C.fg; g.font = `700 40px ${F.display}`; y = P.wrap(lines[0] || '', 26, y, P.W - 44, 44);
    g.font = `500 30px ${F.body}`; g.fillStyle = '#c8d4d7';
    for (const l of lines.slice(1)) { if (y > P.H - 10) break; y = P.wrap(l, 26, y + 4, P.W - 44, 34); }
    P.tex.needsUpdate = true;
  }
  place(world, camPos, up = 0.03) {
    this.mesh.position.copy(world).add(new THREE.Vector3(0, up, 0)); this.mesh.lookAt(camPos); this.mesh.visible = true;
  }
  hide() { this.mesh.visible = false; }
}
