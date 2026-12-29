# Five-wheel Seal & Handoff acceptance

Puzzle 12 matches `design-b/final-candidate.json` exactly. The original ten layouts match HEAD, and Puzzle 11 matches its prior four-survivor revision. No simulator rule, control, survivor reward rate or existing level was changed.

## Simulation and integration

- `npm run puzzles:verify`: all 12 boards pass, including both earlier Seal & Handoff solutions and the new full-rescue/unsafe-order proofs.
- The focused Rescue, map and legacy-story suite ran 189 tests: 188 initially passed; one old test still treated the now-valid ID 12 as invalid. Its boundary was updated to 13 and the entire nine-test catalog file passed on recheck. All 20 new challenge tests passed.
- New save coverage loads completed four-survivor Puzzle 11 without a migration write, keeps all prior gems/population/completions, unlocks Puzzle 12, and verifies improvement-only rewards for the new board.
- `npm run lint` and the release Vite build pass. Existing large-bundle advisory remains.
- The road was rebaked for 12 gates and seven tiles using the existing atlas pipeline. The tested atlas is 2048×3824, has 559 aliases/543 unique frames, and all unique frames are in bounds without overlap. See `atlas-validation.json`.
- `git diff --check` passes. Platform services and engine rules did not change, so unrelated platform/service suites were not rerun.

## Difficulty and fairness

The production simulator verifies the correct plan at 30/60/120 Hz and 0.7/1.2/2.25 rad/s. The independent audit also passes after 120 seconds idle and with 60-second pauses after every turn. Wrong early source decisions remain safe through several later handoffs, then expose a returning hazard to the remaining survivors.

The serial human-group alternative is valid and still requires hazard circulation across four wheels before the first rescue. Mandatory human interleaving, uniqueness, and a continuous-input minimum are not claimed. `critic/FINAL-AUDIT.md` distinguishes these observations from the bounded shortcut probes.

## Browser acceptance

The existing Vite server was reused initially. Concurrent workspace edits caused a hot reload during that attempt, so acceptance restarted in a fresh isolated Chrome context against a debug bundle served locally on port 5194. The snapshot is in `/private/tmp/gto-seal-handoff-challenge-r3`; no server was deployed or published.

The acceptance run uses real CDP touch events on all five wheels at 390×844. Read-only snapshots observe results; `solve`, actor injection and direct angle changes are not used. Screenshots and final results are in this folder. Final browser outcomes are recorded in `browser-results.json`:

- Touch input rescued **12/12 with zero losses**, using 19 wheel drags.
- The final result returned to the park and paid twelve temporary gems through normal settlement.
- Released wheels retained their angles during a three-second planning pause.
- Replay restored all five starting angles, zero moves and twelve unrescued survivors.
- Gate 12 is fully visible on the map with its 12/12 best score; gate 11 retains 4/4.
- Portrait 390×844 and desktop 1440×1000 layouts were visually inspected.
- Browser localStorage was unchanged and there were zero JavaScript page errors during the isolated acceptance run.

The normal development entry remains port 5193. The isolated port 5194 remains available for the user to play the reviewed board without concurrent hot reloads. This is desktop browser verification, not physical-device performance certification.
