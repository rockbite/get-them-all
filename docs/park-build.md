# Build park

The approved amusement park replaces the active train story. Rescue puzzles and their ten authored boards remain unchanged. Old train save fields are retained without refunds or synthetic visitors.

## Player loop

Rescue best-score improvements add permanent visitors. Build the trampoline with 12 gems. Each visitor independently earns Happiness at every completed attraction interaction, then returns through the manually rotated gate. Expanding the route adds stops and more Happiness per lap, with fewer gate visits per character over time. A newly operational attraction extends the route; unavailable plots are excluded.

Prototype construction prices after the first attraction are 30, 80, 180, 360, 650 and 1000 Happiness. These are authored tuning values, not a validated long-term economy. Ride order is trampoline, slide, teacups, Ferris wheel, bumper cars, swings and music stage. This implementation supplies the initial seven attractions; it does not author 500 quests or another 100 puzzle levels.

## Ownership

- `src/game/data/park.json`: geometry dimensions, queue/entry/exit, capacity, duration, payout, construction currency/cost.
- `src/game/park/`: validated catalog, independent visitor simulation, spatial separation, navigation and ride behavior registry.
- `src/ui/home/park/`: retained 3D attraction cells, shared instanced humanoids, ride mechanics, pooled Happiness feedback, camera and input.
- `HomeBuild.ts`: simulation/presentation coordination, checkpointing and purchase success feedback.
- `BuildScreen.ts`: existing Pixi/HudKit controls, disabled construction price and Gate camera control.
- `RescueSave.ts` / `parkSave.ts`: atomic debit/unlock, durable Happiness, migration, population derived from saved rescue bests.

Every visitor remains in the logical simulation. Rendering rejects offscreen people before posing/uploading; scene animation shares existing geometry and pose functions. No per-person scene meshes, extra scene render targets or postprocessing were added.

## Controls and persistence

Drag open ground to pan. Pinch to zoom; Ctrl/Command-wheel zooms on desktop. Ordinary wheel scroll pans. Tap an attraction or its construction title to focus it. Gate recenters the camera; drag the physical rotor in the original door's forward direction to pass visitors. Tapping does not auto-turn it. Build and Rescue remain distinct modes.

Construction saves before revealing its completed geometry. Happiness writes are batched at most once a second and flushed on navigation, puzzle entry, pagehide and background. Interrupted visual reveals restore the saved attraction. A failed write retains pending income and exposes retry; simulation pauses to prevent unbounded unsaved earnings. A crash before the next checkpoint may lose that sub-second unsaved batch. Position/animation phase is session state and restarts at the park entrance on reload.

## Validation artifacts

See `output/park-validation/qa-inventory.md`, focused simulation/save/UI tests, browser captures, build log and source-integrity report. Desktop browser/CPU measurements are not physical phone measurements. Existing audio cues are reused for buttons, upgrades, reveal, Happiness and gate ticks; no new sound service was added.


Wheel door update (2026-12-24): the park now instantiates Everybody Through's unchanged `Gate`, `DoorTraffic`, `HandCrankDrive`, shared clay/decal batches and fall shader. It uses the stock manual door (no motor/flywheel), including sampled gearing, shaft speed limit, one-way stop, hub dead zone, wheel ticks and existing haptic/audio preferences. The radius is adapted to 2 world units and the long campaign facade is reduced to short joints; the door is oriented to meet the return lane. The original geometry, materials, collision solver and drive code remain shared. Ordinary walkers route around the ring, and the native traffic solver owns entry, pushing, exit, and fast-turn tumble/recovery. There are no scripted two-person batches or quarter-turn admission credits. See `output/park-validation/wheel-door-qa.md` for current acceptance evidence.
