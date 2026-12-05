// Incisions: stroke paths, the ideal skin incision, fat walls, skin / fascia / capsule cuts and their checks.
// Methods of Procedure (proc.js).
import * as THREE from 'three';
import { setCutPath, G, NOISE_GLSL } from './mats.js';
import { openGLSL, ZONE_FN } from './deform.js';

const D2R = Math.PI / 180, R2D = 180 / Math.PI;
const mm = (m) => (m * 1000).toFixed(0);

export const INCISE = {
  resample(path, step = 0.003) {
    const out = [path[0].clone()]; let acc = 0;
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1], b = path[i]; const d = a.distanceTo(b); acc += d;
      while (acc >= step) { acc -= step; out.push(b.clone().lerp(a, acc / d)); }
    }
    if (out.length < 2) out.push(path[path.length - 1].clone());
    return out;
  },
  simplify(path, n = 12) { // pick n roughly equally spaced points
    if (path.length <= n) return path;
    const out = []; for (let i = 0; i < n; i++) out.push(path[Math.round(i * (path.length - 1) / (n - 1))]); return out;
  },
  // stroke hits -> simplified rest-frame path with outward normals (for incisions)
  pathFrom(hits, step = 0.004) {
    const pts = hits.map(h => h.rest);
    const sp = this.simplify(this.resample(pts, step), 12);
    const nr = sp.map(q => { let best = hits[0], bd = 1e9; for (const h of hits) { const d = h.rest.distanceToSquared(q); if (d < bd) { bd = d; best = h; } }
      const n = (best.restNormal || best.normal).clone(); if (n.dot(q.clone().sub(this.H)) < 0) n.negate(); return n; });
    return { pts: sp, nrms: nr };
  },
  pathLen(p) { let s = 0; for (let i = 1; i < p.length; i++) s += p[i].distanceTo(p[i - 1]); return s; },
  distToPath(q, path) { let best = 1e9; for (let i = 1; i < path.length; i++) { const l = new THREE.Line3(path[i - 1], path[i]); const c = l.closestPointToPoint(q, true, new THREE.Vector3()); best = Math.min(best, c.distanceTo(q)); } return best; },
  skinNearest(p) { // nearest skin vertex (rest)
    const pos = this.app.anat.items.skin.geometry.attributes.position; let bi = 0, bd = 1e9;
    for (let i = 0; i < pos.count; i++) { const dx = pos.getX(i) - p.x, dy = pos.getY(i) - p.y, dz = pos.getZ(i) - p.z; const d = dx * dx + dy * dy + dz * dz; if (d < bd) { bd = d; bi = i; } }
    return bi;
  },

  // ideal skin incision (rest frame): over posterior third of GT, distal limb along femur, proximal limb toward PSIS
  idealIncision() {
    const up = this.shaftD; const post = new THREE.Vector3(0, 1, 0);
    const c = this.GT.clone().addScaledVector(up, -0.025).addScaledVector(post, 0.012).add(new THREE.Vector3(-0.02, 0, 0));
    const pts = [];
    for (let t = -0.07; t <= 0.0001; t += 0.01) pts.push(c.clone().addScaledVector(up, t));
    const prox = up.clone().multiplyScalar(Math.cos(40 * D2R)).addScaledVector(post, Math.sin(40 * D2R)).normalize();
    for (let t = 0.01; t <= 0.065; t += 0.01) pts.push(c.clone().addScaledVector(prox, t));
    return pts.map(p => this.projectToSkin(p));
  },
  projectToSkin(p) { // push outward laterally (-X) until on the skin surface
    const pos = this.app.anat.items.skin.geometry.attributes.position; let best = null, bd = 1e9;
    for (let i = 0; i < pos.count; i += 2) {
      const dy = pos.getY(i) - p.y, dz = pos.getZ(i) - p.z; const d = dy * dy + dz * dz;
      if (d < bd && pos.getX(i) < p.x) { bd = d; best = i; }
    }
    return new THREE.Vector3().fromBufferAttribute(pos, best);
  },

  // build fat walls for the skin incision (lens-shaped opening; width follows the skin cut spread)
  buildWalls(path) {
    if (this.walls) { this.app.anat.group.remove(this.walls); this.walls.geometry.dispose(); }
    const skin = this.app.anat.items.skin.geometry; const sp = skin.attributes.position, sn = skin.attributes.normal, sw = skin.attributes.skw, sf = skin.attributes.fat;
    // the shader measures distance to the simplified polyline, so build the walls along that same polyline
    const P = this.resample(path, 0.002); const n = P.length; const tot = this.pathLen(P);
    const pos = [], skw = [], side = [], dir = [], sfr = [], dep = [], idx = [];
    const avgN = (p) => { const out = new THREE.Vector3(); for (let i = 0; i < sp.count; i++) { const dx = sp.getX(i) - p.x, dy = sp.getY(i) - p.y, dz = sp.getZ(i) - p.z; if (dx * dx + dy * dy + dz * dz < 0.012 * 0.012) out.add(new THREE.Vector3().fromBufferAttribute(sn, i)); } return out.normalize(); };
    let acc = 0;
    for (let i = 0; i < n; i++) {
      if (i > 0) acc += P[i].distanceTo(P[i - 1]);
      const vi = this.skinNearest(P[i]); const nr = avgN(P[i]);
      const t = (i < n - 1 ? P[i + 1].clone().sub(P[i]) : P[i].clone().sub(P[i - 1])).normalize();
      const b = new THREE.Vector3().crossVectors(t, nr).normalize();
      const f = Math.max(0.006, sf.getX(vi));
      for (const s of [-1, 1]) for (const d of [0, 1]) {
        const p = P[i].clone().addScaledVector(nr, -f * d * 0.95 + 0.0004);
        pos.push(p.x, p.y, p.z); skw.push(sw.getX(vi) * 255, sw.getY(vi) * 255); side.push(s); dir.push(b.x, b.y, b.z); sfr.push(acc / tot); dep.push(d);
      }
    }
    for (let i = 0; i < n - 1; i++) for (let s = 0; s < 2; s++) {
      const a = i * 4 + s * 2, b = a + 1, c = a + 4, d = a + 5;
      if (s === 0) idx.push(a, c, b, b, c, d); else idx.push(a, b, c, b, d, c);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('skw', new THREE.BufferAttribute(new Uint8Array(skw), 2, true));
    g.setAttribute('wside', new THREE.Float32BufferAttribute(side, 1)); g.setAttribute('wdir', new THREE.Float32BufferAttribute(dir, 3));
    g.setAttribute('ws', new THREE.Float32BufferAttribute(sfr, 1)); g.setAttribute('wdep', new THREE.Float32BufferAttribute(dep, 1));
    g.setIndex(idx); g.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.45, side: THREE.DoubleSide, envMapIntensity: 0.4 });
    const sk = this.app.cuts.skin, fa = this.app.cuts.fascia;
    const WU = { uSkSpread: sk.uCSpread, uSkH: sk.uCH, uSkHN: sk.uCHN, uSkL: sk.uCL, uSkW: sk.uCW, uSkE: sk.uCEdge, uSkC: sk.uCC,
      uFaSpread: fa.uCSpread, uFaH: fa.uCH, uFaHN: fa.uCHN, uFaL: fa.uCL, uFaW: fa.uCW, uFaE: fa.uCEdge, uFaN: fa.uCN, uFaC: fa.uCC };
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, WU); sh.uniforms.uFem = G.uFem; sh.uniforms.uTib = G.uTib; sh.uniforms.uNoiseT = G.uNoiseT; sh.uniforms.uAnchor = G.uAnchor; sh.uniforms.uAnchorC = G.uAnchorC;
      for (const k of ['uZoneOn', 'uZoneC', 'uZoneD', 'uZoneU', 'uZoneAB', 'uZoneSup']) sh.uniforms[k] = G[k];
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 skw; attribute float wside; attribute vec3 wdir; attribute float ws; attribute float wdep; uniform mat4 uFem; uniform mat4 uTib; uniform int uFaN; uniform float uAnchor; uniform vec3 uAnchorC; uniform float uZoneOn; uniform vec3 uZoneC; uniform vec3 uZoneD; uniform vec3 uZoneU; uniform vec3 uZoneAB; uniform float uZoneSup; varying vec3 vR; varying float vDep;\n' + openGLSL('uSk') + openGLSL('uFa') + ZONE_FN)
        .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n float anc=uAnchor; float wf=skw.x*(1.-anc), wt=skw.y*(1.-anc), wp=1.-wf-wt; objectNormal=wp*objectNormal+wf*(mat3(uFem)*objectNormal)+wt*(mat3(uTib)*objectNormal);')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          vR=position; vDep=wdep;
          float top=uSkEdge(uSkOpen(ws,wside));
          float bot=uFaN>1 ? max(uFaEdge(uFaOpen(ws,wside))*0.95, top*0.5) : top*0.55;
          transformed += wdir*wside*max(mix(top,bot,wdep),0.0012);
          transformed = wp*transformed + wf*(uFem*vec4(transformed,1.)).xyz + wt*(uTib*vec4(transformed,1.)).xyz;
          if(uZoneOn>0.5 && uZoneSup>0.5){ float ze; float zh; transformed+=zonePush(transformed,ze,zh); }`);
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vR; varying float vDep;\n' + NOISE_GLSL)
        .replace('#include <color_fragment>', '#include <color_fragment>\n vec3 P=vR*1000.; float lob=fbm(P*0.35); vec3 fat=mix(vec3(0.90,0.72,0.34),vec3(0.98,0.86,0.50),lob); fat=mix(fat,vec3(0.55,0.10,0.07),smoothstep(0.8,1.0,vDep)*0.55+smoothstep(0.62,0.8,fbm(P*0.12))*0.3); if(vDep<0.06) fat=vec3(0.86,0.62,0.52); diffuseColor.rgb=pow(fat,vec3(2.2));');
    };
    mat.customProgramCacheKey = () => 'woundwalls2';
    const m = new THREE.Mesh(g, mat); m.frustumCulled = false; this.walls = m; this.app.anat.group.add(m);
  },

  // outward skin normal at the middle of the incision (rest frame)
  woundNormal() {
    if (this._woundN && this._woundNFor === this.S.incision) return this._woundN.clone();
    const S = this.S; const c = S.incision.reduce((a, q) => a.add(q), new THREE.Vector3()).multiplyScalar(1 / S.incision.length);
    const g = this.app.anat.items.skin.geometry; const pos = g.attributes.position, nrm = g.attributes.normal; const n = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) { const dx = pos.getX(i) - c.x, dy = pos.getY(i) - c.y, dz = pos.getZ(i) - c.z; if (dx * dx + dy * dy + dz * dz < 0.025 * 0.025) n.add(new THREE.Vector3().fromBufferAttribute(nrm, i)); }
    if (n.lengthSq() < 1e-9) n.set(-1, 0, 0);
    this._woundN = n.normalize(); this._woundNFor = S.incision; return n.clone();
  },

  // ---------- incisions (also replayed when a saved case is restored) ----------
  applySkinCut() {
    const S = this.S, c = this.app.cuts.skin; setCutPath(c, S.incision, S.incisionN);
    c.uCMaxDepth.value = 0.006; c.uCW.value = 0.0015; c.uCEdge.value = 0.008;
    this.buildWalls(S.incision); this.app.retract.apply();
  },
  applyFasciaCut() {
    const S = this.S, c = this.app.cuts.fascia; setCutPath(c, S.fascia, S.fasciaN);
    c.uCW.value = 0.002; c.uCEdge.value = 0.014; c.uCMaxDepth.value = 0.07; this.app.retract.apply();
    this.app.structs && this.app.structs.apply();
  },
  applyCapsuleCut() {
    const S = this.S, c = this.app.cuts.capsule; setCutPath(c, S.capsule, S.capsuleN);
    c.uCMaxDepth.value = 0.012; c.uCW.value = 0.0025; c.uCEdge.value = 0.01;
    const R = this.app.retract; R.capsuleFlap = Math.max(R.capsuleFlap, 0.012); R.apply();
  },

  // ---------- evaluations ----------
  evalIncision(path) {
    const fb = []; const len = this.pathLen(path);
    const ideal = this.idealIncision();
    let md = 0; for (const p of path) md += this.distToPath(p, ideal); md /= path.length;
    // anterior/posterior bias near the GT
    const gtSkin = this.projectToSkin(this.GT.clone().addScaledVector(this.shaftD, -0.025));
    let nearest = path[0], nd = 1e9; for (const p of path) { const d = p.distanceTo(gtSkin); if (d < nd) { nd = d; nearest = p; } }
    const ap = nearest.y - (gtSkin.y + 0.012); // + posterior
    // distal limb direction vs femoral shaft
    const distal = path.filter(p => p.clone().sub(gtSkin).dot(this.shaftD) < -0.01);
    let angle = null;
    if (distal.length >= 2) { const d = distal[0].clone().sub(distal[distal.length - 1]).normalize(); angle = Math.acos(Math.abs(d.dot(this.shaftD))) * R2D; }
    fb.push({ l: 'info', t: `Length ${mm(len)} mm. Closest to the greater trochanter: ${mm(nd)} mm.` });
    if (len < 0.08) fb.push({ l: 'warn', t: 'Short incision. Exposure of the rotators and acetabulum will be tight; most learners start at 12–15 cm.' });
    else if (len > 0.2) fb.push({ l: 'warn', t: 'Longer than needed. 12–15 cm is enough for a standard posterior approach.' });
    else fb.push({ l: 'good', t: 'Length is in the usual 10–20 cm range.' });
    if (nd > 0.03) fb.push({ l: 'bad', t: 'The incision does not pass over the greater trochanter. Centre it on the posterior third of the trochanter.' });
    else if (ap < -0.018) fb.push({ l: 'warn', t: `About ${mm(-ap)} mm too anterior. You will come down on tensor fasciae latae and make the posterior structures hard to reach.` });
    else if (ap > 0.022) fb.push({ l: 'warn', t: `About ${mm(ap)} mm too posterior. Femoral preparation becomes awkward and you approach the buttock and sciatic nerve.` });
    else fb.push({ l: 'good', t: 'Centred on the posterior part of the greater trochanter.' });
    if (angle !== null) {
      if (angle > 25) fb.push({ l: 'warn', t: `Distal limb is ${angle.toFixed(0)}° off the femoral shaft line. Keep it in line with the femur.` });
      else fb.push({ l: 'good', t: `Distal limb follows the femoral shaft (${angle.toFixed(0)}° off).` });
    }
    fb.push({ l: 'info', t: `Mean distance from the reference incision line: ${mm(md)} mm.` });
    return fb;
  },
  evalFascia(path, hitKeys) {
    const fb = []; const skin = this.S.incision;
    const fatA = this.app.anat.items.skin.geometry.attributes.fat;
    let out = 0; for (const p of path) { const d = this.distToPath(p, skin); const f = fatA.getX(this.skinNearest(p)); if (Math.sqrt(Math.max(0, d * d - f * f)) > 0.02) out++; }
    const len = this.pathLen(path);
    fb.push({ l: 'info', t: `Deep incision ${mm(len)} mm long.` });
    if (len < 0.06) fb.push({ l: 'warn', t: 'Short fascial incision. Open the fascia lata and split gluteus maximus along most of the skin incision.' });
    if (out > path.length * 0.3) fb.push({ l: 'warn', t: 'Part of the deep incision lies outside the skin wound. Keep it under the skin incision.' });
    if (hitKeys.tfl) fb.push({ l: 'bad', t: 'You cut into tensor fasciae latae. Stay posterior to it: incise the fascia lata over the posterior trochanter.' });
    // gluteus maximus fibres: proximal part of the cut vs muscle axis
    const gmaxPts = path.filter((p, i) => hitKeys._seq[i] === 'gmax');
    if (gmaxPts.length >= 3) {
      const d = gmaxPts[gmaxPts.length - 1].clone().sub(gmaxPts[0]).normalize();
      const ax = this.app.anat.items.gmax.material.userData.U.uAxis.value.clone().normalize();
      const ang = Math.acos(Math.abs(d.dot(ax))) * R2D;
      if (ang > 35) fb.push({ l: 'warn', t: `Gluteus maximus cut ${ang.toFixed(0)}° across its fibres. Split it bluntly in line with the fibres to limit bleeding and denervation.` });
      else fb.push({ l: 'good', t: `Gluteus maximus split in line with its fibres (${ang.toFixed(0)}° off).` });
    }
    if (hitKeys.sciatic) fb.push({ l: 'bad', t: 'The cut reached the sciatic nerve.' });
    if (!fb.some(f => f.l === 'warn' || f.l === 'bad')) fb.push({ l: 'good', t: 'Fascia lata incised and gluteus maximus split in line with the skin incision.' });
    return fb;
  },
  toggleGuide() {
    if (this.guide) { this.app.anat.group.remove(this.guide); this.guide = null; return; }
    const pts = this.idealIncision();
    const geo = new THREE.BufferGeometry().setFromPoints(pts);
    const mat = new THREE.LineDashedMaterial({ color: 0x2bd4c0, dashSize: 0.006, gapSize: 0.004, depthTest: false });
    // follow limb pose by skinning on the CPU once (rest pose drawn in current pose)
    const p = pts.map(q => { const r = q.clone(); return r; });
    const line = new THREE.Line(geo, mat); line.computeLineDistances(); line.renderOrder = 10;
    this.guide = line; this.app.anat.group.add(line);
  },
};
