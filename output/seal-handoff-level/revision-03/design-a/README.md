# Revision 03 — alternate five-wheel research

Research only. These layouts are not selected for integration. The selected board is design B's final seed 53 under `../design-b/`.

All files here are offline, data-only experiments using the real `RescuePuzzle` engine and `playTimedRescueSolution`. No production files were edited for these candidates.

## Candidate 1: two connected return loops

`candidate.json`, `plans.json`, and `trace.json` define a five-wheel cross with 12 survivors:

- A → C north; B → C east.
- C west → E → A west.
- C south → D → B south.
- D south → rescue exit.

A, B, and E each begin with four survivors. C begins with hazards at its north and east inlets; D begins with one hazard at its north inlet. The recorded route rescues all 12 through the real simulator.

Rejected as too permissive for this request. The critic found real successful solutions for all six group-at-a-time orders. The intended buffer choreography was optional, so the design did not justify its complexity.

## Candidate 2: occupied exit relay

`candidate-v2.json`, `plans-v2.json`, and `trace-v2.json` retain that graph but replace D's lone north hazard with four north survivors and four west hazards. Total survivors: 16. This obstructs the direct exit turn: one direction contaminates the exit, while the other sends D's people back to B.

The authored plan rescues 16 with no loss. `model-proof-v2.json` contains an 18-quarter-turn count-model witness that also rescues 16 in real replay. It reuses C and the return rooms, with two groups retained while D is cleared.

The critic also found a valid D-group-first alternative. Rotating B in place frees its south receiving compartment, allowing D's initial people to circulate before other human groups leave their source wheels. This is evidence that the intended human interleaving is optional; it does not invalidate the real solution.

## Candidate 3: unaccepted extension

`candidate-v3.json` adds E south → D west through a lower-left bend and a full hazard compartment at B east. This attempted to make in-place parking and repeated return-room use more consequential.

Exploration stopped when the parent selected design B's final seed 53. This variant is unaccepted research; do not treat any generated search output as a shipping proof or production requirement.

The count model is an offline screening tool imported from `../design-b/loop-model.ts`. It is not the gameplay simulator. Only explicitly recorded real `RescuePuzzle` results above establish a successful live-input route.
