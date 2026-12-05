// Theatre, table, drapes and the patient's anatomy.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { tissueMaterial, makeCut, G, KIND, NOISE_GLSL } from './mats.js';
import { LAYER, cutData, cutQueryJS, cutOpenJS, cutPushJS, cutDepthWJS, cutBandJS, zoneData, zonePushJS, ZONE_CORE, STRETCH_MAX } from './deform.js';
import { computeBoundsTree, disposeBoundsTree, acceleratedRaycast } from 'three-mesh-bvh';
THREE.BufferGeometry.prototype.computeBoundsTree = computeBoundsTree;
THREE.BufferGeometry.prototype.disposeBoundsTree = disposeBoundsTree;
THREE.Mesh.prototype.raycast = acceleratedRaycast;

// body frame -> world: patient left side down, posterior toward the surgeon (+Z), head to -X
export function bodyToWorld(tableH) {
  const m = new THREE.Matrix4().set(
    0, 0, -1, 0.86,
    -1, 0, 0, tableH + 0.172,
    0, 1, 0, -0.50,
    0, 0, 0, 1);
  return m;
}

export function buildTheatre(renderer, scene) {
  const pm = new THREE.PMREMGenerator(renderer);
  scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.background = new THREE.Color(0x0d1518);
  scene.add(new THREE.HemisphereLight(0xdfeff2, 0x2a2622, 0.35));
  const key = new THREE.DirectionalLight(0xfff6ea, 1.2); key.position.set(0.4, 3.2, 0.9); scene.add(key);
  const fill = new THREE.DirectionalLight(0xe8f2ff, 0.35); fill.position.set(-1.2, 2.2, -1.0); scene.add(fill);
  const spot = new THREE.SpotLight(0xfffaf0, 7, 4, 0.32, 0.55, 1.0); spot.position.set(0.15, 2.6, 0.35);
  spot.target.position.set(0, 1.1, -0.5); scene.add(spot, spot.target);
  // floor
  const floor = new THREE.Mesh(new THREE.CircleGeometry(6, 48), new THREE.MeshStandardMaterial({ color: 0x5d6b66, roughness: 0.85 }));
  floor.rotation.x = -Math.PI / 2; floor.userData.room = true; scene.add(floor);
  // OR light heads
  const lampMat = new THREE.MeshStandardMaterial({ color: 0xd8dde0, roughness: 0.4, metalness: 0.2 });
  for (const [x, z] of [[0.2, 0.3], [-0.7, -0.9]]) {
    const head = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.36, 0.08, 40), lampMat);
    head.position.set(x, 2.55, z); head.userData.room = true; scene.add(head);
    const lens = new THREE.Mesh(new THREE.CircleGeometry(0.29, 40), new THREE.MeshBasicMaterial({ color: 0xfffbe8 }));
    lens.rotation.x = Math.PI / 2; lens.position.set(x, 2.508, z); lens.userData.room = true; scene.add(lens);
  }
}

export function buildTable(tableH) {
  const g = new THREE.Group();
  const top = new THREE.Mesh(new THREE.BoxGeometry(2.25, 0.07, 0.54), new THREE.MeshStandardMaterial({ color: 0x23282c, roughness: 0.6 }));
  top.position.set(-0.1, tableH - 0.035, -0.555); g.add(top);
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.2, tableH - 0.1, 24), new THREE.MeshStandardMaterial({ color: 0x9aa3a8, metalness: 0.5, roughness: 0.35 }));
  base.position.set(-0.1, (tableH - 0.1) / 2, -0.555); g.add(base);
  return g;
}

// Blue drapes over the torso and the down (left) leg. World frame: feet toward +X, anterior toward -Z, patient's right side up.
function drapeMaterial(color = 0x1f5878, side = THREE.FrontSide) {
  const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.95, envMapIntensity: 0.35, side });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uNoiseT = G.uNoiseT;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW;').replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvW=(modelMatrix*vec4(transformed,1.)).xyz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vW;\n' + NOISE_GLSL)
      .replace('#include <color_fragment>', '#include <color_fragment>\n float wv=fbm(vW*vec3(9.,3.,9.)); diffuseColor.rgb*=0.82+0.24*wv;');
  };
  return mat;
}
export function buildDrapes(tableH) {
  const mat = drapeMaterial();
  const g = new THREE.Group();
  const limb = (a, b, r1, r2, squash = 1) => {
    const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b);
    const len = A.distanceTo(B);
    const geo = new THREE.CapsuleGeometry(1, 1, 10, 28);
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i); const t = THREE.MathUtils.clamp((y + 1.5) / 3, 0, 1); const r = r1 + (r2 - r1) * t;
      p.setXYZ(i, p.getX(i) * r * squash + Math.sin(y * 7) * 0.004, (y / 3 + 0.5) * len, p.getZ(i) * r);
    }
    geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, mat); m.position.copy(A);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.clone().sub(A).normalize()); g.add(m); return m;
  };
  const y0 = tableH;
  // torso lying on its left side: tall (shoulder to shoulder) and deep (front to back)
  limb([-0.06, y0 + 0.17, -0.53], [-1.05, y0 + 0.2, -0.55], 0.165, 0.2, 1.0);
  // down (left) leg: hip flexed ~40 deg, knee ~60 deg
  limb([0.0, y0 + 0.085, -0.53], [0.36, y0 + 0.075, -0.80], 0.085, 0.065, 1.0);
  limb([0.36, y0 + 0.07, -0.80], [0.74, y0 + 0.06, -0.66], 0.06, 0.045, 1.0);
  // sheets hanging off the table sides and covering the top
  const sheet = new THREE.Mesh(new THREE.PlaneGeometry(2.3, 0.6, 40, 6), mat);
  const sp = sheet.geometry.attributes.position;
  for (let i = 0; i < sp.count; i++) sp.setZ(i, Math.sin(sp.getX(i) * 9) * 0.02);
  sheet.geometry.computeVertexNormals();
  sheet.position.set(-0.1, tableH - 0.3, -0.27); g.add(sheet);
  const sheet2 = sheet.clone(); sheet2.position.z = -0.84; sheet2.rotation.y = Math.PI; g.add(sheet2);
  const flat = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.012, 0.6), mat); flat.position.set(-0.1, tableH + 0.004, -0.555); g.add(flat);
  return g;
}

// Anaesthesia screen ("ether screen") across the chest, as in a real theatre: a stainless steel arch clamped to the
// table rails at the level of the lower chest, with the sterile drape clipped up over it. It separates the
// anaesthetist at the head end from the sterile field. Behind it: an IV stand with a bag of saline and the patient
// monitor. World frame: feet toward +X, the patient's back (the surgeon) toward +Z, table centred at z = -0.555.
export function buildScreen(tableH) {
  const g = new THREE.Group(); g.name = 'anaesthesiaScreen';
  const steel = new THREE.MeshStandardMaterial({ color: 0xc3c9cd, metalness: 0.9, roughness: 0.25 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x2a2f33, metalness: 0.3, roughness: 0.6 });
  const x0 = -0.5, zA = -0.835, zP = -0.275, yTop = tableH + 0.68; // posts just outside the side rails
  // the arch: up from each rail clamp, across above the chest
  const r = 0.05;
  const pts = [
    new THREE.Vector3(x0, tableH - 0.02, zA), new THREE.Vector3(x0, yTop - r, zA), new THREE.Vector3(x0, yTop - r * 0.3, zA + r * 0.3),
    new THREE.Vector3(x0, yTop, zA + r), new THREE.Vector3(x0, yTop + 0.005, -0.555), new THREE.Vector3(x0, yTop, zP - r),
    new THREE.Vector3(x0, yTop - r * 0.3, zP - r * 0.3), new THREE.Vector3(x0, yTop - r, zP), new THREE.Vector3(x0, tableH - 0.02, zP)];
  const arch = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, false, 'centripetal'), 120, 0.0095, 12, false), steel); g.add(arch);
  for (const z of [zA, zP]) { // rail clamps with tightening knobs
    const cl = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.05, 0.035), dark); cl.position.set(x0, tableH - 0.045, z); g.add(cl);
    const kn = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.03, 16), dark); kn.rotation.x = Math.PI / 2; kn.position.set(x0 + 0.04, tableH - 0.045, z + Math.sign(z + 0.555) * 0.025); g.add(kn);
  }
  // the drape: up from the chest to the bar, over it, and hanging down the head side; beyond the table it hangs low
  const zc = -0.535, R = 0.19, yc = tableH + 0.185; // the draped chest under the screen
  const chestTop = (z) => { const d = z - zc; if (Math.abs(d) < R) return yc + Math.sqrt(R * R - d * d) * 0.97; return Math.abs(z + 0.555) < 0.27 ? tableH + 0.012 : tableH - 0.25; };
  const NU = 48, NV = 40; const z0 = -0.97, z1 = -0.14;
  const geo = new THREE.PlaneGeometry(1, 1, NU, NV); const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const u = p.getX(i) + 0.5, v = p.getY(i) + 0.5; const z = z0 + (z1 - z0) * u;
    const bot = chestTop(z); const inside = z > zA - 0.01 && z < zP + 0.01; const top = inside ? yTop + 0.012 : yTop - 0.05 - 0.6 * Math.min(1, Math.max(Math.abs(z - zA), Math.abs(z - zP)) / 0.5) * (z < zA || z > zP ? 1 : 0);
    const fold = Math.sin(u * Math.PI * 11 + v * 1.3) * 0.009 + Math.sin(u * Math.PI * 4.3) * 0.006;
    let x, y;
    if (v < 0.6) { const t = v / 0.6; y = bot + (top - bot) * t; x = x0 + 0.018 + fold * (1 - t) + 0.02 * Math.pow(1 - t, 3); } // field side: up to the bar
    else if (v < 0.68) { const a = (v - 0.6) / 0.08 * Math.PI; y = top + Math.sin(a) * 0.012; x = x0 + Math.cos(a) * 0.018; } // over the bar
    else { const t = (v - 0.68) / 0.32; y = Math.max(bot + 0.01, top - t * 0.42); x = x0 - 0.018 - t * 0.05 - fold * t; } // head side: hanging
    p.setXYZ(i, x, y, z);
  }
  geo.computeVertexNormals();
  const drape = new THREE.Mesh(geo, drapeMaterial(0x1f5878, THREE.DoubleSide)); drape.name = 'screenDrape'; g.add(drape);
  // towel clips holding the drape to the bar
  for (const z of [zA + 0.12, -0.555, zP - 0.12]) { const c = new THREE.Mesh(new THREE.TorusGeometry(0.009, 0.0018, 6, 16), steel); c.position.set(x0 + 0.02, yTop - 0.004, z); c.rotation.y = Math.PI / 2; g.add(c); }
  // IV stand at the head end with a bag of saline, the line running to the patient's arm
  const ivx = -0.98, ivz = -0.18;
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 1.95, 12), steel); pole.position.set(ivx, 0.975, ivz); g.add(pole);
  const hook = new THREE.Mesh(new THREE.TorusGeometry(0.045, 0.004, 6, 24, Math.PI), steel); hook.position.set(ivx, 1.95, ivz); g.add(hook);
  const bag = new THREE.Mesh(new THREE.CapsuleGeometry(0.05, 0.12, 6, 16), new THREE.MeshStandardMaterial({ color: 0xe8f1f2, roughness: 0.15, metalness: 0, transparent: true, opacity: 0.72 }));
  bag.scale.set(1, 1, 0.45); bag.position.set(ivx + 0.045, 1.8, ivz); g.add(bag);
  const line = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(ivx + 0.045, 1.7, ivz), new THREE.Vector3(ivx + 0.06, 1.3, ivz - 0.05), new THREE.Vector3(-0.85, 1.05, -0.33)]), 40, 0.0018, 6, false), new THREE.MeshStandardMaterial({ color: 0xdfe8ea, roughness: 0.3 }));
  g.add(line);
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.24, 0.03, 5), dark); base.position.set(ivx, 0.05, ivz); g.add(base);
  // patient monitor on a stand beside the anaesthetist, turned toward the surgeon
  const mon = new THREE.Group(); mon.position.set(-1.22, 1.5, 0.05); mon.rotation.y = 0.75;
  const housing = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.3, 0.07), new THREE.MeshStandardMaterial({ color: 0xd9dcd8, roughness: 0.55 }));
  mon.add(housing);
  const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.35, 0.24), new THREE.MeshBasicMaterial({ map: monitorTexture(), toneMapped: false })); scr.position.z = 0.036; mon.add(scr);
  const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 1.35, 10), steel); arm.position.set(0, -0.82, -0.02); mon.add(arm);
  const mb = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.22, 0.03, 5), dark); mb.position.set(0, -1.47, -0.02); mon.add(mb);
  g.add(mon);
  return g;
}
// a static vital-signs screen: ECG, SpO2 and arterial traces with their numbers
function monitorTexture() {
  const c = document.createElement('canvas'); c.width = 512; c.height = 352; const x = c.getContext('2d');
  x.fillStyle = '#05080a'; x.fillRect(0, 0, 512, 352);
  const trace = (y0, col, fn) => { x.strokeStyle = col; x.lineWidth = 2.2; x.beginPath(); for (let i = 0; i <= 360; i++) { const yy = y0 + fn(i); i ? x.lineTo(i + 8, yy) : x.moveTo(i + 8, yy); } x.stroke(); };
  const ecg = (i) => { const t = (i % 72) / 72; return t > 0.42 && t < 0.46 ? -34 * Math.sin((t - 0.42) / 0.04 * Math.PI) : t > 0.46 && t < 0.49 ? 10 : t > 0.62 && t < 0.74 ? -7 * Math.sin((t - 0.62) / 0.12 * Math.PI) : t > 0.3 && t < 0.36 ? -4 * Math.sin((t - 0.3) / 0.06 * Math.PI) : 0; };
  const pleth = (i) => { const t = (i % 72) / 72; return -26 * (t < 0.3 ? Math.sin(t / 0.3 * Math.PI / 2) : Math.exp(-(t - 0.3) * 3.2) * (1 + 0.15 * Math.sin((t - 0.3) * 18))); };
  trace(80, '#3ee07a', ecg); trace(178, '#4ad8f0', (i) => pleth(i) + 14); trace(270, '#f05a5a', (i) => pleth(i + 5) * 1.25 + 16);
  x.font = '600 18px sans-serif'; x.fillStyle = '#3ee07a'; x.fillText('II', 12, 28); x.fillStyle = '#4ad8f0'; x.fillText('SpO2', 12, 134); x.fillStyle = '#f05a5a'; x.fillText('ART', 12, 226);
  x.textAlign = 'right';
  x.font = '700 54px sans-serif'; x.fillStyle = '#3ee07a'; x.fillText('72', 500, 88); x.fillStyle = '#4ad8f0'; x.fillText('99', 500, 190);
  x.font = '700 34px sans-serif'; x.fillStyle = '#f05a5a'; x.fillText('118/66', 500, 268); x.font = '600 20px sans-serif'; x.fillText('(84)', 500, 294);
  x.font = '600 16px sans-serif'; x.fillStyle = '#9aa4a8'; x.fillText('HR', 500, 34); x.fillText('SpO2 %', 500, 136); x.fillText('NIBP', 500, 222);
  x.textAlign = 'left'; x.fillStyle = '#e8d24a'; x.font = '600 18px sans-serif'; x.fillText('EtCO2 34   RR 12   T 36.4', 12, 336);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

// pelvic positioners: pubic post anterior, sacral post posterior (world coords from body landmarks)
export function buildPositioners(b2w, L) {
  const g = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color: 0x3c4448, roughness: 0.7 });
  const pad = new THREE.MeshStandardMaterial({ color: 0x1d2224, roughness: 0.9 });
  const mk = (bodyPt, offY) => {
    const p = new THREE.Vector3(...bodyPt).add(new THREE.Vector3(0, offY, 0)).applyMatrix4(b2w);
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, p.y - 0.78, 16), mat);
    post.position.set(p.x, (p.y + 0.78) / 2, p.z); g.add(post);
    const cushion = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.07, 24), pad);
    cushion.rotation.x = Math.PI / 2; cushion.position.set(p.x, p.y, p.z); g.add(cushion);
  };
  mk([0, L.PT_R[1], L.PT_R[2]], -0.045);
  mk([0.03, 0.13, 0.94], 0.0);
  return g;
}

export const MESHDEF = {
  skin: { kind: 'skin', layer: 'skin', lb: LAYER.skin, side: 'front', rough: 0.42 },
  flata: { kind: 'fascia', layer: 'fascia', lb: LAYER.fascia, side: 'double', rough: 0.3 },
  itb: { kind: 'fascia', layer: 'fascia', lb: LAYER.fascia, side: 'double', rough: 0.3 },
  gmax: { kind: 'muscle', layer: 'fascia', lb: LAYER.gmax, side: 'double', rough: 0.45 },
  gmed: { kind: 'muscle', lb: LAYER.abductors, zone: true }, gmin: { kind: 'muscle', lb: LAYER.abductors, zone: true }, tfl: { kind: 'muscle', lb: LAYER.abductors, zone: true },
  vl: { kind: 'muscle' }, psoas: { kind: 'muscle' }, iliacus: { kind: 'muscle' }, addmag: { kind: 'muscle' },
  bflh: { kind: 'muscle' }, semit: { kind: 'muscle' }, semim: { kind: 'muscle' }, rf: { kind: 'muscle' }, pect: { kind: 'muscle' },
  bfsh: { kind: 'muscle' }, vi: { kind: 'muscle' }, vm: { kind: 'muscle' }, sart: { kind: 'muscle' }, gracilis: { kind: 'muscle' },
  addlong: { kind: 'muscle' }, addbrev: { kind: 'muscle' },
  piri: { kind: 'tendon', rel: true, lb: LAYER.rotators, zone: true }, sgem: { kind: 'tendon', rel: true, lb: LAYER.rotators, zone: true }, oint: { kind: 'tendon', rel: true, lb: LAYER.rotators, zone: true },
  igem: { kind: 'tendon', rel: true, lb: LAYER.rotators, zone: true }, qf: { kind: 'muscle', rel: true, lb: LAYER.rotators, zone: true }, oext: { kind: 'tendon', rel: true, lb: LAYER.rotators, zone: true },
  capsule: { kind: 'capsule', layer: 'capsule', lb: LAYER.capsule, side: 'double', rough: 0.35, zone: true },
  labrum: { kind: 'labrum', side: 'double', lb: LAYER.labrum }, teres: { kind: 'labrum', lb: LAYER.labrum },
  femur: { kind: 'bone', rough: 0.6, rigid: 'femur' }, hip: { kind: 'bone', rough: 0.6, rigid: 'pelvis' },
  // below the knee: bones only (from Frac-sim-vr, same Z-Anatomy / BodyParts3D frame), so the leg and foot position can be seen
  tibia: { kind: 'bone', rough: 0.6, rigid: 'tibia' }, fibula: { kind: 'bone', rough: 0.6, rigid: 'tibia' },
  foot: { kind: 'bone', rough: 0.6, rigid: 'tibia' }, patella: { kind: 'bone', rough: 0.6, rigid: 'patella' },
};
const NERVES = ['sciatic', 'sgn', 'nqf', 'femn', 'obn', 'pfcn', 'pudn'];
const ARTS = ['sga', 'iga', 'mfca', 'lfca', 'fa', 'dfa', 'perf', 'ipa', 'oba'];
const VEINS = ['sgv', 'igv', 'mfcv', 'fv'];
NERVES.forEach(k => MESHDEF[k] = { kind: 'nerve', rough: 0.4, lb: LAYER.nerve, zone: k !== 'sciatic' });
ARTS.forEach(k => MESHDEF[k] = { kind: 'artery', rough: 0.3, lb: LAYER.vessel, zone: true });
VEINS.forEach(k => MESHDEF[k] = { kind: 'vein', rough: 0.3, lb: LAYER.vessel, zone: true });
for (const d of Object.values(MESHDEF)) if (d.kind === 'muscle' && d.lb === undefined) { d.lb = LAYER.muscle; d.zone = true; }

export const NAMES = {
  skin: 'Skin', flata: 'Fascia lata', itb: 'Iliotibial tract', gmax: 'Gluteus maximus', gmed: 'Gluteus medius', gmin: 'Gluteus minimus',
  tfl: 'Tensor fasciae latae', vl: 'Vastus lateralis', piri: 'Piriformis', sgem: 'Superior gemellus', oint: 'Obturator internus',
  igem: 'Inferior gemellus', qf: 'Quadratus femoris', oext: 'Obturator externus', capsule: 'Hip capsule', femur: 'Femur', hip: 'Pelvis',
  sciatic: 'Sciatic nerve', sgn: 'Superior gluteal nerve', pfcn: 'Posterior femoral cutaneous nerve', mfca: 'Medial circumflex femoral artery',
  sga: 'Superior gluteal artery', iga: 'Inferior gluteal artery', perf: 'Perforating artery', fa: 'Femoral artery', fv: 'Femoral vein', femn: 'Femoral nerve',
  labrum: 'Acetabular labrum', teres: 'Ligamentum teres', psoas: 'Psoas', iliacus: 'Iliacus', addmag: 'Adductor magnus', bflh: 'Biceps femoris',
  semit: 'Semitendinosus', semim: 'Semimembranosus', rf: 'Rectus femoris',
  tibia: 'Tibia', fibula: 'Fibula', patella: 'Patella', foot: 'Bones of the foot',
};

function principalAxis(pos) {
  const n = pos.count; const c = new THREE.Vector3();
  for (let i = 0; i < n; i++) c.x += pos.getX(i), c.y += pos.getY(i), c.z += pos.getZ(i);
  c.multiplyScalar(1 / n);
  const C = [0, 0, 0, 0, 0, 0];
  for (let i = 0; i < n; i += 3) { const x = pos.getX(i) - c.x, y = pos.getY(i) - c.y, z = pos.getZ(i) - c.z; C[0] += x * x; C[1] += y * y; C[2] += z * z; C[3] += x * y; C[4] += x * z; C[5] += y * z; }
  let v = new THREE.Vector3(1, 1, 1).normalize();
  for (let k = 0; k < 30; k++) { v = new THREE.Vector3(C[0] * v.x + C[3] * v.y + C[4] * v.z, C[3] * v.x + C[1] * v.y + C[5] * v.z, C[4] * v.x + C[5] * v.y + C[2] * v.z).normalize(); }
  return v;
}

export function buildAnatomy(assets, cuts) {
  const group = new THREE.Group(); group.name = 'anatomy';
  const items = {};
  for (const [key, def] of Object.entries(MESHDEF)) {
    const a = assets.meshes[key]; if (!a) continue;
    const cut = def.layer ? cuts[def.layer] : makeCut();
    const axis = (def.kind === 'muscle' || def.kind === 'tendon') ? principalAxis(a.geom.attributes.position) : undefined;
    const side = def.side === 'double' ? THREE.DoubleSide : (def.kind === 'muscle' || def.kind === 'tendon' || def.kind === 'bone' ? THREE.DoubleSide : THREE.FrontSide);
    const mat = tissueMaterial(def.kind, { cut, axis, side, roughness: def.rough ?? 0.5, noClip: key === 'sciatic', zone: !!def.zone, layerBit: def.lb || 0, anchor: ['skin', 'flata', 'itb', 'gmax'].includes(key), cutDepthMul: (key === 'flata' || key === 'itb') ? 0.4 : 1 });
    const mesh = new THREE.Mesh(a.geom, mat);
    mesh.name = key; mesh.frustumCulled = false;
    mesh.userData = { key, def };
    if (a.parts) mesh.userData.parts = a.parts;
    if (def.rigid === 'patella') mesh.matrixAutoUpdate = false; // set from the knee angle (Rig.Mpat)
    group.add(mesh);
    items[key] = mesh;
  }
  const tal = buildTAL(items, assets.L);
  if (tal) { group.add(tal); items.tal = tal; }
  return { group, items };
}

// Transverse acetabular ligament: Z-Anatomy has no mesh for it, so it is built across the gap
// in the labrum ring (the acetabular notch), at the labrum's radius.
function buildTAL(items, L) {
  const lab = items.labrum; if (!lab) return null;
  const pos = lab.geometry.attributes.position; const n = pos.count;
  const mean = new THREE.Vector3(); for (let i = 0; i < n; i++) mean.add(new THREE.Vector3().fromBufferAttribute(pos, i)); mean.multiplyScalar(1 / n);
  const C = new THREE.Matrix3(); const e = C.elements; e.fill(0);
  for (let i = 0; i < n; i++) { const d = new THREE.Vector3().fromBufferAttribute(pos, i).sub(mean); const a = [d.x, d.y, d.z]; for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) e[r * 3 + c] += a[r] * a[c]; }
  // smallest principal direction = rim plane normal (power iteration on the inverse via deflation of the two largest)
  const pw = (M, skip) => { let v = new THREE.Vector3(0.3, 0.5, 0.8).normalize(); for (let k = 0; k < 60; k++) { v = v.clone().applyMatrix3(M); for (const s of skip) v.addScaledVector(s, -v.dot(s)); v.normalize(); } return v; };
  const u1 = pw(C, []), u2 = pw(C, [u1]); const nrm = new THREE.Vector3().crossVectors(u1, u2).normalize();
  if (nrm.dot(new THREE.Vector3(-1, -0.3, -0.4)) < 0) nrm.negate();
  const u = u1, v = new THREE.Vector3().crossVectors(nrm, u).normalize();
  const bins = new Array(72).fill(0); let rs = [];
  for (let i = 0; i < n; i++) { const d = new THREE.Vector3().fromBufferAttribute(pos, i).sub(mean); const a = Math.atan2(d.dot(v), d.dot(u)); bins[Math.floor(((a + Math.PI) / (2 * Math.PI)) * 72) % 72]++; rs.push(Math.hypot(d.dot(u), d.dot(v))); }
  rs.sort((a, b) => a - b); const R = rs[Math.floor(rs.length * 0.5)];
  // empty runs of bins (circular); keep the one whose middle points most inferiorly
  let best = null;
  for (let s = 0; s < 72; s++) {
    if (bins[s] || !bins[(s + 71) % 72]) continue;
    let len = 0; while (len < 72 && !bins[(s + len) % 72]) len++;
    const mid = -Math.PI + ((s + len / 2) / 72) * 2 * Math.PI; const dir = u.clone().multiplyScalar(Math.cos(mid)).addScaledVector(v, Math.sin(mid));
    const score = len - dir.z * 20;
    if (len >= 3 && (!best || score > best.score)) best = { s, len, score, dir };
  }
  if (!best) { // the labrum mesh is a closed ring: put the notch at the inferior pole of the rim (where the transverse ligament bridges it)
    const inf = new THREE.Vector3(0, 0, -1); const d = inf.sub(nrm.clone().multiplyScalar(inf.dot(nrm))).normalize();
    const mid = Math.atan2(d.dot(v), d.dot(u)); const len = 10; // 10 bins = 50 degrees
    best = { s: Math.round(((mid + Math.PI) / (2 * Math.PI)) * 72 - len / 2 + 72) % 72, len, dir: d };
  }
  const a0 = -Math.PI + ((best.s - 1) / 72) * 2 * Math.PI, a1 = a0 + ((best.len + 2) / 72) * 2 * Math.PI;
  const pts = []; for (let k = 0; k <= 16; k++) { const a = a0 + (a1 - a0) * k / 16; pts.push(mean.clone().addScaledVector(u, Math.cos(a) * R * 0.98).addScaledVector(v, Math.sin(a) * R * 0.98).addScaledVector(nrm, -0.002)); }
  const geo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 40, 0.0024, 10, false);
  const p = geo.attributes.position; const cnt = p.count;
  for (let i = 0; i < cnt; i++) { const q = new THREE.Vector3().fromBufferAttribute(p, i); const k = q.clone().sub(mean).dot(nrm); q.addScaledVector(nrm, -k * 0.45); p.setXYZ(i, q.x, q.y, q.z); } // flatten into a band
  geo.computeVertexNormals();
  geo.setAttribute('skw', new THREE.BufferAttribute(new Uint8Array(cnt * 2), 2, true));
  geo.setAttribute('ins', new THREE.BufferAttribute(new Uint8Array(cnt), 1, true));
  geo.computeBoundingSphere();
  const def = { kind: 'labrum', lb: LAYER.labrum, side: 'double' };
  const mat = tissueMaterial('labrum', { side: THREE.DoubleSide, roughness: 0.4, layerBit: LAYER.labrum });
  const mesh = new THREE.Mesh(geo, mat); mesh.name = 'tal'; mesh.frustumCulled = false;
  mesh.userData = { key: 'tal', def, notch: { gapDeg: best.len * 5, dir: best.dir.toArray() }, rim: { mean: mean.clone(), nrm: nrm.clone(), u: u.clone(), v: v.clone(), R, notchDir: best.dir.clone() } };
  return mesh;
}

// CPU copy of the deformed tissue for ray picking and touch queries. It repeats the shader's
// deformation (tendon release, incision opening, retraction handles, deep retraction) so that what you
// touch is where you see it. Bones are rigid: the femur is tested in the femur frame, the pelvis as is.
const _v = new THREE.Vector3(), _b = new THREE.Vector3(), _tri = new THREE.Triangle(), _bc = new THREE.Vector3();
const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
export class Picker {
  constructor(items, keys, femurGroup) {
    this.list = []; this.byKey = {}; this.femurGroup = femurGroup;
    this.groups = { femur: femurGroup }; // rigid bones that move with the leg: picked in their own rest frame under a group that carries the pose
    for (const k of keys) this.addMesh(k, items[k], true);
    this.dirty = true; this.markAll();
  }
  addMesh(k, m, initial) {
    if (!m) return null; if (this.byKey[k]) this.remove(k);
    const def = m.userData.def; let pm;
    if (def.rigid) {
      pm = new THREE.Mesh(m.geometry, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
      if (!m.geometry.boundsTree) m.geometry.computeBoundsTree();
      pm.userData = { key: k, src: m, rigid: def.rigid };
    } else {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(m.geometry.attributes.position.array), 3));
      g.setIndex(m.geometry.index); g.computeBoundsTree();
      pm = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
      const n = m.geometry.attributes.position.count;
      pm.userData = { key: k, src: m, cutSD: new Float32Array(n).fill(1e3), cutS: new Float32Array(n).fill(-1), cutZ: new Float32Array(n), cutOp: new Float32Array(n), zoneE: new Float32Array(n).fill(9), zoneH: new Float32Array(n).fill(-1), dirty: true };
    }
    pm.visible = false; pm.matrixAutoUpdate = false;
    this.list.push(pm); this.byKey[k] = pm;
    if (!initial && this.parent) { (this.groups[pm.userData.rigid] || this.parent).add(pm); this.dirty = true; }
    return pm;
  }
  remove(k) { const pm = this.byKey[k]; if (!pm) return; pm.parent && pm.parent.remove(pm); this.list = this.list.filter(p => p !== pm); delete this.byKey[k]; }
  attach(parent) { this.parent = parent; for (const p of this.list) (this.groups[p.userData.rigid] || parent).add(p); }
  // Meshes are refreshed a few thousand vertices at a time (about 2 ms per frame) so moving the leg never stalls the headset.
  markAll() { for (const p of this.list) if (!p.userData.rigid) p.userData.dirty = true; this.dirty = true; }
  maybeUpdate(Mfem, Mtib, budgetMs = 2) {
    if (!this.dirty) return;
    const t0 = performance.now(); const ctx = this.context(Mfem, Mtib); const n = this.list.length; let busy = false;
    this.rr = this.rr || 0;
    for (let j = 0; j < n; j++) {
      const i = (this.rr + j) % n; const pm = this.list[i]; const ud = pm.userData;
      if (ud.rigid || (!ud.dirty && ud.cur == null)) continue;
      if (performance.now() - t0 > budgetMs) { busy = true; this.rr = i; break; }
      if (ud.cur == null) { ud.cur = 0; ud.dirty = false; }
      const nv = ud.src.geometry.attributes.position.count;
      const end = Math.min(nv, ud.cur + 3000);
      this.updateMesh(pm, ctx, ud.cur, end);
      ud.cur = end;
      if (end >= nv) { this.finishMesh(pm); ud.cur = null; } else { busy = true; this.rr = i; break; }
    }
    this.dirty = busy || this.list.some(p => !p.userData.rigid && (p.userData.dirty || p.userData.cur != null));
  }
  update(Mfem, Mtib) { this.markAll(); this.ensure(null, Mfem, Mtib); this.dirty = false; }
  ensure(keys, Mfem, Mtib) { // bring the meshes a query needs fully up to date right now
    let ctx = null;
    for (const pm of this.list) {
      const ud = pm.userData; if (ud.rigid || (!ud.dirty && ud.cur == null) || (keys && !keys.includes(ud.key))) continue;
      ctx = ctx || this.context(Mfem, Mtib);
      this.updateMesh(pm, ctx, 0, ud.src.geometry.attributes.position.count); this.finishMesh(pm); ud.cur = null; ud.dirty = false;
    }
  }
  finishMesh(pm) { pm.geometry.attributes.position.needsUpdate = true; pm.geometry.boundsTree.refit(); pm.geometry.computeBoundingSphere(); }
  context(Mfem, Mtib) { return { e1: Mfem.elements, e2: Mtib.elements, Z: zoneData(G), H: G.uHN.value, hA: G.uHA.value, hD: G.uHD.value, cq: {}, b: new THREE.Vector3() }; }
  updateMesh(pm, ctx, i0, i1) {
    const { e1, e2, Z, H, hA, hD, cq } = ctx;
    const src = pm.userData.src; const U = src.material.userData.U; const ud = pm.userData;
    const rest = src.geometry.attributes.position.array, w = src.geometry.attributes.skw.array, ins = src.geometry.attributes.ins.array;
    const out = pm.geometry.attributes.position.array;
    const rel = U.uRel.value, rv = U.uRelV.value, lo = U.uRelLo.value, rz = U.uRelZ ? U.uRelZ.value : null;
    const cd = U.uCN.value > 1 ? cutData(U) : null; const dMul = U.uCutDepthMul ? U.uCutDepthMul.value : 1; ud.dMul = dMul;
    const lb = U.uLayerBit.value; const hs = [];
    for (let k = 0; k < H; k++) if ((hD[k].w | 0) & lb) hs.push(k);
    const zoneOn = !!Z && Math.max(U.uZoneAffect.value * (U.uZoneMaskOk ? U.uZoneMaskOk.value : 1), U.uAnchorOn.value * G.uZoneSup.value * (pm.userData.src.userData.def.kind === 'skin' ? G.uZoneSkin.value : 1)) > 0.5;
    const anc = U.uAnchorOn.value * G.uAnchor.value, ac = G.uAnchorC.value;
    const kd = src.userData.def.kind; const sharp = (kd === 'muscle' || kd === 'tendon' || kd === 'fascia') ? G.uSharp.value : 0, pw = 1 + 29 * sharp;
    let zx = 0, zy = 0, zz = 0, Dx = 0, Dy = 0, Dz = 0, Ux = 0, Uy = 0, Uz = 0, Vx = 0, Vy = 0, Vz = 0, ABx = 1, ABy = 1, ABz = 0;
    if (zoneOn) { zx = Z.C.x; zy = Z.C.y; zz = Z.C.z; Dx = Z.D.x; Dy = Z.D.y; Dz = Z.D.z; Ux = Z.U.x; Uy = Z.U.y; Uz = Z.U.z; Vx = Z.V.x; Vy = Z.V.y; Vz = Z.V.z; ABx = Z.AB.x; ABy = Z.AB.y; ABz = Z.AB.z; }
    for (let i = i0; i < i1; i++) {
      const x0 = rest[i * 3], y0 = rest[i * 3 + 1], z0 = rest[i * 3 + 2];
      let x = x0, y = y0, z = z0;
      let wf = w[i * 2] / 255, wt = w[i * 2 + 1] / 255;
      if (rel > 0) { const t = Math.min(1, Math.max(0, (ins[i] / 255 - lo) / (0.95 - lo))); let r = rel * t * t * (3 - 2 * t); if (rz && rz.x > -9) r *= sstep(rz.x - 0.003, rz.x + 0.001, z0) * (1 - sstep(rz.y - 0.001, rz.y + 0.003, z0)); wf *= (1 - r); x += rv.x * r; y += rv.y * r; z += rv.z * r; }
      const hasQ = cd ? cutQueryJS(cd, x0, y0, z0, cq) : false;
      if (anc > 0 && hasQ) { const k = anc * (1 - sstep(0.05, 0.15, cq.d)); wf *= (1 - k); wt *= (1 - k); }
      if (sharp > 0) { const a0 = Math.pow(Math.max(1 - wf - wt, 0), pw), a1 = Math.pow(wf, pw), a2 = Math.pow(wt, pw); const sw = Math.max(a0 + a1 + a2, 1e-6); wf = a1 / sw; wt = a2 / sw; } // as the shader (uSharp)
      if (cd) {
        if (hasQ && cq.s > 0 && cq.s < 1) {
          const side = cq.sd >= 0 ? 1 : -1; const mD = cd.maxDepth * dMul;
          const op = cutOpenJS(cd, cq.s, side) * sstep(-0.016, -0.010, cq.z) * (1 - sstep(mD - 0.003, mD + 0.006, cq.z));
          const push = cutPushJS(op, Math.abs(cq.sd)) * side * (1 - 0.55 * sstep(0.012, 0.06, cq.z));
          x += cq.bx * push; y += cq.by * push; z += cq.bz * push;
          ud.cutSD[i] = cq.sd; ud.cutS[i] = cq.s; ud.cutZ[i] = cq.z; ud.cutOp[i] = op;
        } else { ud.cutSD[i] = 1e3; ud.cutS[i] = -1; ud.cutOp[i] = 0; }
      }
      for (let j = 0; j < hs.length; j++) {
        const A = hA[hs[j]], D = hD[hs[j]]; const rx = ((D.w | 0) & (1 << 20)) ? 0 : x0 - A.x, ry = y0 - A.y, rz = z0 - A.z;
        const g = Math.exp(-(rx * rx + ry * ry + rz * rz) / (A.w * A.w)); x += D.x * g; y += D.y * g; z += D.z * g;
      }
      const wp = 1 - wf - wt;
      const fx = e1[0] * x + e1[4] * y + e1[8] * z + e1[12], fy = e1[1] * x + e1[5] * y + e1[9] * z + e1[13], fz = e1[2] * x + e1[6] * y + e1[10] * z + e1[14];
      let bx = wp * x + wf * fx, by = wp * y + wf * fy, bz = wp * z + wf * fz;
      if (wt > 0) { bx += wt * (e2[0] * x + e2[4] * y + e2[8] * z + e2[12]); by += wt * (e2[1] * x + e2[5] * y + e2[9] * z + e2[13]); bz += wt * (e2[2] * x + e2[6] * y + e2[10] * z + e2[14]); }
      if (zoneOn) {
        const pax = bx - zx, pay = by - zy, paz = bz - zz; const hh = pax * Dx + pay * Dy + paz * Dz; let e = 9;
        if (hh > -ABz) {
          const grow = 1 + Math.max(hh, 0) * 1.2; const qa = (pax * Ux + pay * Uy + paz * Uz) / (ABx * grow), qb = (pax * Vx + pay * Vy + paz * Vz) / (ABy * grow);
          e = Math.sqrt(qa * qa + qb * qb);
          if (e < 1.9) { const e2_ = 1 + e * 0.9 / 1.9; const k = (e2_ / Math.max(e, 1e-4) - 1) * sstep(-ABz, 0, hh); const sa = qa * ABx * grow * k, sb = qb * ABy * grow * k; bx += Ux * sa + Vx * sb; by += Uy * sa + Vy * sb; bz += Uz * sa + Vz * sb; }
        }
        ud.zoneE[i] = e; ud.zoneH[i] = hh;
      }
      out[i * 3] = bx; out[i * 3 + 1] = by; out[i * 3 + 2] = bz;
    }
    ud.cd = cd; ud.zoneOn = zoneOn;
  }
  // rest-frame point and per-vertex values at a hit, and whether the GPU would have discarded it
  resolve(pm, faceA, faceB, faceC, localPoint) {
    const ga = pm.geometry.attributes.position; const src = pm.userData.src; const ra = src.geometry.attributes.position;
    const pa = new THREE.Vector3().fromBufferAttribute(ga, faceA), pb = new THREE.Vector3().fromBufferAttribute(ga, faceB), pc = new THREE.Vector3().fromBufferAttribute(ga, faceC);
    _tri.set(pa, pb, pc); _tri.getBarycoord(localPoint, _bc); const bc = _bc.clone();
    const ra0 = new THREE.Vector3().fromBufferAttribute(ra, faceA), rb0 = new THREE.Vector3().fromBufferAttribute(ra, faceB), rc0 = new THREE.Vector3().fromBufferAttribute(ra, faceC);
    const rest = ra0.clone().multiplyScalar(bc.x).addScaledVector(rb0, bc.y).addScaledVector(rc0, bc.z);
    const nrm = _tri.getNormal(new THREE.Vector3());
    const restNormal = new THREE.Triangle(ra0, rb0, rc0).getNormal(new THREE.Vector3());
    let discarded = false; const ud = pm.userData; const kind = ud.src.userData.def.kind;
    if (kind !== 'skin' && kind !== 'bone' && (rest.z > 1.0 || rest.x > 0.0)) discarded = true;
    if ((kind === 'muscle' || kind === 'tendon') && rest.z < 0.62) discarded = true;
    const I = (arr) => arr[faceA] * bc.x + arr[faceB] * bc.y + arr[faceC] * bc.z;
    if (!discarded && ud.cd) {
      const s = I(ud.cutS), sd = I(ud.cutSD), z = I(ud.cutZ), op = I(ud.cutOp);
      if (s > 0 && s < 1 && z > -0.012 && z < ud.cd.maxDepth * (ud.dMul || 1) && Math.abs(sd) < cutBandJS(ud.cd, op)) discarded = true;
    }
    if (!discarded && ud.zoneOn && ud.src.material.userData.U.uNoClip.value < 0.5) {
      if (I(ud.zoneH) > -G.uZoneAB.value.z && I(ud.zoneE) < ZONE_CORE) discarded = true;
    }
    const sAll = G.uStretchAll.value > 0.5 && (kind === 'muscle' || kind === 'tendon' || kind === 'fascia');
    if (!discarded && (ud.zoneOn || sAll)) { // same stretch test as the shader
      const st = Math.max(pa.distanceTo(pb) / Math.max(ra0.distanceTo(rb0), 1e-9), pb.distanceTo(pc) / Math.max(rb0.distanceTo(rc0), 1e-9), pc.distanceTo(pa) / Math.max(rc0.distanceTo(ra0), 1e-9));
      if (st > (sAll ? Math.sqrt(G.uStretchLim.value) : STRETCH_MAX)) discarded = true;
    }
    if (!discarded && this.extraDiscard && this.extraDiscard(ud.key, rest)) discarded = true;
    return { rest, normal: nrm, restNormal, discarded, bc };
  }
  candidates(keys, mode) { // mode 'surgery': everything still present; 'view': only what is visible
    return this.list.filter(p => (!keys || keys.includes(p.userData.key)) && !p.userData.src.userData.gone && (mode !== 'view' || (p.userData.src.visible && p.userData.src.material.userData.U.uFade.value > 0.12)));
  }
  // ray in world -> hits with rest-frame coordinates (front to back, discarded parts skipped)
  hit(raycaster, keys, mode = 'surgery') {
    if (this.dirty && this.onEnsure && mode === 'surgery') this.onEnsure(keys);
    const cand = this.candidates(keys, mode);
    const out = [];
    for (const pm of cand) {
      pm.updateWorldMatrix(true, false);
      const hits = []; pm.raycast(raycaster, hits); hits.sort((a, b) => a.distance - b.distance);
      for (const h of hits) {
        const local = pm.worldToLocal(h.point.clone());
        const r = this.resolve(pm, h.face.a, h.face.b, h.face.c, local);
        if (r.discarded) continue;
        const body = this.groups[pm.userData.rigid] ? local.clone().applyMatrix4(pm.parent.matrix) : local;
        out.push({ key: pm.userData.key, point: h.point, body, rest: r.rest, normal: r.normal, restNormal: r.restNormal, distance: h.distance, face: h.face, obj: pm });
        break; // nearest kept part of this mesh is enough
      }
    }
    out.sort((a, b) => a.distance - b.distance);
    return out;
  }
  // nearest surface to a world point within maxD (m)
  nearest(worldPt, maxD, keys, mode = 'view') {
    if (this.dirty && this.onEnsure && mode === 'surgery') this.onEnsure(keys);
    let best = null;
    for (const pm of this.candidates(keys, mode)) {
      pm.updateWorldMatrix(true, false);
      const local = pm.worldToLocal(worldPt.clone());
      const bs = pm.geometry.boundingSphere || (pm.geometry.computeBoundingSphere(), pm.geometry.boundingSphere);
      if (local.distanceTo(bs.center) - bs.radius > maxD) continue;
      const res = pm.geometry.boundsTree.closestPointToPoint(local, {}, 0, best ? best.distance : maxD);
      if (!res || res.distance > (best ? best.distance : maxD)) continue;
      const idx = pm.geometry.index.array; const f = res.faceIndex;
      const r = this.resolve(pm, idx[f * 3], idx[f * 3 + 1], idx[f * 3 + 2], res.point);
      if (r.discarded) continue;
      best = { key: pm.userData.key, distance: res.distance, local: res.point.clone(), point: pm.localToWorld(res.point.clone()), rest: r.rest, normal: r.normal, obj: pm };
    }
    return best;
  }
}
