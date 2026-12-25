# Scrolling Rescue road — 2026-12-23

Implemented the approved plain-background road with ivory gates at roughly twice the previous marker size, orange available banners, green completed banners, existing lock/check/attention badges, rescued people and per-level best-rescued labels. The background uses the puzzle floor color. All ten authored puzzles, completion requirements and best-only reward rules are preserved.

The map supports touch/mouse drag with inertia, wheel scrolling and keyboard scrolling. It reveals the current available level on initial load and when progression advances. Build/Rescue tab switching preserves the map position. The viewport clips both artwork and input targets above the fixed navigation. Scroll gestures cancel gate activation, and dialogs block background scrolling.

The shared atlas supplies all gate, road and people sprites. Artwork is cached once and re-rendered only when its state changes; scrolling changes texture coordinates and retained hit regions, with no runtime mask or vector geometry. The generated atlas is 2048×3846, inside the existing 4096-pixel limit. Source artwork and generation prompt are in [assets/source/rescue-map](../assets/source/rescue-map/README.md).

Existing lossless reward saves provide the best rescue count without a schema migration. A first zero-rescue attempt now records 0/total, while unplayed levels omit the label. Worse replays retain the best score. Level 7 correctly uses 16 as its denominator; the remaining levels use 12. New text is translated in every supported language and checked against the shipped font glyphs.

## Checks

- `npm run build`: passed, including TypeScript, asset packing and production bundling. Existing bundle-size advisory remains.
- Targeted map, save, puzzle analytics/rewards, localization/catalog, marker and input tests: **59 passed, 0 failed**.
- `npm run puzzles:verify`: all ten puzzles completed in the continuous original gameplay simulation (12/12 each; 16/16 on level 7).
- Browser, 390×844 at DPR 2: completed level 1 through the real simulator; checked zero/full-result saving and reload, partial-score preservation, map-to-gameplay and exit/replay navigation for all ten gates, wheel/keyboard/mouse scrolling, clipping and cache reuse. Partial/all-completed save fixtures were used only in an isolated QA context.
- Touch browser, 320×568 at DPR 2: drag did not open a gate, tab switching retained scroll position, settings blocked background scrolling. No browser page errors.
- Source integrity: all **5,877 tracked Everybody Through files**, Git HEAD and pre-existing working-tree status match `docs/source-baseline.json`. No source changes.

Browser evidence: [results](../output/qa/rescue-road-results.json), [partial and full scores](../output/qa/road-partial-best.png), [completed later gates](../output/qa/road-completed-top.png), [small-phone layout](../output/qa/road-small-phone.png).

These checks cover the new web map and relevant progression contracts. Live purchase/ad providers and native device behavior were not revalidated for this visual update. User browser storage was not changed by QA. The existing development server remains at http://127.0.0.1:5193/.

## Visual refinement

Removed the green people and their packed sprite. Locked gates now show a centered lock in place of the level number, with no corner lock. The road uses one continuous smooth curve within the gap between the two gate columns, clear of the gates and score labels; its previous joined outside loops are gone. Gameplay, saves, input and shared button audio are unchanged.

Repacked assets and passed the TypeScript check. Browser visual checks at 390×844 and 320×568 cover the completed, available and locked states and both ends of the scrolling road. Locked gates remain non-interactive; scrolling still reuses the existing map cache. Evidence: [refined map](../output/qa/road-central-gates.png), [upper road](../output/qa/road-central-top.png), [small phone](../output/qa/road-central-small-phone.png).

## Connected route refinement

The road now passes under every gate in level order from 1 through 10. Links between consecutive gates in the same column bend inward through the middle of the map. Tangent-matched circular turns keep the closely staggered connections rounded, and the route has no outside loops, branches, crossings or disconnected central spine. Gate positions, score labels and gameplay are unchanged.

Repacked the shared atlas successfully. Reviewed both ends of the complete route in an isolated 390×844 browser using an all-completed fixture so every gate number is visible: [levels 1–6](../output/qa/road-connected-bottom.png), [levels 5–10](../output/qa/road-connected-top.png). No browser page errors; the map cache remains at one build while scrolling. This change only affects the offline road artwork, so gameplay tests were not repeated.

## Reference-map structure

The latest reference replaces the paired-row structure: level 1 starts on the lower right, level 2 sits on the next left bend, and all ten levels alternate sides with one gate every 160 logical units. The road is a continuous broad S with a gate at each side bend. The map is now 1680 logical units tall, with the same gate art, plain background, centered locks and best-rescued labels.

The 320-unit road tiles match a complete wave. Four identical middle tiles share one atlas rectangle, leaving the rebuilt atlas at 2048×3359 pixels. The cached map is 780×3360 pixels; steady scrolling still updates only its visible texture frame and hit regions, without extra render passes or cache rebuilds.

Validation: asset packing and TypeScript passed; all four existing map tests passed, including reachability of all ten gates, safe-area input clipping and retained targets. In the browser, the available level 2 opened from its new left-side location and exited back to the map, locked level 3 remained disabled, and scrolling reached the last levels without rebuilding the cache. Reviewed the 390×844 and 320×568 layouts and checked touch scrolling in an isolated mobile context. User browser storage and puzzle gameplay were unchanged.

Current evidence: [reference layout](../output/qa/road-reference-layout.png), [last levels](../output/qa/road-reference-top.png), [small phone](../output/qa/road-reference-small-phone.png).
