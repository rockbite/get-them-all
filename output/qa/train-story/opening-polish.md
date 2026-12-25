# Opening-scene polish verification

Checked on 23 December 2026 using the existing Vite server and the in-app browser. Browser actions used the game's visible UI. A separate `localhost:5193` save was used, leaving the user's `127.0.0.1:5193` save untouched. Four presses of the existing +50-gem development button supplied 200 QA gems.

## Browser observations

- Build shows only the gem widget above the scene. Rescue restores its existing title, profile and settings controls when selected.
- The opening contains a broken locomotive, an empty carriage and identical walking/idle characters, with no starting station.
- A single tap on quest 1 spent 12 gems and started the camera focus, replacement panel/fasteners, engine restoration, warm windows and continuous chimney steam.
- A single tap on quest 2 spent 8 gems and started the aerial extension, tuning and radio signal.
- A single tap on quest 3 spent 10 gems and restored the carriage. Three characters boarded and became seated; they remained seated after reload.
- Quests 4–8 each started from one button, settled and exposed the next action. Final balance was 76 gems, matching 200 minus the approved 124-gem chapter budget.
- Rescue navigation remains separate. No browser errors were captured; analytics remains deliberately disabled locally.
- The softer steam refinement was reviewed again in the browser. The final station's outdoor figure received a ground-position correction and was verified beside its stairs after reload.

Screenshots of the opening, repairs, radio, boarding, reload and chapter ending are attached to the implementation conversation. The older PNGs in this folder predate this polish and should not be treated as current appearance.

## Automated and static checks

- 35 focused tests passed across HomeBuild, Rescue map, train progression and Rescue saves. These cover unaffordable disabled actions, single-charge activation, failed-write recovery, pending reload, currency preservation and progression isolation.
- TypeScript and the production build passed.
- All eight animation lifecycles were exercised headlessly: one completion callback per quest, duplicate starts blocked, disposal cancels callbacks, shared atlas sources preserved, and no scene-node growth during updates.
- The crowd uses retained sprite rigs and one batchable nine-vertex foreground wall mesh. The mesh provides carriage depth without masks, filters or extra render targets. No new rendering pass was introduced; GPU timings were not profiled on a physical device.
- Everybody Through's Git HEAD/status and all 5,877 tracked working-tree file hashes match the original baseline. Ignored files and Git internals are excluded.

This pass did not re-run all ten puzzle solutions because puzzle rules and layouts were unchanged. Their previous acceptance remains documented in README.md. Audio uses the existing upgrade, reveal, repair and completion cues; browser interaction checks did not include an audible listening pass or native haptic/device validation.
