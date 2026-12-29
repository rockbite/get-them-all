# Three-column spatial audit

The proposed fold passes the independent spatial and gameplay checks. It places wheels in two columns at x=0 and x=7, with the return passage in the third column at x=−7. The total authored width falls from 25.7 to 18.7 world units (27.2% narrower). Height grows from 24.9 to 28.9 units.

## Routing and walls

- All wheel ports, outlet destinations, initial passengers and room identities are unchanged.
- Different logical room floors have no overlapping area, so there are no invisible crossings or unmarked shared junctions.
- The closest distinct floor boundaries are 0.453 units apart. This leaves a physical separation between their 0.23-unit walls.
- All fourteen mouth/lane connections are connected through the production body-clear navigation graph.
- No route intersects an unrelated wheel. Sampling the full wall band of every connected wheel found no wall intruding into the body's navigable corridor outside its authored mouth. Small outer wall shoulders overlap the unused floor margin near two bends, outside that navigable region.
- The production wall-outline builder creates four unbranched paths, all within the new bounds.

The two middle return routes use separate horizontal bands, at z=−5.7 and z=−3.3. Keeping that separation is necessary: folding both into one band would create an invisible route crossing.

## Camera fit

Calculated from the existing `RescueScene.frame` formula, preserving the camera and HUD reservations:

| 390-unit viewport | Previous door diameter | Folded door diameter | Increase |
| --- | ---: | ---: | ---: |
| Height 844, no device insets | 71.3 | 98.0 | 37.4% |
| Height 844, top47/bottom34 insets | 71.3 | 98.0 | 37.4% |
| Height 700, no device insets | 71.3 | 86.9 | 21.8% |

These are calculated horizontal diameters, not screenshot measurements. The shorter viewport becomes height-limited, but still shows larger doors. Browser review remains useful for visual framing and finger targets.

## Proof stability

The unchanged reference solution rescues all twelve with zero losses at slow input/30Hz and fast input/120Hz. It also succeeds after 120 seconds of initial idle with 60 seconds after every turn. The three existing wrong-choice plans still produce real losses. The serial alternative still rescues all twelve, so the spatial fold preserves both the selected solution and the previously accepted alternative.

## Reproduction

```sh
node --import tsx output/seal-handoff-level/revision-04/critic/audit-layout.ts
```

Full results are in `audit.json`. The audit changed no production files.
