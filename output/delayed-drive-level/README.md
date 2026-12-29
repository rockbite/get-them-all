> Archived experiment: removed from the playable campaign on 2026-12-28. The play links and level counts below document the former implementation.

# Puzzle 17 — Delayed Drive

[Play Puzzle 17](http://127.0.0.1:5193/?puzzle=17&webgl). This development link uses temporary progress; the same puzzle follows level 16 in the normal campaign.

Five rotating wheel doors form a staircase across three columns. A drives C in the opposite direction two seconds later. B, D and E remain independent. Turning A commits actual future movement; releasing A does not cancel it. C's outlined badge, delay tag, queued clockwise/counterclockwise amounts and countdown make that commitment visible. Both directions remain shown when a reversal makes their net angle zero.

The board contains 12 survivors and 20 zombies. Routes run A→B→C→D→E, with C→A, E→C and D→B returns. All seven connecting passages carry traffic in the verified plan. The route network differs from each of levels 13–16 under renumbering and reflection, and the floor/arrow audit found no unintended intersections.

Two 20-turn plans are recorded. The patient plan supports long pauses between completed handoffs. The alternative commits A before preparing D, using the interval before C follows. The latter rescues everyone with delayed motion but loses someone with an immediate transmission at all nine tested speed/cadence combinations. Several wrong plans fail much later than the incorrect turn. See [design evidence](DESIGN.md) for the measured timing intervals and the limits of the settled-model difficulty results.

## Implementation and compatibility

`RescueDelayedDrive` owns a bounded, preallocated history of actual angular displacement. It advances on the puzzle clock, freezes with the exit preview/background pause, and clears on finish or restart. Followers reject direct dragging. Only layouts with a delayed link use fixed 120 Hz history ticks; existing boards retain their previous update path. The HUD uses retained atlas-backed labels and plates, with translations for every supported locale and existing input audio/haptics.

Only level 17 was appended to the catalog. All definitions and proof records for levels 1–16, catalog settings and saved rewards remain unchanged. The pre-addition completed-16 save loads without migration, opens level 17, preserves old bests, and pays only the new rescue once. The map artwork was repacked for seventeen gates.

## Verification

- `robustness.json`, `audit.json`: continuous-simulation speed/cadence checks, long planning pauses, delayed mistakes, required controls and blind-cycling probes.
- `geometry-audit.json`, `route-usage.json`: compact geometry, distinct graph and used corridors.
- `campaign-check.json`: preserved catalog/proofs and saved progression/reward behavior.
- `puzzle-verification.txt`: all 17 puzzle proofs, including the new overlap plan and unsafe continuations.
- `game-tests-final.txt`, `typecheck.txt`, `build.txt`, `debug-build.txt`: automated checks and packed production/debug builds.
- Browser screenshots and `browser-results.json`: actual touch input, pending motion, pause/resume, completion and viewport fit.

These checks establish local behavior and reproducible solutions. They do not measure human difficulty or certify physical-device performance.

The final game suite passes 1,192 tests, and all 17 puzzle proofs pass. Actual touch input completed the overlapping plan with 12/12 rescued, zero losses and 20 moves; settlement added exactly 12 gems and 12 population. Exit/Continue froze and resumed pending motion. Direct follower gestures did nothing, queued reversals displayed both directions, and map replay retained the saved best while starting an empty queue. Phone and desktop views were inspected with no page errors.

The exploratory slow-drag attempt exposed the optional route's limit: when A turns slowly, C starts following before A is released, leaving less time to prepare D. The simulator reproduced that outcome. This does not impose a speed requirement on the level: the patient D-first plan passes at 0.25 rad/s and with long observation pauses. The final gesture also reached full rescue before its requested angle; the browser helper's subsequent target-miss note is preserved in `browser-results.json` separately from the successful game result.
