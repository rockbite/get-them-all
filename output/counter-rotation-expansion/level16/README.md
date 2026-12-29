# Puzzle 16 — Remote relay

Five wheels occupy the same compact three-column footprint, reflected horizontally so the rescue exit is at bottom-left and the outer return lane is on the right. A/D and B/E are counter-rotating vertical pairs; C is independent. The board starts with sixteen people and twelve zombies. Its occupants and pairing are different from Puzzle 13 and the other expansion boards.

Turning A releases or collects people upstairs while D moves in the opposite direction at the lower handoff. Turning B changes the upper buffer while E changes the final exit. A safe lower transfer therefore depends on both upper wheels' contents, not just the wheels beside the people being rescued.

The opening lets one group escape, but the remaining groups share the upper source and central buffer with zombies. C must first exchange people and zombies between the loops; the pair reversals move those zombies back around the outer return lane. Only after the upper occupants are parked safely can the player repeat the C → D → E relay for the remaining groups. Every relay step still counter-rotates a remote upper wheel. The solution trace records these exchanges; it does not inject actors or grant success.

The settled whole-pocket model has a minimum full-rescue plan of **24 quarter-turns**. All three controls (A/D, B/E, C) are necessary. Removing any control exhausts the reachable graph without a win. Restricting both pairs to fixed directions also exhausts all four sign combinations without a win. The first group can be rescued in three turns with a different plan, so the challenge lies in saving everyone rather than preventing early partial success. These statements describe the settled model, not arbitrary continuous controls or measured human difficulty.

## Production proof

- 16/16 rescued, zero losses, for all nine combinations of 30/60/120 Hz input and 0.7/1.2/2.25 rad/s.
- 120 seconds of initial observation and 3, 4 or 60 seconds after every turn all pass.
- Input through the opposite member of each pair also passes.
- Reversing transfer 2 stays safe for eight complete turns and causes the first loss on turn 9.
- Omitting transfer 13 stays safe for nineteen complete turns and causes the first loss on turn 20.
- Both delayed prefixes have zero losses and zero bitten survivors before the later transfer exposes the mistake.

`candidate.json` is the stable final board. `timed-proof.json` matches the campaign proof schema. `plan.json` is the readable turn-only plan. `proof.json`, `robustness.json`, `audit.json`, `failure-prefixes.json` and `failure-acceptance.json` retain replay and search evidence.

`search.ts` performs the bounded original-orientation search. Run `finalize.ts` only after that search: it mirrors the candidate and plan, verifies production playback and writes the final proof. `audit.ts` searches the mirrored board independently; `failure-check.ts` validates the exact delayed-failure prefixes. No production source files are modified by these tools.
