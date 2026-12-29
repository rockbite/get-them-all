# Rotating wheel contract for the revised concept lab

25 December 2026. Read-only review of the production simulator and the previous presentation. The production game is unchanged. Source facts below are separated from proposed extensions.

## The mechanic that must remain recognizable

The player's world interaction is turning a revolving wheel door. Every door retains four physical compartments, separated by four radial orange blades inside its ivory surround. People and zombies enter an exposed compartment, travel with it, and leave through a physically exposed authored mouth. A wheel is not an open/closed Boolean and a passenger is not a token teleported when a quarter-turn completes.

The previous lab did not satisfy this contract: most models advanced walkers on grid lanes and used binary gate states or extra switches. Its useful research and design questions can remain, but its simulation and diagrams must be replaced.

## Source-backed invariants

1. **Persistent compartment identity.** Pocket indices 0–3 are local to the rotor. A passenger's world bearing is `pocket × π/2 + wheel.angle + across`. Rotating changes the world position of the same occupied pocket; it does not reassign a passenger to whichever world quadrant it happens to occupy. `RescueTraffic.ts:231–237`.
2. **Geometric mouths.** Authored port indices are 0 north, 1 east, 2 south, 3 west. With wheel angle zero, compartment centers face these cardinal directions and the blades lie diagonally between them. The surrounding wall has openings only at the declared ports. `RescueGateArt.ts:21–49` and `RescueTraffic.ts:49–65`.
3. **Opening and closing happen during the turn.** Admission uses the angular gap between the mouth and the pocket center, with body/blade clearance. Departure depends on approach to an actual outlet and physical crossing of the rim. Neither uses “quarter-turn completed” as the trigger. Waiting at a partially open orientation can matter. `RescueTraffic.ts:49–141`.
4. **An interrupted entry remains physical.** If a blade reaches the admission lane before a person crosses the rim, that person stays outside and returns to the queue. A person already inside becomes a rider in that pocket. Closing must not teleport a person across the blade or silently delete them. `RescueTraffic.ts:68–89`.
5. **Rotation carries riders along arcs.** Riders retain their radial/local offsets while rotating; they are constrained inside their physical pocket and the ring. The animation must follow that angular motion, not interpolate a straight chord from one final position to another. `RescueTraffic.ts:231–276`.
6. **Stopping the hand stops the wheel.** The baseline puzzle has no motor, flywheel buildup or coasting. `endDrag()` resets the selected wheel's drive and angular speed. Only explicit sampled input turns it. A delayed or mechanically linked wheel is a clearly labeled new rule, not silent baseline coasting. `RescuePuzzle.ts:158–164, 196–201`.
7. **Only one direct drag at a time.** `beginDrag()` rejects another simultaneous wheel grab. New coupling may make a second door react to that one action, but should not assume mobile multitouch control of two independent wheels. `RescuePuzzle.ts:141–149`.
8. **Autonomous walkers and real travel time.** Actors queue, enter, ride and walk independently while the wheel moves. Turning must advance the same simulation clock as walking. A gesture cannot be a free instantaneous rotation followed by an unrelated delayed cutscene. `RescuePuzzle.ts:182–212`, `RescueTraffic.ts:286–315`.
9. **Compartment capacity stays meaningful.** Layout validation requires capacity 4; queue entry reserves a slot and preserves lane order. Do not show more people than a compartment can carry, erase queued people, or infer that a full compartment automatically keeps threats out. `RescueLayout.ts:79–95`, `RescueTraffic.ts:37–46, 286–302`.
10. **A full human pocket is not a zombie barrier.** The original vacancy lookup is species-scoped. Its deliberate comment says an exposed occupied pocket does not protect people from an approaching zombie. A simplified shared occupancy cap that refuses all zombies when four humans are inside changes the puzzle's safety rule. `RescueTraffic.ts:37–46, 56–59`.
11. **Blades and rooms determine encounters.** Humans in another pocket of the same wheel remain protected even when visually close. A zombie can target a human in the same physical room, or the same wheel and pocket when both are riding. Entering actors are not instantly attacked through a blade. `RescueEncounters.ts:9–24, 56–64`.
12. **Routes are geometric, not species-specific.** In the explicit-outlet boards, nearest outlet angle chooses the departure for every passenger. Character type and entry history do not secretly choose a convenient destination. Any new conditional routing must be presented as a new rule with visible state. `RescueRoutes.ts:3–18`.
13. **Rescue is a location/state transition.** People become safe after reaching the exit area. Turning a correctly named wheel or completing a scripted move count does not grant success by itself. `RescuePuzzle.ts:167–179`.

The original constants include mouth half-angle 0.4 radians, body radius 0.24, and clearance derived from body radius plus blade/wall thickness. A presentation may scale all physical sizes together, or openly use a smaller demonstrative crowd. It must not claim numerical parity if it changes clearances, movement speeds, pursuit, navigation, or entry behavior.

## Direct reuse versus a scoped presentation simulator

### Direct reuse is technically possible

An in-memory esbuild check successfully bundled `RescuePuzzle.ts` for a browser without writing any production files: 82 input modules, approximately 2.28 MB minified. The dependency list contained no service, storage, runtime-config, analytics, Firebase or AppsFlyer module. It does include balance/localization-related dependencies through `UpgradeCatalog`, so it is larger than the core movement code alone.

`RescuePuzzle` exposes actors, wheel state and each wheel's drive. A presentation wrapper can intercept angular input, impose an input budget or interlock, and feed coupled/delayed angular input through other public wheel drives before normal updates. This would preserve the real admission, capacity, collision and navigation code for those extensions.

Limitations are substantial for some concepts: validation fixes capacity at four, requires wheel radii of at least two, reserves the south mouth for an exit, and expects authored fixed room geometry and outlet connections. `RescueTraffic` builds its room-navigation objects privately. Hot-swapping layout routes or floor rectangles after construction is not a safe extension seam. Directly overwriting wheel angles without letting the real drive/update/traffic pipeline run would also undermine the benefit of reuse.

### A standalone scoped model is acceptable if explicit

For small concept boards with new interactions, a presentation-owned continuous angular simulator can be simpler and avoid any production runtime initialization. It should preserve the contract above, use one shared wheel implementation for all ten demos, and mark numerical differences honestly. Correct/wrong replays must submit the same wheel commands a reviewer can use; they must not switch to pre-authored actor trajectories or force a success flag.

Do not call it the production simulator. Do not claim an exact reproduction of continuous admission/crowd spacing unless those algorithms are reused and tested. Simplifying the crowd is compatible with mechanic review; replacing the wheel with a different toy is not.

## Candidate extensions that keep wheel turning as the only world action

These are design proposals, not existing production behavior. They can be attached to the same four-pocket door model.

| Extension | New question | Why it can be deeper than the present sequence puzzle | Main risk |
| --- | --- | --- | --- |
| Overlapping handoff windows | When must the receiver's empty pocket arrive relative to a walking group? | A release and a receiving window must overlap; waiting for every state to settle is no longer always valid. | A narrow window turns reasoning into dexterity; use broad visible travel-time forecasts. |
| Counter-rotating gear pair | Which shared turn helps one door without exposing the other? | One angular input has a coupled positive and negative effect, so local progress can damage another route. | Invisible linkage feels arbitrary; show shafts/teeth and previews. |
| Unequal gear ratio | When will two relevant pocket identities coincide again? | The useful state depends on a relative cycle, not simply whether both mouths look open. | Numerical phase arithmetic can overwhelm; mark the two relevant pockets visually. |
| Delayed shaft response | What will this turn do elsewhere after the people have moved? | The action creates a future obligation; an apparently safe present orientation may be unsafe when the echo arrives. | Delayed commands must be visible, reversible in review, and clearly a new mechanism. |
| Occupancy interlock | Which passenger must remain in which pocket to enable another door? | A person temporarily becomes part of a dependency, yet the only control is transporting that person with a wheel. | A trapped helper must have a clear release condition; do not require clicking the person. |
| Crank-generated noise | Which room should hear the next rotation? | The same action transports people and redirects an enemy, producing a deliberate side effect. | New pursuit targeting must be deterministic and telegraphed; no separate beacon button. |
| Shared angular work budget | How can one rotation do several useful jobs before the shared resource is spent? | Occupied pockets and coupled effects make an angle budget about allocation, not just fewer taps. | A budget alone is arbitrary difficulty; it needs a real alternative plan and honest feedback. |
| Finite shared waiting bay | Which group must leave a bottleneck before another can enter? | The buffer has a competing use and can create deadlock across two routes. | Existing boards already use holding rooms; finite room capacity and demonstrable deadlock must be the actual new rule. |
| Return-to-release latch | What must be secured before committing the next quarter-turn? | Passing a marked orientation permanently changes a linkage, so the plan must preserve a future escape route. | Permanent state must have a clear mechanical cause; avoid hidden “magic angle” rules. |
| Rotation-driven world phase | Which action advances a remote danger cycle, and which can safely prepare the board? | Wheel movement changes both occupancy and an independent environment state; different action durations matter. | This must be a visible secondary consequence, not a replacement gate control. |

Near-misses to reject as supposedly new mechanics: merely adding another wheel; giving a wheel a new color; requiring a longer turn sequence; sending a zombie around an existing loop; filling an already-four-place pocket; entering a rotating connector and then rotating it. Those can be good levels, but are already present in the game's basic spatial scheduling vocabulary. To qualify as a new concept, the added dependency or interaction must actually change the player's decision.

## Acceptance checks for the revised artifact

- Every playable board visibly contains the same four-pocket wheel door and exposes only wheel selection, clockwise/counterclockwise rotation, drag and neutral review controls.
- Every concept demonstrably carries a person on an arc with a persistent compartment and lets that person depart through an exposed mouth. Starting with passengers already inside is valid: the original layouts support it. Admission must also be visibly demonstrated in the receiving-wheel concepts. No invisible binary-door substitutes.
- At least one board proves partially exposed entry while rotating, and one proves a blade stops incomplete entry outside the ring.
- Stopping a manual drag leaves that wheel stationary unless the displayed new mechanism explicitly drives it.
- Adjacent pockets never attack across blades; shared-pocket exposure is not made safe by a fake shared-capacity rule.
- Correct and incorrect replays use public controls and the common engine; arbitrary user input produces the same consequences.
- The new interaction is visible in the board and explanation. The ten concepts each state what is already part of the original wheel and what is added.
- Every concept includes a plausible mistake, a successful plan, three progression sketches, combinations, scope, level potential and frustration risks.
- Main comparison and combined demonstration are rebuilt around the actual revised concepts rather than retaining the previous generic-switch shortlist.
- Production files, player storage and service configuration remain untouched.

## Scope of the revised presentation model

The reviewed `wheel-engine.mjs` / `wheel-traffic.mjs` implementation uses continuous angular updates, persistent pocket identities, per-species four-slot admission, physical route travel and shared player/replay controls. It has no production imports. The test suite explicitly covers passage during a slow angular drag, blade-closed mouths, interrupted admission and stop-on-release.

This remains a scoped model, not numerical reproduction of the original: mouth clearance is a fixed angular threshold; wheel dimensions, radial walking and route following are simplified; same-pocket mixed-species contact resolves immediately, including entering actors, rather than the original proximity-based riding encounters and bite animation. Those differences should remain disclosed. The contract suite establishes the stated concept behaviors, not production collision parity or performance.
