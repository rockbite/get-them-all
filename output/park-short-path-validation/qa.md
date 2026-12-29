# Shorter slide arrows — 2026-12-28

Inter-attraction signs now call the existing visitor pathfinder and aim at the next ride's queue head before its entrance. The oversized route outside the widest attraction has been removed. Visitor movement, attraction data, the first queue's growing return approach, and the divider return route are unchanged.

For Slide → Teacups, the signposted waypoints now match the live visitor route:

`(-1.67, 3) → (-5.7, 2.88) → (-5.7, -2.88) → (-4.64, -4.43)`

The former left lane was at x = -13.32. The current path follows the clearance beside the slide, whose left footprint edge is x = -5.32. Local crowd spacing can offset individual people from the shared waypoints.

## Verification

- 21 focused flow-art, return-route and simulation tests passed. Regression coverage checks the real first Slide visitor's planned waypoints against the signs, matching connectors throughout park progression, skipped locked rides, clearance from plots/walls, arrow overlap, and the existing divider return route.
- `npm run lint`: passed.
- `node node_modules/vite/bin/vite.js build`: passed using existing packed assets. No art changed. The existing large-bundle advisory remains.
- `npm run puzzles:verify`: all 13 current puzzles passed, including the original ten.
- Changed-file whitespace checks passed.

## Browser review

Reused the existing local server and Chrome with a disposable context and isolated save containing completed Slide and Teacups. Inspected 390 × 844 and 320 × 568 viewports.

- `short-slide-path-empty.png`: arrows wrap closely around Slide, toward the Teacups queue.
- `short-slide-path-walking.png`: 12-person fixture, captured after roughly 10.63 simulated seconds. Visitor 0 was walking at x = -5.645, z = -.702 with the exact waypoint sequence above, alongside the upward arrow.
- `short-slide-path-small.png`: same route and crowd at the smaller viewport.

For the walking capture, the live simulation's original update function was advanced at 1/30-second increments and paused between screenshots. No visitor positions or routes were assigned directly. The isolated context was closed; the user's browser and server were left running. No renderer passes or art batches were added.
