// Soft-tissue deformation shared by the GPU shaders and the CPU picker:
// incisions that open by pushing their edges apart, hand/retractor pulls on an edge,
// local retraction handles (Hohmann, Langenbeck on deep tissue) and the deep retraction
// field held by the assistant's retractors. Nothing is deleted except the narrow incision line.
import * as THREE from 'three';

export const MAX_CUT_PTS = 12, MAX_CUT_HANDLES = 6, MAX_HANDLES = 8;

// layer bits: which tissues a retraction handle moves
export const FLAP = 1 << 20; // handle flag: falloff measured across the body surface only (whole-thickness flap retraction)
export const LAYER = { skin: 1, fat: 2, fascia: 4, gmax: 8, rotators: 16, capsule: 32, abductors: 64, muscle: 128, nerve: 256, vessel: 512, labrum: 1024 };
export const DEEP_MASK = LAYER.rotators | LAYER.capsule | LAYER.abductors | LAYER.muscle | LAYER.vessel | LAYER.nerve;

export function makeCut() {
  const pts = [], nrm = []; for (let i = 0; i < MAX_CUT_PTS; i++) { pts.push(new THREE.Vector3()); nrm.push(new THREE.Vector3(1, 0, 0)); }
  const hs = []; for (let i = 0; i < MAX_CUT_HANDLES; i++) hs.push(new THREE.Vector4());
  return {
    uCN: { value: 0 }, uCP: { value: pts }, uCNrm: { value: nrm }, uCL: { value: new Array(MAX_CUT_PTS).fill(0) }, uCMaxDepth: { value: 0.006 },
    uCSpread: { value: 0 },   // default opening of each edge (m), largest mid-incision
    uCW: { value: 0.0015 },   // half-width of the incision line when closed
    uCEdge: { value: 0.008 }, // half-width of the removed line once open (must exceed the mesh edge length)
    uCH: { value: hs }, uCHN: { value: 0 }, // local pulls on one edge: (s, side, amount m, half-width m)
    uCC: { value: new THREE.Vector4() },   // Charnley retractor: (s where it sits, opening of each edge m, flat half-length m, falloff m)
    uCPush: { value: 0 }, uCDepth: { value: 1 },
  };
}
export function setCutPath(cut, path, normals) {
  const n = Math.min(path.length, MAX_CUT_PTS);
  let acc = 0;
  for (let i = 0; i < n; i++) {
    if (i > 0) acc += path[i].distanceTo(path[i - 1]);
    cut.uCP.value[i].copy(path[i]); cut.uCL.value[i] = acc;
    if (normals && normals[i]) cut.uCNrm.value[i].copy(normals[i]).normalize();
  }
  for (let i = n; i < MAX_CUT_PTS; i++) cut.uCL.value[i] = acc;
  cut.uCN.value = n;
  if (n < 2) { cut.uCHN.value = 0; cut.uCSpread.value = 0; }
}

// ---------------- GLSL ----------------
export const CUT_GLSL = /* glsl */`
uniform int uCN; uniform vec3 uCP[12]; uniform vec3 uCNrm[12]; uniform float uCL[12];
uniform float uCSpread; uniform float uCW; uniform float uCEdge; uniform float uCMaxDepth;
uniform vec4 uCH[6]; uniform int uCHN; uniform vec4 uCC;
// d = sideways distance in the tissue plane, sd = signed (+ toward bn), s = 0..1 along the cut, z = depth below the surface
void cutQuery(vec3 p, out float d, out float sd, out float s, out float z, out vec3 bn){
  d=1e3; sd=1e3; s=-1.; z=0.; bn=vec3(0.,0.,1.);
  if(uCN<2) return;
  float tot=max(uCL[11],1e-5); float best=1e9;
  for(int i=0;i<11;i++){
    if(i>=uCN-1) break;
    vec3 a=uCP[i], b=uCP[i+1]; vec3 ab=b-a; float l2=max(dot(ab,ab),1e-12);
    float t=clamp(dot(p-a,ab)/l2,0.,1.); vec3 q=a+ab*t; vec3 oo=p-q;
    vec3 nr=normalize(mix(uCNrm[i],uCNrm[i+1],t)); vec3 u=ab*inversesqrt(l2);
    float dep=-dot(oo,nr); vec3 lat=oo+nr*dep;
    float score=length(lat)+max(abs(dep)-0.03,0.)*2.;
    if(score<best){ best=score; d=length(lat); z=dep; s=(uCL[i]+t*(uCL[i+1]-uCL[i]))/tot; vec3 b2=normalize(cross(u,nr)); bn=b2; sd=dot(lat,b2); }
  }
}
float cutOpen(float s, float side){
  float tot=max(uCL[11],1e-5);
  float o=uCSpread*pow(max(sin(3.14159265*s),0.),0.6);
  for(int k=0;k<6;k++){ if(k>=uCHN) break; vec4 h=uCH[k];
    if(h.y*side>0.){ float w=(s-h.x)*tot/max(h.w,1e-4); o+=h.z*exp(-w*w); } }
  if(uCC.y>0.){ float ds=abs(s-uCC.x)*tot; o+=uCC.y*(1.-smoothstep(uCC.z,uCC.z+uCC.w,ds)); } // held open over the length of the Charnley blades
  return max(o,0.)*smoothstep(0.,0.07,s)*smoothstep(0.,0.07,1.-s);
}
float cutBand(float op){ return mix(uCW, uCEdge, smoothstep(0.,0.004,op)); }
float cutPush(float op, float ad){ float Dz=1.8*op+0.015; return op*(1.-smoothstep(0.,Dz,ad)); }
float cutDepthW(float z){ return smoothstep(-0.016,-0.010,z)*(1.-smoothstep(uCMaxDepth-0.003,uCMaxDepth+0.006,z)); }
`;

export const ZONE_FN = /* glsl */`
// deep retraction held by the assistant's retractors: tissue in front of the target is pushed out to the rim
vec3 zonePush(vec3 b, out float e, out float hh){
  e=9.; vec3 pa=b-uZoneC; hh=dot(pa,uZoneD);
  if(hh<=-uZoneAB.z) return vec3(0.);
  vec3 vv=cross(uZoneD,uZoneU); float grow=1.+max(hh,0.)*1.2;
  float qa=dot(pa,uZoneU)/(uZoneAB.x*grow), qb=dot(pa,vv)/(uZoneAB.y*grow);
  e=length(vec2(qa,qb)); float Dn=1.9;
  if(e>=Dn) return vec3(0.);
  float e2=1.+e*(Dn-1.)/Dn; float f=e2/max(e,1e-4);
  float taper=smoothstep(-uZoneAB.z,0.,hh);
  vec3 q=uZoneU*(qa*uZoneAB.x*grow)+vv*(qb*uZoneAB.y*grow);
  return q*(f-1.)*taper;
}
`;
export const HANDLE_GLSL = /* glsl */`
uniform vec4 uHA[8]; uniform vec4 uHD[8]; uniform int uHN; uniform int uLayerBit;
uniform float uZoneOn; uniform vec3 uZoneC; uniform vec3 uZoneD; uniform vec3 uZoneU; uniform vec3 uZoneAB; uniform float uZoneAffect;
vec3 handleDisp(vec3 p){
  vec3 o=vec3(0.);
  for(int k=0;k<8;k++){ if(k>=uHN) break; vec4 A=uHA[k]; vec4 D=uHD[k];
    if((int(D.w) & uLayerBit)==0) continue;
    vec3 r=p-A.xyz; if((int(D.w) & 1048576)!=0) r.x=0.; // a "flap" handle moves every layer at a skin position alike, whatever its depth
    o+=D.xyz*exp(-dot(r,r)/(A.w*A.w)); }
  return o;
}
${ZONE_FN}
`;
export const ZONE_CORE = 0.25;
export const STRETCH_MAX = 3.0;

export function makeHandles() {
  const A = [], D = []; for (let i = 0; i < MAX_HANDLES; i++) { A.push(new THREE.Vector4(0, 0, 0, 0.02)); D.push(new THREE.Vector4()); }
  return { uHA: { value: A }, uHD: { value: D }, uHN: { value: 0 } };
}
export function makeZone() {
  return { uZoneOn: { value: 0 }, uZoneC: { value: new THREE.Vector3() }, uZoneD: { value: new THREE.Vector3(-1, 0, 0) }, uZoneU: { value: new THREE.Vector3(0, 0, 1) }, uZoneAB: { value: new THREE.Vector3(0.04, 0.03, 0.015) } };
}

// ---------------- CPU replica (picker, touch, labels) ----------------
const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// Pre-digest a cut's uniforms for fast queries.
export function cutData(cut) {
  const n = cut.uCN.value; if (n < 2) return null;
  const P = cut.uCP.value, N = cut.uCNrm.value, Lc = cut.uCL.value; const tot = Math.max(Lc[11], 1e-5);
  const seg = [];
  const lo = new THREE.Vector3(1e9, 1e9, 1e9), hi = new THREE.Vector3(-1e9, -1e9, -1e9);
  for (let i = 0; i < n - 1; i++) {
    const a = P[i].clone(), b = P[i + 1].clone(), ab = b.clone().sub(a); const l2 = Math.max(ab.lengthSq(), 1e-12);
    seg.push({ a, ab, l2, na: N[i].clone(), nb: N[i + 1].clone(), u: ab.clone().multiplyScalar(1 / Math.sqrt(l2)), l0: Lc[i], l1: Lc[i + 1] });
    lo.min(a); lo.min(b); hi.max(a); hi.max(b);
  }
  const hs = []; for (let k = 0; k < cut.uCHN.value; k++) hs.push(cut.uCH.value[k].clone());
  const cc = cut.uCC.value.clone();
  let maxOpen = cut.uCSpread.value + Math.max(0, cc.y); for (const h of hs) maxOpen += Math.max(0, h.z);
  const pad = Math.max(cut.uCMaxDepth.value, 1.8 * maxOpen + 0.015, 0.15) + 0.03;
  lo.subScalar(pad); hi.addScalar(pad);
  return { seg, tot, hs, cc, spread: cut.uCSpread.value, W: cut.uCW.value, E: cut.uCEdge.value, maxDepth: cut.uCMaxDepth.value, lo, hi };
}
const _q = new THREE.Vector3(), _oo = new THREE.Vector3(), _nr = new THREE.Vector3(), _lat = new THREE.Vector3(), _b2 = new THREE.Vector3();
export function cutQueryJS(cd, x, y, z, out) {
  out.d = 1e3; out.sd = 1e3; out.s = -1; out.z = 0;
  if (!cd || x < cd.lo.x || y < cd.lo.y || z < cd.lo.z || x > cd.hi.x || y > cd.hi.y || z > cd.hi.z) return false;
  let best = 1e9;
  for (const g of cd.seg) {
    let t = ((x - g.a.x) * g.ab.x + (y - g.a.y) * g.ab.y + (z - g.a.z) * g.ab.z) / g.l2; t = t < 0 ? 0 : t > 1 ? 1 : t;
    _q.copy(g.a).addScaledVector(g.ab, t); _oo.set(x - _q.x, y - _q.y, z - _q.z);
    _nr.copy(g.na).lerp(g.nb, t).normalize();
    const dep = -_oo.dot(_nr); _lat.copy(_oo).addScaledVector(_nr, dep);
    const d = _lat.length(); const score = d + Math.max(Math.abs(dep) - 0.03, 0) * 2;
    if (score < best) { best = score; out.d = d; out.z = dep; out.s = (g.l0 + t * (g.l1 - g.l0)) / cd.tot; _b2.crossVectors(g.u, _nr).normalize(); out.bx = _b2.x; out.by = _b2.y; out.bz = _b2.z; out.sd = _lat.dot(_b2); }
  }
  return true;
}
export function cutOpenJS(cd, s, side) {
  let o = cd.spread * Math.pow(Math.max(Math.sin(Math.PI * s), 0), 0.6);
  for (const h of cd.hs) if (h.y * side > 0) { const w = (s - h.x) * cd.tot / Math.max(h.w, 1e-4); o += h.z * Math.exp(-w * w); }
  if (cd.cc && cd.cc.y > 0) { const ds = Math.abs(s - cd.cc.x) * cd.tot; o += cd.cc.y * (1 - sstep(cd.cc.z, cd.cc.z + cd.cc.w, ds)); }
  return Math.max(o, 0) * sstep(0, 0.07, s) * sstep(0, 0.07, 1 - s);
}
export const cutBandJS = (cd, op) => cd.W + (cd.E - cd.W) * sstep(0, 0.004, op);
export const cutPushJS = (op, ad) => op * (1 - sstep(0, 1.8 * op + 0.015, ad));
export const cutDepthWJS = (cd, z) => sstep(-0.016, -0.010, z) * (1 - sstep(cd.maxDepth - 0.003, cd.maxDepth + 0.006, z));

// is a point that sits in the removed incision line? (used to skip picker hits the GPU discards)
export function inIncision(cd, q) {
  return q.s > 0 && q.s < 1 && q.z > -0.012 && q.z < cd.maxDepth && Math.abs(q.sd) < cutBandJS(cd, q.open || 0);
}

export function zonePushJS(Z, b, out) { // Z = digested zone; b = body-frame point (Vector3), returns push and sets out.e/out.hh
  out.e = 9; out.hh = 0;
  const pax = b.x - Z.C.x, pay = b.y - Z.C.y, paz = b.z - Z.C.z;
  const hh = pax * Z.D.x + pay * Z.D.y + paz * Z.D.z; out.hh = hh;
  if (hh <= -Z.AB.z) return null;
  const grow = 1 + Math.max(hh, 0) * 1.2;
  const qa = (pax * Z.U.x + pay * Z.U.y + paz * Z.U.z) / (Z.AB.x * grow), qb = (pax * Z.V.x + pay * Z.V.y + paz * Z.V.z) / (Z.AB.y * grow);
  const e = Math.hypot(qa, qb); out.e = e; const Dn = 1.9;
  if (e >= Dn) return null;
  const e2 = 1 + e * (Dn - 1) / Dn; const f = e2 / Math.max(e, 1e-4); const taper = sstep(-Z.AB.z, 0, hh);
  const k = (f - 1) * taper; const sa = qa * Z.AB.x * grow * k, sb = qb * Z.AB.y * grow * k;
  return [Z.U.x * sa + Z.V.x * sb, Z.U.y * sa + Z.V.y * sb, Z.U.z * sa + Z.V.z * sb];
}
export function zoneData(zone) {
  if (zone.uZoneOn.value < 0.5) return null;
  const D = zone.uZoneD.value.clone(), U = zone.uZoneU.value.clone();
  return { C: zone.uZoneC.value.clone(), D, U, V: new THREE.Vector3().crossVectors(D, U), AB: zone.uZoneAB.value.clone() };
}

// Opening of one incision for other shaders (fat walls): prefix P names the uniforms (P+'Spread', P+'H', ...).
export function openGLSL(P) {
  return /* glsl */`
uniform float ${P}Spread; uniform vec4 ${P}H[6]; uniform int ${P}HN; uniform float ${P}L[12]; uniform float ${P}W; uniform float ${P}E; uniform vec4 ${P}C;
float ${P}Open(float s, float side){
  float tot=max(${P}L[11],1e-5); float o=${P}Spread*pow(max(sin(3.14159265*s),0.),0.6);
  for(int k=0;k<6;k++){ if(k>=${P}HN) break; vec4 h=${P}H[k]; if(h.y*side>0.){ float w=(s-h.x)*tot/max(h.w,1e-4); o+=h.z*exp(-w*w); } }
  if(${P}C.y>0.){ float ds=abs(s-${P}C.x)*tot; o+=${P}C.y*(1.-smoothstep(${P}C.z,${P}C.z+${P}C.w,ds)); }
  return max(o,0.)*smoothstep(0.,0.07,s)*smoothstep(0.,0.07,1.-s);
}
float ${P}Edge(float op){ float b=mix(${P}W,${P}E,smoothstep(0.,0.004,op)); float Dz=1.8*op+0.015; return b+op*(1.-smoothstep(0.,Dz,b)); }
`;
}
