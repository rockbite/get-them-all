# Simple Rescue road concepts

Generated with the built-in image generation tool. Preview artifacts only; game code is unchanged.

- [1 — Soft winding road](01-soft-winding-road.png): all ten levels visible.
- [2 — Rounded switchbacks](02-rounded-switchbacks.png): all ten levels in orderly paired rows.
- [3 — Spacious scrolling trail](03-spacious-scrolling-trail.png): larger gaps and vertical scrolling. User selected this direction.
- [Selected trail with best-rescue labels](selected-trail-best-rescued.png): latest refinement requested by the user.

## Score presentation

Show a small **Best rescued** caption and **rescued/total** beneath each played gate. Green indicates a full rescue; orange indicates an improvable result. Retain the highest result across replays. Locked or unplayed levels have no score label. Use each level's authored population, including 16 on level 7; do not hardcode 12. The illustrative mockup shows level 1 at 12/12 and level 2 at 10/12, with later levels still locked under the approved full-rescue unlocking rule. The sample wallet is 22 to match the existing best-only rewards.

Use the user's gate reference at approximately twice its original screen-relative size, standing on a flat road over a plain pale background. Keep the existing header and Build/Rescue tabs. No scenery or extra game systems are proposed.

Full prompts: [prompts.json](prompts.json).
