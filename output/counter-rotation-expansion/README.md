# Three more Counter-Rotation levels

Historical first layout version. Levels 14–16 were subsequently redesigned with distinct wheel arrangements and route networks; current implementation and evidence are in [the redesign notes](../counter-layout-redesign/README.md).

Puzzles 14–16 are appended to the actual campaign. All existing Puzzles 1–13 and their recorded solutions are preserved. These levels use the existing opposite-rotation mechanic, controls, result panel, tickets, rewards and save progression. No new gameplay rule or save migration was introduced.

| Puzzle | Linked doors | Planning problem | Verified plan |
|---|---|---|---:|
| 14 | A/B; C/D/E independent | Sort the upper pair, quarantine hazards, then prepare each independent receiver before handing people down. | 19 quarter-turns; 12 rescued |
| 15 | A/E and B/D; C independent | Moving the sources also turns the distant receiver and exit. Clear the shared buffer before moving hazards through it. | 18 quarter-turns; 12 rescued |
| 16 | A/D and B/E; C independent | A mirrored board with four survivor groups. An early group can escape, but the remaining relay requires rearranging occupied sources and receivers. | 24 quarter-turns; 16 rescued |

All three have five wheels and a maximum three-column footprint including the outer return lane. Puzzle 14 teaches only one linked relationship while retaining a substantial planning problem. Puzzle 13 remains available with its original two horizontal pairs.

The counts above are verified reference plans and shortest solutions in the settled quarter-turn model. They are not claims about arbitrary continuous controls or measured human difficulty. Each board also has delayed wrong continuations that appear safe before a later handoff causes a loss. All controls are necessary in the settled model; bounded fixed cycling probes found no easy full-rescue shortcut. Each candidate was independently reviewed by another design agent.

## Play

- Puzzle 14: http://127.0.0.1:5193/?puzzle=14&webgl
- Puzzle 15: http://127.0.0.1:5193/?puzzle=15&webgl
- Puzzle 16: http://127.0.0.1:5193/?puzzle=16&webgl

Direct development links use temporary progress. The same levels unlock sequentially through the normal campaign after Puzzle 13.

## Evidence

The `level14`, `level15` and `level16` folders contain candidate data, reproducible search/replay scripts, production-compatible timed proofs, delayed-failure prefixes, and independent review notes. Each solution passes nine input cadence/speed combinations, opposite-handle input, a long initial observation pause and long planning pauses.

`catalog-integrity.json` compares the current catalog with the task baseline. `puzzle-verification.txt` covers all sixteen continuous-simulator proofs. `game-tests.txt`, `targeted-tests.txt`, `typecheck.txt`, `assets-build.txt` and `release-build.txt` contain code/build checks. Browser screenshots and results sit alongside this document; `qa-inventory.md` records the acceptance scope.

## Final acceptance — 2026-12-28

All three first completions used actual touch input: Puzzle 14 rescued 12/12 in 19 turns, Puzzle 15 rescued 12/12 in 18 turns, and Puzzle 16 rescued 16/16 in 24 turns. All had zero losses. The normal map unlocked each successor. The isolated saved balance increased from 148 to 188 gems and population from 152 to 192; existing puzzle bests remained identical. Reload retained all completions, and a later explicit real-simulator replay of Puzzle 16 paid nothing extra.

Exit/Continue held the one-pair board correctly. A wrong setup stayed safe for five turns before the sixth transfer lost four people. Exiting and opening a fresh attempt reset the board. All three layouts fit 375×667 and 390×844 phones; the reflected board also passes a 1440×1000 desktop check. The map uses one 605×4096 cached texture. Browser page errors: zero.

A live development reload interrupted the first Puzzle 16 check after three moves. The completed Puzzle 14/15 save was carried into an isolated fixed debug build, and Puzzle 16 was replayed fully there through touch. That interruption is recorded separately in `browser-results.json`; the completed 61-turn evidence excludes it. User browser storage was never accessed.

The full game suite passed 1170 tests and identified two obsolete catalog assertions (unknown ID 14 and a twelve-gem expectation for the new sixteen-person level). Those assertions were corrected; the focused 56-test follow-up covering them, new boards, save progression and map access passes completely. Typecheck, release/debug builds and all sixteen production-simulator proofs pass.
