// Tissue materials: skinning to pelvis/femur/tibia, incisions that open, tendon release, bone cuts.
import * as THREE from 'three';
import { makeCut, setCutPath, CUT_GLSL, HANDLE_GLSL, ZONE_CORE, STRETCH_MAX, makeHandles, makeZone } from './deform.js';
export { makeCut, setCutPath };

export const G = { // global uniforms shared by every tissue
  uFem: { value: new THREE.Matrix4() },
  uTib: { value: new THREE.Matrix4() },
  uTime: { value: 0 },
  uNoiseT: { value: null },
  ...makeHandles(), ...makeZone(),
  uAnchor: { value: 0 }, uAnchorC: { value: new THREE.Vector3() }, // superficial layers held by the retractor around the wound
  uZoneSup: { value: 0 }, // deep retraction also parts the superficial layers (femoral steps)
  uZoneSkin: { value: 1 }, // ...including the skin (femoral steps); in the posterior view only the Charnley holds the skin
  uZoneMask: { value: 0xffffff }, // which layers the deep retraction moves
  uDangerOn: { value: 0 }, uDangerScale: { value: 1 }, // green / yellow / red safety map on the pelvis around the acetabulum
  uStretchAll: { value: 0 }, // femur dislocated: muscle sheets stretched between pelvis and femur are not drawn
  uStretchLim: { value: 1.69 }, // (squared) stretch above which they are dropped: 1.3 times their length
  uSharp: { value: 0 }, // femur dislocated (0..1): each muscle vertex goes with the bone it is mostly tied to, so a muscle parts
  // cleanly into a pelvic piece and a femoral piece instead of tearing into strips
};

const SKIN_VS_HEAD = /* glsl */`
attribute vec2 skw; attribute float ins; attribute vec2 dng; varying vec2 vDng; uniform int uZoneMask;
uniform mat4 uFem; uniform mat4 uTib; uniform float uSharp;
uniform float uRel; uniform vec3 uRelV; uniform float uRelLo; uniform vec2 uRelZ; uniform float uCutDepthMul; uniform float uAnchor; uniform vec3 uAnchorC; uniform float uAnchorOn; uniform float uZoneSup; uniform float uZoneSkin; uniform float uKind;
varying vec3 vRest; varying float vCutSD; varying float vCutS; varying float vCutZ; varying float vCutOpen; varying float vIns; varying vec3 vBody; varying float vZoneE; varying float vZoneH;
${CUT_GLSL}
${HANDLE_GLSL}
`;

// kind-specific fragment colouring
// Cheap tileable 3D value noise from a 64^3 texture (4 octaves in RGBA), shared by every tissue shader.
export const NOISE_GLSL = /* glsl */`
uniform highp sampler3D uNoiseT;
float fbm(vec3 p){ vec4 n=texture(uNoiseT,p*0.125); return dot(n,vec4(0.5333,0.2667,0.1333,0.0667)); }
float vnoise(vec3 p){ return texture(uNoiseT,p*0.125).r; }
`;
export function makeNoiseTexture() {
  const N = 64, data = new Uint8Array(N * N * N * 4);
  const rnd = (n) => { const lat = new Float32Array(n * n * n); for (let i = 0; i < lat.length; i++) lat[i] = Math.random(); return lat; };
  for (let ch = 0; ch < 4; ch++) {
    const cell = 8 >> ch; const n = N / cell; const lat = rnd(n);
    const L = (x, y, z) => lat[((x % n + n) % n) + n * (((y % n + n) % n) + n * ((z % n + n) % n))];
    const sm = (t) => t * t * (3 - 2 * t);
    for (let z = 0; z < N; z++) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const fx = x / cell, fy = y / cell, fz = z / cell; const ix = Math.floor(fx), iy = Math.floor(fy), iz = Math.floor(fz);
      const tx = sm(fx - ix), ty = sm(fy - iy), tz = sm(fz - iz);
      const c00 = L(ix, iy, iz) * (1 - tx) + L(ix + 1, iy, iz) * tx, c10 = L(ix, iy + 1, iz) * (1 - tx) + L(ix + 1, iy + 1, iz) * tx;
      const c01 = L(ix, iy, iz + 1) * (1 - tx) + L(ix + 1, iy, iz + 1) * tx, c11 = L(ix, iy + 1, iz + 1) * (1 - tx) + L(ix + 1, iy + 1, iz + 1) * tx;
      const v = (c00 * (1 - ty) + c10 * ty) * (1 - tz) + (c01 * (1 - ty) + c11 * ty) * tz;
      data[(x + N * (y + N * z)) * 4 + ch] = v * 255;
    }
  }
  const t = new THREE.Data3DTexture(data, N, N, N); t.format = THREE.RGBAFormat; t.type = THREE.UnsignedByteType;
  t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping; t.minFilter = t.magFilter = THREE.LinearFilter; t.unpackAlignment = 1; t.needsUpdate = true;
  return t;
}
// Stem/broach body in its own frame: x = medial, y = proximal (up the canal), z = anterior.
// A=(length, proximal medial half-width, distal half-width, medial flare)  B=(proximal AP half, distal AP half, chimney above shoulder, proximal lateral half-width)
export const STEM_GLSL = /* glsl */`
float stemSdf(vec3 q, vec4 A, vec4 B){
  float s=-q.y; float L=A.x; float u=clamp(s/L,0.,1.);
  float w=mix(A.y,A.z,u); float wl=mix(B.w,A.z,u); float e=A.w*exp(-max(s,0.)/0.015); float t=mix(B.x,B.y,u);
  float cx=(w+e-wl)*0.5, hw=(w+e+wl)*0.5;
  vec2 r=vec2((q.x-cx)/hw, q.z/t); float se=pow(pow(abs(r.x),4.)+pow(abs(r.y),4.),0.25);
  float dsec=(se-1.)*min(hw,t);
  float ds=max(-s-B.z, s-L);
  return max(dsec,ds);
}
`;
const CSG_UNI = /* glsl */`
uniform float uCavOn; uniform mat4 uCavM; uniform vec4 uCavA; uniform vec4 uCavB;
uniform vec4 uSph[12]; uniform vec3 uSphA[12]; uniform int uSphN;
uniform float uBoxOn; uniform mat4 uBoxM; uniform vec3 uBoxH;
uniform float uCylOn; uniform vec3 uCylA; uniform vec3 uCylB; uniform float uCylR;
uniform int uKerfN; uniform vec4 uKerfP[4]; uniform vec4 uKerfNr[4]; uniform vec3 uKerfU[4]; // saw kerfs (Nr.w = 1: part of a finished cut, kept only lateral to the vertical cut)
uniform sampler2D uKerfT; // row i = kerf i; column = 1 mm across the kerf (W = N x U, -64..64 mm): r = how far forward along U the blade reached there, g = how far back (r < g: the blade never cut there)
uniform float uNeckOnK; uniform vec3 uNeck2PK; uniform vec3 uNeck2NK;
uniform float uBladeOn; uniform vec3 uBladeP; uniform vec3 uBladeN; uniform vec3 uBladeU; // where the saw blade in your hand meets the bone
uniform int uNkN; uniform vec3 uNkP[4]; uniform vec3 uNkNr[4]; uniform float uNkMode; // neck cut faces: the other cuts (1: hide where they removed bone, 2: show only there)
bool boxCut(vec3 p){ if(uBoxOn<0.5) return false; vec3 q=(uBoxM*vec4(p,1.)).xyz; return abs(q.x)<uBoxH.x && abs(q.z)<uBoxH.z && q.y<0.004 && q.y>-uBoxH.y; }
bool cylCut(vec3 p){ if(uCylOn<0.5) return false; vec3 ab=uCylB-uCylA; float t=clamp(dot(p-uCylA,ab)/max(dot(ab,ab),1e-9),0.,1.); return length(p-(uCylA+ab*t))<uCylR; }
bool kerfSkip(int i, vec3 p){ return uKerfNr[i].w>0.5 && uNeckOnK>0.5 && dot(p-uNeck2PK,uNeck2NK)>-0.0005; }
vec2 kerfAt(int i, float w){ int b=int(floor(w*1000.+64.)); if(b<0 || b>127) return vec2(-1.,1.); return texelFetch(uKerfT, ivec2(b,i), 0).rg; }
// the slot is cut only where the blade has been: across the kerf (W) and along it (U), as wide as the blade's sweep
bool kerfCut(vec3 p){ for(int i=0;i<4;i++){ if(i>=uKerfN) break; if(kerfSkip(i,p)) continue; vec3 d=p-uKerfP[i].xyz; if(abs(dot(d,uKerfNr[i].xyz))<0.0009){ vec3 W=cross(uKerfNr[i].xyz,uKerfU[i]); vec2 r=kerfAt(i,dot(d,W)); float u=dot(d,uKerfU[i]); if(u<r.x && u>r.y) return true; } } return false; }
// saw mark: bone dust and blood along the edges of a kerf (1 at the kerf, 0 from 3 mm away)
float kerfMark(vec3 p){ float m=0.; for(int i=0;i<4;i++){ if(i>=uKerfN) break; if(kerfSkip(i,p)) continue; vec3 d=p-uKerfP[i].xyz; float a=abs(dot(d,uKerfNr[i].xyz)); if(a>0.003) continue;
  vec3 W=cross(uKerfNr[i].xyz,uKerfU[i]); float w=dot(d,W), u=dot(d,uKerfU[i]); vec2 r=kerfAt(i,w), r1=kerfAt(i,w-0.0015), r2=kerfAt(i,w+0.0015); float f=max(r.x,max(r1.x,r2.x)), b=min(r.y,min(r1.y,r2.y));
  if(u<f+0.0015 && u>b-0.0015) m=max(m,1.-smoothstep(0.0009,0.003,a)); } return m; }
// the line where the blade in your hand meets the bone, ahead of the teeth
float bladeLine(vec3 p){ if(uBladeOn<0.5) return 0.; vec3 d=p-uBladeP; float u=dot(d,uBladeU); if(u<-0.004 || u>0.095) return 0.; vec3 w=cross(uBladeN,uBladeU); if(abs(dot(d,w))>0.012) return 0.; return 1.-smoothstep(0.00035,0.0008,abs(dot(d,uBladeN))); }
bool nkAbove(vec3 p){ for(int i=0;i<4;i++){ if(i>=uNkN) break; if(dot(p-uNkP[i],uNkNr[i])>0.) return true; } return false; }
`;
// where each saw kerf has been cut (see uKerfT); one texture for every bone material, only the femur uses it
export const KERF_W = 128; // 1 mm columns across the kerf, from -64 to +64 mm
export const KERF_T = (() => {
  const d = new Float32Array(KERF_W * 4 * 2); for (let i = 0; i < d.length; i += 2) { d[i] = -1; d[i + 1] = 1; }
  const t = new THREE.DataTexture(d, KERF_W, 4, THREE.RGFormat, THREE.FloatType); t.needsUpdate = true; return t;
})();
// row i of the kerf texture from a kerf's profile (pairs of forward/back reach per column), or not cut at all
export function setKerfRow(i, prof) {
  const d = KERF_T.image.data, o = i * KERF_W * 2;
  for (let k = 0; k < KERF_W * 2; k += 2) { d[o + k] = prof ? prof[k] : -1; d[o + k + 1] = prof ? prof[k + 1] : 1; }
  KERF_T.needsUpdate = true;
}
export function csgUniforms() {
  const S = []; const A = []; for (let i = 0; i < 12; i++) { S.push(new THREE.Vector4()); A.push(new THREE.Vector3()); }
  return {
    uSph: { value: S }, uSphA: { value: A }, uSphN: { value: 0 },
    uBoxOn: { value: 0 }, uBoxM: { value: new THREE.Matrix4() }, uBoxH: { value: new THREE.Vector3(0.006, 0.02, 0.006) },
    uCylOn: { value: 0 }, uCylA: { value: new THREE.Vector3() }, uCylB: { value: new THREE.Vector3() }, uCylR: { value: 0.0045 },
    uKerfN: { value: 0 }, uKerfT: { value: KERF_T }, uKerfP: { value: [0, 1, 2, 3].map(() => new THREE.Vector4()) }, uKerfNr: { value: [0, 1, 2, 3].map(() => new THREE.Vector4(1, 0, 0, 0)) }, uNeckOnK: { value: 0 }, uNeck2PK: { value: new THREE.Vector3() }, uNeck2NK: { value: new THREE.Vector3(1, 0, 0) }, uKerfU: { value: [0, 1, 2, 3].map(() => new THREE.Vector3(0, 1, 0)) },
    uBladeOn: { value: 0 }, uBladeP: { value: new THREE.Vector3() }, uBladeN: { value: new THREE.Vector3(1, 0, 0) }, uBladeU: { value: new THREE.Vector3(0, 1, 0) },
    uNkN: { value: 0 }, uNkP: { value: [0, 1, 2, 3].map(() => new THREE.Vector3()) }, uNkNr: { value: [0, 1, 2, 3].map(() => new THREE.Vector3(0, 0, 1)) }, uNkMode: { value: 0 },
  };
}
const FRAG_HEAD = /* glsl */`
varying vec3 vRest; varying float vCutSD; varying float vCutS; varying float vCutZ; varying float vCutOpen; varying float vIns; varying vec3 vBody; varying float vZoneE; varying float vZoneH;
uniform int uCN; uniform float uCW; uniform float uCEdge; uniform float uCMaxDepth; uniform float uCutDepthMul;
uniform float uZoneOn; uniform vec3 uZoneAB; uniform float uZoneAffect; uniform float uNoClip; uniform float uZoneSup; uniform float uZoneSkin; uniform float uAnchorOn; uniform float uZoneMaskOk;
uniform float uKind; uniform vec3 uAxis; uniform float uTime; uniform float uStretchAll; uniform float uStretchLim;
uniform float uNeckOn; uniform vec3 uNeckP; uniform vec3 uNeckN; uniform vec3 uNeck2P; uniform vec3 uNeck2N; uniform float uNeckKeep;
uniform float uFade; uniform float uDangerOn; uniform float uDangerScale; uniform float uFadeLow; varying vec2 vDng;
${CSG_UNI}
${NOISE_GLSL}
${STEM_GLSL}
bool reamed(vec3 p){
  for(int i=0;i<12;i++){ if(i>=uSphN) break;
    vec3 c=uSph[i].xyz; float r=uSph[i].w; vec3 d=p-c;
    if(dot(d,d)<r*r) return true;
    float h=dot(d,uSphA[i]); if(h>0. && dot(d,d)-h*h<r*r) return true;
  }
  return false;
}
`;

export function tissueMaterial(kind, opts = {}) {
  const mat = new THREE.MeshStandardMaterial({
    color: opts.color ?? 0xffffff, roughness: opts.roughness ?? 0.55, metalness: 0,
    side: opts.side ?? THREE.FrontSide, transparent: !!opts.transparent, opacity: opts.opacity ?? 1,
    depthWrite: opts.depthWrite ?? true, envMapIntensity: opts.env ?? 0.45,
  });
  const cut = opts.cut || makeCut();
  const U = {
    ...G, ...cut,
    uRel: { value: 0 }, uRelV: { value: new THREE.Vector3() }, uRelLo: { value: 0.35 }, uRelZ: { value: new THREE.Vector2(-10, 10) }, uCutDepthMul: { value: opts.cutDepthMul ?? 1 },
    uKind: { value: KIND[kind] ?? 0 }, uAxis: { value: opts.axis || new THREE.Vector3(0, 0, 1) },
    uNeckOn: { value: 0 }, uNeckP: { value: new THREE.Vector3() }, uNeckN: { value: new THREE.Vector3(0, 0, 1) }, uNeck2P: { value: new THREE.Vector3() }, uNeck2N: { value: new THREE.Vector3(1, 0, 0) },
    uCavOn: { value: 0 }, uCavM: { value: new THREE.Matrix4() }, uCavA: { value: new THREE.Vector4() }, uCavB: { value: new THREE.Vector4() },
    ...csgUniforms(), uNeckKeep: { value: 0 }, uDangerOn: G.uDangerOn, uDangerScale: G.uDangerScale, uFadeLow: { value: 0 },
    uFade: { value: 1 }, uNoClip: { value: opts.noClip ? 1 : 0 },
    uZoneAffect: { value: opts.zone ? 1 : 0 }, uLayerBit: { value: opts.layerBit || 0 }, uAnchorOn: { value: opts.anchor ? 1 : 0 }, uZoneMaskOk: { value: 1 },
  };
  mat.userData.U = U; mat.userData.cut = cut; mat.userData.kind = kind;
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\n' + SKIN_VS_HEAD)
      .replace('#include <beginnormal_vertex>', /* glsl */`
        float cD; float cSD; float cS; float cZ; vec3 cB; cutQuery(position,cD,cSD,cS,cZ,cB);
        vCutSD=cSD; vCutS=cS; vCutZ=cZ; vIns=ins; vRest=position; vCutOpen=0.; vDng=dng;
        // a partial release frees only the band of the insertion (superior-inferior, rest frame) that was cut
        float relW=uRel*smoothstep(uRelLo,0.95,ins)*smoothstep(uRelZ.x-0.003,uRelZ.x+0.001,position.z)*(1.-smoothstep(uRelZ.y-0.001,uRelZ.y+0.003,position.z));
        float wf=skw.x*(1.-relW); float wt=skw.y;
        if(uAnchorOn*uAnchor>0. && uCN>1){ float anc=uAnchorOn*uAnchor*(1.-smoothstep(0.05,0.15,cD)); wf*=1.-anc; wt*=1.-anc; }
        if(uSharp>0. && uKind>2.5 && uKind<5.5){ float pw=1.+29.*uSharp; float a0=pow(max(1.-wf-wt,0.),pw), a1=pow(wf,pw), a2=pow(wt,pw); float sw=max(a0+a1+a2,1e-6); wf=a1/sw; wt=a2/sw; }
        float wp=1.-wf-wt;
        vec3 objectNormal = wp*normal + wf*(mat3(uFem)*normal) + wt*(mat3(uTib)*normal);
        #ifdef USE_TANGENT
          vec3 objectTangent = vec3( tangent.xyz );
        #endif`)
      .replace('#include <begin_vertex>', /* glsl */`
        vec3 transformed = position;
        transformed += uRelV*relW;
        if(uCN>1 && cS>0. && cS<1.){
          float side=cSD>=0.?1.:-1.; float mD=uCMaxDepth*uCutDepthMul;
          float op=cutOpen(cS,side)*smoothstep(-0.016,-0.010,cZ)*(1.-smoothstep(mD-0.003,mD+0.006,cZ));
          // a retracted wound is wider at the surface than deep: deep tissue is pushed aside less, so it never slides out past the skin
          float tap=1.-0.55*smoothstep(0.012,0.06,cZ);
          vCutOpen=op; transformed += cB*side*cutPush(op,abs(cSD))*tap;
        }
        if(uHN>0) transformed += handleDisp(position);
        vec3 pf=(uFem*vec4(transformed,1.)).xyz; vec3 pt=(uTib*vec4(transformed,1.)).xyz;
        transformed = wp*transformed + wf*pf + wt*pt;
        vZoneE=9.; vZoneH=-1.;
        if(uZoneOn>0.5 && max(uZoneAffect*((uLayerBit & uZoneMask)!=0 ? 1. : 0.),uAnchorOn*uZoneSup*(uKind==1. ? uZoneSkin : 1.))>0.5){ float ze; float zh; vec3 zp=zonePush(transformed,ze,zh); vZoneE=ze; vZoneH=zh; transformed+=zp; }
        vBody=transformed;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + FRAG_HEAD)
      .replace('#include <clipping_planes_fragment>', /* glsl */`
        #include <clipping_planes_fragment>
        if(uKind!=1. && uKind!=6. && (vRest.z>1.0 || vRest.x>0.0)) discard;
        if((uKind==3.||uKind==4.) && vRest.z<0.62) discard;
        if(uCN>1 && vCutS>0. && vCutS<1. && vCutZ>-0.012 && vCutZ<uCMaxDepth*uCutDepthMul && abs(vCutSD)<mix(uCW,uCEdge,smoothstep(0.,0.004,vCutOpen))) discard;
        float zAff=max(uZoneAffect*uZoneMaskOk,uAnchorOn*uZoneSup*(uKind==1. ? uZoneSkin : 1.));
        if(uZoneOn>0.5 && zAff>0.5 && uNoClip<0.5 && vZoneH>-uZoneAB.z && vZoneE<${ZONE_CORE.toFixed(2)}) discard;
        bool sAll = uStretchAll>0.5 && (uKind==3.||uKind==4.||uKind==5.);
        if((uZoneOn>0.5 && zAff>0.5 && vZoneE<1.9) || sAll){ // triangles torn across the retracted field (or between pelvis and a dislocated femur) are not drawn
          vec3 bx=dFdx(vBody), by=dFdy(vBody), rx=dFdx(vRest), ry=dFdy(vRest);
          // largest stretch of the rest->deformed map inside this triangle (generalised eigenvalue of the two Gram matrices)
          mat2 Rg=mat2(dot(rx,rx),dot(rx,ry),dot(rx,ry),dot(ry,ry)); mat2 Bg=mat2(dot(bx,bx),dot(bx,by),dot(bx,by),dot(by,by));
          float dR=determinant(Rg);
          if(dR>1e-30){ mat2 A=inverse(Rg)*Bg; float tr=A[0][0]+A[1][1]; float dt=determinant(A); float lmax=0.5*(tr+sqrt(max(tr*tr-4.*dt,0.)));
            if(lmax>(sAll ? uStretchLim : ${(STRETCH_MAX * STRETCH_MAX).toFixed(1)})) discard; } }
        bool rmv = uNeckOn>0.5 && dot(vRest-uNeck2P,uNeck2N)>0. && (dot(vRest-uNeckP,uNeckN)>0. || nkAbove(vRest)); // nk: earlier, higher cuts
        if(uNeckKeep>0.5){ if(!rmv) discard; } else if(rmv) discard;
        if(kerfCut(vRest) || boxCut(vRest) || cylCut(vRest)) discard;
        if(uCavOn>0.5 && stemSdf((uCavM*vec4(vRest,1.)).xyz,uCavA,uCavB)<0.) discard;
        if(uSphN>0 && reamed(vRest)) discard;`)
      .replace('#include <color_fragment>', /* glsl */`
        #include <color_fragment>
        ${KIND_COLOUR}
        if(uKind==6. && uDangerOn>0.5 && vDng.y>0.01){ // distance to the nearest nerve or major vessel, mm
          float d=vDng.x*1000.*uDangerScale;
          vec3 red=vec3(0.86,0.16,0.12), yel=vec3(0.96,0.76,0.16), grn=vec3(0.20,0.74,0.36);
          vec3 c=mix(red,yel,smoothstep(8.5,11.5,d)); c=mix(c,grn,smoothstep(13.5,16.5,d));
          diffuseColor.rgb=mix(diffuseColor.rgb,c,0.6*vDng.y); }
        if(uKind==6. && uKerfN>0){ float km=kerfMark(vRest); diffuseColor.rgb=mix(diffuseColor.rgb,mix(vec3(0.62,0.20,0.14),vec3(0.42,0.07,0.05),km),0.9*km);
          if(!gl_FrontFacing) diffuseColor.rgb=vec3(0.50,0.16,0.11); } // seen through a kerf: cancellous bone and marrow, not the white surface
        if(uKind==6.){ float bl=bladeLine(vRest); diffuseColor.rgb=mix(diffuseColor.rgb,vec3(0.10,0.95,0.85),0.95*bl); }
        diffuseColor.rgb=pow(diffuseColor.rgb,vec3(2.2));
        if(!gl_FrontFacing && !(uKind==6. && uKerfN>0)){ diffuseColor.rgb*= (uKind==3.||uKind==4.)? vec3(0.62,0.28,0.25):vec3(0.55); }
        diffuseColor.a*=uFade;`);
  };
  mat.customProgramCacheKey = () => 'tissue2_' + kind + (opts.side === THREE.DoubleSide ? 'd' : '') + (opts.zone ? 'z' : '');
  return mat;
}

export const KIND = { skin: 1, fat: 2, muscle: 3, tendon: 4, fascia: 5, bone: 6, nerve: 7, artery: 8, vein: 9, capsule: 10, labrum: 11, drape: 12 };

const KIND_COLOUR = /* glsl */`
{
  vec3 P=vRest*1000.;
  if(uKind==1.){ // prepped skin (iodine) inside the window, blue drape outside, stockinette below the knee
    float n=fbm(P*0.05);
    vec3 skin=mix(vec3(0.60,0.36,0.21),vec3(0.50,0.28,0.15),n);
    float w=smoothstep(0.585,0.62,vRest.z)*(1.-smoothstep(0.985,1.005,vRest.z))*(1.-smoothstep(-0.045,-0.03,vRest.x))*smoothstep(-0.085,-0.065,vRest.y);
    vec3 cloth=vec3(0.13,0.36,0.50)*(0.85+0.2*fbm(P*vec3(0.12,0.4,0.12)));
    vec3 stock=vec3(0.86,0.88,0.90)*(0.9+0.1*sin(P.z*1.2));
    vec3 outside=vRest.z<0.47?stock:cloth;
    diffuseColor.rgb=mix(outside,skin,w);
  } else if(uKind==2.){ // fat
    float n=fbm(P*0.25); diffuseColor.rgb=mix(vec3(0.93,0.80,0.42),vec3(0.98,0.88,0.55),n);
  } else if(uKind==3.){ // muscle with fibre striations along uAxis
    vec3 ax=normalize(uAxis); vec3 q=P-ax*dot(P,ax);
    float stri=0.5+0.5*sin(dot(q,vec3(1.3,0.7,0.9))*1.7+fbm(P*0.08)*6.);
    float n=fbm(P*0.04+ax*dot(P,ax)*0.01);
    diffuseColor.rgb=mix(vec3(0.50,0.11,0.10),vec3(0.66,0.20,0.17),n)*(0.86+0.14*stri);
  } else if(uKind==4.){ // tendon-rich muscle (rotators) shading toward white near insertion
    vec3 ax=normalize(uAxis); vec3 q=P-ax*dot(P,ax);
    float stri=0.5+0.5*sin(dot(q,vec3(1.3,0.7,0.9))*1.7+fbm(P*0.08)*6.);
    vec3 m=mix(vec3(0.50,0.12,0.10),vec3(0.64,0.19,0.16),fbm(P*0.04))*(0.86+0.14*stri);
    diffuseColor.rgb=mix(m,vec3(0.86,0.83,0.76),smoothstep(0.62,0.9,vIns));
  } else if(uKind==5.){ // fascia: pearly white with fibres
    float n=fbm(P*0.06); diffuseColor.rgb=mix(vec3(0.80,0.78,0.72),vec3(0.92,0.90,0.85),n);
  } else if(uKind==6.){ // bone (cortex surface)
    float n=fbm(P*0.12); diffuseColor.rgb=mix(vec3(0.84,0.78,0.64),vec3(0.93,0.89,0.78),n);
  } else if(uKind==7.){ diffuseColor.rgb=vec3(0.93,0.88,0.62)*(0.92+0.08*fbm(P*0.3)); }
  else if(uKind==8.){ diffuseColor.rgb=vec3(0.72,0.08,0.08); }
  else if(uKind==9.){ diffuseColor.rgb=vec3(0.22,0.16,0.42); }
  else if(uKind==10.){ vec3 ax=normalize(uAxis); float fib=0.5+0.5*sin(dot(P,vec3(0.9,0.4,1.3))*0.9+fbm(P*0.05)*5.); float n=fbm(P*0.08);
    diffuseColor.rgb=mix(vec3(0.80,0.84,0.90),vec3(0.94,0.95,0.98),n)*(0.9+0.1*fib); diffuseColor.rgb=mix(diffuseColor.rgb,vec3(0.72,0.40,0.42),0.12*smoothstep(0.6,0.9,fbm(P*0.03))); }
  else if(uKind==11.){ diffuseColor.rgb=vec3(0.80,0.80,0.76); }
}`;

// Cut-face material for the femoral neck cut: draws the plane only inside bone, cortex vs cancellous.
export function boneFaceMaterial(volTex, vol, extraFrag = '') {
  const U = {
    ...G,
    uVol: { value: volTex }, uLo: { value: new THREE.Vector3(...vol.lo) },
    uSize: { value: new THREE.Vector3(vol.shape[0] * vol.h, vol.shape[1] * vol.h, vol.shape[2] * vol.h) },
    uStep: { value: vol.step }, uH: { value: vol.h },
    uCavOn: { value: 0 }, uCavM: { value: new THREE.Matrix4() }, uCavA: { value: new THREE.Vector4() }, uCavB: { value: new THREE.Vector4() },
    ...csgUniforms(),
    uSelf: { value: -1 }, uCortex: { value: 0.0018 }, uFemurCortex: { value: 1 }, uLTz: { value: 0.79 },
    uMirror: { value: 1 },
    uNoiseT: G.uNoiseT,
    uClipOn: { value: 0 }, uClipP: { value: new THREE.Vector3() }, uClipN: { value: new THREE.Vector3(1, 0, 0) },
    uW2R: { value: new THREE.Matrix4() }, // world -> rest frame of the bone this face cuts
  };
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.7, side: THREE.DoubleSide });
  mat.userData.U = U;
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRest; uniform mat4 uW2R;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n vRest=(uW2R*modelMatrix*vec4(position,1.)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRest;\n' + CSG_UNI + NOISE_GLSL + STEM_GLSL +
        /* glsl */`
        uniform highp sampler3D uVol; uniform vec3 uLo; uniform vec3 uSize; uniform float uStep; uniform float uH;
        uniform float uSelf; uniform float uCortex; uniform float uFemurCortex; uniform float uLTz; uniform float uMirror;
        uniform float uClipOn; uniform vec3 uClipP; uniform vec3 uClipN;
        float vol(vec3 p){ vec3 t=(p-uLo)/uSize; if(any(lessThan(t,vec3(0.)))||any(greaterThan(t,vec3(1.)))) return 0.02;
          return (texture(uVol,t).r*255.-128.)*uStep; }
        float cortexT(vec3 p){ if(uFemurCortex<0.5) return uCortex; return mix(0.0016,0.0055,1.-smoothstep(uLTz-0.06,uLTz+0.005,p.z)); }`)
      .replace('#include <clipping_planes_fragment>', /* glsl */`
        #include <clipping_planes_fragment>
        float sd=vol(vRest);
        if(sd>0.) discard;
        if(uClipOn>0.5 && dot(vRest-uClipP,uClipN)<0.) discard;
        if(uCavOn>0.5 && stemSdf((uCavM*vec4(vRest,1.)).xyz,uCavA,uCavB)<0.) discard;
        if(boxCut(vRest) || cylCut(vRest)) discard;
        if(uNkMode>0.5){ bool ab=nkAbove(vRest); if(uNkMode<1.5 ? ab : !ab) discard; }
        for(int i=0;i<12;i++){ if(i>=uSphN) break; if(float(i)==uSelf) continue;
          vec3 d=vRest-uSph[i].xyz; float r=uSph[i].w; if(dot(d,d)<r*r-1e-7) discard; float hh=dot(d,uSphA[i]); if(hh>0. && dot(d,d)-hh*hh<r*r-1e-7) discard; }
        ${extraFrag}`)
      .replace('#include <color_fragment>', /* glsl */`
        #include <color_fragment>
        { vec3 P=vRest*1000.; float ct=cortexT(vRest);
          float por=fbm(P*0.9); float bleed=fbm(P*0.25+vec3(3.1));
          vec3 canc=mix(vec3(0.62,0.30,0.22),vec3(0.86,0.62,0.48),por); canc=mix(canc,vec3(0.55,0.10,0.08),smoothstep(0.55,0.8,bleed)*0.5);
          vec3 cort=mix(vec3(0.90,0.86,0.74),vec3(0.96,0.93,0.84),fbm(P*0.3));
          diffuseColor.rgb = pow(sd>-ct ? cort : canc, vec3(2.2)); }`);
  };
  mat.customProgramCacheKey = () => 'boneface2' + extraFrag.length;
  return mat;
}
// a mesh drawn with a bone-face material: its rest frame is given by restFrame (an Object3D whose world matrix maps rest -> world)
export function bindFace(mesh, restFrame) {
  const U = mesh.material.userData.U;
  mesh.onBeforeRender = () => { const f = typeof restFrame === 'function' ? restFrame() : restFrame; U.uW2R.value.copy(f.matrixWorld).invert(); };
}
