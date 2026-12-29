# Revision 02 — wheel-door visual provenance

The standalone presentation recreates the existing wheel-door concept and visual language without importing or changing production runtime code.

## Source references and preserved appearance

- `src/game/settings.ts`: the original warm ground `#f4e7d9`, ivory surround `#f9eddf`, orange door `#ff8520` and charcoal human `#414142` palette. Zombie green `#70cc3d` comes from `RescueCrowd.ts`.
- `src/engine/RescueWorld.ts`: orthographic elevation `asin(.815)` and the essentially frontal camera azimuth. Hemisphere and directional lighting retain the warm palette.
- `src/game/crowd/HumanGeometry.ts`: copied body/limb contour profiles and reference proportions, including head diameter .45, body height .565, body half-width .192, legs .335 and arms .295. The lab uses six instanced body-part batches and a conventional sphere head. It does not reproduce the original 78-triangle WebGPU billboard-head rendering path.
- `src/game/minigame/RescueGateArt.ts`: the actual four radial orange blades, central hub and fixed ivory surround with authored openings. At rest, the blades lie between the cardinal-facing pocket centers. Only the rotor and its carried occupants turn; the ivory mouths stay fixed.
- `src/game/minigame/RescueTraffic.ts`: the relationship between wheel angle, persistent compartment identity, port exposure, carrying and admission. This informed the presentation model; it is not a copy of the full production simulator.

`src/wheel-art.js` builds the four-blade rotor and the fixed surround. Its ivory arcs have solid mouth end caps and appear only between the authored openings. One through four ivory studs identify the persistent pockets, making quarter-turns distinguishable even when a wheel is empty. Selection rings and projected labels are presentation aids.

## Motion and mechanical relationships

The renderer consumes continuous wheel angles and actor positions from the shared presentation simulation. Riders remain attached to a specific pocket and follow its angular arc. They are not animated along straight chords between final quarter-turn positions. Their standing/walking pose follows the model’s motion state; a passenger carried by a stopped or rotating wheel does not automatically perform an unrelated walking cycle.

The fixed ivory mouths, corridor openings and orange blade positions communicate when passage is available. Mechanical links drawn between wheels explain proposed gearing, delayed response and occupancy-driven engagement. Crank attraction and pending events are shown through visual labels and status indicators; they do not add a separate in-world control.

Initially empty wheels in Crank Decoy and the combined board still have authored outlets. Both wheels in Delayed Drive have passengers and south rescue routes, so the driving wheel also demonstrates normal transport while the follower performs its delayed rotation.

## Deliberate simplifications

This is a continuous geometric concept model, not numerical parity with the production solver. Wheel radii, mouth widths, body clearance, walking paths, collision thresholds and encounter timing are simplified for small teaching boards. Contact in a shared compartment resolves immediately rather than playing the production bite sequence. Humanoid proportions and palette are reused, but heads, wall geometry, lighting, shading and animation are approximations.

The warm ground remains continuous with flush route surfaces, ivory room boundaries and blue rescue locations. Boundaries are shortened where needed for readability. The wheel’s four compartments and fixed mouths remain the central visual form; revision 01’s binary gate bars and directional corridor substitutes are no longer the demonstrated mechanics.

## Rendering and validation boundaries

The scene uses one direct WebGL render, requested default-framebuffer antialiasing, no postprocessing, no offscreen render targets and no shadow-map passes. Ground, boundaries, contact shadows, link segments and character parts share geometry or use instancing. The drawing buffer applies a 1080-short-edge / 2.6-million-pixel cap. Actual hardware sample count and sustained phone performance have not been measured.

Wheel labels and review controls are accessible HTML elements because this is a standalone HTML presentation. They call the presentation simulator only; no HTML gameplay UI is introduced into the game. The presentation is intentionally silent and does not initialize the game’s audio, storage or external services.

Browser evidence is stored in `qa/revision-02/`: desktop and mobile-emulation layouts, correct/incorrect wheel replays, non-cardinal drag motion, mouth closure and stop-on-release. Those checks establish presentation behavior and readability, not physical-device performance, player learning or production readiness.
