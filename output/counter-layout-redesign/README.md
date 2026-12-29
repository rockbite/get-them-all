# Counter-Rotation: distinct layouts for 14–16

The actual campaign now replaces only Puzzles 14–16. Puzzles 1–13, including the approved Counter-Rotation board, retain identical definitions and recorded proofs. Existing survivor totals and one-gem rewards are unchanged, so saved bests remain valid.

| Puzzle | Arrangement and routes | Linked doors | Reference plan |
|---|---|---|---:|
| 14 | Four-wheel square cycle, outer return, bottom-right exit | A/B; C/D independent | 17 turns, 12 rescued |
| 15 | Five-wheel cross with central transfers and side return circuits | A/E and B/C; D independent | 21 turns, 12 rescued |
| 16 | Five-wheel U with a perimeter circuit and lower return | A/D and B/C; E independent | 21 turns, 16 rescued |

The levels fit within three columns including return lanes. Their widths are 18.4, 20.2 and 20.2 world units. Their directed route networks remain distinct even when wheel labels and orientations are ignored; they are not rotations or mirrors of Puzzle 13 or each other.

Puzzle 14 introduces one linked relationship but requires preparing both independent lower doors before safe delivery. Puzzle 15 couples a source to the exit and a side wheel to the central hub, so quarantine and rescue traffic reuse the same receivers. Puzzle 16 makes the perimeter and lower return interact with remote linked wheels; all six connecting corridors carry traffic in the reference plan. The lower return is useful to that plan, not indispensable to every possible solution.

The reference turn counts are also shortest full-rescue counts in the settled quarter-turn model. They are not optimality claims for arbitrary continuous input or measurements of human difficulty. All controls are necessary in that model. Recorded wrong continuations produce delayed losses, and the solutions tolerate long observation/planning pauses.

## Play

- [Puzzle 14](http://127.0.0.1:5193/?puzzle=14&webgl)
- [Puzzle 15](http://127.0.0.1:5193/?puzzle=15&webgl)
- [Puzzle 16](http://127.0.0.1:5193/?puzzle=16&webgl)

These development links use temporary progress. The same boards are present in the normal campaign with their existing IDs and unlock order.

## Verification

Each level folder contains candidate data, timed solution and unsafe plans, nine speed/cadence checks, long-pause and opposite-handle checks, search evidence, geometry diagrams and an independent review. `layout-audit.json` checks graph distinction, orthogonal routes, floor containment and unintended intersections. `catalog-integrity.json` records preservation of existing boards, proofs and runtime code.

All sixteen production-simulator proofs pass. The 80 focused game tests cover new routes, controls, rendering contracts, save progression and map behavior. Typecheck and release/debug builds pass. No new art, gameplay rule, save migration or rendering pass was introduced. Browser evidence and acceptance are stored alongside this document.

## Browser acceptance

All three boards were completed through actual touch input in isolated Chromium contexts: 12/12 rescued in 17 turns, 12/12 in 21 turns and 16/16 in 21 turns, with no losses. These 59 turns included using the opposite handle of every linked pair. Each full rescue correctly increased gems and population by its survivor count. The direct puzzle links use temporary progress; existing saved completions and duplicate replay rewards were checked separately through the real save API in `check-old-save.ts`.

The level 14 unsafe plan remained lossless for four turns, then lost four survivors on turn five. Exit/Continue preserved door angles and resumed play; reopening the board reset moves and losses. Initial, handoff, completion, exit and failure screenshots were inspected. All boards fit 390×844 and 375×667 phone viewports; the cross was also checked at 1440×1000 desktop size. No page errors occurred. The existing development server was smoke-tested against the new four-wheel level 14.

See `browser-results.json`, `dev-smoke.json` and `validation.json` for recorded acceptance. These are local browser and simulator checks, not physical-device or human difficulty testing.
