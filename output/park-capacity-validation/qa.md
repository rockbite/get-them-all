# Attraction capacity validation — 2026-12-25

Approved scope: swap teacups/trampoline; capacities 4, 6, 10, 15, 20, 25, 35; retain trampoline right edge and separator clearance.

## Coverage

- Exact capacity and distinct physical slots: catalog/model contracts; all rider poses sampled through their full cycles.
- Full admission: a 100-person waiting crowd must fill every enlarged ride through real simulation admission.
- Trampoline wall clearance: compare the new mesh's rightmost ring with the pre-change world edge; mobile capture.
- Routes: all plot gaps, queue/overflow marks and partial-route crossovers; full seven-ride visits and manual-gate progression.
- Saves: old unlocked IDs, stable keyed parts, a partially paid trampoline followed by new teacup purchases and reload, failure/retry atomicity.
- Construction: every paid stage reveals real geometry and returns after its reported duration; expanded car packs retain their four original part IDs.
- Mobile visuals: order, 10 pads, 15 baskets, 20 cars, 25 chairs, 35 pads, divider/lanes, moving rider attachment; 390×844 and 320×568.
- Controls: construction purchase/reload, disabled insufficient-funds price, pan/focus, Rescue/back navigation, developer population/step in an isolated save.
- Exploratory cases: partial old-order save; dense late-ride session; smaller viewport.

## Results

- 49 focused park tests passed.
- Full game suite: 1,095 passed.
- Original puzzle verifier: all 12 current layouts passed (the original ten plus two existing additions).
- Production build passed, including offline construction preview regeneration and HUD atlas packing.
- Browser review caught and corrected the rectangular stage deck occluding its pads; model coverage now checks pad clearance at maximum depression.
- Final geometry correction: the six capacity/construction tests passed again, and the production build/atlas pack passed again.
- Exact physical trampoline clearance passes against the original post ring. Every plot's right edge remains at world X = -0.42.
- Real UI purchase: 50 → 40 gems buys the ten cushions. Reload during assembly restores part 2 without opening the ride or charging again. A zero-gem fixture leaves the 12-gem rim price visible and disabled. Final purchase: 50 → 38 gems; completion opens the 10-person trampoline and survives reload. The final-purchase check was repeated using freshly inspected UI bounds after an earlier fixed-coordinate attempt failed.
- Rescue/back navigation and ground dragging passed with normal pointer input.
- 390×844 and 320×568 captures reviewed: target rides and HUD fit; no page overflow, rider overlap, or missing pads in the final captures.
- An isolated live stage session reports 35 riding, 65 queued, capacity 35, and a running cycle. Screenshot shows all 35 dancers on the 7×5 floor.
- Isolated live sessions also show 20/20 bumper cars occupied (80 queued) and 25/25 swing chairs occupied (75 queued), both running. Their screenshots were reviewed with riders attached to the moving hardware.
- Scene counters retain one park scene pass. Samples: 73 scene draws around the trampoline, 60 around the stage with its neighbor, 25 in the isolated 35-dancer stage fixture. These are scene samples, not a device FPS claim.

Final screenshots and check logs are in this directory. Browser work reused the existing local Vite server and Chrome CDP endpoint in a disposable isolated context, which was closed after verification. The existing server/browser remain running. No live services or physical-device performance claims.
