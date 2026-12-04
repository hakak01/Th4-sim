# Progress

## Done
- Anaesthesia screen over the torso: steel arch, clipped drape, IV stand, patient monitor (js/scene.js).
- Implant system picker (Menu): CORAIL + PINNACLE, ACCOLADE II + TRIDENT II, POLARSTEM + R3, Meril LATITUD, generic (js/systems.js).
- Brand names on instruments, plan card and implant sticker line in the final report.
- Published size tables used for CORAIL, PINNACLE, ACCOLADE II, TRIDENT II, POLARSTEM, R3.
- LATITUD: shell/liner/head table and sizes 0-10 from the Meril brochure (MH/BRC/HS/001 Rev-00).
- Head material chosen before the trial; trial head lengths follow it.
- Heads can have a smallest and a largest shell size.
- Automated full case runs clean for all five systems.
- Leg and foot bones (tibia, fibula, patella, 27 foot bones) from Frac-sim-vr, rigid with the tibia; the patella glides
  with the knee (turns 0.7 x knee angle, pulled onto the condyles; js/rig.js fitPatella). Shown in "Bones" and
  "See inside", listed in Structures > Bones, touch labels name each foot bone. No leg muscles, vessels or nerves.
- Token-saving setup: CLAUDE.md (file map, rules, session routine), docs/SPEC.md, .claude/settings.json and
  .rgignore keep assets/ out of reads and searches.
- Both merged into main (PR #2, 2026-12-04).
- Passthrough mode (js/passthrough.js): "Passthrough" button on the page (shown when the browser can start an
  `immersive-ar` session) starts a WebXR passthrough session. The floor, theatre lights and dark background are
  hidden; table, drapes, screen, tray and patient stay. Wrist menu "Passthrough" switches the theatre room back
  (an opaque dome, because three.js r160 clears to see-through in this kind of session). Normal VR is unchanged.
- In-hand hold (VR): an instrument picked up turns (0.15 s) into a fixed position in the hand (js/instruments.js
  HOLD, holdOffset). "Front" tools (marker, scalpel, diathermy, retractors, pins, needle holder, rongeur,
  screwdriver, neck guide, saw, skid, head gauge, reamer) point out of the front of the controller (its pointer
  ray). "Tail" tools (box chisel, canal finder, broach, calcar planer, final stem, cup introducer, corkscrew,
  mallet) have the handle in the fist and the shaft out of the little-finger end. Hand tracking: front = toward
  the fingers, tail = little-finger side. Charnley, heads and liner keep the angle they were picked up at.
- Broach and calcar planer lie over the trolley's push handle on the tray; a grab there now takes the instrument
  first (before, it moved the trolley).
- Leg by hand (VR), js/rig.js solveGrabMulti: one hand on the foot or shin can now bend the knee too (before, the
  knee was locked). The leg folds rather than straightens: pull the foot back → knee bends; push it toward the
  head → hip flexes with the knee kept bent; lift it → internal rotation. Straightening is stiffer but still
  follows the hand. Two hands (knee + foot): a small mismatch between the hands no longer counts as force on
  the leg (only their shared movement, plus half of the largest gap), so no false "Too much force" errors.
  Tested headless with simulated hands: bend knee → flex hip → IR dislocates the hip with one hand and with two.
  Merged into main (PR #6, 2026-12-04).

## Known limits
- Knee bends about one fixed axis: around 120° flexion there is a small gap between tibia and condyles.
- Patella ratio 0.7 x knee angle is an estimate, not from a measured study.
- Leg and foot bones not yet checked on a Quest 3 headset.
- In-hand hold only tested headless with simulated controllers and hands; the tilt and roll of each tool
  (e.g. saw blade upright, scalpel edge down) still to be checked on a Quest 3.
- Passthrough only tested headless with a faked session; not yet checked on a Quest 3 headset.
- In passthrough the table stands where it is in VR (in front of where you stood at start); it cannot yet be
  moved across the room to match a real table, only raised or lowered (Table − / Table +).
- Leg handling weights (one hand on the foot) tuned headless only; the feel still to be checked on a Quest 3.
- The automated full-case script is not in the repo; after the leg bones, only a step-by-step smoke test was run.

## Still estimated ("approx." in the menu)
- Stem width and thickness for every brand (shared canal-fit model).
- LATITUD stem length and offset, high-offset gain, head lengths other than +7.
- ACCOLADE II length below the neck cut (shoulder length minus 20 mm).
- R3 smallest shell for 32 and 36 mm heads; POLARSTEM head lengths by diameter.

## Next
- Get the LATITUD surgical technique / size table from Meril or Maxx Medical.
- Optional: Zimmer Biomet Taperloc, Exeter (cemented).
- Check passthrough on Quest 3; optional "place the table here" for passthrough.
- Check the leg and foot bones in VR; add the full-case test script to the repo (e.g. tools/).
- Check leg handling on Quest 3 (one hand on the foot, and knee + foot): if it feels too stiff or too loose,
  tune wBase / wBack in js/rig.js solveGrabMulti.
- Check reduction by hand (trial and final steps) with one hand on the foot: the knee now moves, so pulling
  for traction may straighten the knee before traction is felt; the guide says to use two hands.
- Optional: drag the leg with the mouse on a computer (left-drag on the leg would then not turn the camera).

Teaching model only. Not for clinical decisions. Product names belong to their owners (see CREDITS.txt).
