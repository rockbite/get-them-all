# Puzzle preservation

Verified on 2026-12-23 against the pre-extraction snapshot in `source-baseline.json`, source commit `4d8b1a81569c0b711d8dfded3ceb544a20f5c1ce`.

## Original project integrity

`source-integrity.json` records an unchanged source HEAD, unchanged Git status, and **5,877 of 5,877 tracked files matching their original SHA-256 hashes**. There are no added, deleted, changed or unreadable tracked files, and no untracked files. The source already had a modification to `.idea/misc.xml` before extraction; that modification and its exact bytes remain unchanged.

The check covers tracked working-tree file bytes and Git HEAD/status. It does not claim to audit ignored files or Git's internal metadata.

The verifier requires an explicit source path and only reads that repository. It uses Git's `--no-optional-locks` mode to avoid index refresh writes. It is an optional audit tool, independent of installation, build and runtime:

```sh
node tools/verify-source.mjs /path/to/everybody-through > docs/source-integrity.json
# A different snapshot may be supplied as the second argument:
node tools/verify-source.mjs /path/to/source /path/to/baseline.json
```

Exit codes are `0` for unchanged, `1` for detected differences, and `2` for invalid input or an inspection failure. Temporary-repository checks verified unchanged preexisting edits, tracked additions/deletions/content changes, HEAD/status differences, and rejection of a missing source argument.

## Exact puzzle files

The following files match the pre-extraction snapshot byte for byte. Paths below the first row are relative to `src/game/minigame/`.

| File | Preserved responsibility |
| --- | --- |
| `src/game/data/minigames.json` | All ten authored layouts, populations, rewards and speed limits |
| `RescuePuzzle.ts` | Continuous simulation, input sampling, rewards and finish rules |
| `RescueLayout.ts` | Catalog access and geometry validation |
| `RescueTraffic.ts` | Admission, movement and wheel transfer |
| `RescueCrowdSpacing.ts` | Body separation |
| `RescueEncounters.ts` | Zombie pursuit, bites, loss timing and fading |
| `RescueRoomNavigation.ts` | Paths through rooms |
| `RescueRoutes.ts` | Inlets, outlets and connected routes |
| `RescueRoomWalls.ts` | Room boundary rules |
| `RescueWallPaths.ts` | Authored wall outlines |
| `RescueWallGeometry.ts` | Retained wall geometry |
| `RescueCrowd.ts` | Survivor/zombie geometry, gait and encounter animations |
| `RescueGateArt.ts` | Doors and their presentation |
| `RescueFinishArt.ts` | Rescue arch and safe-zone effects |
| `RescueFlowArt.ts` | Corridor arrows and door selection |
| `RescueFlowPaths.ts` | Arrow route geometry |
| `RescueDemo.ts` | Original animated introduction sequence |
| `RescueRewards.ts` | Retained reusable campaign reward ledger |
| `RescueProgress.ts` | Retained legacy acceptance migration; not standalone unlocking |

`RescueScene.ts` and `RescueDemoScene.ts` retain their rendering logic unchanged. Their only edits replace the broad `World` type with the narrow `RescueContext` type and its import. `RescueContext.ts` is new and contains only the shared camera, scene and material-output contract.

## Shared art, assets and presentation

The baseline comparison also confirmed these complete tracked groups:

| Group | Exact matches |
| --- | ---: |
| `src/game/batch/` | 5 / 5 |
| `src/game/crowd/` | 48 / 48 |
| `src/game/gate/` | 10 / 10 |
| `src/game/Floor.ts`, `src/game/settings.ts`, `src/game/preferred.json`, `src/game/arrivals/ClayShapes.ts` | 4 / 4 |
| `assets/raw/` | 518 / 518 |
| `assets/runtime/` | 163 / 163 |
| `public/assets/` tracked files, including fonts | 21 / 21 |
| `nixiefx/` | 71 / 73 |
| `src/audio/` | 44 / 46 |

The two Nixie differences only rename the editor project and README heading to Get Them Out. The two audio differences only change the development mix storage keys in `MonsterCueMix.ts` and `MonsterScore.ts` to the new namespace. No sound synthesis or mix parameters changed. Of 249 tracked files in `assets/source/`, 245 are identical; the four changes are project-name references in source tooling and notes (`aircraft/aircraft_kit.py`, `hud/general-upgrade-icons.txt`, `managers/pack_runtime.py`, `managers/review_sheets.py`). Generated atlases are rebuilt by the existing packers and are not part of the tracked-file baseline.

Within `src/ui/minigame/`, `RescueExitButton.ts`, `RescueResultContent.ts`, `RescueRewardReturn.ts` and the retained inactive `RescueBonusOffer.ts` are byte-identical. `RescueIntroDialog.ts` only narrows its world type to `RescueContext`. `RescueDoorDrag.ts` preserves input geometry and mechanics and connects existing wheel detents to the shared native haptic service alongside their existing sound cue.

## Intentional standalone adaptations

- `RescueMiniGame.ts` opens from the Rescue map and returns through the existing close callback. The campaign invitation path is absent from the active game. The approved prototype Replay/Retry actions are free; ad services remain available separately for future integration.
- The same puzzle engine uses its original stock crank defaults instead of campaign upgrades. A direct comparison with the original stock `Gate.handCrankSettings()` confirmed identical values: gear ratio `5`, shaft rating `2.253521126760563`. Authored level speed caps remain unchanged.
- `RescueSave.ts` owns standalone sequential unlocking, best-only gem rewards, profile and the original two introduction views. Full rescue unlocks the next level. Partial exits pay only improvement over the previously paid best. Reward and completion commit together, and failed storage writes do not unlock levels or change the wallet.
- Background checkpoints preserve earned improvements. Per-attempt telemetry includes checkpoint grants, while the existing reward-return callback receives all newly credited gems for the visit once. Replay ends the previous analytics attempt before starting the next one.
- `RescueView.ts` and `RescueWorld.ts` reuse the original two-canvas design, neutral orthographic camera, lighting values and material color transfer without constructing campaign simulation. A normal gameplay frame renders one Three scene and one Pixi pass. This is a structural count, not a device performance measurement.
- New Build/Rescue navigation and map use the shared UI kit. Build is empty. Puzzle labels use the existing localization system; safe-area changes invalidate puzzle layout even when host dimensions stay constant.

## Gameplay verification

All seven files under `tools/puzzles/` are byte-identical: `layout.ts`, `model.ts`, `replay.ts`, `solutions.json`, `solver.ts`, `topology.ts` and `verify.ts`.

`npm run puzzles:verify` replayed the original solutions through the actual continuous simulation and also checked the stored unsafe move-order cases:

| Level | Rescued / total |
| --- | ---: |
| 1 | 12 / 12 |
| 2 | 12 / 12 |
| 3 | 12 / 12 |
| 4 | 12 / 12 |
| 5 | 12 / 12 |
| 6 | 12 / 12 |
| 7 | 16 / 16 |
| 8 | 12 / 12 |
| 9 | 12 / 12 |
| 10 | 12 / 12 |

The original collision, route, spacing, rendering and multi-frame-rate tests passed. `rescue-rewards.test.ts` adapts its UI fixture to the new settlement port and free replay while preserving reward assertions. `puzzle-analytics.test.ts` now exercises standalone flow instead of the removed campaign invitation/ad gate. The focused reward, save and analytics run passed **37 tests**, including checkpoint→finish→exit, checkpoint→replay, duplicate prevention, storage failure rollback, pooled scratch cleanup and persistence reload. Separate original bonus-offer and ad-bridge tests remain available for the retained reusable systems.
