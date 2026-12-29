# Seal & Handoff — level 11, harder revision

Play locally at **http://127.0.0.1:5193/?puzzle=11&webgl**. The direct review entry uses temporary in-memory progress; reload starts fresh. Normal progression unlocks Puzzle 11 after Puzzle 10.

The current board keeps two rotating wheel doors and four survivors. The upper wheel contains alternating groups: two survivors, one zombie, two survivors, one zombie. Both wheels start at 45°, safely sealed. The short passage leads from the upper wheel to the lower wheel and then the rescue exit.

The first pair teaches the familiar transfer. Reaching the other pair requires passing an occupied zombie compartment across the donor outlet. The receiving wheel must now quarantine a zombie behind a side wall while admitting the second pair into a different compartment. Its final rotation direction matters: one route keeps the zombie contained, while the other sends it into the rescue lane ahead of the survivors.

This is a persistent occupancy decision. Repeating the first handoff, merging both survivor groups, or dumping the zombie through the exit fails. Stationary safe configurations permit long planning pauses. The revision does not increase drag speed or tighten a hidden countdown. Two zombies make both arcs between the opposite survivor groups hazardous; they are a structural constraint rather than extra crowd size.

## Recorded solutions

The live source of truth is `src/game/data/minigames.json` and `tools/puzzles/timed-solutions.json`. A is the upper wheel (index 0); B is the lower wheel (index 1). Positive turns are clockwise. Walking pauses below allow occupants to finish boarding; they are not deadlines.

1. B −45°, then A −45°. Let the first pair board B (4 seconds).
2. B +180°. Let the pair reach safety (3 seconds).
3. A +90°. Let the intervening zombie board B (4 seconds).
4. B +90° parks the zombie on the right and opens an empty receiving compartment.
5. A +90°. Let the second pair board B (4 seconds).
6. B −180° rescues them while the zombie travels right → top → left, away from the exit.

The mirrored quarantine route also works. Deliberate 135° side parking is an acceptable alternative. The puzzle does not require one exact sequence.

## Evidence

`revision-02/design-a/` contains the selected candidate, recorded inputs and real-simulator proof. `revision-02/critic/` contains independent shortcut probes:

- Both solutions rescue 4/4 with no losses.
- 36 combinations of drag speed (0.5–2.25 rad/s), frame cadence (30/60/120 Hz), and safe walking pauses (4/8/60 seconds) succeed.
- Initial idle for 120 seconds is safe; the solution still works afterward.
- Four plausible mistakes fail at every tested speed: repeating the first handoff, leaving the hazard route open, sending the zombie to the exit, and choosing the wrong final turn direction.
- 840 merge/continuous-turn probes found no full rescue. Another 840 parking/final-turn probes found deliberate side-quarantine alternatives, with no success from insufficient 0°/45° parking. These are bounded adversarial checks, not an exhaustive mathematical proof over all continuous inputs.

`revision-02/design-b/` retains a three-wheel return-loop candidate for possible later escalation. It was not integrated. Its additional route and travel time were less direct than the selected compact board.

The earlier teaching board and its evidence are archived in `revision-01/README.md`, `revision-01/level-11.json`, and the original root evidence files. Their pursuer timing measurements and old screenshots do not describe the current board. The optional room-pursuer engine behavior remains supported and covered by an explicit regression fixture; the current level uses ordinary preloaded wheel passengers.

Original puzzles 1–10, survivor rewards, save settlement, and normal progression are unchanged by this revision. Validation of the live integration is recorded in `revision-02/acceptance.md`.
