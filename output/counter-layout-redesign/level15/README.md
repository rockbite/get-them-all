# Puzzle 15 — Cross Circuit

Five wheels now form a cross: A at the top, B/C/D across the middle, and E at the bottom. The board has three columns, is 20.2 world units wide, and uses a new directed route graph. It is not a mirror, renumbering or rearrangement of Puzzle 13's connections.

The routes are A → C; C → B or E; B → E; E → D or the rescue exit; D → A or C. These form a long five-wheel circuit and shorter return circuits around the independent D buffer. A/E counter-rotate; B/C counter-rotate; D remains independent. The full three-column layout has no additional outer return lane.

There are **12 people and 20 zombies**. The survivor count and one-gem reward per survivor are unchanged, keeping existing scores and rewards valid. All occupants start in closed wheel pockets; 120 seconds without touching a door produces no rescue, loss or bite.

## The planning problem

E begins with two occupied hazard pockets, and C can send another hazard group into its receiving queue. A/E must rock back and forth to move those hazards into D while keeping A's people safe. D then has to clear and redistribute its queued hazards before the paired sources can make the next human handoff. Moving B also rotates central C, so clearing a source simultaneously changes which group C sends towards the exit or the side loop.

The reference solution repeatedly reuses the same receiving space: first for quarantine traffic, then for people, then to clear the remaining exit pockets. A turn can look harmless while leaving a later receiving pocket or exit contaminated. Reversing turn 2 leaves eleven complete turns without a loss; the first loss occurs on turn 12. Omitting that turn stays safe through six turns and loses someone on turn 7.

The settled whole-pocket model finds a **21-quarter-turn shortest full rescue** and a **13-turn earliest partial rescue**. The actual reference playback first rescues a group on turn 14. Omitting any of A/E, B/C or D exhausts its reachable graph without a win. Forty-eight fixed-direction cycling probes find no win. These are evidence within the stated model and bounded probes, not claims about arbitrary continuous hand movement or measured human difficulty.

## Validation and integration

- `candidate.json` and `timed-proof.json` are the stable campaign-ready files, id 15.
- The actual production simulator rescues 12/12 with zero loss across all nine 30/60/120 Hz and 0.7/1.2/2.25 rad/s combinations.
- Opposite-handle playback passes. Initial observation for 120 seconds, and 4-, 8- or 60-second pauses between turns, also pass.
- `failure-prefixes.json` and `robustness.json` record exact delayed-failure prefixes; those prefixes have zero lost and zero bitten survivors.
- `geometry-audit.json` checks three columns, orthogonal corridors, no room overlaps, no unrelated-wheel intersections, and non-isomorphism to Puzzle 13 while ignoring numbering and ports.
- `schematic.svg` shows the new route geometry. `proof.json` and `audit.json` retain detailed model/production traces.

The selected occupancy is trial 159 of a bounded seeded search; search stopped once a robust 21-turn candidate was found. Reproduce the selected board checks with `audit.ts`, `finalize.ts` and `geometry.ts`. The scripts write only this design folder. Campaign integration and browser acceptance belong to the parent task.
