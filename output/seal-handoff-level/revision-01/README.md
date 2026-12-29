# Seal & Handoff — level 11 design evidence

Play locally at **http://127.0.0.1:5193/?puzzle=11&webgl** while the development server is running. This direct review entry uses temporary in-memory progress and leaves the saved player untouched. Reload starts a fresh review. Normal progression unlocks Puzzle11 after completing Puzzle10.

The layout has two normal four-compartment wheel doors, four survivors and one visible pursuer. The donor is above the receiver. A short shared lane connects them; a longer side approach gives the pursuer a visible travel time. The receiver starts at 45°, with a blade across its north mouth.

The board is safe to inspect before anyone enters the shared lane. The pursuer activates once on the first human entry, then follows the existing room navigation, queue, admission and compartment encounter rules. It remains physically present throughout; there is no timed spawn or teleport. Boarding the receiver does not cancel the approaching threat.

The decision is to prepare the receiver, let the complete group board, then rotate its occupied pocket away before the pursuer enters that same pocket. Waiting for all traffic to settle is unsafe. Turning too early leaves survivors behind; turning too late lets the pursuer share their compartment.

## Candidate and proof

`candidate.json` records the selected layout. `candidate-proof.json` records ordered relative wheel turns and waits. The integrated source of truth is now `src/game/data/minigames.json` level 11 and `tools/puzzles/timed-solutions.json`. Wheel indices are zero-based: A=0, B=1. At 1.2 rad/s:

1. B −45° opens the receiving mouth.
2. A +180° releases all four survivors.
3. Wait 3s for the full group to board B.
4. B +180° seals behind the group and carries them to the south rescue mouth.
5. Wait 8s for rescue settlement.

The solution rescues 4/4 with no losses. Holding the receiver for 6s after A instead loses all four. Sending A first and leaving B closed likewise loses all four. An early 0.5s receiver turn fails full rescue. An initial 120s idle leaves everyone safe and the pursuer in place.

## Measured timing window

The sweep varies the delay between completion of A’s half-turn and the start of B’s rescue turn, at 0.125s increments and a 60 Hz update cadence. These are sampled safe bands, not exact analytic boundaries.

| Drag rate | Earliest successful delay | Latest successful delay | Sampled width |
|---|---:|---:|---:|
|0.7 rad/s|1.250s|4.125s|2.875s|
|1.0 rad/s|1.750s|4.625s|2.875s|
|1.2 rad/s|1.875s|4.750s|2.875s|
|1.6 rad/s|2.125s|5.000s|2.875s|
|2.25 rad/s|2.375s|5.250s|2.875s|

The same 3s wait succeeds across these rates. Their common interval is 2.375–4.125s. Each rate has nearly 3s of successful timing; the visual cue is the complete group inside B, not a hidden stopwatch.

## Recorded verification

`verify-candidate.ts` runs the implemented `RescuePuzzle`, with no state mutation or adapter. `final-proof-results.json` records nine full-rescue checks, nine incorrect-plan checks, safe initial idle, successful rescue after idle, zero-time pause, and five timing sweeps. This exploration script uses the candidate snapshot to keep the sweep reproducible.

`tests/game/rescue-seal-handoff.test.ts` uses the live catalog, authored timed proof and shared production debug playback. Its focused run passed **22/22 tests**, covering:

- Full rescue at 30/60/120 Hz and 0.7/1.2/2.25 rad/s.
- Late, receiver-closed and too-early failures at all three frame rates.
- Safe initial idle, no activation from preparing the empty receiver, activation on human entry, continued pursuit after boarding, and a paused handoff retaining state.
- Initial angles carrying preloaded passengers in their original pockets.
- Rejection of nonfinite angles and malformed room-pursuer references, positions or counts.

Run from the repository root:

```
node --import tsx --test tests/game/rescue-seal-handoff.test.ts
node --import tsx output/seal-handoff-level/verify-candidate.ts
```

The initial passive-wave sketch was rejected because reversing the donor avoided the intervening zombie pocket. The final design uses the narrow authored `roomThreats` activation seam, so the pursuer remains a live timing constraint after the first release. Optional wheel `initialAngle` provides a visibly closed receiving mouth. Existing levels without those fields retain their original behavior.

## Integrated acceptance

- `npm run build` passed. Release assets exclude the direct-playtest entry, solution playback and debug snapshot hook.
- `npm run puzzles:verify` passed all11 boards, including the original ten stored solutions and the new timed success/failure proofs. The original ten layout records are identical to their pre-change versions.
- `npm run test:game`: **1059/1059 passed**; `npm run test:platform`: **226/226 passed**. Summary files are included here.
- Normal mouse drags and touch-only drags both rescued4/4 with no losses in the actual game. The touch run also paused through Exit, resumed through Continue, and returned to the park through normal settlement. Releasing a touch held the wheel angle; Replay restored the receiver’s45° starting pose.
- A closed-receiver mistake caused an observed survivor loss. Persistent browser storage was unchanged by successful play, replay and settlement; reload restored a fresh review attempt. Separate storage-isolation tests also cover preferences and reset.
- Desktop1440×1000 and mobile390×844 captures show the initial board, live handoff, sealing motion, failure, pause, park return and fully visible11th map gate. Browser JavaScript errors: **0**. See `browser-results.json` and the PNGs.
- The extended road still uses2× art. A best-fit shelf packing pass keeps the HUD atlas at2048×4015, below the4096 limit, without changing source pixels. `atlas-validation.json` records558 aliases with verified pixels, gutters and nonoverlapping frames.

Browser acceptance used the development WebGL backend. These checks establish gameplay and integration behavior; they do not establish player comprehension, production tuning or physical-device performance. Unrelated working-tree changes were preserved.
