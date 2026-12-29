# Puzzle 14 — Four-door return loop

This replaces the previous five-wheel Puzzle 14 with a new four-wheel board. A/B are the single linked upper pair; C/D are independent lower doors. The wheels form a 2×2 square. A directed square cycle runs A → B → D → C → A, A has an additional outer return to C, and D owns the rescue exit. The old five-wheel central-junction graph is not reused. The two wheel columns plus the left return lane occupy three columns and an 18.4-unit-wide portrait footprint.

The level preserves twelve survivors, one gem per survivor, the original 3.6 walking speed and the existing door rules. Twelve zombies provide the hazards. C starts with two survivor groups, D with a survivor group and a zombie group, and A/B with the other zombie groups.

## Why the player must plan ahead

The exit is beside D's initial people, but the adjacent zombie compartment makes the obvious forward turn dangerous. The correct setup first shifts the upper pair's zombies into B, makes receiving space in C, and returns D's people into C. C can then send people to A while the paired B shifts its hazards. D's remaining zombies must also be moved into C before B hands people down to D.

The A/B pair is then used in alternating directions: one stroke moves a group from A into B while moving B's quarantined hazards; the reverse stroke sends the people down to D while putting the hazards back. C must feed each of these exchanges without releasing its newly quarantined zombie group. Only after that setup can D repeatedly clear the queued people through the exit.

The outer A → C route is an additional return option at A's north mouth. The reference solution keeps its main transfers on the square cycle; the return also makes incorrect upper rotations change where occupants circulate. Every junction is a wheel, with no hidden corridor branching.

The settled whole-pocket model finds a 17-quarter-turn shortest full rescue and a nine-turn earliest partial rescue. Omitting any of the three independent controls (A/B, C or D) exhausts its reachable state graph without a win. These statements are about the settled quarter-turn model, not arbitrary continuous input or measured human difficulty.

## Validation

- Production `RescuePuzzle` rescues 12/12 with zero losses for all nine combinations of 30/60/120 Hz and 0.7/1.2/2.25 rad/s.
- The timed proof uses six-second walking pauses. Four-, six-, ten- and sixty-second pauses all pass after 120 seconds of initial observation. There is no reaction deadline.
- Using B as the linked pair's handle also passes.
- Forty-eight fixed-direction cycling probes find no full rescue. This is a bounded shortcut check, not a proof against every simple strategy.
- The geometry audit confirms orthogonal arrows, containment in the authored floor, no floor overlaps between routes, and no intersections with unrelated wheels. Every corridor meets the original 0.4-radian door-mouth opening width.

| Recorded wrong continuation | Safe turns before first loss | First loss on turn |
|---|---:|---:|
| Reverse D's initial clearance | 14 | 15 |
| Reverse the upper pair's handoff | 9 | 10 |
| Skip C's receiving-space preparation | 4 | 5 |

These mistakes are delayed failures under the recorded continuations, not claims that every alternative move is unrecoverable. The safe prefixes have no lost or bitten survivors.

`candidate.json` and `timed-proof.json` are ready for campaign integration. `plan.json`, `proof.json`, `audit.json`, `robustness.json` and `failure-prefixes.json` retain the simulator/search evidence. `geometry-audit.json` and `layout.svg` describe the new route geometry. The scripts reproduce the design without editing production files; `audit.ts`, `finalize.ts` and `geometry.ts` verify the stable final candidate.
