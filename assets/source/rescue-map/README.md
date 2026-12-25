# Rescue map artwork

`gate-sheet.png` is the transparent 2×2 source sheet generated with ImageGen from the user's approved scrolling-road mockup on 2026-12-23. The exact generation brief is preserved in `prompt.txt`.

Cells: locked ivory gate, available orange gate, completed green gate, and an unused pair of green people. Only the three gate cells are packed. Numbers, centered locks, completion checks, notification badges and best-rescued labels remain runtime UI using the existing atlas and font components.

Run `npm run assets:pack` to mechanically crop/resample these sprites and bake a smooth road through every gate in level order using `src/ui/home/RescueRoadLayout.ts`, then rebuild the shared HUD atlas. Gates alternate right/left with one level at each broad side bend, matching the supplied progression-map reference. All segments share an upward tangent at their joins. Each road tile spans one complete wave so identical middle sections share an atlas rectangle. Generated intermediates are in `assets/raw/hud/`; the shipped atlas is in `public/assets/generated/`. The road is authored offline; runtime scrolling uses a cached texture and clipped hit areas.
