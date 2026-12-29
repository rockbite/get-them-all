# Counter-Rotation in the campaign

The approved five-wheel board is now Puzzle 13 in the actual game. It unlocks after a full rescue on Puzzle 12 and uses the normal map, touch/mouse controls, result panel, gem settlement and saved progression. Twelve people can be rescued for a maximum of twelve gems; replays pay only an improvement over the saved best.

The two authored `counterRotationPairs` are A/B and D/E. Input through either wheel feeds the opposite sample to its partner before the existing shared physics update. Release cancels pending input on both. C stays independent. The layout, occupants and compact three-column footprint match the reviewed candidate. Existing Puzzles 1–12 and their proofs are unchanged; `catalog-integrity.json` records the comparison against the start of this task.

`RescueCouplingHud` provides retained atlas-backed badges and a pair legend only for coupled boards. The opposite-direction hint is translated into every supported language. Results and exit panels hide these cues. No new controls, audio owner, shader passes or per-person rendering objects were added. The expanded map remains one cached sprite; its resolution is capped so the physical texture stays within 4096 pixels (the 13-gate map is 740×4096).

For a direct development review, open `http://127.0.0.1:5193/?puzzle=13&webgl`. That query uses temporary progress; the same Puzzle 13 is also available through normal campaign progression. The earlier standalone concept review remains under `../counter-rotation-level/`.

## Evidence

- `puzzle-verification.txt`: all 13 catalog proofs, opposite-handle playback and unsafe plans in the production simulator.
- `progression-tests.txt`: existing saves, unlocks, map access, atomic settlement and improvement-only rewards.
- `game-tests.txt`: complete game regression suite.
- `catalog-integrity.json`: approved board preserved and existing board/proof records unchanged.
- `qa-inventory.md`: browser acceptance scope; captures and final results are stored alongside this document.

The isolated browser uses an authored save fixture made through the normal save API and placed in the debug build’s staging namespace: puzzles 1–12 completed and the first Slide part purchased, leaving Puzzle 13 available. It never reads or mutates the user's browser save. This fixture is setup evidence; the puzzle playthrough itself uses actual touch events.

## Browser acceptance — 2026-12-28

The normal campaign map opened Puzzle 13, and a complete touch-driven run rescued 12/12 with zero losses in 19 moves. Inputs through both sides of the paired wheels worked. Release held both wheels still; opening Exit paused the puzzle and Continue resumed it. The original result panel settled 12 gems (136 → 148), saved completion, and returned to the park. Reload preserved completion and the 152-person population. A subsequent replay through the explicit real-simulator debug playback awarded no additional gems. Existing puzzle save records remained identical.

The 375×667 phone view fits without scrolling or HUD overlap, including the Armenian hint. Puzzle 12 retains its uncoupled presentation. The completed map shows 13/13 gates and uses one 740×4096 cached road texture. The running development server on port 5193 was also checked with Puzzle 13. Browser errors: zero. See `browser-results.json` for acceptance assertions and snapshots, plus the PNG captures in this folder.
