# Tutorial refinements — 2026-12-26

## Enabled Build and red price

With zero gems, the Teacups part still shows an orange, enabled Build button with its 15-gem amount in red. Clicking it leaves the dialog open, spends nothing and builds nothing. Existing `short` audio feedback is requested. Reviewed at 390×844 and 320×568, including reduced motion: `enabled-red-price.png`, `enabled-red-price-small.png`.

## Puzzle result before navigation

The real Puzzle 1 solution reaches 12/12 rescued and opens the existing animated result panel. It stays open until the ordinary Continue control is clicked. The reward is already saved; continuing does not pay again. Evidence: `puzzle-result.png`, `checks.json`. Existing result/retry/reward and analytics tests cover partial attempts, retries, failed writes and repeated dismissal.

## Arrival before the build hand

After Continue, all 12 actual rescued characters enter in the `arriving` phase. The build marker and hand remain hidden. The tutorial waits until every character reaches its place, then waits for the camera to settle on the first attraction. In this browser run that took 5.16 seconds. The hand then appears on Build and follows into the construction dialog. Evidence: `crowd-entering.png`, `arrival-finished-hand.png`, `checks.json`.

Arrival uses the existing instanced crowd, navigation and collision-aware walking. It does not create extra visitors, advance attraction progression, pay Happiness or rotate the manual gate. The saved `arriving` state resumes on reload; a failed completion write keeps the hand hidden until retry. Movement pauses when the presentation is hidden or covered by a dialog.

## Checks

- TypeScript and production build passed (existing Vite chunk-size advisory remains).
- 78 focused tutorial, UI, reward, analytics and save tests passed.
- 59 park tests passed, including real arrival motion and existing queue/ride/gate contracts. These overlap with the focused test set.
- All 12 authored puzzles passed the existing continuous-simulation verifier.
- `git diff --check` passed.
- No page errors during the browser check. Reviewed screenshots show no clipped hand, price or Continue action.

Used an isolated browser context and temporary playtest save on the existing local dev server. No live services or physical devices were tested. Browser audio was muted; shared button, result, shortfall and purchase cue wiring was reviewed without an audible listening pass. The task-owned browser was closed; the existing dev server was left running.
