// Screenshot of the 3D view, saved as a PNG file.
// On a computer: what the camera shows. In VR: what you see from your head (a wide 16:9 picture), without the
// wrist menu and other panels. The page panels (step list, step card) are not in the picture.
import * as THREE from 'three';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

export class Shot {
  constructor(app) { this.app = app; this.out = new OutputPass(); this.n = 0; }
  take() {
    const app = this.app, R = app.renderer, xr = R.xr;
    const inVR = xr.isPresenting;
    let W, H, cam;
    if (inVR) {
      W = 1920; H = 1080;
      const h = app.vr.head(); cam = new THREE.PerspectiveCamera(78, W / H, 0.01, 30); cam.position.copy(h.position); cam.quaternion.copy(h.quaternion); cam.updateMatrixWorld(true);
    } else {
      const v = R.getDrawingBufferSize(new THREE.Vector2()); W = Math.min(2560, v.x); H = Math.round(W * v.y / v.x); cam = app.camera;
    }
    const lin = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, samples: 4 });
    const fin = new THREE.WebGLRenderTarget(W, H);
    // panels and menus floating in VR are not part of the picture
    const hide = []; if (app.vr) for (const p of [...(app.vr.panels || []), app.vr.xpanel]) { const m = p && (p.mesh || p); if (m && m.visible) { m.visible = false; hide.push(m); } }
    const prevRT = R.getRenderTarget(), prevXR = xr.enabled;
    try {
      xr.enabled = false;
      R.setRenderTarget(lin); R.clear(); R.render(app.scene, cam);
      this.out.renderToScreen = false; this.out.render(R, fin, lin); // tone mapping and sRGB, as on screen
      const px = new Uint8Array(W * H * 4); R.readRenderTargetPixels(fin, 0, 0, W, H, px);
      const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d'); const img = g.createImageData(W, H);
      for (let y = 0; y < H; y++) img.data.set(px.subarray((H - 1 - y) * W * 4, (H - y) * W * 4), y * W * 4); // WebGL rows are bottom-up
      g.putImageData(img, 0, 0);
      this.save(c);
    } finally {
      xr.enabled = prevXR; R.setRenderTarget(prevRT); for (const m of hide) m.visible = true; lin.dispose(); fin.dispose();
    }
  }
  save(canvas) {
    const app = this.app; const st = app.proc && app.proc.steps[app.proc.cur];
    const d = new Date(), p2 = (n) => String(n).padStart(2, '0');
    const name = `THA-${st ? st.id : 'view'}-${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}-${p2(d.getHours())}${p2(d.getMinutes())}${p2(d.getSeconds())}.png`;
    this.last = canvas; this.lastName = name; this.n++;
    canvas.toBlob((b) => {
      if (!b) return; const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = name;
      document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    }, 'image/png');
    app.sound && app.sound.play && app.sound.play('click');
    app.ui && app.ui.toast(`Screenshot saved: ${name}`);
    this.flash();
  }
  // a short white flash on the computer screen
  flash() {
    if (this.app.renderer.xr.isPresenting) return;
    const f = document.createElement('div'); f.style.cssText = 'position:fixed;inset:0;background:#fff;opacity:.55;z-index:30;pointer-events:none;transition:opacity .35s';
    document.body.appendChild(f); requestAnimationFrame(() => { f.style.opacity = '0'; }); setTimeout(() => f.remove(), 400);
  }
}
