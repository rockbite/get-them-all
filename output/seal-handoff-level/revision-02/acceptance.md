# Seal & Handoff revision 2 acceptance

The live level now matches `design-a/final-candidate.json`. The original ten layout records match HEAD exactly, and their recorded solutions are unchanged. Four survivors and the one-gem reward per survivor preserve existing level-11 best scores and settlement behavior.

## Simulation and integration

- `npm run puzzles:verify`: all 11 boards pass. Level 11 checks both quarantine solutions plus four unsafe policies through the real simulator.
- Focused Rescue, map and legacy-story suite: 168/168 tests pass. This includes 29 Seal & Handoff tests for occupancy, safe pauses, actual losses, cadence, initial angles and retained room-pursuer behavior.
- `npm run lint`: passes.
- `vite build`: passes using the already packed art; no art or atlas changes were needed for this data revision. The existing large-chunk advisory remains.
- Production JavaScript contains none of the direct-playtest, recorded-input or debug-snapshot hook markers checked. `git diff --check` is clean.
- No platform services changed. The platform suite and unrelated park tests were not rerun for this revision.

## Actual browser input

The existing Vite server was reused. An isolated Chrome profile and temporary in-memory puzzle save were used for QA at 390×844, with WebGL rendering. The `solve` helper was not used for browser acceptance; wheel movement came from mouse drags and CDP touch events. Read-only snapshots measured results.

- Mouse: 4/4 rescued, zero lost, seven wheel drags.
- Touch: 4/4 rescued, zero lost, seven wheel drags.
- The second pair waited safely beside the quarantined zombie in another compartment. Releasing input held both wheel angles exactly during a five-second observation.
- Both successful attempts returned through normal settlement and awarded four temporary gems. Browser localStorage was unchanged; reload restarted at the initial board.
- Sending the second pair through without quarantining the intervening zombie caused four losses in the actual touch-driven game.
- Replay via touch restored both 45° starting angles, zero moves, and all four survivors.
- No JavaScript page errors occurred.
- Both the 390×844 mobile layout and 1440×1000 desktop layout were visually inspected; all wheels, occupants, arrows, rescue area and controls fit.

Screenshots show the initial board, first pair received, zombie capture, side quarantine and the second pair sharing the lower wheel in a separate compartment. See `browser-results.json` for final snapshots and negative-path evidence.

These checks establish local gameplay behavior, not player comprehension or physical-device performance. The adversarial probes are bounded evidence, not a proof that every continuous-input shortcut is impossible. Existing unrelated working-tree changes were preserved.
