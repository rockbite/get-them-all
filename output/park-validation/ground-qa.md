# Park ground and divider refinement — 2026-12-25

## Acceptance inventory

- Separator touches the original gate facade without a gap; its geometry, height, paint and contact shadow match the original wall panels. Inspect the join at the gate and the longer middle/late divider.
- Puzzle-mode solid arrow glyphs replace the orange double chevrons. All marked lanes use straight runs with right-angle junctions, outside locked/operational plot footprints.
- Warm beige floor, color-managed through the source floor material and normal shared render pass. Match original lighting and camera elevation; slightly rotate the park view to reveal the separator face.
- Dynamic return connection works for 1–7 active attractions and stays in free gaps. Native manual wheel behavior remains intact.
- Validate pan, zoom/picking, Gate focus and portrait fit after the camera change. Check early, middle and seven-attraction park views.
- Reuse the running local server and an isolated test browser save. Verify the source project remains unchanged.

## Results

- TypeScript and production build passed (`ground-build.log`); existing bundle-size notice only.
- 17 focused park/gate simulation tests passed (`ground-simulation-tests.log`), including repeated circulation and 124-visitor all-attraction progression. All ten puzzle solutions still pass (`ground-puzzles.log`).
- All 127 nonempty active-attraction combinations produce only axis-aligned marker segments clear of attraction footprints and the divider. Numeric checks verify projection/picking round trips at the raised gate plane, screen-relative panning and zoom-anchor stability (`ground-layout-checks.json`).
- Browser captures show the connected gate/panel, original wall-face height and beige floor in the initial and Gate-focused views. The middle stage connects the last operational attraction to the return lane before the locked Ferris plot; the seven-attraction view retains a clear return corridor.
- An actual circular drag delivered 1.2566370614 radians of shaft travel, admitted three visitors, and left the camera fixed. Release speed returned to zero. No browser page errors during the early/middle/late checks. The 320×690 viewport also has no document overflow and keeps the complete gate and controls visible.
- Captures: `park-ground-early.png`, `park-ground-connected-gate.png`, `park-ground-middle.png`, `park-ground-ferris.png`, `park-ground-late.png`, `park-ground-small-portrait.png`. Panning remains necessary to see the entire expanding park, as intended.
- The original repository's HEAD/status and all 5,877 tracked hashes match the baseline (`ground-source-integrity.json`). Only the isolated QA save was staged; the user's save was not modified.
