# Counter-Rotation — five-wheel challenge

This folder retains the separate playable review of the next mechanic after Seal & Handoff. The approved board is now integrated into the actual campaign as Puzzle 13; see `../counter-rotation-integration/README.md`. The five doors fit within three columns, including the outer return lane. It reuses the original door geometry, continuous passenger simulation, characters and rendering; the campaign and its saves are not part of this preview.

Two pairs are mechanically linked: **A ↔ B** and **D ↔ E**. Drag either member and its partner turns through the same angle in the opposite direction. **C** remains independent. Releasing the handle stops both linked doors. There are twelve people to rescue.

The compact route geometry is retained from the approved three-column Seal & Handoff board. Passenger placement and coupled motion create a different problem: both pairs begin occupied, and the independent middle wheel provides temporary holding space while the pairs are reused. The reference route reverses both pairs; an alternate route keeps the upper pair turning one way, while the lower pair still needs reversal. Moving the desired group also changes another group's destination.

The independent settled-state audit needs ten quarter-turns before even the first group reaches safety. Omitting any of the three controls prevents a full rescue in that model.

The board has no countdown. The verified plan tolerates a long pause after every move. Its reference solution has 19 quarter-turns; this is a tested plan and a minimum in the settled occupancy model, not a claim about arbitrary continuous controls or measured human difficulty.

The design proof and its spoilers are under `design-a/`. The independent audit and browser acceptance are kept separately under `audit/` and `qa/`.

## Open and rebuild

The local review is served at **http://127.0.0.1:5195/**. Drag a wheel; use **Pause** to inspect the position and **Replay** to start a fresh attempt. The game has no persistent progress in this review.

```
node output/counter-rotation-level/build.mjs
```

This builds the isolated entry and its required HUD assets into `/private/tmp/gto-counter-rotation`. Serve that folder with a local static server. The build does not edit or publish the campaign.

## Validation

The preview-specific typecheck and all nine coupling contract tests pass. The exact preview simulator also passes nine speed/cadence combinations, input through either partner, 120 seconds of initial idle and 60-second pauses after every correct turn. Independent searches and two delayed wrong-plan replays are recorded in the design and audit folders. Browser evidence uses actual touch events, without solver playback or state injection.

Actual touch validation rescues **12/12 with zero losses** in nineteen turns. Replay, Pause/Resume and visible mistake feedback pass. The full board and controls fit 390×844 and 375×667 phones, plus the desktop host, without scrolling. See `qa/acceptance.md` and `qa/browser-results.json` for evidence.
