# Posterior THA Trainer

A teaching simulator for a posterior-approach total hip replacement (right hip, patient in the lateral position).
It runs in a desktop browser (mouse) and on Meta Quest 3 in VR or passthrough (controllers or hand tracking, WebXR).
Plain ES modules, no build step. three.js r160 and three-mesh-bvh come from the jsDelivr CDN (import map in index.html).
Start: `index.html` → `js/main.js`. Hosted as static files (`netlify.toml`, `_headers`).

## Files in js/
- `main.js` – start-up: renderer, camera, loads assets, builds scene, creates every module, frame loop.
- `assets.js` – loads the anatomy bundle from assets/ (gzip + base64 text), `sampleVol` for bone distance volumes.
- `scene.js` – theatre, table, drapes, screen, anatomy meshes (`MESHDEF`, `NAMES`), `Picker` (CPU copy for ray picking).
- `mats.js` – tissue shaders: skinning to pelvis/femur/tibia, incisions, tendon release, bone cuts; global uniforms `G`.
- `deform.js` – soft-tissue deformation shared by shaders and picker: incisions, pulls, retraction handles, layer bits.
- `rig.js` – leg kinematics (hip flex/add/rot, knee, patella), grab solvers for moving the leg by hand.
- `proc.js` – the case: state, step flow, saving and restoring, final report (`Procedure`). Its methods for each
  part of the operation live in the files below and are added to `Procedure.prototype` at the end of proc.js:
  - `proc-plan.js` – templating plan and the canal-fit model (where a broach or stem comes to rest, cut prediction).
  - `proc-view.js` – camera framing, the clear zone, the open wound, the assistant's retractors.
  - `proc-incise.js` – incision paths, ideal skin incision, fat walls, skin/fascia/capsule cuts and their checks.
  - `proc-release.js` – release of the short rotators, QF and obturator externus; tagged tendons over the nerve.
  - `proc-neck.js` – neck osteotomy: saddle, cut plane, saw, cut faces.
  - `proc-acet.js` – acetabular exposure, reaming, cup.
  - `proc-femur.js` – broaching, trial and final reduction, leg length/offset feedback, impingement, stability.
- `steps.js` – the 22 steps: goal, instruments, VR and computer actions, errors, checks.
- `hand.js` – instruments used by hand (`HAND`, with a panel backup for computer use): frames, running feedback,
  the calls from held instruments, the leg (dislocation, reduction, stability). The actions for each part of the
  operation are in these files and are added to `HAND` at the end of hand.js:
  - `hand-soft.js` – skin marker landmarks, fat layer, stay sutures, repair and closure.
  - `hand-neck.js` – neck cut with the saw held in its kerf (kerf as wide as the blade's sweep, far-cortex break-through),
    two-limb cut, neck cut guide, the cut head.
  - `corkscrew.js` – head removal with the corkscrew: threads in as you turn it, held in its line, pull to extract.
  - `hand-acet.js` – acetabular retractors, labrum and pulvinar, reaming, cup and screws, liner.
  - `hand-femur.js` – box chisel, canal finder, broaching, calcar, final stem and head.
- `femtrack.js` – box chisel and canal finder by hand: aim from the steady hand, entry on the bone surface, held in their track.
- `head.js` – the removed femoral head as an object on the tray, the head gauge (40–58 mm holes), practice head sizes.
- `acetaim.js` – reamer and cup introducer: bone stop with vibration, slow reaming, second hand on the shaft, angle tag.
- `aimghost.js` – ghost lines and arcs showing the bed and sagittal angles of the reamer / cup introducer.
- `shot.js` – screenshot of the 3D view (button, P key, VR wrist menu).
- `fixes.js` – "Show ideal" ghosts, "How to fix", "Fix it here", salvage options in test mode.
- `implants.js` – stem, cup, reamer, saw and other meshes; femoral canal fit model.
- `systems.js` – implant systems (CORAIL/PINNACLE, ACCOLADE II/TRIDENT II, POLARSTEM/R3, LATITUD, generic) with sources.
- `instruments.js` – instruments you pick up, the tray, where they go when let go.
- `retract.js` – retraction state: Charnley, hand pulls, deep retraction.
- `structures.js` – names, groups and notes for structures; show/hide/see-through; bone landmarks for touch labels.
- `labels.js` – floating name labels with leader lines that never cover the anatomy.
- `ui.js` – page UI: step rail, step card, controls, drawing and tapping on the 3D view.
- `session.js` – practice/test mode, saving and continuing a case, main menu.
- `stepstart.js` – "Practise one step": a new case opened at any step, with every earlier step done to the plan.
- `inspect.js` – "Pelvis out" (screw quadrants) and "Body out" (whole model lifted off the bed).
- `xray.js` – simulated AP pelvis radiograph and the final report.
- `vr.js` – Quest 3 controls: grabbing, cutting, touching, wrist menu.
- `passthrough.js` – passthrough (mixed reality) mode: hides the theatre room in an `immersive-ar` session.
- `xrinput.js` – one hand slot per side (controller or hand tracking), smoothing, haptics.
- `panels.js` – canvas panels and tags shown in VR.
- `sound.js` – Web Audio sounds and vibration.

Other: `tools/legbones.mjs` (offline, Node) rebuilds the leg and foot bone file. `docs/` holds PROGRESS.md and SPEC.md.

## Conventions
- Body frame: metres, +X patient left, +Y posterior, +Z superior. The operated (right) side has X < 0.
- Anatomy keys (e.g. `femur`, `hip`, `piri`, `sciatic`) are listed in `MESHDEF`/`NAMES` (scene.js) and `S` (structures.js).
- Plain, simple English in UI text and comments. Product names stay as in systems.js (see CREDITS.txt).

## Rules for Claude
- Never read, open or search anything in `assets/`. The .txt files are huge one-line encoded data.
- Read only the file(s) a task needs. Use Grep to find a function first, then read just those lines.
- Big files (proc.js, hand.js, vr.js, steps.js): never read them whole.
- Keep new files under 500 lines; split by topic if a file grows past that.
- Do not change how the app works unless the task asks for it.

## Testing in a cloud session
- jsDelivr is blocked there. In Playwright, serve three@0.160.0 and three-mesh-bvh@0.7.8 from a local npm install
  with `page.route`, and serve the repo files with `page.route` too (starting a local web server was refused).
- `app` is on `window`: e.g. `app.proc.go(i)`, `app.ui.setView('bone')`, `app.rig.pose`, `app.body.show()`.

## Session routine
- Start: read CLAUDE.md, docs/PROGRESS.md and docs/SPEC.md only. Then read what the task needs.
- End: update docs/PROGRESS.md (and this file if files were added, removed or renamed), then commit them.
- Git: work on the session branch, open a pull request to `main`. After a merge, restart the branch from `main`.
