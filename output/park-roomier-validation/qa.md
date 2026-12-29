# Roomier bumper cars and paired swings — 2026-12-26

- Bumper cars: 20 unchanged-size cars; arena footprint 12.1 × 10.6 instead of 9.5 × 8. Parking pitch increases from 1.55 to 2.1 (clear gap between 1.2-diameter cars increases from .35 to .9). The arena expands left with its right edge aligned. Later plots move back 2.6 units, keeping queues and return crossovers clear.
- Swings: the user selected 12 paired positions / 24 chairs. Pairs share their angle, facing, hanger bracket and safety mat. First seats are slots 0–11; second seats are slots 12–23. Admission blocks second seats if any first seat is vacant. Mechanical chains, seats and visitor sockets use shared pose math.
- All earlier attraction data, including the trampoline, is byte-equivalent at the JSON object level to the start of this task. Costs, paid parts, rewards, and durations remain unchanged for every attraction. Existing unrelated workspace changes were preserved.

## Checks

- `node --import tsx --test tests/game/park*.test.ts`: 61 passed. Includes full capacity, first-seat priority, newly vacant first-seat protection, chain/seat attachment throughout motion, rider separation, bumper collisions, route clearance, construction, save behavior and trampoline wall clearance.
- `npm run build`: passed, including generated part-preview baking, atlas packing and TypeScript checking. Vite reports its existing large-chunk advisory.
- `npm run puzzles:verify`: all 12 current puzzles passed (including the original ten).
- Changed-file whitespace check passed.

## Browser evidence

Reused the existing Vite server and Chrome CDP session with a disposable browser context and isolated save. Geometry was inspected at 390 × 844 and 320 × 568. For exact occupancy captures, the live simulation's original update function was advanced at 1/30 second increments and paused between captures; no seats were assigned directly. Only one attraction was made operational at a time in this isolated fixture. The context was closed afterwards; existing server/browser processes remain running.

- `roomier-bumper-20.png`: larger arena, all 20 parked cars.
- `roomier-bumper-20-active.png`: 20/20 occupied, 80 waiting, phase running.
- `roomier-bumper-small.png`: populated arena on the smaller viewport.
- `roomier-swings-24.png`: 12 paired positions at rest.
- `roomier-swings-first-12.png`: after 42.1 simulated seconds, slots 0–11 contain visitors 0–11 and every second slot remains -1; phase loading.
- `roomier-swings-24-active.png`: another 18.3 seconds fills all 24 slots; capture during the running cycle at progress .416, with 76 waiting.
- `roomier-swings-small.png`: 24 occupied chairs on the smaller viewport.

The scene continues to report one render pass. This is local visual and behavioral verification, not device performance profiling.
