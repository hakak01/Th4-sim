import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { loadAssets } from './assets.js';
import { G, makeCut, makeNoiseTexture } from './mats.js';
import { buildTheatre, buildTable, buildDrapes, buildScreen, buildPositioners, buildAnatomy, bodyToWorld, Picker } from './scene.js';
import { Rig, fitPatella } from './rig.js';
import { Procedure } from './proc.js';
import { UI } from './ui.js';
import { VRControls } from './vr.js';
import { XRay } from './xray.js';
import { Retraction } from './retract.js';
import { Instruments } from './instruments.js';
import { Structures } from './structures.js';
import { Session } from './session.js';
import { Labels } from './labels.js';
import { Sound } from './sound.js';
import { Inspector, BodyView } from './inspect.js';
import { Passthrough } from './passthrough.js';
import { StepStart } from './stepstart.js';
import { Shot } from './shot.js';

const $ = (id) => document.getElementById(id);
const app = window.app = {};

async function start() {
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(innerWidth, innerHeight);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.0;
  renderer.xr.enabled = true;
  $('stage').appendChild(renderer.domElement);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(42, innerWidth / innerHeight, 0.01, 30);
  camera.position.set(0.12, 1.62, 0.32);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(0.0, 1.12, -0.5); controls.enableDamping = true; controls.minDistance = 0.12; controls.maxDistance = 3;
  controls.update();
  buildTheatre(renderer, scene);
  G.uNoiseT.value = makeNoiseTexture();

  const assets = await loadAssets('assets/', (f, t) => { $('ldBar').style.width = (f * 100).toFixed(0) + '%'; $('ldTxt').textContent = t; });
  const tableH = 0.80;
  const b2w = bodyToWorld(tableH);
  const patient = new THREE.Group(); patient.matrixAutoUpdate = false; patient.matrix.copy(b2w); scene.add(patient);
  for (const f of [buildTable(tableH), buildDrapes(tableH), buildScreen(tableH)]) { f.userData.furniture = true; scene.add(f); }
  const cuts = { skin: makeCut(), fat: makeCut(), fascia: makeCut(), capsule: makeCut() };
  const anat = buildAnatomy(assets, cuts);
  patient.add(anat.group);
  const femurGroup = new THREE.Group(); femurGroup.matrixAutoUpdate = false; patient.add(femurGroup);
  const tibiaGroup = new THREE.Group(); tibiaGroup.matrixAutoUpdate = false; patient.add(tibiaGroup);
  const patellaGroup = new THREE.Group(); patellaGroup.matrixAutoUpdate = false; patient.add(patellaGroup);
  const rig = new Rig(assets.L);
  if (anat.items.patella) app.patFit = fitPatella(rig, assets.meshes.femur.geom, anat.items.patella.geometry);
  const picker = new Picker(anat.items, Object.keys(anat.items), femurGroup);
  Object.assign(picker.groups, { tibia: tibiaGroup, patella: patellaGroup });
  picker.attach(patient);

  Object.assign(app, { renderer, scene, camera, controls, assets, patient, b2w, anat, cuts, rig, picker, femurGroup, tibiaGroup, tableH });
  app.poseDirty = true;
  app.updatePose = () => {
    rig.update();
    G.uFem.value.copy(rig.Mfem); G.uTib.value.copy(rig.Mtib);
    femurGroup.matrix.copy(rig.Mfem); femurGroup.matrixWorldNeedsUpdate = true;
    tibiaGroup.matrix.copy(rig.Mtib); tibiaGroup.matrixWorldNeedsUpdate = true;
    patellaGroup.matrix.copy(rig.Mpat); patellaGroup.matrixWorldNeedsUpdate = true;
    if (anat.items.patella) { anat.items.patella.matrix.copy(rig.Mpat); anat.items.patella.matrixWorldNeedsUpdate = true; }
    picker.markAll();
    app.poseDirty = false;
  };
  app.tissueChanged = () => { picker.markAll(); };
  picker.onEnsure = (keys) => picker.ensure(keys, rig.Mfem, rig.Mtib);
  app.updatePose();
  picker.update(rig.Mfem, rig.Mtib);

  // smooth camera move to a body-frame point (desktop only)
  app.focus = (bodyPt, dist = 0.5, bodyDir) => {
    if (renderer.xr.isPresenting) return;
    patient.updateMatrixWorld(true); const t1 = bodyPt.clone().applyMatrix4(patient.matrixWorld);
    const dir = (bodyDir ? bodyDir.clone().transformDirection(patient.matrixWorld) : new THREE.Vector3(0.06, 0.82, 0.57)).normalize();
    const c1 = t1.clone().addScaledVector(dir, dist);
    const t0 = controls.target.clone(), c0 = camera.position.clone(); let k = 0;
    app.camAnim = (dt) => { k = Math.min(1, k + dt / 0.7); const e = k * k * (3 - 2 * k); controls.target.lerpVectors(t0, t1, e); camera.position.lerpVectors(c0, c1, e); if (k >= 1) app.camAnim = null; };
  };
  app.xray = new XRay(app);
  app.retract = new Retraction(app);
  app.session = new Session(app);
  app.structs = new Structures(app);
  app.proc = new Procedure(app);
  app.picker.extraDiscard = (key, rest) => (key === 'femur' && app.proc.removedFem(rest)) || (key === 'hip' && app.proc.S.reams.length > 0 && app.proc.reamedAt(rest));
  app.sound = new Sound(app);
  app.instruments = new Instruments(app);
  app.passthrough = new Passthrough(app);
  app.shot = new Shot(app);
  app.ui = new UI(app);
  app.vr = new VRControls(app);
  app.labels = new Labels(app);
  app.inspect = new Inspector(app);
  app.body = new BodyView(app);
  app.stepStart = new StepStart(app);
  app.proc.go(0);
  app.structs.apply();
  const ses = app.session;
  if (ses.startAt) app.stepStart.run(ses.startAt); // "Start at a step": earlier steps done to the plan
  if (!ses.testRun && !ses.fresh) {
    ses.showMenu(true);
    if (!ses.saved) { document.getElementById('mContinue').textContent = 'Start a practice case'; document.getElementById('mContinue').hidden = false; }
  }

  $('loading').hidden = true;
  addEventListener('resize', () => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); });
  const clock = new THREE.Clock();
  const TEST = new URLSearchParams(location.search).has('test');
  app.frame = () => {
    const dt = Math.min(clock.getDelta(), 0.05);
    G.uTime.value += dt;
    if (app.camAnim) app.camAnim(dt);
    if (!renderer.xr.isPresenting) controls.update();
    app.vr.tick(dt);
    app.labels.update(dt, app.vr.head());
    app.sound.tick();
    app.proc.tick(dt);
    if ((G.uTime.value * 4 | 0) !== app._legT) { app._legT = G.uTime.value * 4 | 0; app.ui.legBox(); }
    if (app.poseDirty) app.updatePose();
    picker.maybeUpdate(rig.Mfem, rig.Mtib);
    renderer.render(scene, camera);
  };
  if (TEST) { renderer.setPixelRatio(1); app.frame(); } else renderer.setAnimationLoop(app.frame);
}

start().catch((e) => { console.error(e); $('ldTxt').textContent = 'Could not start: ' + e.message; });
