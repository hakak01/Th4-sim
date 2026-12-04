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

## Still estimated ("approx." in the menu)
- Stem width and thickness for every brand (shared canal-fit model).
- LATITUD stem length and offset, high-offset gain, head lengths other than +7.
- ACCOLADE II length below the neck cut (shoulder length minus 20 mm).
- R3 smallest shell for 32 and 36 mm heads; POLARSTEM head lengths by diameter.

## Next
- Get the LATITUD surgical technique / size table from Meril or Maxx Medical.
- Optional: Zimmer Biomet Taperloc, Exeter (cemented).

Teaching model only. Not for clinical decisions. Product names belong to their owners (see CREDITS.txt).
