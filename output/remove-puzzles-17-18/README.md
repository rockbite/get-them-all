# Remove Puzzles 17 and 18

The playable catalog and developer solutions now end at Puzzle 16. The first 16 board definitions, proof records and catalog settings match the captured pre-change data exactly. The road was rebuilt for 16 gates and its unused final tile removed. Historical concept/design artifacts remain archived; their level README files are marked as retired.

Save version 2 preserves former Puzzle 17/18 results under `retiredPuzzles.delayed-drive` and `retiredPuzzles.crank-decoy`. Their earned gems and park population remain intact, while campaign completion counts only the 16 playable boards. Version 1 loads without writing; the next normal successful transaction persists the migration atomically. Archived results cannot be claimed again or become a future puzzle's best score. Old playtest ratings for the removed boards are excluded by feedback version 4.

Validation:

- Production build and TypeScript checks pass.
- All 16 puzzle solutions and unsafe-plan checks pass.
- 78 focused save, migration, catalog, map, playtest and runtime tests pass.
- The full suite initially passed 1,216/1,220. Three assertions still referenced the removed campaign/version and were updated; the focused recheck covers them. One unrelated failure remains: Japanese `SAFE ZONE` uses a glyph absent from the HUD font coverage (`帯` in `安全地帯`). Its source was already present before this change and was not edited here.
- In-app browser check opened Puzzle 16 and returned through the ordinary Exit controls to the map. The header showed `15/16 levels completed`, with 16 as the highest gate. The temporary local preview was stopped afterward.

See `preservation.json`, `validation.json`, `build.txt`, `puzzles-verify.txt`, `tests.txt` and `rechecks.txt` for evidence. `completed18-before.json` is a generated test save, not the user's local storage; the same fixture protects migration behavior in the automated tests.
