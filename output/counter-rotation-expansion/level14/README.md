# Puzzle 14 — One linked pair

A/B form the only counter-rotating pair. C, D and E are independent. Five wheels and the existing compact three-column path footprint keep the interaction readable while the occupants create a new puzzle. The board starts with twelve people and twelve zombies. It reuses the approved route geometry, not Puzzle 13's occupants or its second coupling.

The upper pair initially contains all three human groups and two zombie groups. C and D are empty, but E's receiving pocket is occupied by zombies. A turn that frees one upper group also moves the opposite wheel's occupants. The player must use C to move the zombie groups out of the transfer lane, reverse the linked pair to bring people through, and preserve space for the remaining groups. Clearing E sends its zombies back into C, so doing that before C has finished forwarding people creates a later collision. D then queues the three human groups for E to rescue.

This introduces only one linked relationship, but its consequences reach across the whole board. The first group cannot be rescued in fewer than nine quarter-turns in the settled occupancy model. A complete settled-model solution requires nineteen quarter-turns and uses all four controls (A/B, C, D, E). Omitting any one control exhausts the reachable state graph without a win. These are bounds in the stated model, not claims about arbitrary continuous controls or measured human difficulty.

## Production simulation proof

`timed-proof.json` has the campaign-compatible record: the solution, the same solution using B as the pair handle, and three delayed unsafe plans. Every turn uses the normal production `RescuePuzzle` drag input and physics; no actors or result state are edited.

- All nine combinations of 30/60/120 input updates per second and 0.7/1.2/2.25 rad/s rescue 12/12 with zero loss.
- A 120-second observation pause and pauses of 3, 4, 8 or 60 seconds after every turn all pass. There is no reaction-time requirement.
- The mirrored handle plan also rescues 12/12.
- Sixty-four fixed-direction cycling patterns produce no win. This is a limited shortcut probe, not exhaustive proof against all simple strategies.

Delayed wrong plans are recorded by name in `timed-proof.json`, with exact safe prefixes in `robustness.json`:

| Wrong plan | Safe turns before first loss | First loss on turn |
|---|---:|---:|
| Omit the upper-pair reset | 5 | 6 |
| Reverse C's quarantine move | 9 | 10 |
| Reverse E's clearance move | 16 | 17 |

`candidate.json` is the final authored board. `proof.json` retains the bounded search result and full production trace. `audit.json` retains the detailed speed, pause, mirror and wrong-plan results. `robustness.json` is the compact acceptance summary. Scripts in this folder reproduce the evidence without editing the campaign.
