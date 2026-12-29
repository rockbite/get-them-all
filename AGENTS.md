# Get Them Out

These instructions apply to this repository.

Before starting work, discover the `rockbite-prototypes` skill by name. When available, read its workflow and code-standards references and use them. Do not hardcode a local skill path. Otherwise follow these instructions and the existing package scripts.

## Ownership

This is an independent extraction of Everybody Through. Never edit or run mutating commands in the source project. `docs/source-baseline.json` records its original tracked-file hashes and Git state.

- `src/main.ts` composes the standalone application and services.
- `src/engine/RescueView.ts` owns the Three/Pixi render loop; `RescueWorld.ts` provides the original lighting/camera context without campaign simulation.
- `src/ui/home/` owns Build/Rescue pages, layout, settings and profile. `HomeBuild.ts` connects saved park progression, `BuildScreen.ts` Pixi controls, and the Three scene in `src/ui/home/park/`. Construction uses sequential saved parts with a station-style popup; each action pays for and animates one actual model part; insufficient funds leave its price visible and disabled. Build's header shows Happiness; Rescue retains its gem header. Keep Rescue puzzle geometry outside the park.
- `src/game/data/park.json` and `src/game/park/` own attraction footprints, queues, capacities, ride poses, sequential operational-only routes and the manual gate. All attraction construction costs gems; Slide is first with two parts totaling 12 gems. Part counts are 2/3/4/5/5/5/5. Keep completed attractions and only the next incomplete plot visible. Fresh data opens Puzzle 1 once; subsequent launches open the park. Park is the primary management screen; Rescue opens the map and ended puzzle sessions return to the park. Happiness remains earned by visiting attractions and is not spent on construction. Population equals cumulative best-rescued counts; replays add only improvements. Each completed attraction interaction pays Happiness. Longer routes return to the gate only after the last operational attraction. The old train catalog and save fields remain for legacy compatibility, not active gameplay.
- `src/ui/minigame/RescueMiniGame.ts` owns puzzle presentation, exits, retries and settlement.
- `src/game/minigame/` and `src/game/data/minigames.json` preserve the original ten puzzle rules/layouts. Do not rebalance them without approval.
- Levels 31 to 36 are the door-energy levels: `energy` in `minigames.json` is a level's budget in quarter turns, for all doors together. 11 to 30 are kept for the levels on branch `Vardan`, so level ids can have gaps: look levels up by id, not by index.
- Level 37 has the first rusty doors: `rust` on a wheel in `minigames.json` is how many quarter turns that door makes, in either direction, before it jams for good at its last stop. Rules in `RescueRust.ts`. A level has either an energy budget or rusty doors, not both.
- `src/storage/RescueSave.ts` and `parkSave.ts` own versioned standalone state. First full rescue unlocks the next level; replay pays only improvement over the saved best. Save reward and completion atomically. Park construction atomically debits its configured currency and records the expected part before its visual reveal; only the final part unlocks operation. Preserve stable-key v2 part saves and migrate original unlock IDs by attraction identity. Happiness batches flush once per second and before navigation/background; failed writes retain the batch and expose retry. Preserve Rescue-only/train migrations without resetting gems, puzzles or legacy fields.
- `src/app/services.ts` and `runtimeConfig.ts` own external service composition. Providers remain inactive until dedicated configuration and product activation. Never reuse Everybody Through credentials, products, deployments or storage.
- Dormant reusable systems and their supporting dependencies remain in their original folders. See `docs/systems-inventory.md`.

## Development

Node 22.12+; `npm ci`, `npm run dev` (127.0.0.1:5193), `npm run build`, `npm run puzzles:verify`, `npm run test:game`, `npm run test:platform`.

The game uses a 390-unit Pixi viewport and separate Three canvas. Keep all game UI in Pixi; HTML/CSS only hosts the canvases and genuine native text editing through `GameTextField`. Reuse HudKit, GameLabel, HudInput, HudDialog and existing audio feedback. New UI text must have translations for every supported locale.

Use atlas-backed art and BitmapText/GameLabel. Keep source art under assets/raw and rebuild with assets:pack. Preserve the scene's shared art batches and instanced crowd. Do not add filters, masks, render passes or individual per-person meshes without justification.

The park uses rounded 3D attractions with ivory bodies, orange as the family colour and one soft accent per ride from `parkColors`, the original charcoal humanoid geometry, Everybody Through's warm beige continuous ground and orthographic camera elevation, turned slightly to reveal wall faces. Only attraction slots and the return-area divider are raised; no bordered paths or curbs. The divider continues the original gate facade joint at its full wall height. Reuse the puzzle solid-arrow geometry on straight, orthogonal lanes; keep each return crossover clear of the next locked plot. `ParkRideShapes.ts` holds the shared motion maths that keeps mechanical parts and riders aligned. The next plot lies in dusty pieces under a padlock; each paid part assembles itself through `ParkAssembly.ts`, and its returned duration gates the popup. Crowd rendering uses instancing and presentation culling; logical visitors are never silently dropped. New HUD icons are baked by `tools/bake-park-icons.mjs` into the normal HUD atlas. The approved reference is in `output/design-concepts/park-progression-refinement-2026-12-23/`; recreated live geometry is not pixel-identical to generated artwork.

Amounts that can grow (currencies, rewards, prices) are BigNumber from creation. Methods mutate, so copy shared values first. Serialize with toSaveString, never display-rounded strings. Release pooled scratch objects.

Backtick or five-finger touch opens the original developer console in dev/debug builds. `help`, `fps`, `reset`, `puzzle <id>`, `progress`, `win`, `solve`, `build`, `gems`, `happiness [amount]`, `park-population <count|reset>`, `park-focus <0-7>`, `park-step <seconds>` and the original audio tools are available. `win` completes the current stage through normal settlement: the open puzzle, the next puzzle on the Rescue map, or the next attraction part in the park without charging gems. `solve` is explicit playback through the real simulator. `build` opens the park without changing saved progress. Population override is temporary and resets on reload; use an isolated save for tests. `park-step` advances the real simulation by up to 600 seconds without automatically rotating the gate. Reset clears only this game's player namespace. Release builds exclude the console and validation hooks.

## Validation

Check meaningful behavior and contracts, not decorative coordinates. Test progression/reward transactions and relevant reused services; use the original solution verifier for all ten boards. Visual/gameplay changes require browser evidence when authorized. Keep live service/device testing distinct from local mocked-provider verification. Do not deploy or publish as part of ordinary local implementation.
