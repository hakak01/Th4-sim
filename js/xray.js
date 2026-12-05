// Simulated AP pelvis radiograph: ray-marched through bone distance volumes, cut bone and implants.
import * as THREE from 'three';
import { STEM_GLSL } from './mats.js';
import { volTexture } from './assets.js';
import { stemSize, stemUniforms, headCentreStem } from './implants.js';

const $ = (id) => document.getElementById(id);
const V3 = (a) => new THREE.Vector3(a[0], a[1], a[2]);
const R2D = 180 / Math.PI;

const FS = /* glsl */`
precision highp float; precision highp sampler3D;
in vec2 vUv; out vec4 outC;
uniform sampler3D tHip, tSac, tFem;
uniform vec3 hipLo, hipSz, sacLo, sacSz, femLo, femSz;
uniform float qStep;
uniform vec3 uSrc; uniform float uDetY; uniform vec4 uField; // xmin,xmax,zmin,zmax at detector
uniform mat4 uFemInv;          // body -> right femur rest
uniform float uLTz;
uniform float uNeckOn; uniform vec3 uNeckP; uniform vec3 uNeckN; uniform vec3 uNeck2P; uniform vec3 uNeck2N;
uniform int uNkN; uniform vec3 uNkP[3]; uniform vec3 uNkNr[3]; // earlier, higher neck cuts
bool nkAbove(vec3 q){ for(int i=0;i<3;i++){ if(i>=uNkN) break; if(dot(q-uNkP[i],uNkNr[i])>0.) return true; } return false; }
uniform float uCavOn; uniform mat4 uCavM; uniform vec4 uCavA; uniform vec4 uCavB;
uniform float uStemOn; uniform vec3 uHeadC; uniform float uHeadR; // head centre in body frame
uniform vec3 uNeckBase; uniform vec3 uNeckDir; uniform float uNeckLen; // femur rest
uniform float uCupOn; uniform vec3 uCupC; uniform vec3 uCupA; uniform float uCupR;
uniform vec4 uSph[4]; uniform vec3 uSphA[4]; uniform int uSphN;
${STEM_GLSL}
float samp(sampler3D t, vec3 lo, vec3 sz, vec3 p){ vec3 u=(p-lo)/sz; if(any(lessThan(u,vec3(0.)))||any(greaterThan(u,vec3(1.)))) return 0.02; return (texture(t,u).r*255.-128.)*qStep; }
bool reamed(vec3 p){ for(int i=0;i<4;i++){ if(i>=uSphN) break; vec3 d=p-uSph[i].xyz; float r=uSph[i].w; if(dot(d,d)<r*r) return true; float h=dot(d,uSphA[i]); if(h>0. && dot(d,d)-h*h<r*r) return true; } return false; }
float femCortex(float z){ return mix(0.0016,0.0055,1.-smoothstep(uLTz-0.06,uLTz+0.005,z)); }
const float MU_CORT=62., MU_CANC=26., MU_TI=210., MU_COCR=520.;
void main(){
  vec3 D=vec3(mix(uField.x,uField.y,vUv.x), uDetY, mix(uField.z,uField.w,vUv.y));
  vec3 dir=normalize(D-uSrc);
  // soft tissue: elliptic cylinder around the pelvis/thighs
  float A=0.;
  { vec2 o=vec2(uSrc.x,uSrc.y-0.02), d2=vec2(dir.x,dir.y); vec2 s=vec2(0.185,0.125);
    vec2 oo=o/s, dd=d2/s; float a=dot(dd,dd), b=2.*dot(oo,dd), c=dot(oo,oo)-1.; float disc=b*b-4.*a*c;
    if(disc>0.){ float L=sqrt(disc)/a; A+=19.*L*length(dir)/length(d2)*length(d2); } }
  // march through the bone box
  float t0=(-0.12-uSrc.y)/dir.y, t1=(0.17-uSrc.y)/dir.y; float t=t0; float bone=0.;
  for(int i=0;i<900;i++){
    if(t>t1) break;
    vec3 p=uSrc+dir*t;
    float sh=samp(tHip,hipLo,hipSz,p);
    float shl=samp(tHip,hipLo,hipSz,vec3(-p.x,p.y,p.z));
    float ss=samp(tSac,sacLo,sacSz,p);
    vec3 q=(uFemInv*vec4(p,1.)).xyz;
    float sf=samp(tFem,femLo,femSz,q);
    float sfl=samp(tFem,femLo,femSz,vec3(-p.x,p.y,p.z));
    float mu=0.;
    if(sh<0. && !reamed(p)) mu+= sh>-0.0019?MU_CORT:MU_CANC;
    if(shl<0.) mu+= shl>-0.0019?MU_CORT:MU_CANC;
    if(ss<0.) mu+= ss>-0.0013?MU_CORT:MU_CANC;
    bool cut=(uNeckOn>0.5 && dot(q-uNeck2P,uNeck2N)>0. && (dot(q-uNeckP,uNeckN)>0. || nkAbove(q)));
    float stem=1.;
    if(uCavOn>0.5) stem=stemSdf((uCavM*vec4(q,1.)).xyz,uCavA,uCavB);
    if(sf<0. && !cut && stem>0.) mu+= sf>-femCortex(q.z)?MU_CORT:MU_CANC;
    if(sfl<0.) mu+= sfl>-femCortex(p.z)?MU_CORT:MU_CANC;
    float dm=1.;
    if(uStemOn>0.5){
      if(stem<0. && (uCavM*vec4(q,1.)).y<0.02) mu+=MU_TI;
      // neck cylinder
      vec3 w=q-uNeckBase; float h=dot(w,uNeckDir); float r=length(w-uNeckDir*h);
      if(h>0. && h<uNeckLen && r<0.0062) mu+=MU_TI;
      if(length(p-uHeadC)<uHeadR) mu+=MU_COCR;
      dm=min(dm,max(stem,0.)); dm=min(dm,max(length(p-uHeadC)-uHeadR,0.));
    }
    if(uCupOn>0.5){
      vec3 d=p-uCupC; float L=length(d);
      if(dot(d,uCupA)<0. && L<uCupR && L>uCupR-0.0035) mu+=MU_TI;
      dm=min(dm,abs(L-uCupR));
    }
    A+= mu*0.0006; // step
    float m=min(min(min(sh,shl),min(ss,sf)),min(sfl,dm));
    t+= max(0.0006, m*0.9);
  }
  float b=1.-exp(-max(A-3.9,0.)*0.62);
  b=pow(clamp(b,0.,1.),0.95);
  outC=vec4(vec3(b),1.);
}`;
const VS = /* glsl */`out vec2 vUv; void main(){ vUv=vec2(uv.x,1.-uv.y); gl_Position=vec4(position.xy,0.,1.); }`;

export class XRay {
  constructor(app) {
    this.app = app; const v = app.assets.vols;
    this.tex = { hip: volTexture(v.hip), sac: volTexture(v.sacrum), fem: volTexture(v.femur) };
    const box = (m) => [new THREE.Vector3(...m.lo), new THREE.Vector3(m.shape[0] * m.h, m.shape[1] * m.h, m.shape[2] * m.h)];
    const [hl, hs] = box(v.hip), [sl, ss] = box(v.sacrum), [fl, fs] = box(v.femur);
    const four = () => [0, 1, 2, 3].map(() => new THREE.Vector4()); const four3 = () => [0, 1, 2, 3].map(() => new THREE.Vector3());
    this.U = {
      tHip: { value: this.tex.hip }, tSac: { value: this.tex.sac }, tFem: { value: this.tex.fem },
      hipLo: { value: hl }, hipSz: { value: hs }, sacLo: { value: sl }, sacSz: { value: ss }, femLo: { value: fl }, femSz: { value: fs },
      qStep: { value: v.hip.step },
      uSrc: { value: new THREE.Vector3(0, -0.95, 0.835) }, uDetY: { value: 0.22 }, uField: { value: new THREE.Vector4(-0.235, 0.235, 1.07, 0.60) },
      uFemInv: { value: new THREE.Matrix4() }, uLTz: { value: app.assets.L.LT[2] },
      uNkN: { value: 0 }, uNkP: { value: [0, 1, 2].map(() => new THREE.Vector3()) }, uNkNr: { value: [0, 1, 2].map(() => new THREE.Vector3(0, 0, 1)) },
      uNeckOn: { value: 0 }, uNeckP: { value: new THREE.Vector3() }, uNeckN: { value: new THREE.Vector3() }, uNeck2P: { value: new THREE.Vector3() }, uNeck2N: { value: new THREE.Vector3(1, 0, 0) },
      uCavOn: { value: 0 }, uCavM: { value: new THREE.Matrix4() }, uCavA: { value: new THREE.Vector4() }, uCavB: { value: new THREE.Vector4() },
      uStemOn: { value: 0 }, uHeadC: { value: new THREE.Vector3() }, uHeadR: { value: 0.016 },
      uNeckBase: { value: new THREE.Vector3() }, uNeckDir: { value: new THREE.Vector3() }, uNeckLen: { value: 0 },
      uCupOn: { value: 0 }, uCupC: { value: new THREE.Vector3() }, uCupA: { value: new THREE.Vector3() }, uCupR: { value: 0.027 },
      uSph: { value: four() }, uSphA: { value: four3() }, uSphN: { value: 0 },
    };
    this.mat = new THREE.ShaderMaterial({ uniforms: this.U, vertexShader: VS, fragmentShader: FS, glslVersion: THREE.GLSL3 });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mat);
    this.scene = new THREE.Scene(); this.scene.add(this.quad); this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.showMeas = true;
    $('xClose').onclick = () => this.close();
    $('xMeas').onclick = () => { this.showMeas = !this.showMeas; $('xMeas').classList.toggle('on', this.showMeas); this.overlay(); };
  }
  close() { $('xray').hidden = true; this.app.vr && this.app.vr.showXray(null); }

  // gather the current state; mode 'pre' = native hip
  setup(mode) {
    const app = this.app, P = app.proc, S = P.S, U = this.U, rig = app.rig;
    const post = mode !== 'pre' && S.neck.done;
    const pose = { flex: 0, add: 0, rot: 0, knee: 0 };
    const sav = { headF: rig.headF.clone(), joint: rig.joint.clone(), shift: rig.shift.clone() };
    const reconstructed = post && S.trial.reduced;
    if (!reconstructed) { rig.headF.copy(P.H); rig.joint.copy(P.H); }
    rig.shift.set(0, 0, 0);
    const M = rig.femurMatrix(pose); this.femM = M.clone();
    rig.headF.copy(sav.headF); rig.joint.copy(sav.joint); rig.shift.copy(sav.shift);
    U.uFemInv.value.copy(M.clone().invert());
    U.uNeckOn.value = post ? 1 : 0;
    if (post) { const np = P.neckPlane(); U.uNeckP.value.copy(np.p); U.uNeckN.value.copy(np.n); U.uNeck2P.value.copy(np.sp); U.uNeck2N.value.copy(np.sn); const pv = P.prevCuts ? P.prevCuts().slice(0, 3) : []; U.uNkN.value = pv.length; pv.forEach((k, i) => { U.uNkP.value[i].copy(k.p); U.uNkNr.value[i].copy(k.n); }); }
    const hasStem = post && S.broach.done;
    U.uCavOn.value = hasStem ? 1 : 0; U.uStemOn.value = hasStem && S.trial.reduced ? 1 : 0;
    if (hasStem) {
      const sz = S.broach.sz; const u = stemUniforms(sz, 0.02);
      U.uCavM.value.copy(S.broach.M.clone().invert()); U.uCavA.value.copy(u.A); U.uCavB.value.copy(u.B);
      const nk = headCentreStem(sz, S.trial.high, S.trial.headLen);
      const Mst = P.stemM ? P.stemM() : S.broach.M; // a collared final stem can stand prouder than the broach
      U.uNeckBase.value.copy(nk.base.clone().applyMatrix4(Mst)); U.uNeckDir.value.copy(nk.dir.clone().transformDirection(Mst)); U.uNeckLen.value = nk.len - 0.004;
      U.uHeadC.value.copy(nk.centre.clone().applyMatrix4(Mst).applyMatrix4(M)); U.uHeadR.value = S.trial.headD / 2000;
    }
    const sph = post ? S.reams.slice(-4) : [];
    U.uSphN.value = sph.length; sph.forEach((r, i) => { U.uSph.value[i].set(r.c.x, r.c.y, r.c.z, r.size / 2000); U.uSphA.value[i].copy(r.ax); });
    U.uCupOn.value = post && S.cup.done ? 1 : 0;
    if (S.cup.done) { U.uCupC.value.copy(P.cupC); U.uCupA.value.copy(P.cupAx); U.uCupR.value = S.cup.size / 2000; }
    this.mode = mode; this.post = post; this.reconstructed = reconstructed;
  }
  render(size) {
    const r = this.app.renderer;
    const rt = new THREE.WebGLRenderTarget(size, size);
    const xr = r.xr.enabled; r.xr.enabled = false;
    const prev = r.getRenderTarget(); r.setRenderTarget(rt); r.render(this.scene, this.cam);
    const px = new Uint8Array(size * size * 4); r.readRenderTargetPixels(rt, 0, 0, size, size, px);
    r.setRenderTarget(prev); r.xr.enabled = xr; rt.dispose();
    const c = document.createElement('canvas'); c.width = c.height = size; const ctx = c.getContext('2d');
    const img = ctx.createImageData(size, size);
    for (let y = 0; y < size; y++) { // flip vertically and add a little film grain
      const src = (size - 1 - y) * size * 4, dst = y * size * 4;
      for (let x = 0; x < size * 4; x += 4) { const g = (Math.random() - 0.5) * 6; const v = Math.max(0, Math.min(255, px[src + x] + g)); img.data[dst + x] = v; img.data[dst + x + 1] = v; img.data[dst + x + 2] = v; img.data[dst + x + 3] = 255; }
    }
    ctx.putImageData(img, 0, 0);
    return c;
  }
  // project body point to detector pixel (0..1)
  proj(p) {
    const s = this.U.uSrc.value, F = this.U.uField.value; const t = (this.U.uDetY.value - s.y) / (p.y - s.y);
    const x = s.x + (p.x - s.x) * t, z = s.z + (p.z - s.z) * t;
    return new THREE.Vector2((x - F.x) / (F.y - F.x), (z - F.z) / (F.w - F.z));
  }
  measure() {
    const app = this.app, P = app.proc, S = P.S, L = app.assets.L, M = this.femM;
    const m = {};
    const tdR = V3(L.TD_R), tdL = V3(L.TD_L);
    const a = this.proj(tdR), b = this.proj(tdL);
    m.td = [a, b];
    const ltR = this.proj(P.LT.clone().applyMatrix4(M)), ltL = this.proj(new THREE.Vector3(-P.LT.x, P.LT.y, P.LT.z));
    const scale = (this.U.uField.value.y - this.U.uField.value.x); // metres per unit u (detector)
    const mag = (this.U.uDetY.value - this.U.uSrc.value.y) / (P.H.y - this.U.uSrc.value.y);
    const perpDist = (p) => { const d = b.clone().sub(a).normalize(); const n = new THREE.Vector2(-d.y, d.x); return p.clone().sub(a).dot(n); };
    m.lt = [ltR, ltL];
    const dR = perpDist(ltR) * scale / mag, dL = perpDist(ltL) * scale / mag;
    m.lld = (dR - dL); // + = right LT further below the line = longer
    // femoral axes and offsets
    const sp = P.shaftP, sd = P.shaftD;
    const axR = [this.proj(sp.clone().applyMatrix4(M)), this.proj(sp.clone().addScaledVector(sd, 0.12).applyMatrix4(M))];
    const axL = [this.proj(new THREE.Vector3(-sp.x, sp.y, sp.z)), this.proj(new THREE.Vector3(-sp.x - sd.x * 0.12, sp.y + sd.y * 0.12, sp.z + sd.z * 0.12))];
    const hcR = this.U.uStemOn.value > 0.5 ? this.proj(this.U.uHeadC.value) : this.proj(P.H.clone().applyMatrix4(M));
    const hcL = this.proj(new THREE.Vector3(-P.H.x, P.H.y, P.H.z));
    const off = (hc, ax) => { const d = ax[1].clone().sub(ax[0]).normalize(); const n = new THREE.Vector2(-d.y, d.x); return Math.abs(hc.clone().sub(ax[0]).dot(n)) * scale / mag; };
    m.offR = off(hcR, axR); m.offL = off(hcL, axL); m.axR = axR; m.axL = axL; m.hcR = hcR; m.hcL = hcL;
    // cup inclination & anteversion from the projected rim ellipse
    if (this.U.uCupOn.value > 0.5) {
      const c = P.cupC, ax = P.cupAx, R = S.cup.size / 2000;
      const t1 = new THREE.Vector3(0, 1, 0).cross(ax).normalize(), t2 = new THREE.Vector3().crossVectors(ax, t1);
      const rim = []; for (let i = 0; i < 72; i++) { const th = i / 72 * Math.PI * 2; rim.push(this.proj(c.clone().addScaledVector(t1, R * Math.cos(th)).addScaledVector(t2, R * Math.sin(th)))); }
      let best = [0, 0, 0]; for (let i = 0; i < rim.length; i++) for (let j = i + 1; j < rim.length; j++) { const d = rim[i].distanceTo(rim[j]); if (d > best[0]) best = [d, i, j]; }
      let minor = 1e9; const ctr = rim[best[1]].clone().add(rim[best[2]]).multiplyScalar(0.5);
      const maj = rim[best[2]].clone().sub(rim[best[1]]).normalize(); const nn = new THREE.Vector2(-maj.y, maj.x);
      let mx = 0; for (const r of rim) mx = Math.max(mx, Math.abs(r.clone().sub(ctr).dot(nn)));
      minor = 2 * mx;
      const td = b.clone().sub(a).normalize();
      let incl = Math.acos(Math.abs(maj.dot(td))) * R2D;
      m.cupIncl = incl; m.cupAntev = Math.asin(Math.min(1, minor / best[0])) * R2D; m.rim = rim; m.major = [rim[best[1]], rim[best[2]]];
    }
    // stem alignment vs femoral axis
    if (this.U.uStemOn.value > 0.5) {
      const Ms = S.broach.M.clone().premultiply(M);
      const s0 = this.proj(new THREE.Vector3(0, 0, 0).applyMatrix4(Ms)), s1 = this.proj(new THREE.Vector3(0, -0.1, 0).applyMatrix4(Ms));
      const ds = s1.clone().sub(s0).normalize(), df = axR[0].clone().sub(axR[1]).normalize();
      let ang = Math.acos(Math.min(1, Math.abs(ds.dot(df)))) * R2D;
      // sign: varus if stem tip points lateral (toward image left for right hip) relative to femoral axis
      const cross = df.x * ds.y - df.y * ds.x;
      m.stemAng = ang * (cross > 0 ? 1 : -1); m.stemAx = [s0, s1];
    }
    return m;
  }
  open(mode) {
    const app = this.app;
    if (mode === 'now') mode = app.proc.S.neck.done ? 'post' : 'pre';
    this.setup(mode);
    const size = app.renderer.xr.isPresenting ? 512 : 768;
    const c = this.render(size);
    const xc = $('xcan'); const ctx = xc.getContext('2d'); ctx.drawImage(c, 0, 0, xc.width, xc.height);
    this.meas = this.measure();
    document.querySelector('#xray h3').textContent = mode === 'pre' ? 'Pre-op AP pelvis' : (this.reconstructed ? 'Post-op AP pelvis' : 'Intra-op AP pelvis');
    this.overlay();
    $('xray').hidden = app.renderer.xr.isPresenting;
    app.vr && app.vr.showXray(xc, $('xov'));
  }
  overlay() {
    const ov = $('xov'); const ctx = ov.getContext('2d'); ctx.clearRect(0, 0, ov.width, ov.height);
    const W = ov.width, Hh = ov.height; const m = this.meas; const rep = $('xreport'); rep.innerHTML = '';
    const P = (v) => [v.x * W, v.y * Hh];
    const line = (a, b, col, dash) => { ctx.strokeStyle = col; ctx.setLineDash(dash || []); ctx.beginPath(); ctx.moveTo(...P(a)); ctx.lineTo(...P(b)); ctx.stroke(); ctx.setLineDash([]); };
    const dot = (a, col) => { ctx.fillStyle = col; ctx.beginPath(); ctx.arc(...P(a), 6, 0, Math.PI * 2); ctx.fill(); };
    const label = (a, t, col) => { ctx.font = '600 22px "JetBrains Mono", monospace'; ctx.fillStyle = 'rgba(0,0,0,.6)'; const w = ctx.measureText(t).width; const [x, y] = P(a); ctx.fillRect(x + 8, y - 22, w + 10, 28); ctx.fillStyle = col; ctx.fillText(t, x + 13, y); };
    ctx.font = '600 24px "JetBrains Mono", monospace'; ctx.fillStyle = '#e8e8e8'; ctx.fillText('R', 24, 40); ctx.fillText('L', W - 40, 40);
    const items = [];
    if (this.showMeas) {
      ctx.lineWidth = 2.5;
      const ext = (a, b, k) => { const d = b.clone().sub(a); return [a.clone().addScaledVector(d, -k), b.clone().addScaledVector(d, k)]; };
      const [ta, tb] = ext(m.td[0], m.td[1], 0.25); line(ta, tb, '#3fe0c8', [10, 8]);
      dot(m.lt[0], '#e8b04a'); dot(m.lt[1], '#e8b04a');
      line(m.axR[0], m.axR[1], '#7fb3d6', [6, 6]); line(m.axL[0], m.axL[1], '#7fb3d6', [6, 6]);
      dot(m.hcR, '#ec6a5e'); dot(m.hcL, '#ec6a5e');
      if (m.major) { line(m.major[0], m.major[1], '#ec6a5e'); label(m.major[0], `${m.cupIncl.toFixed(0)}°`, '#ec6a5e'); }
      if (m.stemAx) line(m.stemAx[0], m.stemAx[1], '#e8b04a');
    }
    const L = m.lld * 1000;
    items.push({ l: Math.abs(L) <= 5 ? 'good' : Math.abs(L) <= 10 ? 'warn' : 'bad', t: `Leg length (lesser trochanters to the teardrop line): right ${L >= 0 ? 'longer' : 'shorter'} by ${Math.abs(L).toFixed(0)} mm.` });
    const dO = (m.offR - m.offL) * 1000;
    items.push({ l: Math.abs(dO) <= 5 ? 'good' : 'warn', t: `Femoral offset: right ${(m.offR * 1000).toFixed(0)} mm, left ${(m.offL * 1000).toFixed(0)} mm (${dO >= 0 ? '+' : ''}${dO.toFixed(0)} mm).` });
    if (m.cupIncl !== undefined) {
      items.push({ l: m.cupIncl >= 30 && m.cupIncl <= 50 ? 'good' : 'warn', t: `Cup inclination on the film: ${m.cupIncl.toFixed(0)}°. Anteversion from the ellipse: about ${m.cupAntev.toFixed(0)}°.` });
    }
    if (m.stemAng !== undefined) items.push({ l: Math.abs(m.stemAng) <= 3 ? 'good' : 'warn', t: `Stem alignment: ${Math.abs(m.stemAng).toFixed(0)}° ${m.stemAng > 0 ? 'varus' : 'valgus'} to the femoral axis.` });
    if (this.mode === 'pre') items.unshift({ l: 'info', t: 'Native hips. Use this film to template: teardrop line, lesser trochanters, offset.' });
    const S = this.app.proc.S;
    if (this.reconstructed && S.stab) {
      for (const k of ['post', 'ant']) if (S.stab[k]) { const s = S.stab[k]; items.push({ l: s.disAt && s.disAt < (k === 'post' ? 40 : 35) ? 'warn' : 'good', t: `${k === 'post' ? 'Posterior' : 'Anterior'} stability: ${s.disAt ? `impingement at ${s.impAt}°, dislocated at ${s.disAt}°` : 'no dislocation in the tested range'}.` }); }
    }
    if (this.reconstructed && S.final) {
      const res = this.app.proc.results; let bad = 0, warn = 0; for (const r of Object.values(res)) { if (!r) continue; if (r.grade === 'bad') bad++; else if (r.grade === 'warn') warn++; }
      items.push({ l: bad ? 'bad' : warn ? 'warn' : 'good', t: `Case summary: ${bad} step${bad === 1 ? '' : 's'} with errors, ${warn} to check. Open any step in the list to see its feedback.` });
      const ses = this.app.session;
      if (ses) { const rep2 = ses.report(); items.push({ l: 'info', t: `Case report (${ses.mode} mode): ${rep2.length ? rep2.length + ' items below.' : 'no errors, warnings or restarts recorded.'}` }); items.push(...rep2); }
    }
    for (const f of items) { const d = document.createElement('div'); d.className = f.l; d.textContent = f.t; rep.appendChild(d); }
    this.items = items;
  }
}
