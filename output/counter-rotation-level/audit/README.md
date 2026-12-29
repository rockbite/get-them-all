# Independent Counter-Rotation audit

The selected board fits the user’s requested envelope: five wheels in two wheel columns, plus the outer return lane as the third column. Its geometry, mouths and routes are identical to the previously audited compact Seal & Handoff layout; the new paired motion and initial occupancy change its planning problem. This is an isolated preview and the campaign catalog is unchanged by this audit.

## Planning depth

The two transmissions make one stroke affect two occupied wheels. The early lower-pair turn exchanges two hazard groups at once; C must first free its receiving pocket. Later D/E must reverse to reorganize those hazards, and only then can the pair serve as the exit pipeline. This is an occupancy dependency with generous walking pauses, rather than a short reaction window.

Independent exhaustive searches of the settled quarter-turn abstraction found:

- The first rescued group requires at least 10 turns. That 10-turn plan also rescues four people with zero losses through the real simulator.
- A complete rescue takes at least 19 quarter-turns in this abstraction. The selected 19-turn plan was independently replayed after 120 seconds idle: 12/12 rescued, zero losses.
- Ignoring A/B, C or D/E cannot rescue everyone. The corresponding reachable graphs exhausted after 57, 6 and 291 states.
- D/E cannot remain one-way. The counterclockwise-only and clockwise-only graphs exhausted after 2,214 and 4,395 states without a full rescue. This forces preparation before reversing the coupled pair.
- Keeping both pairs one-way fails for all four direction combinations. There is, however, a valid 20-turn alternative that keeps A/B counterclockwise and reverses D/E; it also rescues 12/12 in the real simulator. Therefore the reference plan’s upper-pair reversal is a choice, not a universal requirement.

These are exact results for the abstraction, not claims of optimality for arbitrary continuous drags or proof of subjective human difficulty.

## Delayed consequence

Omitting the reference plan’s third turn (the first lower-pair exchange) remains loss-free through 13 subsequent input steps. The unchanged continuation then loses a survivor during its final pipeline, confirmed through the actual `CoupledPuzzle` wrapper. The early mistake changes which hazard occupies a later receiving pocket. This establishes a multi-step consequence; it does not prove that the altered state cannot be recovered through a different continuation.

## Implementation seam

`CoupledPuzzle` uses the normal selected-wheel crank input and feeds its exact opposite into the linked partner before the original update. Both drives advance together on the production simulator’s 120 Hz internal clock, before traffic and encounters. Releasing input resets both drives. The wrapper does not assign actor positions, teleport angles, bypass collision or award rescue directly. `RescueScene` remains reusable without campaign changes.

`results.json` contains the searches, alternate plan and real traces. `first-rescue.json` contains the separate first-rescue check. Reproduce with:

```
node --import tsx output/counter-rotation-level/audit/check.ts
node --import tsx output/counter-rotation-level/audit/first-rescue.ts
```
