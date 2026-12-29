# Seal & Handoff — quarantine revision

This candidate changes the two-wheel teaching board into an occupancy puzzle using existing engine rules. It keeps four survivors, reward `"1"`, capacity four, the same two wheels, and no new engine behavior. It adds a second zombie for a specific structural reason: the two survivor groups occupy opposite source compartments and both intervening compartments contain a zombie. Every route from one survivor release to the other therefore passes a hazard.

`final-candidate.json` is the deliverable. Earlier `candidate.json` is a rejected single-pursuer experiment: both survivor waves could be merged into one receiving compartment and rescued with the old solution. Do not ship it.

## Layout and actual decision

- A, above: north H×2, east Z×1, south H×2, west Z×1; starts at 45° so its south outlet is closed and everyone is safely contained.
- B, below: empty, north inlet and south rescue outlet; starts at 45°.
- A→B: one straight passage. There is no floor pursuer and no time pressure while a door is stationary in a safe state.

The first pair can be rescued normally. Releasing the other pair necessarily releases an intervening zombie first. B must receive this zombie and rotate its occupied compartment behind a side wall, exposing an empty inlet compartment. Once the second pair boards, the player must choose the half-turn that keeps the zombie away from the rescue mouth. The opposite half-turn sends the zombie out first and makes the final rescue fail.

This makes compartment occupancy persistent information. The receiving door's state after the first handoff changes the valid second handoff. Merely repeating the first transfer, merging everyone into a single pocket, or dumping the hazard out of the exit fails.

## Real-input solution

Positive turns are clockwise; negative turns are counterclockwise. Waits below allow walking to settle; they are minimum presentation pauses, not precision deadlines.

1. B−45° opens its empty north inlet.
2. A−45° releases the first pair; wait 4 s.
3. B+180° rescues that pair; wait 3 s.
4. A+90° releases the intervening zombie; wait 4 s for it to board B.
5. B+90° parks the zombie at the east wall and exposes an empty north compartment.
6. A+90° releases the second pair; wait 4 s.
7. B−180° carries the second pair safely to the south exit while moving the zombie east→north→west; wait 8 s.

The mirror solution is also valid: reverse the two later A quarter-turns, park the zombie west with B−90°, then use B+180° for the second pair. These alternatives preserve the occupancy decision.

## Validation

Run `node --import tsx output/seal-handoff-level/revision-02/design-a/verify-final.ts` from the repository root. It instantiates the production `RescuePuzzle` and drives `beginDrag`, `drag`, `endDrag`, and simulation updates through `playTimedRescueSolution`. No actor teleporting, state manipulation, forced win, or alternate simulator is used.

`proof.json` records:

- Correct and mirrored sequences:4 rescued, 0 lost,25.717 seconds at 1.2 rad/s.
- Initial 120-second idle:0 rescued, 0 lost,all actors safely riding.
-36 successful cases:0.5/0.7/1.2/2.25 rad/s ×30/60/120Hz ×4/8/60-second pauses.
- Repeat the first handoff:2 rescued, 1 lost.
- Leave the incoming hazard route open while merging groups:0 rescued, 1 lost.
- Use the wrong final rotation direction:2 rescued, 1 lost; the zombie attacks at the exit.
- Send the zombie to the exit before the second group:2 rescued, 1 lost.

Independent critic testing is under `../critic/`; its first 252 fast-skip and repeated-handoff probes found no winning bypass. This is targeted adversarial evidence, not an exhaustive proof over arbitrary continuous inputs. The original 10 boards and production game files were not edited by this candidate task.
