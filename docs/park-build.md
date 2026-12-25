# Build park

The approved amusement park replaces the active train story. Rescue puzzles and their ten authored boards remain unchanged. Old train save fields are retained without refunds or synthetic visitors.

## Player loop

A fresh save opens Puzzle 1 directly, with the existing rescue briefing. This first launch is persisted before opening the puzzle; subsequent launches open the park. Completing or exiting the puzzle returns to the park.

Rescue best-score improvements add permanent visitors. Build the Slide in two 6-gem parts (12 gems total). Each visitor independently earns Happiness at every completed attraction interaction, then returns through the manually rotated gate. Expanding the route adds stops and more Happiness per lap, with fewer gate visits per character over time. A newly operational attraction extends the route; unavailable plots are excluded.

All attraction construction uses gems. Prototype prices are 12, 30, 80, 180, 360, 650 and 1000 gems; Happiness earnings and feedback are separate from construction. These are authored tuning values, not a validated long-term economy. Ride order is slide, trampoline, teacups, Ferris wheel, bumper cars, swings and music stage. This implementation supplies the initial seven attractions; it does not author 500 quests or another 100 puzzle levels.

## Ownership

- `src/game/data/park.json`: geometry dimensions, queue/entry/exit, capacity, duration, payout, construction currency, total cost, sequential parts, per-part prices, population requirements, visual group IDs and preview aliases.
- `src/game/park/`: validated catalog, independent visitor simulation, spatial separation, navigation and ride behavior registry.
- `src/ui/home/park/`: retained 3D attraction cells, shared instanced humanoids, ride mechanics, pooled Happiness feedback, camera and input.
- `HomeBuild.ts`: simulation/presentation coordination, checkpointing and purchase success feedback.
- `BuildScreen.ts`: primary Rescue button and world-anchored Build marker. ParkConstructionPopup owns the station-inspired part preview, segmented progress, requirements and disabled price.
- `RescueSave.ts` / `parkSave.ts`: atomic debit/part completion, durable Happiness, migration, population derived from saved rescue bests.

Every visitor remains in the logical simulation. Rendering rejects offscreen people before posing/uploading; scene animation shares existing geometry and pose functions. No per-person scene meshes, extra scene render targets or postprocessing were added.

Happiness feedback uses pooled HUD-atlas sprites above the actual earning visitor: a short squash/pop and sparkle, a readable reward amount, then a flight into the wallet with an icon pulse and the existing throttled collection cue. Nearby simultaneous rewards combine visually. World origins follow camera movement; flights target the current HUD layout. Hidden/offscreen effects are discarded without affecting earnings, and reduced motion uses a brief stationary fade. Currency accounting remains entirely in the simulation/save path. Checks: `output/park-validation/happiness-fx-checks.json`, `happiness-animation-tests.log`, and the Happiness browser captures.

## Controls and persistence

Drag open ground to pan. Pinch to zoom; Ctrl/Command-wheel zooms on desktop. Ordinary wheel scroll pans. Tap the floating Build hammer (or the upcoming plot) to open construction. The primary Rescue button opens the puzzle map; its Back button returns to the park. Completed or exited puzzle sessions return automatically. Navigation tabs and the Gate button are removed; drag the physical rotor in the original door's forward direction to pass visitors. Tapping does not auto-turn it. Build and Rescue remain distinct modes.

Each construction part saves before its geometry animates. Only all-parts-complete attractions become operational after the reveal. The popup immediately quotes the next part; the last part plays a completion pulse and reveals the next plot. Previously built attractions remain visible; all later unbuilt plots and their shadows/hit areas are hidden. The camera is bounded to available plots, and visitor routes and the return divider use operational attractions. Happiness writes are batched at most once a second and flushed on navigation, puzzle entry, pagehide and background. Interrupted visual reveals restore the paid parts. Park schema v2 uses stable attraction keys. Original one-purchase parks migrate to fully built rides by identity, including a trampoline-only park that now offers Slide first; wallets, puzzle bests and legacy train fields are retained. A failed write retains pending income and exposes retry; simulation pauses to prevent unbounded unsaved earnings. A crash before the next checkpoint may lose that sub-second unsaved batch. Position/animation phase is session state and restarts at the park entrance on reload.

## Validation artifacts

See `output/park-validation/qa-inventory.md`, focused simulation/save/UI tests, browser captures, build log and source-integrity report. Desktop browser/CPU measurements are not physical phone measurements. Existing audio cues are reused for buttons, upgrades, reveal, Happiness and gate ticks; no new sound service was added.


Wheel door update (2026-12-24): the park now instantiates Everybody Through's unchanged `Gate`, `DoorTraffic`, `HandCrankDrive`, shared clay/decal batches and fall shader. It uses the stock manual door (no motor/flywheel), including sampled gearing, shaft speed limit, one-way stop, hub dead zone, wheel ticks and existing haptic/audio preferences. The radius is adapted to 2 world units and the long campaign facade is reduced to short joints; the door is oriented to meet the return lane. The original geometry, materials, collision solver and drive code remain shared. Ordinary walkers route around the ring, and the native traffic solver owns entry, pushing, exit, and fast-turn tumble/recovery. There are no scripted two-person batches or quarter-turn admission credits. See `output/park-validation/wheel-door-qa.md` for current acceptance evidence.


Ground/layout update (2026-12-25): Build reuses Everybody Through's beige `createFloor` material, lighting and camera elevation (54.587°), with an 18° yaw to expose the separator face. The full-height separator is built with the source `BarrierGeometry`/`ClayPaint`/contact shadows and derives its attachment from the actual gate facade joint. The wall and gate share the original clay/decal batches. The same divider data feeds navigation, avoiding a visual-only connection. Puzzle solid-arrow geometry replaces the orange chevrons; straight runs and right-angle junctions stay outside reserved plots, with a moving crossover in the free gap after the final operational attraction. Rescue's arrow layout and inset remain unchanged. Camera pan, zoom anchoring, top-plane picking and culling account for the rotated view. Validation: `output/park-validation/ground-qa.md`.

Junction refinement (2026-12-25): the park extends the original left facade before joining the long separator, preserving the source door's clean straight-to-curved wall connection. The copied `Gate` now supports optional independent facade lengths; existing defaults and wheel mechanics are unchanged. Navigation also avoids the extended connector. Type checking and 34 gate/park tests pass; all 127 operational route combinations keep their 1,717 straight signposted runs clear. Browser evidence: `output/park-validation/park-junction-closeup.png`. Source integrity: `output/park-validation/junction-source-integrity.json` (all 5,877 tracked source files unchanged).

Right facade and construction correction (2026-12-25): the native right wall now continues beyond the park camera's right edge, with matching original material, bevel, shadow and collision. Ordinary park navigation also avoids that extension. All seven construction prices use gems, retaining their numerical amounts; existing unlocks and Happiness balances remain intact. The new Happiness pop/flight animation is unchanged. Type checking and 35 focused save, Build UI, gate and simulation tests pass. Browser purchase verification debits 180 gems for the Ferris wheel without spending Happiness. Evidence: `output/park-validation/gems-and-right-wall-tests.log`, `gem-construction-enabled.png`, `park-right-wall-with-visitors.png`, and `gems-and-right-wall-source-integrity.json`.

Staged construction (2026-12-25): part counts are 2/3/4/5/5/5/5. Total gem prices remain 12/30/80/180/360/650/1000; Happiness is never spent. The bake-park-previews tool rasterizes the actual stage geometry offline into the HUD atlas, so the popup adds no live 3D preview pass. Construction FX use a fixed pool of 32 atlas sprites and existing upgrade/reveal audio plus device haptics. Independent stage groups preserve batching by material within each part and culling by attraction. Localization covers all 15 selectable languages; shipped CJK subsets include the new glyphs.

Run node tools/validate-park-construction.mjs with the local server on 5193 and a QA Chrome CDP endpoint on 9237 for a disposable-save acceptance run. Evidence is saved under output/park-construction-validation/. It exercises first-run park entry, map navigation, real solution playback, automatic return, affordability, paid-part reload, every configured stage, visitor routes and a small viewport. Device haptics and audible output still require a physical-device/listening pass.
