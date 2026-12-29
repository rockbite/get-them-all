# Puzzle 16 — U-loop relay

This is a new five-wheel U-shaped board, with two wheels across the top and three across the bottom. A/D and B/C are counter-rotating pairs; E is independent. Six one-way corridors form a five-wheel perimeter loop plus a lower C-to-D return. E also leads to the rescue exit. This differs structurally from Puzzle 13's seven-corridor graph and from the new square and cross boards; it is not a reflection or relocation of that route network.

The board is 20.2 world units wide and uses three wheel columns. Long upper and side routes surround an open center. The short lower return is separate from E's exit and safe circle. All corridors are orthogonal, with no overlaps between different corridors or unintended wheel intersections. `geometry-audit.json` and `schematic.svg` document the layout.

## The planning problem

All sixteen survivors begin in two groups on C and two on D. D also contains a zombie group; two more zombie groups occupy A. The upper linked doors cannot simply be turned to feed the exit: rotating A to clear its hazards also moves the occupied D, while rotating B counter-rotates the crowded C.

The lower C/D return participates in sorting people while the upper loop is used to separate hazards. C can send groups both upward to A and around the lower return to D. The receiving compartments therefore have to be prepared several moves earlier. A/D reversals transfer people out of the lower bottleneck without bringing A's hazards back into them. B/C then gathers the survivor groups toward E while leaving hazards isolated in A and D.

E receives a zombie before it receives the rescue queue. Clearing that zombie back toward D must happen before E becomes the final rescue pipeline. Reversing that clearance appears safe for several later moves, but places the hazard where the survivors will eventually exit. Only after the sorting stage can E turn repeatedly to rescue all four groups.

## Evidence and limits

- The reference solution rescues 16/16 with zero loss in 21 quarter-turns. A fresh breadth-first search reproduces 21 as the minimum in the settled quarter-turn model; the earliest partial rescue takes seven turns and was replayed in production.
- All three controls (A/D, B/C and E) are necessary in that model: omitting any one exhausts the reachable graph without a full rescue.
- All nine combinations of 30/60/120 Hz input and 0.7/1.2/2.25 rad/s pass with six-second walking pauses. The same solution works through the other handle of both pairs.
- A 120-second initial observation pause and 4/8/60-second pauses between moves pass. Three-second blind stepping is too quick for the longer routes and loses a survivor; the player must wait for visible arrival, with no deadline requiring a fast response.
- Forty-eight fixed cycling patterns produce no full rescue. This is a bounded shortcut probe, not an exhaustive claim against all simple strategies.
- Omitting transfer 3 stays safe through turn 12 before the first loss on turn 13. Reversing transfer 11 stays safe through turn 17 and causes a loss on turn 18. Exact prefixes and zero-bitten checks are in `robustness.json`.

The reference plan uses all six corridors: four survivors use the lower C-to-D return. That corridor is not individually indispensable; deleting it creates a different board with a 20-turn model solution. The indispensability claim above concerns the three controls.

The move counts are bounds for the stated abstraction, not arbitrary continuous controls or measured human difficulty. `candidate.json` and `timed-proof.json` are the stable campaign integration artifacts. `proof.json`, `audit.json`, `robustness.json`, `route-usage.json` and the scripts preserve the reproduction evidence. No production files were changed by this design task.
