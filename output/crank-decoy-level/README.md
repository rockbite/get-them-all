> Archived experiment: removed from the playable campaign on 2026-12-28. The play links and level counts below document the former implementation.

# Puzzle 18 — Crank Decoy

Play locally at <http://127.0.0.1:5193/?puzzle=18&webgl>. Direct playtesting uses temporary progress; it does not change the player's saved campaign. Normal progression unlocks this board after Puzzle 17.

Turning a wheel attracts unprotected zombies in its connected corridors. The target holds for 3.6 seconds, so a second wheel cannot immediately steal the attraction. The existing blades, compartments, navigation, contact and rescue rules still decide what happens. Zombies inside wheel compartments cannot hear another door.

Five independent doors form a T with three columns: A/B/C at the top, D in the middle and E below. The route graph differs from Puzzles 13–17. All six internal routes matter. There are 12 people, two corridor hunters and two resident four-zombie groups. Levels 1–17 and their proof records retain their exact pre-task data.

The opening asks the player to operate empty D twice, with a handoff between strokes, before releasing people. The two hunters reach A's unused compartment. A then exports both survivor groups without releasing that quarantine. B and C must exchange occupied pockets, D must accept and forward three batches, and E's safe direction changes between batches. Wrong early choices can remain apparently safe for four or five further turns.

See [DESIGN.md](DESIGN.md) for the route diagram, full reference plan, dependencies and measured limits. The reference has 18 quarter turns; six later pairs can be combined into a verified 12-gesture route. Neither number is claimed as a global minimum.

## Implementation

- `RescueCrankDecoy` retains one target state per zombie. It listens to actual adjacent wheel movement and reuses the normal traffic navigation and boarding code.
- The optional `crankDecoy` layout field enables the mechanic only on Puzzle 18. Old boards use their existing paths.
- `RescueDecoyHud` uses retained Pixi labels for wheel letters and grouped target/countdown markers. All supported locales have translated hints and status copy.
- The map includes gate 18, and the developer `solve` command replays the real recorded simulation plan.

## Validation artifacts

- `catalog-before.json`, `proofs-before.json`, `completed17-before.json` and `campaign-check.json`: exact preservation, old-save loading, unlock, settlement, reload and replay reward checks.
- `geometry-audit.json`: five wheels, three columns, 20.2×29.3 bounds, distinct route graph and no route intersections or geometry issues.
- `robustness.json`, `route-usage.json` and `runtime-review.json`: successful real-simulator runs at 30/60/120 Hz and several turn speeds, two-minute pauses between turns, use of every route, omission checks and the merged-gesture route.
- `audit.json`: the same bodies lose with attraction disabled; wrong quarantine, middle handoff and exit choices have delayed consequences.
- `puzzles-verify.txt`: all 18 boards complete their recorded winning and losing plans.
- `tests.txt` and `rechecks.txt`: full game suite plus focused verification after correcting a Japanese reward hint to use existing font glyphs.
- `build.txt`: packed release build and TypeScript checks; the existing large-bundle advisory remains.

Browser evidence and the final acceptance summary are in `browser-results.json` and `validation.json`. The complete route rescued 12/12 through real touch controls. A competing crank retained the original target; the Exit preview froze its timer and body position; Continue resumed it; map replay began with fresh targets. Reversing the first quarantine stroke caused the first losses on turn 6 in the touch run.

The board and controls fit 390×844, 375×667 and a 1440×1000 desktop viewport. `mobile-active-lure.png` shows the target/countdown, `mobile-quarantine.png` shows physical containment, and `map-gate18.png` shows the completed gate and saved best. The latest development-server result is in `live-result.png`; an earlier isolated-build screenshot had a dark shared reward-row highlight, so that receipt was rechecked on the current server. No receipt implementation was changed by this task.

The full game run passed 1,222 of 1,223 checks, exposing one missing Japanese reward-hint glyph. The copy was corrected to use existing kana, and all nine focused localization/new-level rechecks pass. The build, all 18 puzzle proofs, campaign checks and new runtime tests pass.

No deployment or publication is part of this change.
