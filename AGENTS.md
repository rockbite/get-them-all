# Get Them Out

These instructions apply to this repository.

Before starting work, discover the `rockbite-prototypes` skill by name. When available, read its workflow and code-standards references and use them. Do not hardcode a local skill path. Otherwise follow these instructions and the existing package scripts.

## Ownership

This is an independent extraction of Everybody Through. Never edit or run mutating commands in the source project. `docs/source-baseline.json` records its original tracked-file hashes and Git state.

- `src/main.ts` composes the standalone application and services.
- `src/engine/RescueView.ts` owns the Three/Pixi render loop; `RescueWorld.ts` provides the original lighting/camera context without campaign simulation.
- `src/ui/home/` owns Build/Rescue pages, layout, settings and profile. `HomeBuild.ts` connects saved park progression, `BuildScreen.ts` Pixi controls, and the Three scene in `src/ui/home/park/`. One construction action pays and animates; insufficient funds leave its price visible and disabled. Build's header shows Happiness; Rescue retains its gem header. Keep Rescue puzzle geometry outside the park.
- `src/game/data/park.json` and `src/game/park/` own attraction footprints, queues, capacities, ride poses, sequential operational-only routes and the manual gate. First construction costs 12 gems; subsequent attractions cost Happiness. Population equals cumulative best-rescued counts; replays add only improvements. Each completed attraction interaction pays Happiness. Longer routes return to the gate only after the last operational attraction. The old train catalog and save fields remain for legacy compatibility, not active gameplay.
- `src/ui/minigame/RescueMiniGame.ts` owns puzzle presentation, exits, retries and settlement.
- `src/game/minigame/` and `src/game/data/minigames.json` preserve the original ten puzzle rules/layouts. Do not rebalance them without approval. Levels 11 to 20 use only revolving doors and `woodenDoor` on a room: a zombie den behind planks that break `seconds` after the timers start. All timers of an attempt start together: `rescueTimerDelay` (1 second) after a level opens or is replayed, or at the first touch of a door. Introductions and menus pause them.
- A room may also have `glassDoor: { "distance": n }`, an automatic glass door measured from the centre of the revolving door it leads to. Zombies walk through; people wait until the player taps it. It closes again after `rescueGlassCloseDelay` (1 second) with nobody passing, so each group may need its own tap. Level 27 introduces it. A finished layout with two glass doors waits in `tests/game/fixtures/glass-door-level.json`. The dev console command `glass-door` opens a smaller test board, and `reset-glass-door` makes the introduction, which the first glass-door level shows once, play again. In `solutions.json` a move `[-1, i]` taps glass door `i`.
- `RescueGroups.ts` lists the groups of people (`survivor`, `orange`, `purple`, `yellow`, `vip`) and their colors. Give a people room or wheel passenger a `group`, and give each other group its own exit in the layout's `exits: [{ center, group }]`, reached by an outlet with room `-2 - index`; `exit` stays the ordinary one. People step out only towards rooms that still lead to their own exit; zombies go anywhere. `vip` wears red hats and needs `vipReward: { most, least, step, seconds }`: gems per person, dropping by `step` every `seconds` once the timers start, until `least`, which is 0 in the campaign: a VIP saved too late pays nothing. Levels 21 to 25 are the VIP levels, and level 25 also has a wooden door; level 26 mixes two colors in shared doors and splits them onto separate paths to their exits.
- `src/storage/RescueSave.ts` and `parkSave.ts` own versioned standalone state. First full rescue unlocks the next level; replay pays only improvement over the saved best. Save reward and completion atomically. Park construction atomically debits its configured currency and unlocks the attraction before the visual reveal. Happiness batches flush once per second and before navigation/background; failed writes retain the batch and expose retry. Preserve Rescue-only/train migrations without resetting gems, puzzles or legacy fields.
- `src/app/services.ts` and `runtimeConfig.ts` own external service composition. Providers remain inactive until dedicated configuration and product activation. Never reuse Everybody Through credentials, products, deployments or storage.
- Dormant reusable systems and their supporting dependencies remain in their original folders. See `docs/systems-inventory.md`.

## Development

Node 22.12+; `npm ci`, `npm run dev` (127.0.0.1:5193), `npm run build`, `npm run puzzles:verify`, `npm run test:game`, `npm run test:platform`.

The game uses a 390-unit Pixi viewport and separate Three canvas. Keep all game UI in Pixi; HTML/CSS only hosts the canvases and genuine native text editing through `GameTextField`. Reuse HudKit, GameLabel, HudInput, HudDialog and existing audio feedback. New UI text must have translations for every supported locale.

Use atlas-backed art and BitmapText/GameLabel. Keep source art under assets/raw and rebuild with assets:pack. Preserve the scene's shared art batches and instanced crowd. Do not add filters, masks, render passes or individual per-person meshes without justification.

The park uses rounded ivory/orange 3D attractions, the original charcoal humanoid geometry, plain white continuous ground and a top-down orthographic camera. Only attraction slots and the return-area divider are raised; no bordered paths or curbs. Shared ride pose functions keep mechanical parts and riders aligned. Crowd rendering uses instancing and presentation culling; logical visitors are never silently dropped. New HUD icons are baked by `tools/bake-park-icons.mjs` into the normal HUD atlas. The approved reference is in `output/design-concepts/park-progression-refinement-2026-12-23/`; recreated live geometry is not pixel-identical to generated artwork.

Amounts that can grow (currencies, rewards, prices) are BigNumber from creation. Methods mutate, so copy shared values first. Serialize with toSaveString, never display-rounded strings. Release pooled scratch objects.

Backtick or five-finger touch opens the original developer console in dev/debug builds. `help`, `fps`, `reset`, `puzzle <id>`, `try <id>` (any level, saves nothing), `reset-glass-door`, `reset-wooden-door`, `reset-vip` (each replays an introduction), `progress`, `solve`, `build`, `gems`, `happiness [amount]`, `park-population <count|reset>`, `park-focus <0-7>`, `park-step <seconds>` and the original audio tools are available. `solve` is explicit playback through the real simulator. `build` opens the park without changing saved progress. Population override is temporary and resets on reload; use an isolated save for tests. `park-step` advances the real simulation by up to 600 seconds without automatically rotating the gate. Reset clears only this game's player namespace. Release builds exclude the console and validation hooks.

## Validation

Check meaningful behavior and contracts, not decorative coordinates. Test progression/reward transactions and relevant reused services; use the original solution verifier for all ten boards. Visual/gameplay changes require browser evidence when authorized. Keep live service/device testing distinct from local mocked-provider verification. Do not deploy or publish as part of ordinary local implementation.
