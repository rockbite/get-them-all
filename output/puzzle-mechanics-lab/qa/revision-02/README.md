# Revision 02 validation evidence

This evidence covers the revised standalone presentation with continuous four-pocket wheel doors. The ten proposed mechanics and combined teaching board all use real angular motion, persistent pockets and geometric mouth clearance in the presentation model. It does not validate a change to the production game.

## Recorded results

- `model-results.txt`: **79/79 revised wheel checks passed** using `../wheel-model-checks.mjs`. Coverage includes continuous admission and carrying, finite corridor capacity, shared-compartment encounters, all eleven solution/mistake scenarios, mechanism-specific state, ratchet threshold tolerance, noise-target commitment and later crank retargeting, and presentation-only import boundaries.
- `browser-results.json`: **90 checks passed**, with **0 JavaScript errors** and **0 remote runtime requests**. The recorded desktop viewport is **1440 × 1120**; mobile emulation is **390 × 844**.
- Browser checks cover all eleven boards, all twenty-two teaching replays, all thirty-three detail tabs, the four angular shortcuts, actual non-cardinal dragging, stop-on-release, undo/reset, clock pause/step/wait, the ten-board source audit, eight research references, weighted comparison, the combined recommendation, and mobile layout/touch interaction.

Some mistake replays intentionally end with a recoverable stalled plan. The pass condition is the advertised consequence, not that every wrong plan kills a character. Delayed Drive tests both the immediate passenger on A and the delayed passenger on B; the initially empty Crank Decoy and combined wheels still have functional authored outlets.

## Evidence files

- `{concept}-correct.png` and `{concept}-wrong.png`: paired replay outcomes for `handoff`, `gears`, `echo`, `noise`, `clutch`, `budget`, `buffer`, `ratchet`, `rendezvous`, `patrol` and `combo`.
- `desktop-wheel-lab.png`, `mobile-wheel-lab.png`, `mobile-wheel-controls.png`: main presentation and review controls.
- `wheel-drag-in-motion.png`, `wheel-drag-stopped.png`, `wheel-mouth-closed.png`: continuous-angle behavior and physical gate closure.
- `desktop-research.png`, `desktop-decision.png`, `weighted-comparison.png`: original-board audit, recommendations and scoring.
- `mobile-progression.png`, `mobile-comparison.png`, `mobile-combined-solution.png`: mobile reading, contained comparison-table scrolling and the combined solution.

The browser entry point is `../wheel-browser-checks.mjs`; it requires its configured isolated Chrome debugging session. The model entry point runs from the repository root with `node output/puzzle-mechanics-lab/qa/wheel-model-checks.mjs`. The HTML itself needs neither the test session nor a server.

## What this establishes

The checks establish that the presentation opens offline, the wheel controls operate the shared model, the illustrated plans produce their stated outcomes, and the reviewed desktop/mobile-emulation layouts remain usable. Screenshots supplement the behavior checks; their appearance alone is not a solver proof.

The presentation simplifies production geometry, body clearance, routing, collision thresholds and encounter timing. It is not the production solver and does not claim numerical or pixel parity. The original game's ten full-rescue proofs and seven unsafe-order examples belong to the separate existing-game audit. No production level, save, service or deployment was changed for this revision.

Physical-device performance, actual GPU sample count, accessibility testing with assistive technology, player comprehension, difficulty, commercial novelty and production integration have not been validated. Ranking scores and proposed intermediate/advanced variations remain editorial design judgments. Revision 01 evidence is archived in `../revision-01/` and applies to the superseded presentation.
