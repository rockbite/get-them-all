# First-build tutorial validation

Verified locally on 2026-12-26 in an isolated Chrome profile and save, using the development WebGL renderer. No live services or device testing.

## Behavior and evidence

| Check | Result | Evidence |
| --- | --- | --- |
| Puzzle 1 exits without enough gems | Puzzle map opens; build tutorial remains waiting | `postponed-map.png` |
| A later Puzzle 1 attempt earns enough | Real stored solution rescues 12/12, settlement opens the park and the hand points at Build | `build-marker.png` |
| Tap the park Build control | Existing dialog opens and hand moves to its enabled 6-gem Build control | `build-dialog.png` |
| Close the dialog | Hand returns to the park marker; tutorial remains ready | `checks.json` |
| Reload before buying | Ready tutorial resumes at the park marker | `checks.json` |
| Small viewport and reduced motion | Hand and purchase remain visible at 320×568 | `build-dialog-small.png` |
| Tap the hand beyond the button face | Normal purchase commits one Slide part and debits 6 gems; hand disappears | `after-first-part.png`, `checks.json` |
| Reload after buying | First part remains built and tutorial stays complete | `checks.json` |

Reviewed the marker, dialog, small-screen dialog, postponed map and purchased-part captures. No hand clipping, obscured price, duplicate hand or page errors observed. The normal 390×844 viewport and 320×568 reduced-motion viewport were checked. Existing HudInput/HudDialog/upgrade audio paths are reused; browser audio was muted, so no listening pass was performed.

## Automated checks

- Production build and TypeScript checking passed. Vite retains its existing large-chunk advisory.
- 58 focused tests passed across `park-build-tutorial`, `home-build`, `rescue-save`, `parkSave` and `train-story`.
- Coverage includes exact affordability, improvement-only replay rewards, partial and full rescue results, failed reward/purchase writes, retries, canceled input, tutorial persistence, legacy migrations and reset.
- All 12 currently authored puzzles passed the existing continuous-simulation verifier, including the original ten boards.
- `git diff --check` passed.

Only task-owned browser and local server processes were stopped after validation. Existing user processes and player saves were left intact.
