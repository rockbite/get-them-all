# Same Wheel. New Thinking. — Revision 02

Open `index.html` directly in a modern browser. This single file includes the presentation code, Three.js, scene geometry, concept data and font. It works offline without a server. Research citations open external pages only when clicked. `index.html#combo` opens the revised combined wheel puzzle.

## What changed in this revision

All ten concepts now use the same four-compartment rotating wheel door. Four orange blades carry occupants around the hub inside a fixed ivory surround. The actual blade angle opens and closes authored mouths, and entry, walking and wheel motion advance on the same continuous simulation clock.

The added thinking comes from handoff timing, opposite gear links, delayed drive, wheel-generated attraction, occupancy clutches, a shared angular reserve, finite waiting space, a directional ratchet, shared arrival timing and a predictable patrol. There are no separate clickable switches, beacons, keys, movable corridors or other substitute controls.

This is a standalone presentation model. The actual game, its ten puzzle layouts, player saves and services are unchanged.

## Review the presentation

- **Diagnosis & research:** the original ten-board audit, stored proof sequences and eight reference games with primary-source links. Facts about the existing game remain separate from design interpretations and proposed extensions.
- **Wheel mechanic lab:** ten playable teaching boards plus a combined board. Each includes a mistake replay, solution replay, experimentation, a clear preserved-wheel rule, the added relationship, three difficulty sketches, combinations, scope and frustration risks.
- **Compare & decide:** all seven requested criteria and weights, a transparent ranking, and the recommended combination of Counter-Rotation, Occupancy Clutch and Crank Decoy.

Intermediate and advanced variations are written design proposals, except where the combined board is explicitly identified as the demonstrated example. They are not extra playable levels.

## Controls

- **Select a wheel** with its label, the wheel selector, or a drag on its face. Selection alone does not turn it.
- **Drag around the wheel** to rotate its four pockets clockwise or counterclockwise. Releasing the drag stops manual rotation; people continue moving while time is running.
- **↶/↷ 45° or 90°** starts an animated angular stroke of the selected wheel. It is a review shortcut for the same continuous rotation, not an instantaneous open/close command.
- **Stop turning** stops the current manual stroke at its current angle while the simulation can continue. Explicit delayed transmissions remain queued.
- **Run time / Pause** starts or freezes the shared clock. **+0.25s** advances that same simulation by a quarter-second.
- **Wait 1s** stops manual rotation, advances time for one second, then pauses. Autonomous people and any due delayed movement still advance.
- **Undo** restores a prior input/time snapshot, including pocket occupants and mechanism state. **Reset** returns to the teaching board’s initial state.
- **Speed** changes playback pace. It does not introduce a different set of puzzle rules.
- **Watch a mistake / Watch the solution** resets the board and performs the illustrated plan through the same model. A manual angular command or drag takes control of a replay. Some mistakes produce a recoverable blocked plan rather than a death.

Numbered ivory studs identify persistent pockets. The pocket readout shows their current human/zombie contents. The selected wheel’s angle and the mechanism status indicators make dependencies inspectable. Pause, time stepping, undo and angular shortcuts are review aids; they are not proposed additions to the production game’s control scheme.

## Fidelity and limits

The model preserves the core concept: four persistent compartments, carried occupants, geometric mouth clearance, capacity, continuous travel and stop-on-release manual rotation. It simplifies body clearance, navigation, encounters and art. Contact in a shared compartment resolves immediately here. It is not the production solver and does not claim numerical or pixel parity.

Gear links, delayed transmissions, occupancy clutches and attraction rules are explicit proposals. Their secondary movement should not be mistaken for baseline wheel coasting. The initially empty noise/combined wheels are still functional wheel doors with authored outlets; Delayed Drive includes a passenger and a rescue route on both its driver and follower.

The presentation is intentionally silent. Crank attraction is shown visually; no music, audio framework or game service is initialized.

## Rebuild and validate

From the repository root, using its existing dependencies:

```
node output/puzzle-mechanics-lab/build.mjs
node output/puzzle-mechanics-lab/qa/wheel-model-checks.mjs
```

The browser validation entry is `qa/wheel-browser-checks.mjs`; it expects an isolated Chrome debugging session on its configured local port. It is not needed to open or use the presentation.

Current revision evidence is in `qa/revision-02/`. Earlier evidence is archived under `qa/revision-01/` and describes the superseded generic-mechanic presentation. The editable source and research remain alongside the independent single-file deliverable.

The original game audit ran `npm run puzzles:verify`: all ten full-rescue proofs and seven unsafe-order examples passed. Those original-game checks are distinct from the new presentation-model and browser checks. Difficulty judgments and ranking scores are editorial estimates, not player-study outcomes or claims of optimal solutions. Research date: 25 December 2026.

Third-party notices for Three.js (MIT) and Asap (SIL Open Font License) are embedded in the generated HTML. `FONT-LICENSE.txt` retains the font notice alongside the editable source.
