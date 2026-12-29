# Seal & Handoff — three-column portrait refold

Puzzle 12 keeps five wheels and all three return loops, arranged in two wheel columns plus one outer-return column. The total bounds narrow from 25.7 to 18.7 world units, with height increasing from 24.9 to 28.9. Both bent middle routes remain physically separate. The camera code and wheel radii are unchanged.

At 390×844, the existing scene-framing formula projects a five-unit door diameter of 98.0 px, previously 71.3 px: approximately 37.4% larger. On shorter screens the vertical fit can become the limiting dimension; the gain is therefore viewport dependent.

## Preserved gameplay

Ports, directed outlets, room destinations, passenger pockets/counts, capacity, movement rates and reward are identical. The original timed inputs work unchanged, so source evacuation, occupied-buffer reuse and delayed return hazards still matter. This is a geometric refold of the same puzzle. Original boards 1–11 are untouched.

## Checks

- All 12 catalog proofs pass through the production simulator.
- All 20 existing challenge tests pass unchanged, including nine speed/cadence combinations, delayed failures, compartment reuse and a 60-second planning pause.
- Fourteen existing-progress cases preserve save contents and improvement-only rewards.
- Independent geometry audit: no positive-area cross-room overlap, all 14 mouth/lane connections body-clear, wall outlines build without branches, and no unintended navigable gate intersections.
- Independent full rescue at slow/fast input, after 120 seconds idle and with 60 seconds after every turn; the serial alternate also works.
- TypeScript and the isolated debug preview build pass. Existing bundle-size advisory remains. No art changes or atlas rebuild were needed.

The static preview is served at `http://127.0.0.1:5194/?puzzle=12&webgl&revision=4` from `/private/tmp/gto-seal-handoff-challenge-r4`. It includes the current workspace’s normal result panel and tutorial behavior. Preview progress remains temporary.

## Browser acceptance

- Full playthrough with actual touch events: 12/12 rescued, zero losses, 19 turns. The result panel awards 12 gems and Continue exits the puzzle.
- Releasing the door leaves its angle stable during the planning pause. Replay resets all five angles and the move count.
- Portrait views at 390×844 and 375×667, plus the desktop host at 1440×1000, show the complete board, exit and controls. Both central bends and the outer return remain visible and separate.
- No page errors. Temporary preview play leaves local storage unchanged.
- Screenshots: `compact-mobile.png`, `compact-short-phone.png`, `compact-desktop.png`, `compact-bends-touch.png`, `buffer-reused-touch.png`, and `full-rescue-touch.png`.

Browser evidence and final input results are recorded in `browser-results.json`. The source screenshot is in the user’s attachment; the earlier full mobile capture is `../revision-03/initial-mobile.png`. No image editing or camera zoom override is involved.
