# Counter-Rotation — Exchange Before Escape

Five wheel doors, two opposite 1:1 transmission pairs (A/B and D/E), and independent transfer wheel C. The footprint is the already-audited compact geometry: two wheel columns plus the outer return lane, 18.7 world units wide. Geometry is reused deliberately so the changed decision rule can be compared directly. The occupants and solution are new. This artifact does not alter the live catalog.

## The planning problem

A starts with one survivor group. B starts with one survivor group and one zombie group in separate pockets. C holds the third survivor group. D and E each hold a zombie group. All groups contain four occupants.

Turning either member of a pair turns its partner equally in the opposite direction. Thus sending A's people toward B simultaneously advances B's zombie toward C; C must already have room. Preparing the lower D/E pair simultaneously sends one zombie toward C and receives the other into E. Both ends of each stroke must be prepared.

The successful plan has three dependencies:

1. Move B's people into C, then temporarily send them backward to A. This clears C's south pocket for E's zombie during the lower pair's exchange.
2. Use that lower-pair exchange to reorganize hazards before draining A. A's outgoing survivor handoff and B's outgoing zombie handoff happen during the same stroke. Once A is empty, C can return B's zombie into it. A/B must then reverse direction to advance the remaining people while holding the quarantine.
3. Reuse C to separate the lower zombies from the arriving people, and send both lower zombies around the outer return into A. Only then can D/E become the repeated exit pipeline. The final paired turns carry a group out of E while delivering the next group from D.

Skipping the early lower exchange can look harmless for thirteen later input steps before a loss occurs during the final pipeline. Reversing the fifth turn can also remain safe through four later steps before losing someone. These are observed failures of those continuations, not claims that every deviation is unrecoverable.

## Evidence

`candidate.json` is the selected RescueLayout. `pairs.json` is `[[0,1],[3,4]]`. `plan.json` has 19 quarter-turn commands at 1.2 rad/s, with six-second walking pauses. `proof.json` includes the discrete search and real-simulator state trace. `audit.json` includes the full validation matrix and delayed wrong continuations. `wrapper-verification.json` repeats acceptance through the exact `CoupledPuzzle` class used by the preview, including input through either partner and stop-on-release.

- All twelve survivors escape with zero losses under the actual RescuePuzzle traffic and encounter rules.
- The same plan passes at 30/60/120 Hz and 0.7/1.2/2.25 rad/s with six-second waits (9/9).
- The plan remains safe after 120 seconds idle and with 60-second pauses after every turn. There is no reaction deadline.
- At the demonstrated 1.2 rad/s, three-, four-, five- and eight-second pauses also work. The fastest input with only three-second pauses can reach an occupied destination before the preceding group has cleared; waits should be based on visible arrival, not blind rapid clicking.
- Forty-eight fixed-direction three-control sweep probes fail to rescue everyone; see `robustness.json`.
- Exhaustive breadth-first search of the settled, quarter-turn abstraction finds a 19-turn minimum. This is not an optimality claim for arbitrary continuous inputs.
- The search examined 500 seeded occupancy assignments on the same topology; 481 had a bounded abstract solution. The selected board combines the longest verified abstract solution found with robust continuous play.

## Simulation method

`replay.ts` uses the preview’s `CoupledPuzzle` wrapper, which feeds normal crank samples to the selected wheel and exact opposite samples to its linked partner before each `RescuePuzzle.update`. Both are advanced on the production 120 Hz internal clock. It resets both drives on release; it does not teleport angles, bypass collision, or mark anyone rescued. The preview wrapper should use the identical drive relationship.
