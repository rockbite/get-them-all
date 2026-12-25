# Wheel door adaptation — 2026-12-24

## Acceptance inventory

- Use Everybody Through's actual Gate geometry/materials/shadows and DoorTraffic collision simulation. Inspect the live ivory curved surround, raised orange blades and hub; verify source components remain byte-identical.
- Forward drags use the source gear ratio, sampled timing, shaft limit and detent feedback. Test a small drag, a full circular drag, release, reverse drag and tap.
- No scripted batches: visitors enter available pockets and physically cross the far opening. Test a waiting crowd, rotation, stopped-door queue, exit and return to the first attraction.
- Pointer picking intersects the top of the door with the original hub dead zone. Test a drag across the hub, pointer release outside the door, and cancellation.
- Ground pan, pinch zoom, Gate recenter and Build/Rescue navigation remain usable; HUD clicks do not rotate the door. Verify initial and focused views at portrait sizes.
- Population/rewards persist; wheel passage creates no currency. Use isolated test storage only.
- Check normal and high-speed drags (original tumble/recovery), plus population removal while visitors are in the doorway.
- Build/type checks, focused park and original gate tests, all ten puzzle solutions, and the original repository integrity check.

## Evidence

- `wheel-tests.log`: 28 park door/simulation/save tests passed, including stock-door input parity, immediate small drags, reverse/release, physical admissions, hub clearance, repeated laps, 124-person seven-attraction progression and population removal.
- `wheel-source-tests.log`: 17 original gate/traffic checks passed. `wheel-puzzle-verification.log`: all 10 original solutions rescue every survivor.
- `wheel-build.log`: TypeScript and production build passed (existing large-bundle notice remains).
- `wheel-source-integrity.json`: original source HEAD/status and all 5,877 tracked file hashes match the saved baseline. Gate.ts and DoorTraffic.ts are also byte-identical to that source.
- Browser: one isolated Chromium context, mobile portrait 390×844 at DPR2 plus 320×690. Normal UI input verified Gate focus, wheel drag, release, reverse drag, hub crossing, ground pan, Build/Rescue tabs and reload persistence. No page errors. No user save was modified.
- A four-part circular drag moved the shaft from 0.12 to 1.3766370614 radians, with the camera unchanged. Two visitors physically crossed, walked back, and completed another trampoline interaction. Release speed was zero. Reverse and across-hub drags left the angle unchanged. Tap alone also left the angle unchanged.
- Fast repeated drags were rate-limited and subsequent visitors crossed normally. A separate native-simulation high-speed probe exercised tumble and recovery, then returned to zero active falls. Native haptics are wired to the original feedback service; physical-phone vibration was not tested in desktop Chromium.
- Ordinary ground dragging moved the camera from z≈3.199 to z=6 without rotating the door. Rescue and Build tabs retained the same wheel angle and population. Reload retained 12 rescued visitors, the built trampoline and earned Happiness. The existing in-session visitor positions restart on reload.
- Both portrait viewports show the complete door, Happiness widget and bottom actions with no document overflow. The park remains pannable; distant attractions can extend beyond the viewport.
- Captures: `wheel-door-focused-before.png` (initial overview), `wheel-door-focused.png` (Gate focus), `wheel-door-dragged.png` (real exit), `wheel-door-fast-input.png`, `wheel-door-rescue-navigation.png`, and `wheel-door-small-portrait.png`.
- Wheel dimensions are adapted to the return lane (radius 2, short facade joints, rotated entrance/exit). This is direct source geometry and physics in the park, not a pixel-identical screenshot of the source scene/camera.
