# Independent difficulty audit

The final two-wheel candidate in `../design-a/final-candidate.json` has a meaningful planning dependency: the first rescue leaves B available, but releasing the second survivor group necessarily passes a zombie compartment in A. The player must deliberately receive and isolate that zombie before loading the second group. The correct final rotation depends on which side now contains the zombie.

This is harder reasoning than the original board's single receiver-closing window. It does not rely on a tighter deadline. Source and receiver remain actual four-compartment rotating doors, and the engine's species-neutral outlet and collision behavior creates the consequence.

## Final candidate checks

Run from the repository root:

```sh
node --import tsx output/seal-handoff-level/revision-02/critic/final-a-audit.ts
```

`final-a-audit.json` records real `RescuePuzzle` runs through `playTimedRescueSolution`, with no actor mutation or forced success.

- 840 initial group-merging and continuous-turn probes: zero full rescues. These include both opening directions, extended donor rotations, both receiver half-turn directions and full turns, pauses from zero to six seconds, and speeds 0.7/1.2/2.25 rad/s.
- 840 alternate parking/final-turn probes: 94 successful alternatives. Every success still deliberately parks the zombie sideways, at ±90° or ±135°. Omitting parking, or stopping at ±45°, produced no win in this sampled set.
- Correct and mirrored solutions both rescue all four at 0.5/0.7/1.2/2.25 rad/s.
- Repeating the first handoff, merging with the hazard route open, sending the zombie to the exit, and using the wrong final rotation each cause a loss at every sampled speed, including the fastest permitted 2.25 rad/s.
- Initial idle for 120 seconds is safe. The correct solution after that idle still rescues all four.

The earlier double-candidate fast-skip sweep also found zero wins among 252 attempts to bypass its intervening zombie with donor half/full rotations after rescuing the first group. Removing its unused floor branch did not change the final candidate's actor layout or route.

This is targeted adversarial evidence, not an exhaustive proof over arbitrary continuous input. Legitimate alternative quarantine solutions are acceptable. The useful acceptance condition is that easy greedy behavior fails while occupancy-aware choices succeed; a unique prescribed angle sequence is unnecessary.

## Rejected approaches

The first two-wave candidate had two adjacent survivor groups and only a floor pursuer. It failed the difficulty test: 124 of 522 combining probes won. At 1.2 rad/s, simply opening B, turning A 180°, waiting 1.5–3 seconds, and turning B either way rescued all four. Its longer quarantine solution was optional. See `a-bypasses.json`.

The three-wheel return-loop candidate resisted 1,296 attempts to omit route clearing, but its claimed mandatory initial staging was optional. In version two, 115 of 324 no-staging probes won by clearing B and releasing A before threats completed the long return walk. See `loop-v2-probes.json`. That design still contained an interesting preclear choice, but the final two-wheel candidate supports the stated occupancy dependency more directly.

## Reusable checking strategy

`probe.ts` accepts a layout JSON and a named-plan JSON:

```sh
node --import tsx output/seal-handoff-level/revision-02/critic/probe.ts path/to/layout.json path/to/plans.json
```

Each plan is an array of `{ "wheel": 0, "degrees": 90 }` or `{ "wait": 4 }` steps. Playback stops at the first loss, so a failed result may show one lost survivor even when continuing would lose more.

For future harder concepts, first test combining groups, reversing half-turns, moving continuously past dangerous mouths, waiting until everything settles, omitting preparation, and using a 45° closed position. Then verify that the intended sequence tolerates slow input and long safe pauses. Solution length alone is not a difficulty measure.

No production game files were edited by this audit.
