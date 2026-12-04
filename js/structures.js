// Names, groups and short teaching notes for every structure; the show / hide / see-through state;
// and what a touch on a bone means (which landmark).
import * as THREE from 'three';
import { INSTRUMENT_NAMES, CATALOG } from './instruments.js';

export const GROUPS = ['Skin and fat', 'Fascia', 'Muscles', 'Capsule and ligaments', 'Bones', 'Nerves', 'Vessels', 'Implants', 'Instruments'];

// key: [name, group, note]
const S = {
  skin: ['Skin', 'Skin and fat'],
  fat: ['Subcutaneous fat', 'Skin and fat', 'Divide it down to the fascia; its depth varies a lot between patients.'],
  flata: ['Fascia lata', 'Fascia', 'Incise it in line with the skin over the posterior trochanter; close it at the end.'],
  itb: ['Iliotibial band', 'Fascia', 'The thick lateral part of the fascia lata over the greater trochanter.'],
  gmax: ['Gluteus maximus', 'Muscles', 'Split it in line with its fibres. A split carried too far proximally risks its nerve supply.'],
  gmed: ['Gluteus medius', 'Muscles', 'The main abductor. Retract it; do not cut it. Its posterior border lies just above piriformis.'],
  gmin: ['Gluteus minimus', 'Muscles', 'Lies on the superior capsule. Retract it superiorly.'],
  tfl: ['Tensor fasciae latae', 'Muscles', 'Anterior to the trochanter. An incision that drifts anteriorly comes down on it.'],
  piri: ['Piriformis', 'Muscles', 'Key landmark: the sciatic nerve leaves the pelvis just below it. Release it close to the trochanter and tag it.'],
  sgem: ['Superior gemellus', 'Muscles', 'Part of the conjoint tendon with obturator internus.'],
  oint: ['Obturator internus', 'Muscles', 'With the two gemelli it forms the conjoint tendon. Release and tag it for repair.'],
  igem: ['Inferior gemellus', 'Muscles', 'Part of the conjoint tendon with obturator internus.'],
  qf: ['Quadratus femoris', 'Muscles', 'Branches of the medial circumflex femoral artery run here; it bleeds when released.'],
  oext: ['Obturator externus', 'Muscles', 'Deep to quadratus femoris; its tendon runs under the femoral neck.'],
  vl: ['Vastus lateralis', 'Muscles'], psoas: ['Psoas major', 'Muscles'], iliacus: ['Iliacus', 'Muscles'], addmag: ['Adductor magnus', 'Muscles'],
  bflh: ['Biceps femoris (long head)', 'Muscles'], semit: ['Semitendinosus', 'Muscles'], semim: ['Semimembranosus', 'Muscles'], rf: ['Rectus femoris', 'Muscles'],
  pect: ['Pectineus', 'Muscles'], bfsh: ['Biceps femoris (short head)', 'Muscles'], vi: ['Vastus intermedius', 'Muscles'], vm: ['Vastus medialis', 'Muscles'],
  sart: ['Sartorius', 'Muscles'], gracilis: ['Gracilis', 'Muscles'], addlong: ['Adductor longus', 'Muscles'], addbrev: ['Adductor brevis', 'Muscles'],
  capsule: ['Hip capsule', 'Capsule and ligaments', 'The posterior capsule lies under the short rotators. Open it as a flap and repair it at the end.'],
  labrum: ['Acetabular labrum', 'Capsule and ligaments', 'Excise it to see the true bony rim before reaming.'],
  teres: ['Ligamentum teres', 'Capsule and ligaments', 'Joins the fovea of the head to the cotyloid fossa. Divide it to deliver the head.'],
  tal: ['Transverse acetabular ligament', 'Capsule and ligaments', 'Bridges the acetabular notch inferiorly. A guide to cup depth and version.'],
  pulvinar: ['Pulvinar (fat pad in the cotyloid fossa)', 'Capsule and ligaments', 'Clear it with a rongeur to see the floor of the fossa: the limit for medial reaming.'],
  femur: ['Femur', 'Bones'], hip: ['Pelvis', 'Bones'],
  tibia: ['Tibia', 'Bones', 'With the knee bent to 90°, the tibia is the reference line for stem anteversion.'],
  fibula: ['Fibula', 'Bones'], patella: ['Patella', 'Bones', 'Shows how the leg is turned: it faces forward when the hip is in neutral rotation.'],
  foot: ['Bones of the foot', 'Bones', 'Shows where the foot is: in the posterior approach the leg is flexed, adducted and internally rotated to dislocate the hip.'],
  sciatic: ['Sciatic nerve', 'Nerves', 'Leaves the pelvis below piriformis and runs over the short rotators and quadratus femoris. Protect it.'],
  sgn: ['Superior gluteal nerve', 'Nerves', 'Leaves the greater sciatic notch above piriformis to supply gluteus medius, minimus and TFL.'],
  pfcn: ['Posterior femoral cutaneous nerve', 'Nerves'],
  nqf: ['Nerve to quadratus femoris', 'Nerves', 'Runs deep to the gemelli and obturator internus, on the back of the hip.'],
  pudn: ['Pudendal nerve', 'Nerves'],
  femn: ['Femoral nerve', 'Nerves', 'Lies on iliopsoas in front of the hip. An anterior retractor levered too far medially can injure it.'],
  obn: ['Obturator nerve', 'Nerves', 'Runs on the inner pelvic wall to the obturator canal. At risk from anterior-inferior screws or a medial wall breach.'],
  sga: ['Superior gluteal artery', 'Vessels', 'Leaves the pelvis above piriformis. If torn it can retract into the pelvis.'],
  sgv: ['Superior gluteal vein', 'Vessels'],
  iga: ['Inferior gluteal artery', 'Vessels', 'Leaves the pelvis below piriformis and runs deep to gluteus maximus.'],
  igv: ['Inferior gluteal vein', 'Vessels'],
  mfca: ['Medial circumflex femoral artery', 'Vessels', 'The main blood supply of the femoral head. Its branches cross quadratus femoris.'],
  mfcv: ['Medial circumflex femoral vein', 'Vessels'],
  lfca: ['Lateral circumflex femoral artery', 'Vessels'],
  fa: ['Femoral artery', 'Vessels', 'In front of the hip, medial to the femoral nerve. At risk from anterior retractors and anterior screws.'],
  fv: ['Femoral vein', 'Vessels', 'Medial to the femoral artery. At risk from anterior screws.'],
  dfa: ['Deep femoral artery', 'Vessels'], perf: ['Perforating artery', 'Vessels'],
  ipa: ['Internal pudendal artery', 'Vessels'],
  oba: ['Obturator artery', 'Vessels', 'Runs on the quadrilateral plate. At risk from anterior-inferior screws.'],
};
export const STRUCT = {};
for (const [k, v] of Object.entries(S)) STRUCT[k] = { key: k, name: v[0], group: v[1], note: v[2] || '' };
// implants placed during the case, and instruments
for (const [k, n] of [['imp_cup', 'Cup and liner'], ['imp_stem', 'Broach, trial or stem'], ['imp_tools', 'Step instruments (saw, reamer, introducer)']]) STRUCT[k] = { key: k, name: n, group: 'Implants', note: '' };
for (const c of CATALOG) STRUCT['inst_' + c.id] = { key: 'inst_' + c.id, name: c.name, group: c.group === 'Implants' ? 'Implants' : 'Instruments', note: '', inst: c.id };
STRUCT.inst_tray = { key: 'inst_tray', name: 'Instrument tray', group: 'Instruments', note: '' };

export function nameOf(key) { return STRUCT[key] ? STRUCT[key].name : key; }

// which part of a bone was touched
export function landmark(key, rest, L, P) {
  const V = (a) => new THREE.Vector3(a[0], a[1], a[2]);
  if (key === 'femur') {
    const H = V(L.head_center);
    if (rest.distanceTo(H) < L.head_r + 0.004) return ['Femoral head', 'Its centre sets leg length and offset; measure it to estimate cup size.'];
    if (P && P.saddle && rest.distanceTo(P.saddle) < 0.009) return ['Saddle of the neck and piriformis fossa', 'Where the neck cut meets the trochanter; the entry point for the canal lies just lateral to it.'];
    if (rest.distanceTo(V(L.GT)) < 0.026) return ['Greater trochanter', 'Centre the incision on its posterior third. The short rotators insert here.'];
    if (rest.distanceTo(V(L.LT)) < 0.016) return ['Lesser trochanter', 'The reference for the level of the neck cut.'];
    if (rest.distanceTo(V(L.neck_center)) < 0.02) return ['Femoral neck', ''];
    if (rest.z < L.knee[2] + 0.06) return ['Femoral condyles', ''];
    if (rest.z > L.LT[2] - 0.02) return ['Proximal femur', ''];
    return ['Femoral shaft', ''];
  }
  if (key === 'hip') {
    const A = V(L.acet_center); const d = rest.distanceTo(A);
    if (rest.distanceTo(V(L.TD_R)) < 0.012) return ['Teardrop', 'The radiographic floor of the acetabulum and a landmark for cup height.'];
    if (d < L.acet_r * 0.62) return ['Cotyloid fossa (acetabular floor)', 'Reaming should reach this floor without breaching it.'];
    if (d < L.acet_r + 0.003) return ['Acetabulum', ''];
    if (d < L.acet_r + 0.009) return ['Acetabular rim', ''];
    if (rest.distanceTo(V(L.ISCH_R)) < 0.028) return ['Ischium', 'A posterior Hohmann goes on the ischium behind the posterior wall.'];
    if (rest.distanceTo(V(L.ASIS_R)) < 0.022) return ['Anterior superior iliac spine', ''];
    if (rest.distanceTo(V(L.PT_R)) < 0.03) return ['Pubis', ''];
    if (rest.z > A.z + 0.025) return ['Ilium', ''];
    return ['Pelvis', ''];
  }
  if (key === 'tibia') {
    if (rest.distanceTo(V(L.malM)) < 0.02) return ['Medial malleolus', ''];
    if (rest.z > L.knee[2] - 0.06) return ['Tibial plateau and tubercle', ''];
    return ['Tibial shaft', ''];
  }
  if (key === 'fibula') {
    if (rest.distanceTo(V(L.malL)) < 0.025) return ['Lateral malleolus', ''];
    if (rest.z > L.knee[2] - 0.07) return ['Fibular head', 'The common peroneal nerve winds round the fibular neck just below it.'];
    return ['Fibular shaft', ''];
  }
  return null;
}

// which bone of the foot a rest-frame point is on (nearest vertex, then its bone)
function footBone(rest, app) {
  const m = app.anat.items.foot; const parts = m && m.userData.parts; if (!parts) return null;
  const p = m.geometry.attributes.position; let bi = 0, bd = Infinity;
  for (let i = 0; i < p.count; i += 2) { const dx = p.getX(i) - rest.x, dy = p.getY(i) - rest.y, dz = p.getZ(i) - rest.z; const d = dx * dx + dy * dy + dz * dz; if (d < bd) { bd = d; bi = i; } }
  const part = parts.find(q => bi >= q.v0 && bi < q.v1); return part ? part.name : null;
}

// what to say for a touched or pointed-at structure
export function labelFor(key, rest, app) {
  const st = STRUCT[key]; if (!st) return null;
  if (key === 'foot' && rest) { const b = footBone(rest, app); if (b) return { title: b, note: st.note }; }
  const lm = ['femur', 'hip', 'tibia', 'fibula'].includes(key) && rest ? landmark(key, rest, app.assets.L, app.proc) : null;
  if (lm) return { title: lm[0] === 'Pelvis' ? 'Pelvis' : ({ femur: 'Femur – ', hip: 'Pelvis – ' }[key] || '') + lm[0], note: lm[1] || st.note };
  return { title: st.name, note: st.note };
}

// ---------- show / hide / see-through ----------
export class Structures {
  constructor(app) {
    this.app = app; this.state = {}; // key -> { hidden, opacity }
    this.labels = true; this.pointHide = false;
    this.listeners = [];
  }
  get(key) { return this.state[key] || { hidden: false, opacity: 1 }; }
  set(key, v) { this.state[key] = { ...this.get(key), ...v }; this.apply(); }
  showAll() { this.state = {}; this.apply(); }
  itemsIn(group) {
    const app = this.app; const out = [];
    for (const st of Object.values(STRUCT)) {
      if (st.group !== group) continue;
      if (app.anat.items[st.key] || st.key === 'fat' || st.key === 'pulvinar' || st.key.startsWith('imp_') || st.key.startsWith('inst_')) out.push(st);
    }
    return out;
  }
  // final look of each object = view mode (Patient / See inside / Bones) combined with the panel settings
  apply() {
    const app = this.app; const ui = app.ui; const view = ui ? ui.view : 'patient';
    const fade = { skin: 0.12, gmax: 0.25, flata: 0, itb: 0, fat: 0 }; // "See inside": skin and gluteus maximus faint, fat and fascia lata gone
    for (const [k, m] of Object.entries(app.anat.items)) {
      const U = m.material.userData.U; const kind = m.userData.def.kind; const s = this.get(k);
      let a = s.opacity; let vis = !s.hidden && !m.userData.gone;
      if (view === 'deep' && fade[k] !== undefined) { a = Math.min(a, fade[k]); if (a <= 0.001) vis = false; }
      if (k === 'fat' && app.proc && app.proc.S.fascia && !app.proc.S.closed.fascia) vis = false; // once the fascia is open, the fat shows only as the wound walls
      if (view === 'bone' && !['bone', 'nerve', 'artery', 'vein'].includes(kind)) vis = false;
      const tr = a < 0.999;
      if (m.material.transparent !== tr) { m.material.transparent = tr; m.material.depthWrite = !tr; m.material.needsUpdate = true; }
      U.uFade.value = a; m.visible = vis; m.renderOrder = tr ? 2 : 0;
    }
    const P = app.proc;
    if (P && P.walls) { const s = this.get('fat'); P.walls.visible = !s.hidden && view === 'patient' && !!P.S.incision && !P.S.closed.skin && !(P.deepField && P.deepField()); P.walls.material.transparent = s.opacity < 0.999; P.walls.material.opacity = s.opacity; P.walls.material.depthWrite = s.opacity >= 0.999; }
    const look = (objs, key) => { const s = this.get(key); for (const o of objs) if (o) { o.visible = !s.hidden; o.traverse(m => { if (m.isMesh) { const tr = s.opacity < 0.999; if (m.material.transparent !== tr) { m.material.transparent = tr; m.material.depthWrite = !tr; m.material.needsUpdate = true; } m.material.opacity = s.opacity; } }); } };
    if (P) {
      look([P.cupObj], 'imp_cup'); look([P.broachObj, P.trialObj, P.stemObj], 'imp_stem');
      look([P.tool, P.sawObj, P.sawPlane, P.reamerObj, P.introObj], 'imp_tools');
      for (const c of P.cav || []) { const s = this.get('hip'); if (s.hidden) c.visible = false; }
    }
    const I = app.instruments;
    if (I) {
      for (const it of I.items) { const s = this.get('inst_' + it.id); I.setLook([it.id], !s.hidden, s.opacity); }
      const t = this.get('inst_tray'); for (const c of I.tray.children) if (!c.userData.instrument) c.visible = !t.hidden;
    }
    for (const f of this.listeners) f();
  }
  serialize() { return { state: this.state, labels: this.labels, all: !!(this.app.labels && this.app.labels.all) }; }
  restore(o) { if (!o) return; this.state = o.state || {}; this.labels = o.labels !== false; this.apply(); if (this.app.labels) this.app.labels.setAll(!!o.all); }
}
