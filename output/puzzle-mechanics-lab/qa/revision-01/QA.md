# Validation inventory

User-visible claims and checks, prepared before browser interaction:

- Offline single HTML: open through file://, confirm WebGL board appears and no external asset request is needed.
- Ten concepts plus combined board: visit each, execute both replay buttons, verify visible outcomes and capture board evidence.
- Genuine experimentation: direct mechanism buttons and on-board fixture controls change the same state; step, run/pause, speed, reset and undo work. Inspect replay takeover and failed-state recovery.
- Readable visual style: inspect original palette, orthographic view, characters, zombies, gates and directional corridor; inspect moving and settled states.
- Responsive layout: inspect desktop 1440×1050 and touch viewport 390×844; no unintended horizontal page overflow, controls visible, scrollable concept rail and comparison table intentional.
- Complete design content: each concept's rule, error, solution, three variations, combinations, complexity, potential, risks and mitigation; test all detail tabs.
- Research: ten expandable board audits with proof notation, eight games with primary-source links, distinctions between facts and design inference.
- Decisions: ten ranked concepts, all seven weights sum to100, top-three selection and combined demonstration, score reasoning toggle.
- About dialog: open/close by controls and Escape; scope and simplifications clearly disclosed.
- Exploratory checks: late beacon use stays on the board; power switched under a bridge causes a visible loss and Undo restores; double echo pulse differs from one; blocked counterweights can be repaired.

Model contracts are tested separately in `model-checks.mjs`. Browser functional checks use visible controls; screenshots are reviewed separately from DOM/state assertions. No live provider or physical-device performance claims are made.

## Final model and visual review

- 78 meaningful model checks pass, including all 22 authored outcomes and exploration of alternative routes, resource dead ends, timing, undo and world boundaries.
- Desktop Chrome and 390×844 touch emulation opened the file directly, without a server. Browser checks exercised all 22 outcome replays, all 33 detail panels, ten expanded board audits, the comparison and dialog controls, manual mechanism input, run/pause, undo, reset and mobile touch.
- Screenshots inspected separately: first desktop/mobile views, all concept boards, correct/incorrect outcomes, rotor mid-turn and both endpoints, research, score table and mobile detail content.
- Visual fixes from review: directional corridor rails; all off-path controls included in framing; visibly retracted bridges; lift platforms follow riders; passive labels removed from keyboard focus; lost actors remain visible; one shared key is shown once; rescued groups are separated visually; threats remain inside their corridors and outside rescue pads.
- No unintended horizontal page overflow or JavaScript errors observed. The comparison table intentionally scrolls on small screens, with an explicit hint. No external runtime assets are requested.
- Original production files are unchanged; all additions are confined to `output/puzzle-mechanics-lab/`.
- Limits: desktop browser and mobile emulation only, not physical-device performance measurements. These are concept-level discrete simulations, not production integration. Scores and level-design potential remain editorial estimates.

See `browser-results.json` for the final browser assertions and `model-results.txt` for the final model run. Screenshots are local evidence, not substitute implementations of the animated boards.
