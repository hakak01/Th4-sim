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
- Neck cut by hand (VR), js/hand.js sawFrame/holdSawInKerf: once the running blade enters bone, the kerf holds it.
  The saw stays in the plane of the cut it started (it can slide forward, back and sideways in that plane and sweep),
  so a shaking hand cannot tilt it or step the cut. It comes out when you draw it back out of the bone, or pull the
  hand clearly away (more than 3 cm off the plane or 25°). Releasing the trigger keeps it in the cut; a cut that
  is 90% through finishes. Any level, angle and front-back tilt is kept as cut.
- The cut changes the stem and the leg (js/proc.js): bone your cut removed no longer grips the broach
  (cutSkip in fitBroachFull); "shoulder to cut" is measured to your real (tilted) plane at the medial shoulder
  (shoulderToCut). After the cut the feedback says which stem size sits level with it and the leg length that gives
  with the planned neck and head (cutPrediction). A front-back tilt over 10° is reported. A collared stem (CORAIL KLA)
  stops with its collar on the calcar: if the broach sat below the cut and the calcar was not planed, the final stem
  stands that much prouder and the leg is longer (collarLift, stemM; used for the final reduction, the head
  position and the X-ray). The template ("Show ideal") still uses intact bone.
  Tested headless: a simulated hand shaking ±5 mm / ±6° every frame kept the blade exactly in the plane (0.0 mm,
  0.0°) through one continuous cut that finished at the aimed level and angle; full CORAIL case runs clean.
  The lock ends when the saw is put down (instruments.js drop).
- Box chisel and canal finder by hand (VR), js/femtrack.js: they start from your position and direction, then the bone
  holds them. Aim = the average of your hand over the last 0.25 s, so a shake or the jolt of the mallet blow does not
  tilt it. Entry = where that aim line meets bone (a chisel tip pushed into the bone or held up to 10 mm short still
  starts at the surface; the canal finder starts where its tip first meets bone that is still there, e.g. the floor
  of the box cut). After the first blow the chisel only goes in and out along its track (as before). After the first
  touch the canal finder is held in its track too: only its depth follows the hand, so the hole cannot bend. Draw it
  15 mm back out to free it; back in the same track (within 6°) carries on, a new direction from the same entry
  redirects (the new track replaces the old one; a perforation stays recorded).
  Tested headless with a simulated hand: first blow jolted 4 mm / 8° → box entry 0.2 mm and 0.3° from the steady aim;
  then ±5 mm / ±6° shaking every frame between 4 blows → chisel and box moved 0.000 mm / 0.000°. Canal finder pushed
  in 100 mm with the same shaking → entry 1 mm from the box floor point, direction 0.1° from the aim, hole and finder
  0.000 mm off the track; withdraw frees it, redirect works. Panel buttons unchanged.
  Merged into main (PR #8, 2026-12-05).
- Code split (2026-12-05), no change in behaviour: js/proc.js (1252 lines) → proc.js core + proc-plan, proc-view,
  proc-incise, proc-release, proc-neck, proc-acet, proc-femur; js/hand.js (1097 lines) → hand.js core + hand-soft,
  hand-neck, hand-acet, hand-femur. All under 300 lines. Methods were moved word for word by a parser-based script
  and are added to `Procedure.prototype` / `HAND` as before. Checked: ESLint finds no undefined names; in a headless
  browser the page loads with no script errors, `Procedure.prototype` has the same 264 methods with the same code, and
  a run through all 22 steps with the panel buttons gives the same final case state and feedback as before the split.
- Practise one step (js/stepstart.js): Menu > "Practise one step" – choose any of the 22 steps and press "Start at this
  step: Practice" or "…: Test". A new case opens at that step; every earlier step is done for you to the plan, using
  each step's own panel action, so the skin, fat, fascia, rotators, capsule, bones, leg position and case state are
  what a perfect run gives. Ideal choices: landmarks and incision as "for me"; internal rotation 25° for the rotator
  release, tendons tagged; capsule cut from the posterior-superior rim to the neck base and tagged; neck cut at the
  template level and angle; head removed and measured; retractors, labrum and fossa; reaming in 2 mm steps up to
  2 mm under the template cup, at the target angles, medialised to the floor (the centre nearest the plan that leaves
  a safe floor and walls and ≥ 70% bone cover); template cup; liner; box chisel and canal; broaching up to the
  template size at the target anteversion; calcar planed only if the broach sits below the cut; best trial neck and
  head, reduced and tested; final implants; repair and closure. The report notes "Case started at step N".
  URL form: `?new&mode=practice&start=<step id>`. Saved and restored like any case.
  Tested headless: starting at each of steps 2–22 gives "good" for every earlier step (no warnings) with CORAIL; a
  start at step 22 has no warnings with all five systems; a saved case restores at the same step; no script errors.

- Session 2026-12-05 (branch ccr-166f8ca1-0iy8tq), from user feedback after VR use:
  - VR tags: the instrument readout, touch name and leg tag no longer sit over the hand; they float in a row above
    the wound, facing you, the same size at any distance (js/labels.js hud).
  - Dislocation: muscles crossing the joint part cleanly into a pelvic and a femoral piece (sharper skinning weights
    while the hip is out, uniform uSharp in js/mats.js, mirrored in the picker) instead of stretching into strips.
  - Retractors: taking out the Charnley, or putting down a Langenbeck that held an edge, lets that edge fall back
    over 0.3 s (js/retract.js fallBack). Edges pulled by hand still stay until "Release pulls".
  - Fat hidden in Structures stays hidden in the acetabular and later steps (the fat walls followed the step only).
  - Screenshot: top-bar button, P key and VR wrist menu; saves a PNG of the 3D view (js/shot.js). In VR it is a
    16:9 picture from your head, without the wrist menu or panels.
  - Neck cut: a red-brown saw mark is left on the bone where the blade has cut and a teal line shows where the
    running blade is; the cut face shows cancellous bone. Two-limb cut: a vertical limb at the trochanter and an
    oblique limb meet (the cut is done when the two limbs cover the neck). The neck can be cut again lower in the
    later femoral steps (head to trial: by hand with the saw, or the "Re-cut the neck 2 mm lower" button); up to 3
    earlier cut planes are kept (js/proc-neck.js prevCuts, js/hand-neck.js).
  - Removed head (js/head.js): an object on the tray (a back strip was added to the tray). It comes off the
    corkscrew into your other hand, or onto the tray when the corkscrew goes back. Head gauge: a plate with holes
    40–58 mm; pass the head through: the smallest hole it passes (the next smaller one stops it, with a buzz) is its
    size. Panel backup: "Pass the head through the hole". Practice: set or randomise the head size (the pelvis does
    not change); its true size is told after measuring in practice mode only.
  - Reamer and cup introducer (js/acetaim.js): bone stops them (the dome cannot enter bone that has not been reamed;
    a knock on contact and a buzz that grows as you push). The running reamer cuts in about 2 mm/s (1 mm/s in the
    hard bone just under the surface) instead of following the hand. The cup stops on the reamed bed (press-fit is
    left to the mallet). A second hand closed on the shaft steers the line (left hand on the shaft, right hand on
    the handle and trigger). Angles float over the shaft: to the bed (coronal plane, seen from the foot), in the
    sagittal plane (seen from above as the patient lies on the side), and the cup inclination / anteversion they give;
    hide them with the wrist menu "Angles" or the step card button.
  Tested headless (simulated hands): reamer pushed 30 mm past the bone without power stops at the surface; running,
  it advances about 0.7–1 mm/s; cup stops on bone; head on tray, gauge passes/stops, save and restore keep the head.

- Angles on the reamer and cup introducer (2026-12-05, from user feedback):
  - Bigger angle panel in VR (js/acetaim.js drawAimTag): 22 cm wide (was 12 cm), "Bed" and "Sagittal" angles in large
    numbers (blue and orange, the colours of their lines), then the cup inclination / anteversion and the target.
  - Ghost lines (js/aimghost.js), drawn over the tissue from the centre of the reamer dome or the cup: the instrument
    line run on past the handle (white), the long axis of the bed toward the foot (grey dashed, the 0° line), the
    instrument seen from the foot with its arc and number ("Bed", blue), seen from above with its arc and number
    ("Sag", orange), and the planned cup line (green dashed, "Target"). In VR they follow the instrument in the hand; on
    a computer they sit on the reamer or cup set with the sliders (reaming and cup steps). Wrist menu "Angles" and the
    step card button "Hide angles and angle lines" hide both.
  Tested headless: no script errors; lines and numbers shown on the reaming and cup steps (computer), panel and lines
  shown with a simulated VR hand and hidden 0.12 s after it lets go.
- 2026-12-06 Cup step: the "Impact cup" button now impacts the cup at the angle the introducer holds it (in the hand
  or put down in the wound), not at the slider angles. Before, the cup jumped to the slider angles when the button was
  pressed. If the cup is more than 5 mm off the reamed centre the button asks you to centre it first (as the mallet
  does). With the introducer on the tray the sliders still set the angles. The cup centre still settles in the reamed
  bed (up to 5 mm from where it was held). `introducerCup` and `impactCupButton` in hand-acet.js.
  Tested headless: held, put down in the wound, and 8 mm off centre.
- 2026-12-06 Cup stops on bone (user feedback: the cup still went into the acetabular bone). Causes: (1) the stop
  treated the cup as the last reamer + 0.5 mm, so a cup 2 mm bigger sank into the bed before impaction; (2) on a
  computer the cup set with the panel was shown fully seated at the reamed centre before impaction (rim in bone);
  (3) only the cup's present position was checked, so a quick push could carry it past thin bone; (4) few check
  points on the dome. Now (js/acetaim.js): the cup stops where its full size first touches bone, coming in from
  where it was the frame before; each mallet blow lets a press-fit cup go deeper (stop radius shrinks with
  `S.cup.seat`) until it is seated; more check points, out to the rim (`CUP_RINGS`); the panel cup rests where it
  touches bone until impacted (`cupRest`, used in `placeCup`); the VR fine-adjust buttons stop it too
  (`afterNudge`). "Cup sits in the reamed bed" feedback now accepts up to 10 mm proud (an oversized cup rests a few
  mm proud before impaction: 54 mm cup in a 52 mm bed rests about 7–8 mm proud).
  Tested headless: pushed 25 mm past the bed, slowly or fast: 0 mm into bone when centred or tilted 20°; panel cup
  0 mm; after one blow it goes 3 mm deeper; reamer stop and "Practise one step" through to the box chisel unchanged.
- 2026-12-06 Cup size (user feedback: changing the cup size showed two cups side by side). Cause: on a computer the
  panel cup in the reamed bed and the cup on the introducer were two objects; with the introducer off the tray (in the
  hand or put down in the wound) both showed. Now only one cup shows: before impaction the bed cup is hidden while the
  introducer is off the tray (`cupOnIntroducer` in proc-acet.js, checked in `placeCup` and the cup step's `tick`),
  and the size slider resizes the cup on the introducer. After impaction the size slider (did nothing before) changes
  the impacted cup in the same bed and angles and gives new feedback (`resizeImpactedCup`); screws stay.
  Tested headless: introducer put down in the wound, size changed (one cup), impacted, size changed again.
- 2026-12-06 Reaming step in VR (user feedback: a reamer was already in the acetabulum and could not be held or
  started). Cause: that was the computer panel reamer (a picture only, `placeReamer`). It was skipped when the step
  started in VR, but stayed if the step started before entering VR (e.g. "Practise one step", a saved case). Now it is
  hidden in VR and while the reamer you can hold is off the tray (`reamerInHand` in proc-acet.js, checked in
  `placeReamer` and the ream step's `tick`); the reamer to hold is on the tray. "Next reamer" now also resizes the
  panel reamer (it kept the old size before). Tested headless with simulated VR (`app.vr.sim`), pick up / put back.
- 2026-12-06 Cup off the reamed centre (user feedback: the panel only said "centre the cup"). Now, when the cup on the
  introducer is more than 5 mm off the reamed centre ("Impact cup" or a mallet blow), the panel shows two buttons:
  "Centre the cup and impact" (moved to the reamed centre, angles kept, noted in the feedback) and "Impact where it is"
  (the cup stays where it is held: `S.cup.off`, saved with the case). An off-centre cup gets feedback (warn 5–8 mm,
  bad over 8 mm, with direction); coverage, leg length, offset and the X-ray use the real cup centre (`cupC`).
  Code: `impactCupButton(how)` and `offerCupChoice` in hand-acet.js, `placeCup` / `impactCup` in proc-acet.js.
  Tested headless: both choices, the mallet path, and every later step after an off-centre cup. Not yet on a Quest 3.

- 2026-12-06 Neck cut and head removal (user feedback after VR use):
  - No blade waiting at the neck: the computer panel saw and its teal plane are hidden in VR and while the saw you hold
    is off the tray (`sawInHand` in proc-neck.js, neck step `tick`), as was done for the reamer. With the saw on the
    tray on a computer they still show the slider cut. The teal line of the planned cut stays.
  - The saw cut is only where the blade has been. Before, each kerf was drawn across the whole plane (sideways without
    limit and back without limit), so a pass through the neck also showed a slot through the trochanter and the head.
    Now each kerf keeps, for every 1 mm across it, how far forward and back the blade (24 mm wide, 90 mm long) reached
    (`sweepKerf` in hand-neck.js, `prof` saved with the case; a float texture `KERF_T` / `setKerfRow` in mats.js). The
    slot and the red saw mark are drawn only there. The teal blade line is 24 mm wide (was 60 mm). Old saved kerfs are
    drawn 24 mm wide (`kerfProfFromExt`).
  - Far cortex: when 3 or more of the 5 teeth are out of the far side with cut bone right behind them, the hand feels
    one jolt and then the vibration almost goes and the saw note drops (sound.js `loop` with hard < 0 = running free);
    a toast and note say "Through the far cortex ... Stop pushing" and name what lies beyond (anterior neck: capsule,
    iliopsoas, femoral nerve and vessels; posterior: sciatic nerve), and the tag on the saw says so. If the whole blade
    front goes more than 10 mm past the bone: a red "Do not plunge" error.
  - The cut is where you make it. A single oblique cut that meets the trochanter more than 3 mm below the saddle no
    longer frees the head by itself (before, a vertical cut at the saddle was assumed): you are asked to cut a vertical
    limb down from the saddle, and the head is free once that limb has cut 85% of the bone between the saddle and the
    oblique cut (`vertOK`). The template cut meets the saddle (-1 mm), so a cut on the plan still needs one limb only.
    "Meets the trochanter N mm below the saddle" is now measured from the saddle itself.
  - Corkscrew (new file js/corkscrew.js): once its tip meets the cut head it holds its line and goes in only as you turn
    it (wrist twist about the shaft either way, or the trigger: 2 turns/s, 4 mm a turn; hand tracking: a push also
    drives it in at 8 mm/s). A push alone is stopped at the bone with a buzz and a hint "Turn the corkscrew". A click
    is felt each quarter turn. Pull back 4 mm or more: at 12 mm or deeper (and within 8 mm of the head centre, teres
    divided) the head comes out on it; too shallow or off centre and it pulls out (message each time); a tethering
    teres keeps it in the head with a message until divided. A corkscrew let go of in the head stays there and moves
    with the femur. Before, it went into the head freely and, unless turned, did nothing and said nothing.
  Tested headless: straight half pass gives a 24 mm slot on the neck only; full cut with sweeps frees the head and
  notches the trochanter only where the test swept into it; break-through at 14 mm and plunge error at 12 mm past the
  cortex; an oblique cut 9 mm below the saddle waits for the vertical limb, then frees the head; panel saw shown on a
  computer with the saw on the tray, hidden in VR (`app.vr.sim`) and when the saw is picked up; corkscrew: push only
  (1 mm, hint), shallow pull, teres message, extraction with the trigger and with wrist twist only (20 mm in 60 twists).
  Not yet checked on a Quest 3 (feel of the vibration drop and of turning the corkscrew).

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
- In this canal-fit model a press-fit stem grips 30–60 mm below the lesser trochanter, so a lower or higher cut
  does not by itself move a collarless stem: the leg changes through the stem size you choose to reach the cut
  (and through the collar on a collared stem). The saw lock is tested headless with a simulated shaking hand only.
- Only one canal-finder hole is shown: a redirect replaces the drawn hole with the new track. The box removes bone from
  4 mm above its entry down; on a steeply sloping part of the cut the box corners may leave a small ledge.
- Box chisel and canal finder locks tested headless only (simulated hand).
- "Practise one step" is in the page menu only, not yet in the VR wrist menu (choose the step before entering VR).
  The ideal capsule line and reaming centre were tuned on this one anatomy model.

- All of the 2026-12-05 changes were tested headless only; still to check on a Quest 3: tag row above the wound,
  feel of the bone stop and the reaming speed, two-hand reamer, angle tag size and place, head gauge in the hand.
- Angle panel size and ghost lines tested headless only; to check on a Quest 3 that they are easy to read and do not
  hide the wound.
- The two-hand hold steers the line only; the hand on the handle still sets where the reamer is.
- The removed head can show a tiny sliver of cut face at its edge (cut faces are limited to spheres round the piece).
- In the headless test browser, a page screenshot hangs once any instrument is picked up (also before these
  changes); use app.shot (reads the WebGL picture) for test pictures.

- Cup held 5–10 mm off the reamed centre can still let a thin ridge of bone (left between earlier reamer passes)
  up to about 1 mm into the cup: the ridges are narrower than the spacing of the check points.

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
- Check the saw lock on Quest 3: does the blade feel held in the cut; are 3 cm / 25° good release limits?
- Check the box chisel and canal finder on Quest 3: is 0.25 s of averaging right; is 15 mm a good pull-back to free
  the canal finder.
- Optional: give the broach and the final stem the same hold as the box chisel and canal finder (steady aim at the first
  blow, then held in the track). The broach already follows the prepared track within about 2° (trackAngles in hand.js),
  but its first position still comes from the raw hand pose at the first blow.
- Optional: "Practise one step" in the VR wrist menu.
- Optional: draw every canal-finder track, not only the last one, so a redirect shows the old hole too.

Teaching model only. Not for clinical decisions. Product names belong to their owners (see CREDITS.txt).
