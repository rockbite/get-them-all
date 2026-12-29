# Puzzle 15 — Remote Quarantine

This is a new Counter-Rotation board for the actual campaign. It keeps the approved compact five-wheel geometry (at most three columns including the outer return lane), but changes the transmissions and starting occupants. **A/E** and **B/D** are paired across the board; **C** is independent. No production files were edited while designing it.

Twelve people begin in A's north/west pockets and C's south pocket. Twelve zombies occupy B north, D north and E west. Moving an upper source therefore also moves a lower receiver or the exit wheel. The separate C control is a shared buffer for people and quarantine traffic.

The critical early decision is to clear C's south pocket before using A/E to move E's zombies into that space. Turning A/E the other way sends the zombies towards the rescue exit. That mistake does not immediately lose anyone, but contaminates the destination that later groups need. B/D then has to clear its return traffic while receiving A's people; after that, C, B/D and A/E must be reused in sequence for the three rescue groups. The plan reverses both transmissions. Simply treating the receiving wheel as a static destination fails.

## Proof and limits

- `candidate.json`: authored board, id 15; unchanged compact floor geometry.
- `timed-proof.json`: production verifier record with the solution, equivalent input through the other handles, and two named unsafe plans.
- `plan.json`: standalone timed solution record.
- `proof.json`: deterministic search result plus complete actual-simulator trace. The reference solution takes **18 quarter-turns**, with the first four survivors rescued on turn 12.
- `audit.json`: all speed, pause, dependency and unsafe-plan results.
- `failure-prefixes.json`: safe prefix lengths for the delayed mistakes.

The settled occupancy model finds an 18-turn shortest full rescue and a seven-turn earliest partial rescue. These are bounds for that discrete model, not a claim about arbitrary continuous hand movement or measured human difficulty. Exhaustive searches with any one of the three controls omitted find no full rescue (33, 74 and 167 reachable states respectively). Each control therefore matters to the multi-step solution in that model.

The actual production `RescuePuzzle` rescues **12/12 with zero losses** at all nine combinations of 30/60/120 Hz and 0.7/1.2/2.25 rad/s. The same plan passes using the other member of both linked pairs. It also passes after 120 seconds of initial observation and with 4-, 8- or 60-second pauses between moves. There is no reflex deadline.

Two real-simulator wrong-plan checks expose delayed consequences:

- Reverse the second turn: no losses for 11 turns; the first loss occurs on turn 12.
- Omit the second turn: no losses for 10 turns; the first loss occurs on turn 11 of the shortened sequence.

Reproduce with `node --import tsx output/counter-rotation-expansion/level15/audit.ts`. The search is deterministic (`search.ts`, seed 1515); the selected candidate was trial 136 of 180. Browser and campaign integration verification are owned by the parent task.
