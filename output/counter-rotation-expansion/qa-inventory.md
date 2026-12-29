# Counter-Rotation expansion acceptance

- Preserve all existing thirteen board definitions and proof records exactly; compare against the task baseline.
- Append three actual campaign levels, 14–16, with five or four wheels and at most three columns including return lanes.
- Puzzle 14 has one linked pair and independent remaining wheels. Puzzles 15/16 use distinct coupling problems.
- Verify complete solutions in the production simulator, mirrored partner input, slower/faster input, and long pauses.
- Audit planning depth in the settled occupancy model and replay delayed wrong continuations in the real simulator. Do not equate model optimality with human difficulty.
- Play all three boards through normal touch controls in an isolated browser. Capture initial layout, a meaningful handoff state, and result.
- Confirm pair colors/legend match each board, the whole board fits 390×844 and 375×667, and desktop framing works.
- Check normal campaign map access, sequential unlocks, completion/rewards and replay. Keep the user's save isolated.
- Explore pause/continue during a handoff and a delayed wrong continuation; verify loss, exit and fresh-attempt behavior without changing the mechanic.
- Rebuild map art through the existing atlas pipeline and verify the expanded road remains within its texture budget.
- Run catalog proof verification, relevant save/map/control tests and the production build. Save browser errors and screenshots; close only owned QA processes.
