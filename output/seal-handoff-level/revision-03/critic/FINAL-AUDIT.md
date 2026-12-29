# Final five-wheel difficulty audit

The cleaned seed53 board is a defensible harder Seal & Handoff level: five wheels, twelve survivors, three return loops, retained hazard compartments, and decisions whose consequences occur several transfers later. It requires preparation across the board rather than repeating the earlier two-wheel quarantine.

## Geometry check

The final candidate exactly matches the audited seed53 layout after removing the unused north corridor and mouth from A, adjusting bounds and ID, and renumbering the long return room. Occupants, active routes, capacity and movement rules are unchanged. The final candidate was replayed directly; this audit does not rely only on equivalence reasoning.

## Planning dependency

The selected solution evacuates A before A becomes a receiving buffer for returning hazards. Reversing its first source turn is immediately safe, and remains safe through the next pause. The first loss occurs at 48.083 seconds in the reference playback, when the hazard returning from D enters A's still-occupied west compartment. During the intervening moves, C's survivor group has already been handed to D and another hazard group has moved from B through C into A. The early decision changes a later receiving state.

The other tested source-turn deviation exposes the same underlying incomplete evacuation error; it is not a separate mechanic. The wrong D return direction is a distinct route-choice error. All three supplied error plans lose at 0.7/1.2/2.25 rad/s.

## Valid serial alternative

Rescuing C's initial group completely before either A group is possible, and is a valid thoughtful solution. The actual cleaned-board trace records these routes (A–E correspond to wheel indices 0–4):

| Initial group | Actual handoffs |
| --- | --- |
| Hazard in B's west compartment | B → C → D → A |
| Hazard in D's north compartment | D → E → C → D → A |
| C's survivor group | C → D → E → exit |
| Each A survivor group | A → B → C → D → E → exit |

Before the first rescue, clearing D temporarily contaminates the exit wheel E. E must then return that hazard to C while the survivors use D. C and D are reused as occupied buffers. The serial alternative therefore preserves multi-wheel planning; it does not reduce the board to independent local puzzles. Mandatory interleaving of human groups is not claimed.

## Fairness check

- The cleaned board remains safe during 120 seconds of initial idle.
- The correct plan rescues all twelve with zero losses after that idle and with **60 seconds after every turn**, at 0.7/1.2/2.25 rad/s.
- The designer separately verified the reference plan at 30/60/120 Hz across those three speeds.

These results show that the challenge comes from remembered occupancy and route order, not a narrow timing deadline.

## Bounded shortcut checks

At the fastest tested speed, none of 19 single-turn omissions or 64 fixed-direction wheel-sweep policies completed a full rescue. Three versions that merge repeated quarter-turns into continuous turns also failed to complete their specified playback. One compression rescued eleven and left one waiting; this is an unfinished plan, **not proof of a deadlock**, and a further corrective turn may complete it.

The audit does not claim a unique solution or exclude every arbitrary continuous-input shortcut. The 19-quarter-turn count is a minimum only in the designer's fully settled discrete model. The concrete multi-wheel dependency and delayed loss are stronger difficulty evidence than that count.

## Reproduction

```sh
node --import tsx output/seal-handoff-level/revision-03/critic/final-audit.ts
```

`final-audit.json` contains exact results, the cleaned-board serial hazard handoff trace, and the selected solution trace. No production files were changed by this audit.
