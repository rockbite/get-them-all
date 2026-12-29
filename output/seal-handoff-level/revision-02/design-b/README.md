# Three-wheel quarantine loop — research alternative

This is a data-only candidate for a later escalation. It was **not selected for Puzzle 11**. No production files were edited by this exploration.

## Design

- Four humans start in source wheel A. Middle wheel B starts with one enemy in each of two opposed compartments. Final wheel C receives B's handoff through a corridor with a waiting pursuer.
- B's west outlet returns through a loop to A. The player can empty B into A before bringing humans through B, then perform the timed handoff into C.
- `candidate.json` returns enemies into A's west compartment. `candidate-v2.json` returns them into A's north compartment, initially occupied by humans.
- V2 offers a safe staging strategy: move humans sideways behind A's blade before opening B's return route. **Staging is optional.** A player who clears B and releases A promptly can leave before the enemies return.

## Real-engine evidence

The scripts use `RescuePuzzle` and its normal drag/update API, without state mutation or adapters. Angles below are relative door angles, not handle angles.

V2 safe plan, wheel indices A=0/B=1/C=2:

```text
A +90°, C −45°, B −45°, wait 2s, B −180°, wait 12s,
A +90°, wait 3s, B +180°, wait 3s, C +180°, wait 10s
```

- This rescued 4/4 with no losses at 30/60/120 Hz and speeds 0.7/1.2/2.25 rad/s: all nine sampled combinations.
- Idle for 120 seconds lost nobody.
- At 1.2 rad/s, changing the 12-second preparation pause to 0/2/4/6/8/10/30/120 seconds still rescued everybody. The pause is presentation pacing, not a difficulty requirement.
- The sampled final-handoff windows were 1.25–4.00s at 0.7 rad/s, 2.00–4.75s at 1.2, and 2.50–5.25s at 2.25. Each sampled width was 2.75 seconds. These are sampled intervals, not analytic boundaries.
- Waiting for the return without first staging A lost 4/4. Reversing B's clearing direction lost 4/4. Reversing A by −270° after its staged pause lost 4/4.
- Critic testing found no full rescue in 1,296 sampled naive/preclear-omission probes against V1, but this is bounded evidence rather than a proof of necessity.
- Critic testing found 115 successful plans among 324 V2 no-staging probes. A concrete bypass is `C −45°, B −45°, B −180°, A +180°, wait 3s, B +180°, wait 3s, C +180°, wait 12s` at 0.7 rad/s. Do not describe A staging as mandatory.

Local outputs: `verification-v2.json`, `proof-v2.json`. Critic's broader sweep is in the sibling `critic/` folder.

## Comparison with the selected direction

The three-wheel loop adds an enemy-clearing dependency and a second handoff. Its strengths are safe indefinite staging, recognizable spatial quarantine, and preservation of four-human rewards. Its costs are a taller board, a long return corridor, and an optional staging step whose apparent necessity disappears when players move promptly. The loop's strongest invariant is clearing B before ordinary forward transfer, rather than a mandatory intermediate pause.

The selected two-wheel interleaved human/enemy/human/enemy arrangement is more compact and makes the first transfer leave enemy occupancy that affects the next transfer. That direction better targets persistent decisions for the current level. The loop remains a candidate for a later level after the player already understands quarantine; it should not be sold as a proven hard puzzle or a unique solution.
