// The 22 steps of a posterior-approach total hip replacement (Section B of the Version 2 request).
// Each step has: its goal, the instruments, what you do by hand in VR, what you do on a computer,
// common errors and how to fix them, the checks, and the hooks the hand-held instruments call.
import * as THREE from 'three';
import { setCutPath, G } from './mats.js';
import { LAYER } from './deform.js';
import { FEM_SHIFT, ACET_SHIFT } from './proc.js';
import { NAMES } from './scene.js';
import { SYS, branded, stemSizes, sizeLabel, stemLabel, necks, neckIdx, neckOk, neckName, headDiams, headOffsets, nearestIdx, snapHead, headLabel, headMats, setHeadMat, cupRange, instName, sawName, headFits, headFitMsg } from './systems.js';

const mm = (m) => (m * 1000).toFixed(0);
const R2D = 180 / Math.PI;
const ROTATORS = ['piri', 'sgem', 'oint', 'igem', 'qf', 'oext'];
const BLADES = ['scalpel', 'diathermy'];

export function STEPS(P) {
  const app = P.app, S = P.S;
  const limb = (id, label, lim) => ({ type: 'slider', id, label, min: lim[0], max: lim[1], step: 1, unit: '°', get: () => app.rig.pose[id], set: (v) => { app.rig.pose[id] = v; app.poseDirty = true; P.legMoved({ end: 0, speed: 0, dt: 0.016, panel: true }); } });
  const limbCtrls = () => { const L = P.jointLimits(); return [limb('flex', 'Hip flexion', L.flex), limb('add', 'Adduction', L.add), limb('rot', 'Int. rotation', L.rot), limb('knee', 'Knee flexion', [0, 110])]; };
  const tipB = (d) => P.toBody(d.tip);
  const toolOn = (it, ids) => ids.includes(it.id);
  const ACET_VIEW = () => { const n = S.acet.exposure || 0; return { zone: 'acet', dir: [-0.74, 0.32, -0.55], ab: [0.03 + 0.004 * n, 0.024 + 0.004 * n, 0.012], cam: 'acet', dist: 0.36 }; };
  const FEM_VIEW = (dist = 0.38) => ({ zone: 'femur', dir: [-0.55, 0.8, 0.2], ab: [0.04, 0.03, 0.03], cam: 'femur', dist });
  // after the head is out, the neck can be cut again lower (with the saw by hand, or this button) to shorten the leg
  // the removed head: pass it through the gauge holes (panel backup), and a practice head of another size
  const HOLES = [40, 42, 44, 46, 48, 50, 52, 54, 56, 58];
  const headControls = () => [
    ...(S.head.removed ? [{ type: 'choice', label: 'Pass the head through the hole (mm)', options: HOLES.map(String), get: () => HOLES.indexOf(P._lastHole), set: (i) => { P._lastHole = HOLES[i]; P.tryHole(HOLES[i], 'panel'); } },
      { type: 'readout', items: [{ label: 'Head size (gauge)', value: S.head.measured ? `${S.head.measured} mm` : 'not measured yet' }] }] : []),
    { type: 'slider', id: 'pracHead', label: 'Practice: head size', min: 40, max: 58, step: 0.5, unit: 'mm', get: () => P.headTrueD(), set: (v) => P.setPracticeHead(v, true) },
    { type: 'buttons', items: [
      { label: 'Random head size', onClick: () => { let v; do { v = 40 + Math.round(Math.random() * 36) / 2; } while (Math.abs(v - P.headTrueD()) < 1.5); P.setPracticeHead(v); app.ui.render(); } },
      { label: 'Real head size', hidden: !S.head.practiceD, onClick: () => { P.setPracticeHead(0); app.ui.render(); } }] },
  ];
  const angleBtn = () => ({ label: P.showAngles() ? 'Hide angles and angle lines' : 'Show angles and angle lines', onClick: () => { P.toggleAngles(); app.ui.render(); app.vr && app.vr.drawWrist(); } });
  const recutBtn = () => P.lateRecut && P.lateRecut() ? [{ label: `Re-cut the neck 2 mm lower (now ${mm(S.neck.level)} mm)`, onClick: () => P.recutNeck(S.neck.level - 0.002) }] : [];
  const POST_VIEW = (dist = 0.4) => ({ zone: 'post', mask: LAYER.abductors | LAYER.muscle | LAYER.vessel, dir: [-0.62, 0.78, 0.04], ab: [0.034, 0.026, 0.012], cam: 'post', dist });
  const steps = [];
  // open, close or remove the Charnley from the step card (in VR: grab a blade and move it)
  const charnleyBtns = () => app.retract.charnley.placed ? [
    { label: 'Open Charnley +2 mm', onClick: () => { app.retract.setCharnley(true, app.retract.charnley.width + 0.002); app.instruments.poseCharnley(); app.sound.play('click'); if (app.retract.charnley.width > 0.06) app.ui.toast('Charnley very wide: the skin edges and gluteus maximus are crushed.'); app.ui.render(); } },
    { label: 'Close Charnley −2 mm', onClick: () => { app.retract.setCharnley(true, app.retract.charnley.width - 0.002); app.instruments.poseCharnley(); app.sound.play('click'); app.ui.render(); } }] : [];

  // 1 ---------------------------------------------------------------
  steps.push({
    id: 'plan', title: 'Position and landmarks', eyebrow: 'Before you start', view: { cam: 'gt', dist: 0.95 },
    text: 'Right hip up, patient in the lateral position. Pubic and sacral posts hold the pelvis vertical, with the two anterior superior iliac spines one above the other: a rolled pelvis is a hidden cause of cup malposition. Feel the greater trochanter, mark it and draw the line of the femoral shaft. Set your targets for this case.',
    instruments: ['Skin marker'],
    hand: 'Pick up the skin marker. Touch the skin over the tip of the greater trochanter and draw a small circle; then draw a line along the femoral shaft below it. Grab the thigh, knee or foot to move the leg at any time.',
    how: 'Draw a small circle over the greater trochanter, then a line along the femoral shaft (left mouse). The leg buttons are bottom left. Anatomy from Z-Anatomy and BodyParts3D (DBCLS), CC BY-SA 4.0. A teaching model, not a validated simulator.',
    errors: [['Mark too anterior or too distal', 'The trochanter is broader than its tip: feel its anterior and posterior edges and mark the middle of the tip.'], ['Shaft line drifts off the femur', 'Feel the lateral thigh down toward the knee and follow the bone, not the skin crease.'], ['Pelvis rolled forward or back', 'Check the posts: a forward roll makes a cup placed "by eye" retroverted.']],
    controls: () => [
      { type: 'readout', items: [
        { label: 'Cup (template)', value: `${SYS().cup.name} ${P.plan.cup} mm` }, { label: 'Stem (template)', value: stemLabel(P.plan.stem) },
        { label: 'Neck cut (template)', value: mm(P.plan.cutLevel) + ' mm above LT' }, { label: 'Head and neck', value: `${P.plan.headD} mm ${headLabel(P.plan.headLen)}, ${neckName(P.plan.high)}` },
        { label: 'Native anteversion', value: P.L.anteversion_deg.toFixed(0) + '°' }, { label: 'Neck-shaft angle', value: P.L.nsa_deg.toFixed(0) + '°' }] },
      { type: 'slider', id: 'tgI', label: 'Target cup inclination', min: 30, max: 50, step: 1, unit: '°', get: () => S.targets.incl, set: (v) => { S.targets.incl = v; } },
      { type: 'slider', id: 'tgA', label: 'Target cup anteversion', min: 5, max: 30, step: 1, unit: '°', get: () => S.targets.antev, set: (v) => { S.targets.antev = v; } },
      { type: 'slider', id: 'tgV', label: 'Target stem anteversion', min: 5, max: 25, step: 1, unit: '°', get: () => S.targets.version, set: (v) => { S.targets.version = v; } },
      { type: 'slider', id: 'tgN', label: 'Neck cut above LT', min: 5, max: 20, step: 1, unit: 'mm', get: () => Math.round(S.targets.neckLevel * 1000), set: (v) => { S.targets.neckLevel = v / 1000; } },
      { type: 'buttons', items: [{ label: 'Pre-op X-ray', onClick: () => app.xray.open('pre') }, { label: 'Mark landmarks for me', onClick: () => { S.marks.gt = P.projectToSkin(P.GT.clone()); S.marks.shaft = [0.0, -0.04, -0.08, -0.12].map(t => P.projectToSkin(P.shaftP.clone().addScaledVector(P.shaftD, P.LT.clone().sub(P.shaftP).dot(P.shaftD) + t))); P.drawMarks(); P.evalMarks(); } }] },
    ],
    enter: () => {
      if (!S.incision) { app.rig.pose = { flex: 35, add: 8, rot: 0, knee: 45 }; app.poseDirty = true; }
      app.drawTarget = { keys: ['skin'], tools: ['marker'], onStroke: (pts) => P.markStroke(pts) };
    },
  });

  // 2 ---------------------------------------------------------------
  steps.push({
    id: 'skin', title: 'Skin incision', eyebrow: 'Exposure', view: { cam: 'gt', dist: 0.55 },
    text: 'Make a 12–15 cm incision centred on the posterior third of the greater trochanter: the distal half along the femoral shaft, the proximal half curving 30–45° posteriorly toward the posterior superior iliac spine.',
    instruments: ['Scalpel'],
    hand: 'Pick up the scalpel. Controllers: hold the trigger and draw with the tip on the skin. Hand tracking: just touch the skin with the blade and draw.',
    how: 'Press and drag across the skin to cut (left mouse, or one finger on a phone).',
    errors: [['Incision too anterior', 'You come down on tensor fasciae latae. Re-centre on the posterior third of the trochanter.'], ['Too short', 'Exposure of the acetabulum becomes a struggle; extend it rather than pulling hard on the edges.'], ['Distal limb off the shaft', 'Follow your shaft line.']],
    controls: () => [{ type: 'buttons', items: [{ label: 'Show reference line', hidden: !app.session.showHints, onClick: () => P.toggleGuide() }, { label: 'Make the incision for me', onClick: () => { const pts = P.idealIncision(); doSkin(pts.map(p => ({ key: 'skin', rest: p, restNormal: new THREE.Vector3(-1, 0, 0), normal: new THREE.Vector3(-1, 0, 0) }))); } }] }],
    enter: () => { app.drawTarget = { keys: ['skin'], tools: ['scalpel'], onStroke: (pts) => doSkin(pts) }; },
    canNext: () => !!S.incision, blockMsg: 'Make the skin incision first.',
    reset: () => { S.incision = null; S.incisionN = null; setCutPath(app.cuts.skin, []); app.retract.pulls.skin = []; app.retract.apply(); if (P.walls) P.walls.visible = false; if (P.fatFloor) { app.anat.group.remove(P.fatFloor); delete app.anat.items.fat; app.picker.remove('fat'); P.fatFloor = null; } },
  });
  function doSkin(pts) {
    const hits = pts.filter(p => p.key === 'skin'); const path = hits.map(p => p.rest);
    if (path.length < 4) { app.ui.toast('Draw a longer stroke on the skin.'); return; }
    const { pts: sp, nrms } = P.pathFrom(hits);
    S.incision = sp; S.incisionN = nrms; P.applySkinCut(); P.buildFatFloor(S.incision);
    P.setResult('skin', P.evalIncision(P.resample(path, 0.004)));
  }

  // 3 ---------------------------------------------------------------
  steps.push({
    id: 'fat', title: 'Subcutaneous fat', eyebrow: 'Exposure', view: { cam: 'gt', dist: 0.45 },
    text: 'Divide the subcutaneous fat in line with the skin incision, straight down to the fascia lata, and coagulate the bleeding points. Do not undermine the fat off the fascia: it devascularises the skin edges.',
    instruments: ['Diathermy or scalpel', 'Langenbeck retractors'],
    hand: 'Pick up the diathermy and draw along the middle of the wound on the yellow fat. Grab a skin or fat edge with your hand, or hook it with a Langenbeck retractor, to open the wound.',
    how: 'Draw along the yellow fat in the middle of the wound. The assistant holds the skin edges apart.',
    errors: [['Fat divided only part of the way', 'Divide it along the whole length of the skin wound, or the fascia will be hard to see and to close.'], ['Cutting into the fascia now', 'Stop at the shiny white fascia; it is opened as a separate layer.'], ['Undermining', 'Go straight down; flaps of fat off the fascia make dead space and haematoma.']],
    controls: () => [{ type: 'buttons', items: [{ label: 'Divide the fat for me', onClick: () => { if (!S.incision) return; S.fat = S.incision.map(p => p.clone()); S.fatN = S.incisionN.map(n => n.clone()); P.applyFatCut(); P.setResult('fat', [{ l: 'good', t: 'Fat divided down to the fascia along the wound.' }]); } }] }],
    enter: () => {
      app.drawTarget = { keys: ['fat', 'flata', 'itb', 'gmax'], tools: BLADES, onStroke: (pts) => {
        const fat = pts.filter(p => p.key === 'fat'); if (fat.length < 4) { app.ui.toast('Draw on the yellow fat inside the wound.'); return; }
        const { pts: sp, nrms } = P.pathFrom(fat, 0.004); S.fat = sp; S.fatN = nrms; P.applyFatCut();
        P.setResult('fat', P.evalFat(pts));
      } };
    },
    canNext: () => !!S.fat, blockMsg: 'Divide the fat down to the fascia first.',
    reset: () => { S.fat = null; S.fatN = null; setCutPath(app.cuts.fat, []); app.retract.pulls.fat = []; app.retract.apply(); },
  });

  // 4 ---------------------------------------------------------------
  steps.push({
    id: 'fascia', title: 'Fascia lata and gluteus maximus', eyebrow: 'Exposure', view: { cam: 'gt', dist: 0.46 },
    text: 'Incise the fascia lata in line with the skin over the posterior trochanter, then split gluteus maximus bluntly in line with its fibres proximally. Hold the wound open with a Charnley self-retaining retractor under the fascial edges.',
    instruments: ['Diathermy or scalpel', 'Charnley retractor'],
    hand: 'Cut along the white fascia inside the wound. Then pick up the Charnley retractor from the tray and let go of it inside the wound: it seats across the wound with its blades under the fascia. To open or close it, grab one blade (or the arm above it) and move it outward or inward: it clicks every 2 mm. To move it, grab the curved bow and let go of it at a new place along the incision; put it on the tray to remove it.',
    how: 'Draw along the fascia inside the wound, then place the Charnley retractor with the button. Open or close it 2 mm at a time with the buttons.',
    errors: [['Fascial cut too anterior', 'You split tensor fasciae latae: keep over the posterior trochanter.'], ['Gluteus maximus cut across its fibres', 'Split it bluntly along the fibres; a transverse cut bleeds and denervates it.'], ['Charnley blades on the skin only', 'The blades must sit under the fascia, or the deep layer stays closed.']],
    controls: () => [{ type: 'buttons', items: [
      { label: 'Incise for me', onClick: () => { if (!S.incision) return; const pts = S.incision.map(p => p.clone().add(new THREE.Vector3(0.012, 0, 0))); doFascia(pts.map(p => ({ key: 'flata', rest: p, restNormal: new THREE.Vector3(-1, 0, 0), normal: new THREE.Vector3(-1, 0, 0) }))); } },
      { label: app.retract.charnley.placed ? 'Remove Charnley' : 'Place Charnley', primary: !app.retract.charnley.placed && !!S.fascia, onClick: () => { if (app.retract.charnley.placed) { app.instruments.unseat(app.instruments.byId.charnley); app.instruments.home(app.instruments.byId.charnley); } else { app.instruments.seatCharnley(); P.note('fascia', 'good', 'Charnley retractor seated under the fascial edges.'); } app.ui.render(); } }, ...charnleyBtns()] }],
    enter: () => { app.drawTarget = { keys: ['flata', 'itb', 'gmax', 'tfl', 'gmed', 'sciatic', 'vl'], tools: BLADES, onStroke: (pts) => doFascia(pts) }; },
    onDrop: (it) => { if (it.id === 'charnley' && app.retract.charnley.placed) { P.note('fascia', S.fascia ? 'good' : 'warn', S.fascia ? 'Charnley retractor seated under the fascial edges.' : 'The Charnley holds only the skin and fat: open the fascia, then reseat it.'); app.ui.render(); } },
    canNext: () => !!S.fascia && app.retract.charnley.placed, blockMsg: 'Incise the fascia and place the Charnley retractor first.',
    reset: () => { S.fascia = null; S.fasciaN = null; setCutPath(app.cuts.fascia, []); app.retract.pulls.fascia = []; app.retract.setCharnley(false); app.instruments.unseatCharnley(); },
  });
  function doFascia(pts) {
    const good = pts.filter(p => ['flata', 'itb', 'gmax', 'tfl', 'vl'].includes(p.key));
    if (good.length < 4) { app.ui.toast('Draw on the fascia inside the wound.'); return; }
    if (!S.fat) P.warnOnce('nofat', 'Divide the fat first.');
    const hit = { _seq: good.map(p => p.key) }; for (const p of pts) hit[p.key] = true;
    const { pts: sp, nrms } = P.pathFrom(good); S.fascia = sp; S.fasciaN = nrms; P.applyFasciaCut();
    P.setResult('fascia', P.evalFascia(good.map(p => p.rest), hit));
  }

  // 5 ---------------------------------------------------------------
  steps.push({
    id: 'rotators', title: 'Short external rotators', eyebrow: 'Deep dissection', view: POST_VIEW(0.4),
    text: 'Internally rotate the hip to put the short external rotators on stretch. Identify piriformis, superior gemellus, obturator internus, inferior gemellus, quadratus femoris and, deeper, obturator externus, and feel the sciatic nerve behind them – do not dissect it out. Release piriformis and the conjoint tendon close to the trochanter (quadratus femoris and obturator externus fully or partly if you need more exposure) and tag each with a stay suture. The tagged tendons are folded back over the sciatic nerve to protect it. Quadratus femoris bleeds from branches of the medial circumflex femoral artery, which run deep to it.',
    instruments: ['Diathermy', 'Needle holder with stay suture'],
    hand: 'Grab the foot and lift it toward the ceiling to internally rotate 20–30°. Touch the nerve with your fingertip to see its name. Release the tendons with the diathermy close to the bone: draw across the whole width of a tendon to release it fully, or across part of it to release only that part. Then touch each released tendon end with the needle holder to tag it: it folds back over the sciatic nerve.',
    how: 'Rotate the leg with the slider, then draw across the tendons close to the trochanter (across part of a tendon releases only that part). Use the button to tag them: they fold back over the sciatic nerve.',
    errors: [['Released with the hip in neutral', 'The tendons are slack and lie on the nerve: internally rotate first.'], ['Released far from bone', 'A short stump is hard to repair and you work toward the sciatic nerve.'], ['Quadratus femoris divided', 'Expect bleeding from medial circumflex branches: coagulate as you go.'], ['No stay sutures', 'Tag each tendon as you release it, or it retracts and is lost for the repair.']],
    controls: () => [...limbCtrls().slice(0, 3), { type: 'buttons', items: [
      { label: 'Release for me', onClick: () => { for (const k of ['piri', 'oint', 'sgem', 'igem']) if (!S.released[k]) { S.released[k] = true; if (S.relZ) delete S.relZ[k]; P.applyRelease(k, true); } P.note('rotators', 'good', 'Piriformis and the conjoint tendon released close to the trochanter.'); } },
      { label: 'Release upper half of QF', hidden: S.released.qf || !!(S.relZ && S.relZ.qf), onClick: () => { const e = P.insExtent('qf'); S.relZ = S.relZ || {}; S.relFrac = S.relFrac || {}; S.relZ.qf = [(e[0] + e[1]) / 2, e[1] + 0.004]; S.relFrac.qf = 0.5; P.applyRelease('qf', true); P.note('rotators', 'warn', 'Upper half of quadratus femoris released: coagulate the medial circumflex branches.'); } },
      { label: 'Release obturator externus', hidden: S.released.oext, onClick: () => { S.released.oext = true; if (S.relZ) delete S.relZ.oext; P.applyRelease('oext', true); P.note('rotators', 'info', 'Obturator externus released from the trochanteric fossa: more of the inferior capsule and neck is exposed.'); } },
      { label: 'Tag released tendons', onClick: () => { const T = P.tagTargets(); for (const k of ['piri', 'conjoint', 'qf', 'oext']) if (T[k] && !S.tags[k]) { S.tags[k] = true; P.foldOverNerve(k); } setTimeout(() => P.drawTags(), 950); P.drawTags(); app.sound.play('click'); P.note('rotators', 'good', 'Stay sutures on the released tendons; they are folded back over the sciatic nerve to protect it.'); } }] }],
    enter: () => {
      app.limbEdit = true;
      app.drawTarget = { keys: ['piri', 'sgem', 'oint', 'igem', 'qf', 'gmed', 'gmin', 'sciatic', 'capsule', 'femur', 'gmax', 'vl', 'oext'], tools: BLADES, onStroke: (pts) => {
        if (app.rig.pose.rot < 15) P.warnOnce('slack', 'The hip is not internally rotated: the tendons are slack and lie over the sciatic nerve. Rotate 20–30° first.');
        P.doRelease(pts);
      } };
    },
    onTool: (it, d) => {
      if (it.id === 'needleholder') { const k = P.tryTag(tipB(d)); if (k) { P.note('rotators', 'good', `Stay suture on the ${k === 'conjoint' ? 'conjoint tendon' : k === 'piri' ? 'piriformis' : k === 'qf' ? 'quadratus femoris' : k === 'oext' ? 'obturator externus' : 'capsular flap'}${k !== 'capsule' ? ': folded back over the sciatic nerve' : ''}.`); P.pulseHeld(it, 0.5, 50); } }
      if (BLADES.includes(it.id)) P.bladeNearNerve(it, d); // live warning as the blade nears the sciatic nerve or the medial circumflex artery
    },
    toolLines: (it) => it.id === 'needleholder' ? [Object.keys(P.tagTargets()).length ? 'Touch a released tendon end to tag it' : 'Release a tendon first'] : null,
    canNext: () => S.released.piri && (S.released.oint || S.released.sgem || S.released.igem), blockMsg: 'Release piriformis and the conjoint tendon first.',
    reset: () => { for (const k of ROTATORS) { const U = P.mat(k); U.uRel.value = 0; U.uRelV.value.set(0, 0, 0); U.uRelZ.value.set(-10, 10); } S.released = {}; S.relZ = {}; S.relFrac = {}; for (const k of ['piri', 'conjoint', 'qf', 'oext']) delete S.tags[k]; P.drawTags(); app.tissueChanged(); },
  });

  // 6 ---------------------------------------------------------------
  steps.push({
    id: 'capsule', title: 'Posterior capsulotomy', eyebrow: 'Deep dissection', view: POST_VIEW(0.38),
    text: 'Open the posterior capsule as a flap, from the acetabular rim to the base of the femoral neck, staying on bone. Tag the flap with a stay suture for the repair at the end. The femoral head shows through the opening.',
    instruments: ['Diathermy', 'Needle holder with stay suture'],
    hand: 'Draw on the pearly white capsule from the rim of the acetabulum to the neck. Then touch the edge of the flap with the needle holder: the stay suture holds it back.',
    how: 'Draw along the posterior capsule from the rim to the femoral neck, then tag the flap with the button.',
    errors: [['Capsulotomy too short', 'The hip will not dislocate without force: extend it to the rim and to the neck.'], ['Straying above the capsule', 'You cut into gluteus minimus; stay on the capsule.'], ['Flap not tagged', 'An untagged flap retracts and is hard to repair.']],
    controls: () => [{ type: 'buttons', items: [{ label: 'Tag the capsular flap', hidden: !S.capsule || S.tags.capsule, onClick: () => { S.tags.capsule = true; P.drawTags(); app.retract.capsuleFlap = 0.018; app.retract.apply(); P.note('capsule', 'good', 'Capsular flap tagged and held back.'); } }] }],
    enter: () => {
      app.drawTarget = { keys: ['capsule', 'sciatic', 'gmin', 'gmed', 'femur', 'hip', 'qf', 'oext'], tools: BLADES, onStroke: (pts) => {
        const cap = pts.filter(p => p.key === 'capsule'); if (cap.length < 4) { app.ui.toast('Draw on the posterior capsule.'); return; }
        const path = cap.map(p => p.rest); const { pts: sp, nrms } = P.pathFrom(cap, 0.003);
        S.capsule = sp; S.capsuleN = nrms; P.applyCapsuleCut();
        const fb = []; const len = P.pathLen(path);
        fb.push({ l: 'info', t: `Capsulotomy ${mm(len)} mm.` });
        fb.push(len < 0.025 ? { l: 'warn', t: 'Short capsulotomy: the hip will be hard to dislocate.' } : { l: 'good', t: 'Capsule opened from rim to neck; the femoral head is visible.' });
        if (pts.some(p => p.key === 'sciatic')) fb.push({ l: 'bad', t: 'Your cut crossed the sciatic nerve.' });
        if (pts.filter(p => p.key === 'gmin' || p.key === 'gmed').length > 2) fb.push({ l: 'warn', t: 'You strayed into gluteus minimus or medius above the capsule.' });
        fb.push({ l: 'info', t: 'Now tag the flap with the needle holder.' });
        P.setResult('capsule', fb);
      } };
    },
    onTool: (it, d) => { if (it.id === 'needleholder') { const k = P.tryTag(tipB(d)); if (k) { P.note('capsule', 'good', k === 'capsule' ? 'Capsular flap tagged and held back.' : 'Stay suture placed.'); P.pulseHeld(it, 0.5, 50); } } },
    canNext: () => !!S.capsule, blockMsg: 'Open the capsule first.',
    reset: () => { S.capsule = null; S.capsuleN = null; delete S.tags.capsule; P.drawTags(); setCutPath(app.cuts.capsule, []); app.retract.pulls.capsule = []; app.retract.capsuleFlap = 0; app.retract.apply(); },
  });

  // 7 ---------------------------------------------------------------
  steps.push({
    id: 'disloc', title: 'Dislocate the hip', eyebrow: 'Dislocation',
    view: () => S.dislocated ? FEM_VIEW(0.42) : POST_VIEW(0.46),
    text: 'Dislocate posteriorly with gentle flexion, adduction and internal rotation. If it does not come out easily, release more capsule or tendon rather than force it: a twisting force on the leg can fracture the femur, especially in soft bone. The ligamentum teres may need to be cut.',
    instruments: ['Your hands', 'Bone hook (not modelled)'],
    hand: 'Grab the knee and the foot (or the foot alone). Bend the knee to about 90° (foot back toward the buttock), flex the hip past 50° (foot and knee up toward the head), adduct it and internally rotate past 40° (lift the foot toward the ceiling). You feel resistance at the limit; pulling hard against it is recorded as excessive force.',
    how: 'Flex past 50°, adduct and internally rotate past 40° with the sliders, or press "Dislocate".',
    errors: [['Forcing a tight hip', 'Release the rest of the posterior capsule, the conjoint tendon or the tight gluteus maximus tendon first.'], ['Fast, jerky manoeuvre', 'Move slowly: a smooth movement lets you feel the head come over the rim.'], ['Ligamentum teres still holding the head', 'Divide it with a long knife or diathermy.']],
    controls: () => [...limbCtrls(), { type: 'buttons', items: [{ label: 'Dislocate', onClick: () => app.proc.legPreset('disloc') }, { label: 'Divide ligamentum teres', hidden: !(S.dislocated && S.head.teresIntact && !S.head.teresCut), onClick: () => { S.head.teresCut = true; P.updateTeres(); P.note('disloc', 'good', 'Ligamentum teres divided.'); } }] }],
    enter: () => { app.limbEdit = true; },
    tick: () => {
      if (S.dislocated || P.anim) return;
      const p = app.rig.pose;
      if (p.flex > 50 && p.rot > 40 && p.add > -5) {
        const freed = S.capsule && S.released.piri && (S.released.oint || S.released.sgem);
        if (!freed) { P.warnOnce('nofree', 'The hip will not come out. Open the capsule and release the rotators first; forcing it risks a fracture.'); return; }
        S.dislocated = true; S.head.teresIntact = Math.random() < 0.6; P.show(['teres'], false);
        const holding = app.vr && app.vr.hold.some(h => h && h.type === 'leg');
        const go = () => P.animatePose({ flex: 85, add: 10, rot: 88, knee: 90, shift: FEM_SHIFT.clone() }, 1.2, () => { P.applyView(P.steps[P.cur], true); });
        if (holding) P.animatePose({ shift: FEM_SHIFT.clone() }, 0.8, () => P.applyView(P.steps[P.cur], true)); else go();
        P.note('disloc', 'good', 'Hip dislocated posteriorly. With the hip internally rotated 90° and the tibia vertical, the femoral neck faces you.');
        if (S.head.teresIntact) P.note('disloc', 'info', 'The ligamentum teres is intact and still tethers the head: divide it (blade or diathermy on the band, or the button).');
        if (app.vr) for (const s of app.vr.slots) if (app.vr.hold[s.i]) s.pulse(1, 150);
      }
    },
    onTool: (it, d) => { if (toolOn(it, BLADES) && P.cutTeres(tipB(d))) P.pulseHeld(it, 0.5, 60); },
    canNext: () => S.dislocated, blockMsg: 'Dislocate the hip first.',
    reset: () => { S.dislocated = false; S.head.teresIntact = null; S.head.teresCut = false; P.updateTeres(); P.show(['teres'], true); app.rig.shift.set(0, 0, 0); app.rig.pose = { flex: 35, add: 8, rot: 25, knee: 45 }; app.poseDirty = true; },
  });

  // 8 ---------------------------------------------------------------
  steps.push({
    id: 'neck', title: 'Femoral neck osteotomy', eyebrow: 'Femur', view: FEM_VIEW(0.36),
    text: () => `Mark the cut with the neck guide: ${mm(S.targets.neckLevel)} mm above the lesser trochanter (your target; template ${mm(P.plan.cutLevel)} mm), running up to the saddle where the neck meets the greater trochanter – about ${P.plan.cutAngle}° to the shaft for this femur. Protect the soft tissues with retractors, cut in one plane, then cut down the medial wall of the trochanter without notching it.`,
    instruments: ['Neck cut guide', sawName('Oscillating saw'), 'Hohmann retractors'],
    hand: 'Hold the neck guide flat on the back of the neck, its edge on your cut line, and pull the trigger (hand tracking: hold it still for a second) to mark the line. Put a Hohmann behind the neck. Take the saw: the trigger runs it (hand tracking: it runs when the blade touches bone). Cut along the line in one plane until the neck is through. A bright teal line on the bone shows where the blade will cut; each pass leaves a red saw mark. You can cut in two limbs: a vertical cut down from the saddle and an oblique cut (e.g. 45°) up to meet it. Later, once the head is out, you can cut again lower to shorten the leg.',
    how: 'Set the level and angle, check the blade position on the neck, then cut.',
    errors: [['Cut too high', 'Calcar left above the stem shoulder impinges, or a collared stem sits proud and lengthens the leg: recut lower.'], ['Cut too low', 'You lose calcar support: a longer neck or a calcar-replacing stem may be needed.'], ['Saw into the greater trochanter', 'Stop at the saddle; finish the lateral part with the vertical cut.'], ['Cut tilted front-to-back', 'Keep the saw perpendicular to the neck in both planes.'], ['Incomplete cut', 'Do not lever the head off: complete the cut, or the calcar can crack.']],
    controls: () => [
      { type: 'slider', id: 'tgN2', label: 'Target above LT', min: 5, max: 20, step: 1, unit: 'mm', get: () => Math.round(S.targets.neckLevel * 1000), set: (v) => { S.targets.neckLevel = v / 1000; } },
      ...(S.neck.done ? [{ type: 'readout', items: [{ label: 'Cut above LT', value: mm(S.neck.level) + ' mm' }, { label: 'Angle to shaft', value: S.neck.angle + '°' }] }] : [
      { type: 'slider', id: 'nl', label: 'Level above LT', min: 0, max: 30, step: 1, unit: 'mm', get: () => S.neck.level * 1000, set: (v) => { S.neck.useHand = false; S.neck.level = v / 1000; P.placeSaw(); } },
      { type: 'slider', id: 'na', label: 'Angle to shaft', min: 25, max: 75, step: 1, unit: '°', get: () => S.neck.angle, set: (v) => { S.neck.useHand = false; S.neck.angle = v; P.placeSaw(); } },
      { type: 'buttons', items: [{ label: 'Cut the neck', primary: true, onClick: () => { if (!S.neck.done) { S.neck.useHand = false; P.finishNeckCut(true); } } }] }]),
    ],
    enter: () => { if (!S.neck.done) P.placeSaw(); },
    tick: () => { const v = !P.sawInHand() && !P.sawMarkOnly && !S.neck.done; for (const o of [P.sawObj, P.sawPlane]) if (o) o.visible = v; }, // one saw only: the panel one or the one you hold
    onTool: (it, d) => {
      if (it.id === 'neckguide') P.guideFrame(it, d);
      if (it.id === 'saw' && P.sawPass && !P._protWarned) { P._protWarned = true; if (!P.protectedNeck()) P.warnOnce('protect', 'No retractor protects the soft tissues behind the neck. Place a Hohmann around the neck before you saw: the sciatic nerve lies close behind it.'); }
    },
    toolLines: (it) => {
      if (it.id === 'neckguide' && P._guide) { const g = P._guide; return [`Level above LT ${mm(g.level)} mm (target ${mm(S.targets.neckLevel)})`, `Angle to shaft ${g.angle.toFixed(0)}° (plan ${P.plan.cutAngle}°)`, `Front-back tilt ${g.tilt.toFixed(0)}°`, g.nearNeck ? 'Trigger, or hold still: mark the line' : 'Bring the guide onto the neck']; }
      if (it.id === 'saw' && P.sawPass) return [`Cut ${Math.round(P.sawCoverage() * 100)}% through`, P.sawPass.thr >= 3 ? 'Through the far cortex: stop pushing' : 'Blade held in the cut: draw it back to take it out'];
      return null;
    },
    canNext: () => S.neck.done, blockMsg: 'Cut the femoral neck first.',
    reset: () => {
      Object.assign(S.neck, { done: false, hand: null, vertHand: null, complete: 0, useHand: false, mark: null, prev: [], kerfs: [] }); P._protWarned = false; P.sawPass = null; P._oblPass = null; P._vertPass = null;
      const U = P.mat('femur'); U.uNeckOn.value = 0; U.uKerfN.value = 0; U.uNkN.value = 0; P.face.visible = false; P.face2.visible = false; for (const f of P.prevFaces || []) f.visible = false;
      if (P.frag) { app.anat.group.remove(P.frag.mesh); app.patient.remove(P.frag.faces); P.frag = null; }
      Object.assign(S.head, { cut: false, removed: false, measured: 0 }); P.cork = null;
    },
  });

  // 9 ---------------------------------------------------------------
  steps.push({
    id: 'head', title: 'Remove the femoral head', eyebrow: 'Femur', view: FEM_VIEW(0.36),
    text: 'Screw the corkscrew into the centre of the cut surface, along the axis of the neck, and twist the head out. Divide the ligamentum teres if it is still attached. A bone skid under the head levers it out without tearing the soft tissues. Measure the head: it predicts the cup size.',
    instruments: ['Corkscrew', 'Bone skids', 'Scalpel', 'Head gauge'],
    hand: 'Put the corkscrew tip on the middle of the cut surface, in line with the neck. It goes in only as you turn it: twist your wrist about the shaft, or hold the trigger (hand tracking: push in with a twist); the bone stops a push alone. Once it is in 12 mm or more (20-30 mm holds best), pull it back: the head comes with it. Take the head off the corkscrew with your other hand (or put the corkscrew on the tray: the head is left there). Pass the head through the holes of the head gauge: its size is the smallest hole it goes through. If the neck is too long, cut it again lower with the saw.',
    how: 'Use the buttons: divide the ligamentum teres if needed, remove the head, measure it.',
    errors: [['Corkscrew off centre', 'It spins in the head or cuts out: start in the centre of the cut surface.'], ['Not deep enough', 'It pulls out of soft bone: screw in at least 2 cm.'], ['Incomplete neck cut', 'The head will not move: finish the cut with the saw instead of levering.'], ['Ligamentum teres intact', 'It tethers the head: divide it with a long knife.']],
    controls: () => [{ type: 'buttons', items: [
      { label: 'Divide ligamentum teres', hidden: !(S.head.teresIntact && !S.head.teresCut), onClick: () => { S.head.teresCut = true; P.updateTeres(); P.note('head', 'good', 'Ligamentum teres divided.'); } },
      { label: 'Remove the head for me', hidden: S.head.removed, primary: true, onClick: () => P.removeHeadForMe() },
      ...recutBtn()] }, ...headControls()],
    onTool: (it, d) => {
      if (it.id === 'corkscrew') P.corkscrew(it, d);
      if (toolOn(it, BLADES) && P.cutTeres(tipB(d))) P.pulseHeld(it, 0.5, 60);
    },
    toolLines: (it) => {
      if (it.id !== 'corkscrew' || S.head.removed) return null; const c = P.cork;
      if (!c || !c.entry) return ['Put the tip on the centre of the cut, in line with the neck'];
      return [`Depth ${mm(c.depth || 0)} mm (12 mm or more)`, `${mm(c.offC)} mm off centre · ${(c.offAx || 0).toFixed(0)}° off the neck axis`, c.depth >= 0.012 ? 'Pull it back: the head comes out' : 'Turn it to screw it in (twist, or trigger)'];
    },
    // a corkscrew let go of while it is in the head stays in it, and moves with the femur
    onDrop: (it) => { if (it.id === 'corkscrew' && P.cork && P.cork.entry && !S.head.removed && it.state === 'placed') { app.femurGroup.attach(it.obj); it.parentKind = 'femur'; } },
    onPick: (it) => { if (it.id === 'corkscrew' && P.cork) P.cork.dropped = true; }, // picked up again: from the head, or afresh
    canNext: () => S.head.removed, blockMsg: 'Remove the femoral head first.',
    reset: () => { Object.assign(S.head, { removed: false, measured: 0, tries: {} }); P.cork = null; if (P.frag) P.frag.held = null; P.specimenReset(); },
  });

  // 10 ---------------------------------------------------------------
  steps.push({
    id: 'aexpose', title: 'Expose the acetabulum', eyebrow: 'Acetabulum', view: ACET_VIEW,
    text: 'Lever the femur anteriorly. Place an anterior Hohmann over the anterior wall – tip on bone, close to the rim, because the femoral nerve and vessels lie in front; a posterior Hohmann on the ischium behind the posterior wall (sciatic nerve); an inferior retractor under the transverse ligament (obturator vessels); pins in the ilium above the rim (superior gluteal nerve and vessels). Excise the labrum, clear the pulvinar from the fossa and find the transverse acetabular ligament and the floor of the cotyloid fossa.',
    instruments: ['Hohmann retractors ×3', 'Steinmann pins ×2', 'Rongeur'],
    hand: 'Put each retractor tip on bone just outside the rim and let go. The coloured map shows how close you are to nerves and vessels: green safe, yellow caution, red danger. Then bite the labrum away all round with the rongeur and clear the fossa. Touch the transverse ligament with a fingertip.',
    how: 'Use the buttons to place the retractors, excise the labrum and clear the fossa. The map can be turned off.',
    errors: [['Anterior retractor in the red zone', 'In cadavers the femoral nerve is closest to the rim about 90° round from the line ASIS–acetabular centre (mean 16.6 mm; Yoshino, JBJS Am 2020). Keep the tip on bone, close to the rim, nearer the anterior inferior iliac spine (Shubert, J Arthroplasty 2015), and do not lever medially.'], ['Retractor tip off bone', 'It slips into the soft tissue: seat the tip firmly on bone.'], ['Posterior retractor too far posterior', 'It compresses the sciatic nerve, which lies closer in women and small patients: stay on the ischium close to the posterior wall.'], ['Labrum left', 'It hides the true rim and makes the cup look covered when it is not.']],
    controls: () => [{ type: 'buttons', items: [
      { label: `Safety map: ${G.uDangerOn.value ? 'on' : 'off'}`, onClick: () => { G.uDangerOn.value = G.uDangerOn.value ? 0 : 1; S.acet.mapOff = !G.uDangerOn.value; app.ui.render(); } },
      { label: `Small patient: ${S.small ? 'yes' : 'no'}`, onClick: () => { S.small = !S.small; G.uDangerScale.value = S.small ? 0.8 : 1; app.ui.render(); } },
      { label: 'Place retractors for me', onClick: () => P.placeRetractorsForMe() },
      { label: 'Excise labrum', hidden: S.acet.labrumOut, onClick: () => P.excise() },
      { label: 'Clear the fossa', hidden: S.acet.pulvinarOut, onClick: () => P.clearFossa(P.fossaPoint()) }] }],
    enter: () => {
      if (!P.danger) P.buildDanger(); P.buildPulvinar();
      G.uDangerOn.value = S.acet.mapOff ? 0 : 1; G.uDangerScale.value = S.small ? 0.8 : 1;
      if (!P.restoring && !S.acet.femurForward) P.animatePose({ flex: 30, add: 0, rot: 30, knee: 60, shift: ACET_SHIFT.clone().multiplyScalar(0.5) }, 0.9);
      app.tapTarget = { keys: ['tal'], onTap: (h) => { if (h.key === 'tal' && !S.acet.tal) { S.acet.tal = true; P.note('aexpose', 'good', 'Transverse acetabular ligament: its plane shows this patient\'s own acetabular version, and the cup rim should sit level with it.'); } } };
    },
    exit: () => { G.uDangerOn.value = 0; },
    onDrop: (it, tb) => { if (it.kind === 'hohmann' || it.kind === 'pin') P.seatRetractor(it, tb); },
    onPick: (it) => { if (it.kind === 'hohmann' || it.kind === 'pin') P.unseatRetractor(it); },
    onTool: (it, d) => {
      const t = tipB(d);
      if (it.id === 'rongeur' || toolOn(it, BLADES)) { if (P.biteLabrum(t)) P.pulseHeld(it, 0.4, 40); if (it.id === 'rongeur' && P.clearFossa(t)) P.pulseHeld(it, 0.4, 40); }
    },
    toolLines: (it) => {
      if (it.kind !== 'hohmann' && it.kind !== 'pin') return null;
      const I = app.instruments; const t = P.toBody(I.tipWorld(it)); const c = P.classifyRetractor(t); const dz = P.dangerAt(t) * 1000 * (S.small ? 0.8 : 1);
      return [`Position: ${c.pos}, ${c.out >= 0 ? mm(c.out) + ' mm outside' : mm(-c.out) + ' mm inside'} the rim`, dz < 900 ? `Nerve or major vessel: ${dz.toFixed(0)} mm (${dz < 10 ? 'RED' : dz < 15 ? 'yellow' : 'green'})` : 'Far from the rim'];
    },
    canNext: () => S.acet.labrumOut && Object.keys(S.acet.retr).length >= 2, blockMsg: 'Place at least two retractors and excise the labrum first.',
    reset: () => { S.acet.retr = {}; S.acet.bites = []; S.acet.bins = []; S.acet.labrumOut = false; S.acet.pulvinarOut = false; S.acet.tal = false; P.show(['labrum', 'pulvinar'], true); P.mat('labrum').uSphN.value = 0; P.updateExposure(); },
  });

  // 11 ---------------------------------------------------------------
  steps.push({
    id: 'ream', title: 'Ream the acetabulum', eyebrow: 'Acetabulum', view: () => ({ ...ACET_VIEW(), dist: 0.3 }),
    text: () => `Start with a reamer about 4–6 mm smaller than the head and medialise toward the floor of the fossa, then ream up 2 mm at a time in the final cup orientation (target ${S.targets.incl}° inclination, ${S.targets.antev}° anteversion). Stop at bleeding subchondral bone with intact anterior and posterior walls. Template: ${P.plan.cup} mm.`,
    instruments: [`${instName('reamer', 'Acetabular reamers')} (${cupRange()[0]}–${cupRange()[1]} mm)`, branded() ? 'Reamer driver (Stryker System 8)' : 'Power driver'],
    hand: 'Hold the reamer handle and trigger in one hand and close the other hand on the shaft to steer it (left hand over the shaft, right hand on the trigger). Put the dome in the acetabulum and pull the trigger (hand tracking: it runs while it touches bone). The bone stops the reamer: running, it cuts in slowly, so keep a steady push toward the floor first, then ream in your cup direction. The angles over the reamer (to the bed and in the sagittal plane) can be hidden from the wrist menu. The panel button asks the nurse for the next size.',
    how: 'Choose the reamer size, depth and orientation, then ream. Each ream removes bone you cannot put back.',
    errors: [['Medial wall breached', 'Stop medialising: the cup can migrate into the pelvis; graft the defect and use screws.'], ['Eccentric (superior or posterior) reaming', 'You thin one wall: re-centre the reamer on the floor and the transverse ligament.'], ['Anterior or posterior wall reamed away', 'Rim support is lost: accept a smaller cup or add screws; avoid more reaming that way.'], ['Jumping sizes', 'Go up 2 mm at a time so you can see where bone is being removed.']],
    controls: () => [
      { type: 'readout', items: [{ label: 'Reamer in hand', value: S.ream.size + ' mm' }, { label: 'Last reamed', value: S.reams.length ? S.reams[S.reams.length - 1].size + ' mm' : '–' }] },
      { type: 'buttons', items: [{ label: '− 2 mm', onClick: () => P.nextReamer(-2) }, { label: 'Next reamer +2 mm', primary: true, onClick: () => P.nextReamer(2) }] },
      { type: 'slider', id: 'rd', label: 'Medialise', min: -4, max: 14, step: 1, unit: 'mm', get: () => S.ream.depth * 1000, set: (v) => { S.ream.depth = v / 1000; P.placeReamer(); } },
      { type: 'slider', id: 'rsup', label: 'Superior shift', min: -6, max: 10, step: 1, unit: 'mm', get: () => S.ream.sup * 1000, set: (v) => { S.ream.sup = v / 1000; P.placeReamer(); } },
      { type: 'slider', id: 'ri', label: 'Inclination', min: 20, max: 70, step: 1, unit: '°', get: () => S.ream.incl, set: (v) => { S.ream.incl = v; P.placeReamer(); } },
      { type: 'slider', id: 'ra', label: 'Anteversion', min: -10, max: 40, step: 1, unit: '°', get: () => S.ream.antev, set: (v) => { S.ream.antev = v; P.placeReamer(); } },
      { type: 'buttons', items: [{ label: 'Ream', primary: true, onClick: () => P.doReam() }, { label: 'Undo last', onClick: () => P.undoReam() }, angleBtn()] },
    ],
    enter: () => { if (!P.restoring) P.animatePose({ flex: 30, add: 0, rot: 30, knee: 60, shift: ACET_SHIFT.clone() }, 0.6); if (!(app.vr && app.vr.active)) P.placeReamer(); },
    tick: () => { if (P.reamerObj) P.reamerObj.visible = !P.reamerInHand(); }, // one reamer only: the panel one or the one you hold
    onTool: (it, d) => { if (it.id === 'reamer') P.reamFrame(it, d); },
    toolLines: (it) => {
      if (it.id !== 'reamer') return null; const out = [`Size ${S.ream.size} mm`];
      if (S.floor != null && S.reams.length) out.push(`Floor left ${(S.floor * 1000).toFixed(1)} mm · walls A ${(S.walls.a * 1000).toFixed(1)} / P ${(S.walls.p * 1000).toFixed(1)} mm`);
      return out;
    },
    canNext: () => S.reams.length > 0, blockMsg: 'Ream the acetabulum first.',
    reset: () => { S.reams = []; P.updateSpheres(); },
  });

  // 12 ---------------------------------------------------------------
  steps.push({
    id: 'cup', title: 'Insert the cup', eyebrow: 'Acetabulum', view: () => ({ ...ACET_VIEW(), dist: 0.32 }),
    text: () => `Impact a press-fit cup 1–2 mm larger than the last reamer. Aim for ${S.targets.incl} ± ${S.targets.tol}° inclination and ${S.targets.antev} ± ${S.targets.tol}° anteversion relative to the pelvis, checking against the transverse ligament and the rim, not only the table. The ±10° range is Lewinnek's "safe zone" (JBJS Am 1978) – a guide, not a guarantee. Screws, if needed, go in the posterior quadrants only (Wasielewski quadrants, JBJS Am 1990).`,
    instruments: [`${instName('introducer', 'Cup introducer')} with alignment guide`, ...(branded() ? [`${SYS().cup.name} shell (${cupRange()[0]}–${cupRange()[1]} mm)`] : []), 'Mallet', 'Screwdriver with screw'],
    hand: 'Pick up the introducer (a second hand on its shaft steers it) and seat the cup in the reamed bed: bone stops the cup, and you feel it; line up the guide bar. Strike the end of the introducer with the mallet in your other hand (controllers: or press B / Y). If the cup is more than 5 mm off the reamed centre, the panel offers "Centre the cup and impact" or "Impact where it is". For a screw, pick up the screwdriver: the quadrants appear in the cup, green safe and red unsafe.',
    how: 'Set the targets, size and orientation, then impact. Add screws with the buttons.',
    errors: [['Inclination too high', 'Edge loading, wear and less cover: close the cup down, using the alignment guide and the transverse ligament as checks.'], ['Anteversion too low', 'After a posterior approach this invites posterior dislocation: open the cup more anteriorly, parallel to the transverse ligament.'], ['Cup proud (oversized)', 'More than 2 mm over the reamer risks a rim fracture and poor seating.'], ['Anterior screw', 'The external iliac and obturator vessels lie there: use the posterosuperior quadrant.']],
    controls: () => [
      { type: 'slider', id: 'tI', label: 'Target inclination', min: 30, max: 50, step: 1, unit: '°', get: () => S.targets.incl, set: (v) => { S.targets.incl = v; } },
      { type: 'slider', id: 'tA', label: 'Target anteversion', min: 5, max: 30, step: 1, unit: '°', get: () => S.targets.antev, set: (v) => { S.targets.antev = v; } },
      { type: 'slider', id: 'cs', label: 'Cup size', min: cupRange()[0], max: cupRange()[1], step: 2, unit: 'mm', get: () => S.cup.size, set: (v) => { if (S.cup.done) { P.resizeImpactedCup(v); return; } S.cup.size = v; P.placeCup(); app.instruments.rebuild('introducer'); } },
      { type: 'slider', id: 'ci', label: 'Inclination', min: 20, max: 70, step: 1, unit: '°', get: () => S.cup.incl, set: (v) => { if (S.cup.done) return; S.cup.incl = v; P.placeCup(); } },
      { type: 'slider', id: 'ca', label: 'Anteversion', min: -10, max: 40, step: 1, unit: '°', get: () => S.cup.antev, set: (v) => { if (S.cup.done) return; S.cup.antev = v; P.placeCup(); } },
      { type: 'buttons', items: [{ label: 'Impact cup', primary: !S.cup.done, hidden: S.cup.done || !!P.cupChoice, onClick: () => P.impactCupButton() },
        { label: 'Centre the cup and impact', primary: true, hidden: S.cup.done || !P.cupChoice, onClick: () => P.impactCupButton('centre') },
        { label: `Impact where it is (${P.cupChoice} mm off)`, hidden: S.cup.done || !P.cupChoice, onClick: () => P.impactCupButton('here') },
        { label: 'Screw: posterior-superior', hidden: !S.cup.done, onClick: () => P.addScrewQuadrant('posterior-superior') }, { label: 'Screw: posterior-inferior', hidden: !S.cup.done, onClick: () => P.addScrewQuadrant('posterior-inferior') },
        { label: 'Screw: anterior-superior', hidden: !S.cup.done, onClick: () => P.addScrewQuadrant('anterior-superior') },
        { label: app.inspect && app.inspect.open ? 'Put the pelvis back' : 'Take out the pelvis to see the screws', hidden: !S.cup.done, onClick: () => app.inspect.toggle() }, angleBtn()] },
    ],
    enter: () => {
      if (!P.restoring) P.animatePose({ flex: 30, add: 0, rot: 30, knee: 60, shift: ACET_SHIFT.clone() }, 0.6);
      P.cupChoice = null;
      if (!S.cup.done) { const last = S.reams[S.reams.length - 1]; if (last) { S.cup.size = last.size + 2; S.cup.incl = S.targets.incl; S.cup.antev = S.targets.antev; } app.instruments.rebuild('introducer'); }
      P.placeCup(); if (S.cup.done) P.showQuadrants(true);
    },
    exit: () => P.showQuadrants(false),
    tick: () => { if (P.cupObj && !S.cup.done) P.cupObj.visible = !P.cupOnIntroducer(); }, // one cup only: in the bed or on the introducer
    onTool: (it, d) => { if (it.id === 'introducer') P.cupFrame(it, d); if (it.id === 'screwdriver') P.screwFrame(it, d); },
    onStrike: (it, speed) => { if (it.id === 'introducer') return P.cupStrike(speed); app.ui.toast('Strike the end of the cup introducer.'); return { miss: true }; },
    toolLines: (it) => {
      if (it.id === 'introducer' && S.cup.hold) return [`Size ${S.cup.size} mm · ${mm(S.cup.hold.lateral)} mm from the reamed centre`, S.cup.seat ? `${Math.round(S.cup.seat * 100)}% seated` : 'Strike with the mallet to seat'];
      if (it.id === 'screwdriver' && S.cup.done) { const I = app.instruments; const q = P.screwQuadrant(P.dirToBody(I.axisWorld(it)).negate()); return [`Aiming at the ${q} quadrant`, q.startsWith('posterior') ? 'Safe' : 'UNSAFE: vessels']; }
      return null;
    },
    canNext: () => S.cup.done, blockMsg: 'Impact the cup first.',
    reset: () => { S.cup.done = false; S.cup.seat = 0; S.cup.off = null; P.cupChoice = null; S.cup.screws = []; S.cup.trialDone = false; if (P.screwObj) app.patient.remove(P.screwObj); P.showQuadrants(false); if (P.quadObj) { app.patient.remove(P.quadObj); P.quadObj = null; } app.instruments.rebuild('introducer'); },
  });

  // 13 ---------------------------------------------------------------
  steps.push({
    id: 'liner', title: 'Insert the liner', eyebrow: 'Acetabulum', view: () => ({ ...ACET_VIEW(), dist: 0.32 }),
    text: 'Wash and dry the inside of the shell, check that no soft tissue or screw head stands proud, then seat the liner square to the rim and impact it so that it locks.',
    instruments: [branded() ? SYS().cup.liner : 'Liner', 'Mallet and liner impactor'],
    hand: 'Place the liner in the shell, square to the rim, and strike it with the mallet (controllers: or press B / Y).',
    how: 'Press "Seat liner".',
    errors: [['Liner tilted in the shell', 'It does not lock and can dissociate: take it out and seat it square.'], ['Soft tissue or a screw head under the liner', 'Clear the shell and countersink screws before impacting.']],
    controls: () => [{ type: 'buttons', items: [{ label: 'Seat liner', primary: true, hidden: S.liner.done, onClick: () => P.seatLiner(0) }] }],
    enter: () => { if (!P.restoring) P.animatePose({ flex: 30, add: 0, rot: 30, knee: 60, shift: ACET_SHIFT.clone() }, 0.6); P.placeCup(); },
    onTool: (it, d) => { if (it.id === 'liner') P.linerFrame(it, d); },
    onStrike: (it) => { if (it.id === 'liner') { P.linerStrike(); return { pitch: 0.8 }; } app.ui.toast('Strike the liner.'); return { miss: true }; },
    toolLines: (it) => it.id === 'liner' && S.liner.hold ? [`${mm(S.liner.hold.dist)} mm from the shell · ${S.liner.hold.tilt.toFixed(0)}° from square`] : null,
    canNext: () => S.liner.done, blockMsg: 'Seat the liner first.',
    reset: () => { S.liner.done = false; P.placeCup(); P.syncUsedInstruments(); },
  });

  // 14 ---------------------------------------------------------------
  const inFemPos = () => { const p = app.rig.pose; return S.dislocated && p.flex >= 60 && p.flex <= 110 && p.rot >= 70 && p.add >= -5; };
  steps.push({
    id: 'fempos', title: 'Position for femoral preparation', eyebrow: 'Femur', view: FEM_VIEW(0.42),
    text: 'Bring the femur up into the wound: hip flexed about 70–90°, slightly adducted and internally rotated about 90° so that the tibia is vertical. The tibia is your reference for stem version. A retractor under the neck lifts the proximal femur out of the wound.',
    instruments: ['Your hands', 'Bone skid or Hohmann under the neck'],
    hand: 'Grab the knee and the foot. Flex the hip, adduct it a little and internally rotate until the shin points straight up.',
    how: 'Use the sliders or the "Femur prep" leg button.',
    errors: [['Not enough internal rotation', 'The canal points away from you and broaches go in retroverted.'], ['Hip not flexed enough', 'The greater trochanter blocks access to the canal: you enter in varus.']],
    controls: () => [...limbCtrls(), { type: 'buttons', items: [{ label: 'Femur prep position', primary: true, onClick: () => P.legPreset('femur') }, ...recutBtn()] }],
    enter: () => { app.limbEdit = true; G.uDangerOn.value = 0; },
    tick: () => {
      if (!inFemPos() || P.anim) return;
      if (app.rig.shift.distanceTo(FEM_SHIFT) > 0.002) P.animatePose({ shift: FEM_SHIFT.clone() }, 0.6, () => P.applyView(P.steps[P.cur], false));
      if (!P.results.fempos) P.setResult('fempos', [{ l: 'good', t: `Femur delivered: flexion ${app.rig.pose.flex.toFixed(0)}°, internal rotation ${app.rig.pose.rot.toFixed(0)}°. The tibia is your version reference.` }]);
    },
    canNext: () => inFemPos(), blockMsg: 'Flex to 60–110°, internally rotate past 70° and keep slight adduction.',
  });

  // 15 ---------------------------------------------------------------
  steps.push({
    id: 'box', title: 'Box chisel', eyebrow: 'Femur', view: FEM_VIEW(0.36),
    text: 'Remove the lateral neck remnant at the piriformis fossa with the box chisel, against the greater trochanter and in line with the femoral shaft. A medial start pushes every later instrument into varus.',
    instruments: ['Box chisel', 'Mallet'],
    hand: 'Put the chisel on the lateral part of the cut neck, against the trochanter, in line with the shaft: the green line is the canal axis, the line from your chisel turns orange or red when it is off-axis, and a see-through stem shows where the stem would end up. Hold the chisel with one hand and swing the mallet onto its end with the other (or press the trigger on the mallet hand, or B / Y): each blow drives it 2–4 mm deeper. The first blow starts the box where your chisel line meets the bone, in the direction you held it; from then on the bone holds the chisel in that track, so a shaking hand cannot move or tilt it. At about 20 mm, draw it straight back out: the box of bone comes out inside it. You can also let go of the chisel in the bone and strike it there.',
    how: 'Press "Use the box chisel".',
    errors: [['Entry too medial', 'The stem follows it into varus: start at the piriformis fossa, against the trochanter.'], ['Chisel tilted into varus', 'Line it up with the femoral shaft and the knee.'], ['Too deep', 'It undermines the trochanter and can fracture it: 2 cm is enough.']],
    controls: () => [{ type: 'buttons', items: [{ label: 'Use the box chisel', primary: !S.box.done, onClick: () => P.boxForMe() }] }],
    onTool: (it, d) => { if (it.id === 'boxchisel') P.chiselFrame(it, d); },
    onStrike: (it, sp) => { if (it.id === 'boxchisel') return P.chiselStrike(it, sp); app.ui.toast('Strike the box chisel.'); return { miss: true }; },
    onPick: (it) => { if (it.id === 'boxchisel' && S.box.engaged) P.poseChisel(it); },
    toolLines: (it) => it.id === 'boxchisel' ? P.chiselLines(it) : null,
    canNext: () => S.box.done, blockMsg: 'Use the box chisel first.',
    exit: () => { if (P.chGuide) { P.chGuide.g.visible = false; if (P.chGuide.stem) P.chGuide.stem.visible = false; } },
    reset: () => { Object.assign(S.box, { engaged: false, entry: null, depth: 0, done: false, out: false, pred: null }); for (const U of [P.mat('femur'), P.faceMat.userData.U, P.face2Mat.userData.U]) U.uBoxOn.value = 0; P.removePlug(); if (P.chGuide) P.chGuide.g.visible = false; },
  });

  // 16 ---------------------------------------------------------------
  steps.push({
    id: 'canal', title: 'Open the canal', eyebrow: 'Femur', view: FEM_VIEW(0.36),
    text: 'Open the medullary canal with the canal finder through the box cut, aiming down the femoral shaft toward the knee. It should drop into the canal without force; resistance means you are against the cortex.',
    instruments: ['Canal finder (T-handle awl)'],
    hand: 'Start in the box cut and push the canal finder down along the shaft, aiming at the knee. Where the tip first meets bone is the entry, in the direction you hold it; from then on it only slides in and out along that track, so a shaking hand cannot bend the hole. Draw it 15 mm back out to free it and redirect.',
    how: 'Press "Open the canal".',
    errors: [['Varus entry', 'Starting medially sends the awl into the lateral cortex: start laterally.'], ['Cortical perforation', 'Stop, withdraw and redirect along the canal; check with an X-ray.']],
    controls: () => [{ type: 'buttons', items: [{ label: 'Open the canal', primary: !S.canal.done, onClick: () => P.canalForMe() }] }],
    onTool: (it, d) => { if (it.id === 'awl') P.awlFrame(it, d); },
    toolLines: (it) => it.id === 'awl' ? P.awlLines() : null,
    canNext: () => S.canal.done, blockMsg: 'Open the canal first.',
    reset: () => { P.awlLock = null; Object.assign(S.canal, { entry: null, tip: null, depth: 0, dir: null, done: false, perf: false }); for (const U of [P.mat('femur'), P.faceMat.userData.U]) U.uCylOn.value = 0; },
  });

  // 17 ---------------------------------------------------------------
  steps.push({
    id: 'broach', title: 'Broach the femur', eyebrow: 'Femur', view: FEM_VIEW(0.4),
    text: () => `Broach up in sizes until the broach is axially and rotationally stable at the level of the neck cut. Keep it lateral (no varus) and set version against the tibia: target ${S.targets.version}° anteversion. Template: ${stemLabel(P.plan.stem)}.`,
    instruments: [branded() ? `${SYS().stem.name} broaches on handle (sizes ${SYS().stem.sizes[0]}–${SYS().stem.sizes[SYS().stem.sizes.length - 1]})` : 'Broaches on handle', 'Mallet'],
    hand: 'Put the broach into the canal, turn it to your version using the vertical tibia, and strike the handle with the mallet. Each blow drives it in until it grips. Ask for the next size on the panel and repeat. Stop when it no longer advances at the level of the cut.',
    how: 'Choose size, version, varus/valgus and entry point, then mallet the broach in. Go up a size until it grips at the level of the cut.',
    errors: [['Varus broach', 'From a medial entry: go back and lateralise with the box chisel.'], ['Version off target', 'Use the tibia as your reference; low version adds to posterior instability.'], ['Broach stops proud', 'The canal is tight for this size: forcing it cracks the calcar. Check alignment or go down a size.'], ['Undersized broach', 'It sinks below the cut and rotates: go up a size.']],
    controls: () => [
      { type: 'slider', id: 'tV', label: 'Target anteversion', min: 5, max: 25, step: 1, unit: '°', get: () => S.targets.version, set: (v) => { S.targets.version = v; } },
      { type: 'slider', id: 'bs', label: 'Broach size', min: 1, max: stemSizes(), step: 1, unit: '', fmt: (v) => sizeLabel(v), get: () => S.broach.size, set: (v) => { S.broach.size = v; S.bh = null; app.instruments.rebuild('broach'); if (!(app.vr && app.vr.active)) P.placeBroach(false); } },
      { type: 'slider', id: 'bv', label: 'Anteversion', min: -10, max: 35, step: 1, unit: '°', get: () => S.broach.version, set: (v) => { S.broach.useHand = false; S.broach.version = v; P.placeBroach(false); } },
      { type: 'slider', id: 'bvv', label: 'Varus (+) / valgus', min: -6, max: 8, step: 1, unit: '°', get: () => S.broach.varus, set: (v) => { S.broach.useHand = false; S.broach.varus = v; P.placeBroach(false); } },
      { type: 'slider', id: 'bl', label: 'Entry: medial / lateral', min: -5, max: 5, step: 1, unit: 'mm', get: () => S.broach.lat * 1000, set: (v) => { S.broach.useHand = false; S.broach.lat = v / 1000; P.placeBroach(false); } },
      { type: 'buttons', items: [{ label: 'Mallet broach in', primary: true, onClick: () => { S.broach.useHand = false; P.placeBroach(true); } }, { label: 'Next size +1', onClick: () => { S.broach.size = Math.min(stemSizes(), S.broach.size + 1); S.bh = null; app.instruments.rebuild('broach'); app.ui.render(); } }] },
    ],
    enter: () => { if (!P.restoring && !inFemPos()) P.animatePose({ flex: 85, add: 10, rot: 88, knee: 90, shift: FEM_SHIFT.clone() }, 0.8); if (!(app.vr && app.vr.active)) P.placeBroach(!!S.broach.done); },
    onTool: (it, d) => { if (it.id === 'broach') P.broachFrame(it, d); },
    onStrike: (it, sp) => { if (it.id === 'broach') return P.broachStrike(it, sp); app.ui.toast('Strike the broach handle.'); return { miss: true }; },
    toolLines: (it) => {
      if (it.id !== 'broach') return null; const out = [`${stemLabel(S.broach.size)}${S.bh && S.bh.engaged ? ' · in the canal' : ''}`];
      if (S.broach.done && S.broach.toCut != null) out.push(`Shoulder ${S.broach.toCut >= 0 ? mm(S.broach.toCut) + ' mm above' : mm(-S.broach.toCut) + ' mm below'} the cut · ${mm(S.broach.belowGT || 0)} mm below the GT tip`);
      return out;
    },
    canNext: () => S.broach.done, blockMsg: 'Seat a broach first.',
    reset: () => { S.broach.done = false; S.broach.fit = null; S.broach.useHand = false; S.bh = null; P.mat('femur').uCavOn.value = 0; P.faceMat.userData.U.uCavOn.value = 0; },
  });

  // 18 ---------------------------------------------------------------
  steps.push({
    id: 'calcar', title: 'Plane the calcar (optional)', eyebrow: 'Femur', view: FEM_VIEW(0.36),
    text: 'If the calcar stands proud of the broach face, plane it flush with the calcar planer on the broach. Skip this step if it is already flush.',
    instruments: [instName('planer', 'Calcar planer')],
    hand: 'Touch the planer to the top of the broach; the trigger runs it (hand tracking: it runs on contact).',
    how: 'Press "Plane the calcar", or go to the next step.',
    errors: [['Planing without a seated broach', 'The planer has nothing to guide it: seat the broach first.'], ['Planing below the broach', 'You lower the stem seat and shorten the leg.']],
    controls: () => [{ type: 'buttons', items: [{ label: 'Plane the calcar', hidden: S.calcar.done, onClick: () => P.planeCalcar() }] }],
    onTool: (it, d) => {
      if (it.id !== 'planer' || S.calcar.done || !S.broach.done) return;
      const sh = new THREE.Vector3(S.broach.sz.w0 + S.broach.sz.F, 0, 0).applyMatrix4(S.broach.M).applyMatrix4(app.rig.Mfem);
      if (tipB(d).distanceTo(sh) < 0.015 && (d.trigger || d.isHand)) P.planeCalcar();
    },
    canNext: () => true,
  });

  // 19 ---------------------------------------------------------------
  steps.push({
    id: 'trial', title: 'Trial reduction and stability', eyebrow: 'Testing', view: { zone: 'acet', dir: [-0.8, 0.45, -0.3], ab: [0.05, 0.04, 0.03], cam: 'acet', dist: 0.48 },
    text: 'Put a trial head on the broach trunnion and reduce: traction, lift the head over the posterior rim, then bring the leg out of internal rotation. Check leg length and offset, then test stability: posteriorly at 90° flexion with adduction and internal rotation, anteriorly in extension with external rotation, the shuck test (pull along the femur) and leg length against the other side. Look for impingement before dislocation. If it will not reduce, "How to fix" gives the reason with numbers and "Fix it here" takes you to the step to correct.',
    instruments: [branded() ? `${SYS().heads.name} trial heads and trial necks` : 'Trial heads', 'Broach as trial stem'],
    hand: 'Let go of the trial head on the trunnion. Choose neck offset and head length on the panel. Reduce by hand: grab the knee and foot, pull along the leg (traction), then bring it down out of internal rotation into extension – the head drops in with a clunk. Then move the leg yourself to test stability, or use the test buttons.',
    how: 'Choose the neck, the head material (some ceramic heads come in other lengths) and the head length, put the trial head on, reduce, then run the tests.',
    errors: [['Leg too long', 'Choose a shorter head or cut the neck lower; lengthening over 10 mm stretches the sciatic nerve.'], ['Posterior instability', 'Check cup and stem anteversion, offset, and remove posterior osteophytes; consider a larger head.'], ['Impingement before dislocation', 'Remove the bone or osteophyte that impinges, or correct component position.']],
    controls: () => [
      { type: 'choice', id: 'off', label: 'Neck', options: necks().map(n => n.short || n.name), get: () => neckIdx(S.trial.high), set: (i) => { if (!neckOk(i, S.broach.size)) { app.ui.toast(`${necks()[i].name} is not made in ${stemLabel(S.broach.size)}.`); return; } S.trial.high = i; P.reduceTrial(false); } },
      // the final head material is chosen before the trial: some ceramic heads come in other lengths (the trial list follows it)
      ...(headMats().length > 1 ? [{ type: 'choice', id: 'hm', label: 'Head material', options: headMats().map(m => m.short || m.name), get: () => S.trial.headMat | 0, set: (i) => {
        S.trial.headMat = i; setHeadMat(i); const was = S.trial.headLen; S.trial.headLen = snapHead(S.trial.headD, was);
        if (Math.abs(S.trial.headLen - was) > 1e-5) app.ui.toast(`${headMats()[i].name} ${S.trial.headD} mm heads are not made in ${headLabel(was)}: using ${headLabel(S.trial.headLen)}.`);
        app.instruments.rebuild('headfinal'); if (S.fin.head) P.showFinalStem(); P.reduceTrial(false);
      } }] : []),
      { type: 'choice', id: 'hl', label: 'Head length', options: headOffsets(S.trial.headD).map(headLabel), get: () => nearestIdx(headOffsets(S.trial.headD), S.trial.headLen), set: (i) => { S.trial.headLen = headOffsets(S.trial.headD)[i]; P.reduceTrial(false); } },
      { type: 'choice', id: 'hd', label: 'Head diameter', options: headDiams().map(String), get: () => headDiams().indexOf(S.trial.headD), set: (i) => { const d = headDiams()[i]; if (!headFits(d, S.cup.size)) { app.ui.toast(`${headFitMsg(d)}.`); return; } S.trial.headD = d; S.trial.headLen = snapHead(d, S.trial.headLen); app.instruments.rebuild('trialhead'); app.instruments.rebuild('headfinal'); P.reduceTrial(false); } },
      { type: 'buttons', items: [
        { label: 'Put trial head on', hidden: S.trial.onTrunnion, onClick: () => { S.trial.onTrunnion = true; P.reduceTrial(false); P.syncUsedInstruments(); } },
        { label: 'Reduce', primary: !S.trial.reduced, hidden: S.trial.reduced, onClick: () => P.reduceTrial(true) },
        { label: 'Posterior test', hidden: !S.trial.reduced, onClick: () => P.stabilityTest('post') }, { label: 'Anterior test', hidden: !S.trial.reduced, onClick: () => P.stabilityTest('ant') },
        { label: 'Shuck test', hidden: !S.trial.reduced, onClick: () => P.shuckTest() }, { label: 'Leg length vs other side', hidden: !S.trial.reduced, onClick: () => P.legLengthTest() },
        { label: 'Dislocate', hidden: !S.trial.reduced, onClick: () => { P.dislocateTrial(); app.ui.render(); } }] },
      ...(S.trial.reduced ? limbCtrls() : []),
    ],
    enter: () => {
      app.limbEdit = true; P._armed = app.rig.pose.rot > 45; const I = app.instruments; const b = I.byId.broach; if (b && !b.held && b.state !== 'tray') I.home(b, false);
      if (S.broach.done && !S.fin.stem) P.reduceTrial(false);
    },
    onDrop: (it) => { if (it.id === 'trialhead' && !S.trial.onTrunnion && S.broach.done) { if (P.headOnTrunnion(it)) { S.trial.onTrunnion = true; P.reduceTrial(false); P.syncUsedInstruments(); P.note('trial', 'info', 'Trial head on the trunnion. Now reduce by hand.'); app.ui.render(); } else app.ui.toast('Let go of the trial head on the broach trunnion.'); } },
    legMoved: (info) => P.reduceByHand(info),
    canNext: () => S.trial.reduced, blockMsg: 'Reduce the trial first.',
    reset: () => { if (S.trial.reduced) P.dislocateTrial(); S.trial.onTrunnion = false; S.stab = {}; P.reduceTrial(false); P.syncUsedInstruments(); },
  });

  // 20 ---------------------------------------------------------------
  steps.push({
    id: 'final', title: 'Final implants', eyebrow: 'Implants', view: () => S.fin.reduced ? { zone: 'acet', dir: [-0.8, 0.45, -0.3], ab: [0.05, 0.04, 0.03], cam: 'acet', dist: 0.48 } : FEM_VIEW(0.4),
    text: 'Dislocate, remove the trial head and broach, and insert the final stem in the same position and version. Clean and dry the trunnion, impact the final head, reduce and repeat the stability tests.',
    instruments: [branded() ? `${SYS().stem.name} stem and stem impactor` : 'Final stem and stem impactor', branded() ? `${SYS().heads.name} head` : 'Final head', 'Mallet'],
    hand: 'Pick up the final stem, put it into the broached canal and strike it home with the mallet. Let go of the head on the trunnion and strike it once. Then reduce by hand and test the stability again.',
    how: 'Use the buttons in order: insert the stem, impact the head, reduce.',
    errors: [['Stem in a different version from the broach', 'It cannot follow the broached track: it fractures the calcar or sits proud.'], ['Head not impacted', 'A loose taper corrodes and can dissociate: give one firm blow.'], ['Debris on the trunnion', 'Clean and dry it before the head goes on.']],
    controls: () => [{ type: 'buttons', items: [
      { label: 'Insert final stem', hidden: S.fin.stem, primary: !S.fin.stem, onClick: () => P.seatFinalStem() },
      { label: 'Impact final head', hidden: !S.fin.stem || S.fin.head, primary: S.fin.stem && !S.fin.head, onClick: () => { S.fin.head = true; P.showFinalStem(); P.syncUsedInstruments(); P.note('final', 'good', 'Final head impacted on a clean, dry trunnion.'); app.ui.render(); } },
      { label: 'Reduce', hidden: !S.fin.head || S.fin.reduced, primary: S.fin.head && !S.fin.reduced, onClick: () => P.reduceFinal(false) },
      { label: 'Posterior test', hidden: !S.fin.reduced, onClick: () => P.stabilityTest('post') }, { label: 'Anterior test', hidden: !S.fin.reduced, onClick: () => P.stabilityTest('ant') }] },
      ...(S.fin.reduced ? limbCtrls() : [])],
    enter: () => {
      app.limbEdit = true;
      if (S.trial.reduced && !S.fin.reduced && !P.restoring) { P.dislocateTrial(); }
      if (S.fin.stem) P.showFinalStem();
    },
    onDrop: (it) => {
      if (it.id === 'headfinal' && S.fin.stem && !S.fin.head) { if (P.headOnTrunnion(it)) { S.fin.headOn = true; P.note('final', 'info', 'Head on the trunnion: strike it once to lock the taper.'); } else app.ui.toast('Let go of the head on the stem trunnion.'); }
    },
    onStrike: (it, sp) => {
      if (it.id === 'stemfinal') return P.stemFinalStrike(it, sp);
      else if (it.id === 'headfinal' && S.fin.stem) { if (P.headOnTrunnion(it)) { S.fin.head = true; P.showFinalStem(); P.syncUsedInstruments(); P.note('final', 'good', 'Final head impacted on a clean, dry trunnion.'); app.ui.render(); } else app.ui.toast('Put the head on the trunnion before you strike it.'); }
      else app.ui.toast('Strike the stem impactor or the head.');
    },
    legMoved: () => { if (S.fin.head && !S.fin.reduced && app.rig.pose.flex < 55 && app.rig.pose.rot < 40) { P.reduceFinal(true); P.pulseAll(0.9, 120); } if (S.fin.reduced) P.liveStability(); },
    canNext: () => S.fin.reduced, blockMsg: 'Insert the final stem and head and reduce first.',
    reset: () => { S.fin = { stem: false, stemSeat: 0, head: false, headSeat: 0, reduced: false }; if (P.stemObj) { app.femurGroup.remove(P.stemObj); P.stemObj = null; } P.syncUsedInstruments(); },
  });

  // 21 ---------------------------------------------------------------
  steps.push({
    id: 'close', title: 'Repair and closure', eyebrow: 'Closure', view: () => S.repaired ? { cam: 'gt', dist: 0.5 } : POST_VIEW(0.42),
    text: 'Repair the posterior capsule and the short external rotators to the greater trochanter through drill holes, using the stay sutures. In a meta-analysis, dislocation after the posterior approach was 0.49% with this repair and 4.46% without it (Kwon, Clin Orthop Relat Res 2006). Then close the fascia lata, the fat and the skin in layers.',
    instruments: ['Needle holder', 'Sutures'],
    hand: 'Remove the Charnley retractor (put it back on the tray). Touch the back of the greater trochanter with the needle holder: the tagged capsule and tendons are tied to it. Then draw with the needle holder along the fascia, then the fat, then the skin to close each layer.',
    how: 'Use the buttons in order, or draw along each layer to close it.',
    errors: [['No posterior repair', 'Dislocation is several times more common without it: repair the capsule and rotators.'], ['Closing out of order', 'Close deep to superficial: fascia, then fat, then skin.'], ['Charnley left in', 'Take it out before you close.']],
    controls: () => [{ type: 'buttons', items: [
      { label: 'Remove Charnley', hidden: !app.retract.charnley.placed, onClick: () => { app.instruments.unseat(app.instruments.byId.charnley); app.instruments.home(app.instruments.byId.charnley); app.ui.render(); } },
      { label: 'Repair to trochanter', hidden: S.repaired, primary: !S.repaired, onClick: () => { P.repairToTrochanter(false); app.ui.render(); } },
      { label: 'Close fascia', hidden: !!S.closed.fascia, onClick: () => { P.closeLayer('fascia'); app.ui.render(); } },
      { label: 'Close fat', hidden: !!S.closed.fat || !S.fat, onClick: () => { P.closeLayer('fat'); app.ui.render(); } },
      { label: 'Close skin', hidden: !!S.closed.skin, onClick: () => { P.closeLayer('skin'); app.ui.render(); } }] }],
    enter: () => {
      if (S.fin.reduced && !P.restoring) P.animatePose({ flex: 35, add: 8, rot: 20, knee: 45, shift: new THREE.Vector3() }, 0.8);
      app.drawTarget = { keys: ['flata', 'itb', 'gmax', 'fat', 'skin'], tools: ['needleholder'], onStroke: (pts) => {
        const c = {}; for (const p of pts) c[p.key] = (c[p.key] || 0) + 1;
        const fas = (c.flata || 0) + (c.itb || 0) + (c.gmax || 0);
        // the deepest open layer the stroke touched
        const key = fas >= 2 && !S.closed.fascia ? 'fascia' : (c.fat || 0) >= 2 && !S.closed.fat ? 'fat' : (c.skin || 0) >= 2 && !S.closed.skin ? 'skin' : null;
        if (!key) { app.ui.toast('Draw along the edges of the layer you want to close.'); return; }
        P.closeLayer(key, true); app.ui.render();
      } };
    },
    onTool: (it, d) => {
      if (it.id !== 'needleholder' || S.repaired) return;
      const gt = P.GT.clone().applyMatrix4(app.rig.Mfem).add(new THREE.Vector3(0, 0.012, -0.01));
      if (tipB(d).distanceTo(gt) < 0.025) { P.repairToTrochanter(true); P.pulseHeld(it, 0.6, 80); app.ui.render(); }
    },
    canNext: () => !!S.closed.skin, blockMsg: 'Close the wound first.',
    reset: () => { S.repaired = false; S.repairs = {}; S.closed = {}; for (const k of ROTATORS) if (S.released[k] || (S.relZ && S.relZ[k])) P.applyRelease(k, false); app.retract.capsuleFlap = S.tags.capsule ? 0.018 : 0.012; app.retract.apply(); if (P.walls) P.walls.visible = true; P.drawTags(); app.tissueChanged(); },
  });

  // 22 ---------------------------------------------------------------
  steps.push({
    id: 'report', title: 'Report and X-ray', eyebrow: 'End of case', view: { cam: 'gt', dist: 0.75 },
    text: 'The post-operative X-ray shows cup inclination and anteversion, stem position, leg length and offset. The report lists every warning and error, every restart, and – in test mode – all the feedback that was held back during the case.',
    instruments: [],
    hand: 'Read the X-ray and the report on the panel. Start a new case from the wrist menu.',
    how: 'Open the X-ray to see the report.',
    errors: [],
    controls: () => [{ type: 'buttons', items: [{ label: 'Open X-ray and report', primary: true, onClick: () => app.xray.open('post') }, { label: 'New practice case', onClick: () => app.session.newCase('practice') }, { label: 'New test case', onClick: () => app.session.newCase('test') }] }],
    enter: () => { if (!S.final && !P.restoring) P.finish(); },
  });

  return steps;
}
