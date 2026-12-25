# Park implementation acceptance

## Automated validation — 2026-12-23

- **Game suite: PASS — 1,021/1,021 tests**, zero failures/skips, 50.88 seconds. Command: `npm run test:game`. Evidence: [game-tests-final.log](game-tests-final.log).
- **Standalone platform contracts: PASS — 12/12 tests**, zero failures/skips. Command: `node --import tsx --test tests/platform/standaloneServices.test.ts tests/platform/bundlePolicy.test.ts`. Evidence: [platform-tests-final.log](platform-tests-final.log). These are local contract/mock-provider checks, not live store, advertising, analytics, or device verification.
- **Original Everybody Through integrity: UNCHANGED.** Git HEAD and porcelain status match the pre-extraction baseline; all **5,877/5,877** tracked file contents match; zero added, deleted, changed, unreadable, or untracked files. Command: `node tools/verify-source.mjs /Users/haykkirakosyan/StudioProjects/everybody-through`. Evidence: [source-integrity.json](source-integrity.json). Scope excludes ignored files and Git internals.
- **Localization coverage included in the passing game suite:** all 15 selectable languages, message/placeholder parity, and the actual shipped font cmap coverage. Japanese, Korean, and Chinese WOFF2 subsets were rebuilt for the new park text with `tools/localization/subset-fonts.py --cjk-only`.

The checklist below describes acceptance targets. Browser observations, production-build results, and physical-device performance are recorded separately; the automated counts above do not establish those results.

## Acceptance targets

- First construction: 12 gems, one tap, disabled visible price when unfunded, no duplicate debit; reload preserves unlock.
- Population: Rescue best-score improvements add exactly those new visitors; replay does not duplicate population.
- Happiness: credited once per completed interaction at every operational attraction; preserves balance on reload and failed writes.
- Routes: 1, 3, and 7 attractions; skip dormant plots; extend current route; exactly one end connector and one return divider.
- Queues: occupancy never exceeds capacity; visitors advance smoothly, enter/exit at configured points; large populations remain finite and productive.
- Manual gate: stops visitors at loop end; drag rotates; tap leaves the door still; no automatic admission or back-and-forth farming; people avoid solid hub.
- Ride visuals: bounce jumps, climb/slide/land, cups seated rotation, Ferris boarding/full cabin rotation/disembark, moving bumper vehicles, swinging passengers, dancing stage.
- Camera: initial gate/first attraction readable, pan up/down, zoom, Gate recenter, attraction focus, world remains continuous beyond viewport.
- UI: Happiness header, construction price/currency, Build/Rescue tabs, no Rescue puzzle geometry in Build, no path borders/curbs.
- Stress: logical populations 12/124/500/1000 and operational counts 1/3/7; record CPU/renderer observations separately from real mobile-device measurements.
- Off-happy-path: build while a batch is returning; storage failure during construction; hide/reopen screen; rapid taps; background checkpoint.
- Preservation: original 10 puzzle solution verifier and source-tree integrity comparison.

Browser evidence: portrait early/middle/late scene, at least one in-motion ride, Gate before/after turn, compact viewport, pan/zoom and tab round-trip. Use isolated browser saves for QA; do not overwrite the user's browser progression.

## Final park regression and build

- Production build: **PASS**, including TypeScript checks and asset packing. See `build-final.log`.
- All ten original puzzle solutions: **PASS**, maximum combined reward 124. See `puzzles.log`.
- After the crowded-queue fixes, the complete focused park suite passed **17/17**, including one new regression beyond the 1,021-test run above. See `park-simulation-final.log`.
- The growth regression starts with 12 visitors, grows to 124, and requires every visitor to physically arrive at a distinct gate slot after all seven attractions. It verifies exactly **868 interactions / 4,836 Happiness**, no further income while the gate stays closed, and continued laps after manual rotations.
- Extended simulation probes also settled every visitor at the gate for populations **500 and 1,000**: exactly **3,500 and 7,000 interactions**, respectively. Their full routes completed after 4,907.5 and 9,815.25 simulated seconds following population growth. These are correctness probes, not proposed real-world session lengths or validated long-term balancing.

## Browser observations

Tests used an isolated Chrome context against `http://127.0.0.1:5193/?webgl=1`; the player's normal browser save was not reset or modified.

- Fresh game opens puzzle 1. Recorded solution playback uses the real puzzle simulator; its result was 12/12 rescued, 12 gems, and 12 park visitors. Continue opens Build. A real construction tap spends exactly 12 gems; a repeated tap during reveal does not purchase another attraction. The next unaffordable price stays visible and disabled.
- All seven construction buttons were exercised. Each activates its ride after the reveal and moves the return connection to the latest operational attraction. The three-attraction return is at z=-13.55; the seven-attraction return is at z=-37.75.
- A deliberately failed local-storage write left the Teacups unpurchased and showed retry. Restoring storage and tapping retry purchased it once for 80 Happiness and cleared the error.
- Browser simulation reached **868 interactions with all 124 visitors waiting at the gate** and no automatic gate passes. A physical rotor tap released two visitors; a subsequent quarter-circle drag released two more. They returned to the trampoline and resumed earning Happiness.
- Actual drag and wheel events pan the world. A two-finger pinch changed the camera world width from 12 to the 8.2 zoom limit. Gate recenters the camera. Build/Rescue navigation and reload preserved purchased attractions, balances, and rescued population; the temporary stress population override clears on reload.
- The 360×740 compact view retains readable currency, Gate and bottom navigation controls (`park-compact-viewport-final.png`). Ride captures show seated cup riders, Ferris passengers through the cabin skylights, slide climbers, bumper vehicles, swings, and stage visitors (`park-ferris-passengers-final.png`, `park-upper-live-final.png`).
- In a brief desktop sample with 1,000 logical visitors, 92 visible instances and 43 world draw calls, the world rendered at approximately 60 FPS at 390×844 / DPR 1. DPR 2 separately produced the expected 780×1688 world and UI buffers. This is not physical-phone, thermal, or GPU timing validation. No uncaught page errors were observed in the acceptance session.

Physical-device sound/haptics, live stores/ads/analytics, and long-term economy pacing remain outside these local checks. Historical screenshots in this directory include intermediate iterations; the explicitly named final captures above are the reviewed ones.


## Wheel-door supersession — 2026-12-24

The earlier two-person tap/quarter-circle acceptance description above records the previous implementation. It is superseded by the direct source-door integration and checks in `wheel-door-qa.md`. Visitors now physically enter the native revolving-door simulation; there is no fixed batch or tap-to-turn behavior.
