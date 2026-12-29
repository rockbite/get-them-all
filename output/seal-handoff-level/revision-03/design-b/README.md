# Five-wheel loop research

These files record the search and proof. The root integration selected final-candidate.json as Puzzle 12; original puzzles and the earlier Puzzle 11 remain unchanged.

## Selected Puzzle 12: seed 53

`final-candidate.json` contains five wheels, three return loops, 12 survivors and 12 enemies. Its unused north source corridor was removed to improve the board's portrait scale. The integrated ID is 12 to preserve existing Puzzle 11 saves.

`final-plan.json` is a normal drag/update proof with 19 quarter turns and three-second waits between turns. The return corridor's travel is overlapped with work on other wheels. It takes about 79 seconds at the reference 1.2 rad/s; no long idle pause is required.

The dependency is physical occupancy. C must make room before B can discharge an enemy; B then supplies safe compartments for A's two groups; emptying A permits enemies to be returned there. A later wrong turn can route a returning enemy into a group that looked safe several moves earlier.

## Verification and limits

- The final compact layout rescues 12/12 with zero losses at 30/60/120 Hz and 0.7/1.2/2.25 rad/s: all nine combinations in `final-verification.json`.
- The untrimmed, behaviorally equivalent seed remained safe for 120 seconds idle.
- Reversing source turn 3, source turn 4, or return turn 10 produces a delayed loss at all three tested speeds. These are three input deviations, but the first two expose the same underlying incomplete-source-evacuation error; do not market them as three separate mechanics.
- The output-only explicit-mouth count model found a shortest **19-quarter-turn settled solution**, exploring 30,753 states. That is not a continuous-game minimum: real players can use arbitrary angles, speeds and waiting intervals.
- The critic found two real-engine complete-one-group-at-a-time solutions of 22/24 quarter turns, taking C's initial group first and then either A group. Four other group orders exhausted in that bounded search. **Human-group interleaving is optional.** The final critic trace shows that these alternatives still require hazard circulation through four wheels and repeated buffer reuse before the first rescue. Mandatory interleaving was a stricter research hypothesis, not the user’s requirement. See ../critic/FINAL-AUDIT.md.

The frozen original candidate, layout and model witness are together in `seed-53.json`. `audit-seed53.json` contains the longer settled trace. Critic evidence is in `../critic/b-seed53-orders.json`.

## Search notes

Tree-only generation was rejected: a 15-turn, 21,939-state, real-engine-valid candidate decomposed into independent branches. Adding a return loop to the original Puzzle 9 geometry without changing occupancy shortened its model proof to 13 turns, so topology count alone was insufficient.

Randomized compartment occupancy on that five-wheel three-loop geometry produced seed 53. `loop-model.ts` is an isolated count abstraction supporting explicit mouths, queues, capacity and species collisions. It deliberately does not model continuous aperture timing, initial angles, or active room threats; every selected witness was replayed in the actual engine.

The same model was also used to provide design A with a 14-turn witness (`design-a-model-proof.json`) for its first candidate. Design A's variants remain unselected research.
