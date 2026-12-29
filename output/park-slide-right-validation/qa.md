# Slide route on the right — 2026-12-28

Moved Slide's authored exit from local (1.2, 3) to (2.89, 1.5), beside its landing cushion and outside the right edge of the platform. This makes the existing shared pathfinder route visitors and directional arrows along the right side to Teacups. No new routing special cases or renderer changes were needed. All other park data is unchanged.

The normal signposted route is now world `(0.02, 1.5) → (-0.04, -2.88) → (-4.64, -4.43)`, followed by the queue-to-entrance connection. Slide's right footprint edge is x = -.42. Visitors clear the back of the platform before heading left into the Teacups queue.

## Verification

- All 67 park tests passed, including route/sign parity, clear return paths, populated full-park flow, and a new check that all 12 departing Slide visitors pass its right edge before joining Teacups.
- TypeScript check passed (`npm run lint`).
- Vite build passed using the existing packed assets; no art changed. The existing large-chunk advisory remains.
- Changed-file whitespace checks passed.

## Browser evidence

Reused the existing local server and Chrome with a disposable context and isolated save. Reviewed 390 × 844 and 320 × 568 layouts:

- `slide-right-path-empty.png`: arrows on the right side, leading towards Teacups.
- `slide-right-path-walking.png`: real visitor 0 walking beside the right-hand arrow at x = -.060, z = -.753, after about 8.17 simulated seconds.
- `slide-right-path-small.png`: the same route at the smaller viewport.

The populated capture advanced the live simulation's original update function at 1/30-second increments and paused between screenshots. No visitor positions or routes were assigned directly. The browser context was closed after verification; the existing browser and server remain running.
