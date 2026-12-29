# Puzzle 18 — Crank Decoy

This board uses five independent rotating wheel doors in a compact T layout. Actual door motion attracts the two zombies waiting in corridors. The useful move is to operate an empty door first, quarantine those zombies through a return route, and only then commit the survivor batches to the same door.

The completed candidate rescues all 12 people. Its reference plan contains 18 quarter turns and deliberately permits long pauses between every turn. Difficulty comes from the order of the handoffs and where dangerous pockets will end up several moves later.

## Layout and occupancy

```text
 A ─────► B ─────► C
 ▲        │        │
 │        ▼        │
 └─────── D ◄──────┘
          │
          ▼
          E
          │
         EXIT
```

| Wheel | Center | Initial occupants | Role |
| --- | --- | --- | --- |
| A | (0, −18) | Four people north; four people west | Source and eventual quarantine wheel |
| B | (7, −18) | Four zombies north | Occupied transfer wheel with two outgoing routes |
| C | (14, −18) | Four people north | Side source that must also accept B's zombies |
| D | (7, −9) | Empty | Decoy, quarantine transfer, then three-batch handoff |
| E | (7, 0) | Four zombies east | Exit wheel whose safe turn direction changes between batches |

Two additional single zombies begin in the B→D and C→D corridors, near D's north and east mouths respectively. The board has 12 people and 10 zombies, 22 actors total. Every door has ordinary four-pocket capacity and independent hand control. There are no counter-rotation links or delayed drives.

The room routes are A east→B west; B east→C west; B south→D north; C south→D east; D west→A south; and D south→E north. E south is the exit. All six internal routes are used by the real reference playback. The A return and C approach stay within the same three x-columns as the doors; they do not add a fourth outside lane. Bounds are 20.2 units wide by 29.3 high.

The directed route graph is not a relabeling of any board 13–17. The geometry audit checks orthogonal segments, routes remaining on their own floors, unrelated-wheel clearance, and accidental intersections between rooms. It finds no issues.

## Why the decoy matters

D's first counterclockwise quarter turn attracts the two corridor zombies to actual adjacent mouths. One reaches the return route and boards A's unused south pocket. The other is captured in D's north-facing pocket. After the second counterclockwise quarter turn, both are safely in A's south pocket and D is empty.

The subsequent two clockwise A turns export both survivor groups while rotating the quarantined zombies south→west→north. That parked north pocket is safe only while A is left alone. D can now receive people through the corridors that previously held hunters.

This is physical containment, not temporary protection from the 3.6-second sound commitment. The actual simulator remains safe with 120 seconds of idle time before play and 120-second pauses after every reference turn. Once a zombie is riding a pocket, later cranks cannot steal it out of that pocket.

Suppressing attraction while preserving the exact same bodies and initial positions makes the reference plan lose. This counterfactual fails at all nine tested frame-rate/speed combinations. It establishes that the demonstrated solution uses the decoy rule; it does not claim that every possible continuous-input solution must use this exact opening.

## Handoffs that require advance planning

1. A cannot immediately unload safely into D's routes. Its empty south pocket must first become the quarantine destination, and both A groups must then leave without carrying the stored zombies into B.
2. B starts with a zombie batch in its north pocket. B must first move that batch into C's west pocket, allowing the two incoming A groups to occupy different positions and queue through the shared B→D corridor.
3. C must accept B's zombies while preserving its own people. The correct C rotations send the people into D's east pocket and retain the zombies in C. Reversing the first C turn does not produce a loss until five turns later.
4. D receives from both north and east. Its first clockwise handoff exports C's people, shifts an A batch into the east pocket, and frees the north pocket for the other A batch. Later D turns feed the remaining two groups to E.
5. E's resident zombie pocket changes position each time a group is rescued. Its safe two-turn direction alternates counterclockwise, clockwise, counterclockwise across the three batches. Repeating the same choice is unsafe. An incorrect first E turn can remain apparently safe for four more turns before the loss.

## Reference plan

`+` is a clockwise quarter turn and `−` is counterclockwise. Allow the released group to finish its handoff before starting the next stroke. The recorded proof uses 8-second pauses, but neither that exact duration nor fast input is required.

```text
 1–2   D− D−             Clear both threatened approaches into A's quarantine pocket
 3–4   A+ A+             Send both survivor groups toward B
 5–7   B+ B− B−          Export B's zombies, then transfer both people groups toward D
 8–9   C+ C+             Send C's people to D; retain the incoming zombies
10     D+                Send C's group to E and rearrange the queued A groups
11–12  E− E−             Rescue the first four
13     D+                Feed the second group to E
14–15  E+ E+             Rescue the next four
16     D+                Feed the final group to E
17–18  E− E−             Rescue all twelve
```

The two initial D strokes are separate handoffs: the wait lets actors board and leave through real mouths. The quarter-turn representation is a reproducible reference plan, not a claim that the player must use exactly 18 mouse or touch gestures.

An independent actual-simulator review also verifies a 12-grip equivalent by merging all six later equal-direction pairs into 180° gestures: `D−90, D−90, A+180, B+90, B−180, C+180, D+90, E−180, D+90, E+180, D+90, E−180`. Merging the opening D pair instead produces a loss. Omitting any one of the 18 reference quarter turns prevents full rescue; the route is not padded with dispensable reference rotations.

## Evidence and limits

| Check | Result |
| --- | --- |
| Actual simulator, 30/60/120 Hz × 0.7/1.2/2.25 rad/s | All 9 rescue 12, lose 0 |
| Slow turns at 0.25/0.35/0.5 rad/s | All rescue 12, lose 0 |
| Pauses of 4/6/12/60 seconds per move | All rescue 12, lose 0 |
| 120-second initial idle and 120 seconds after every move | Rescue 12, lose 0 |
| Same actors and positions, attraction update disabled | All 9 lose at least one person |
| Skip both opening decoy turns | First loss on continuation turn 4 |
| Reverse the first D turn | First loss on full-plan turn 6 |
| Reverse the first C turn (turn 8) | First loss on turn 13 |
| Reverse the first E turn (turn 11) | First loss on turn 15 |
| Independent removal of each reference quarter turn | All 18 variants fail to rescue everyone |
| Merge all six compatible later pairs into 180° gestures | 12-grip equivalent rescues 12, loses 0 |
| Merge the initial D pair into one 180° stroke | Loses a person |
| Fixed blind cyclic sweeps in the settled post-quarantine model | 0 wins in 192 probes |
| Remove any one wheel's control in that model | All five restricted searches exhaust without a solution |

A breadth-first settled quarter-turn model finds a shortest 16-turn continuation after the two verified quarantine strokes. It explores 124,999 states and tests 1,187,380 transitions to obtain that continuation. The model represents pocket capacity, directed transfers and incompatible occupants; it does not simulate free corridor zombies, live sound targeting, continuous angles, or manual partial strokes. The initial capture and all final proof runs therefore use the real `RescuePuzzle` simulator.

The model result is not a global minimum for the whole board, and search size is not a measurement of human difficulty. The concrete difficulty evidence is the necessary reuse of occupied receivers, multiple simultaneous queues, alternating exit directions, and the verified delayed consequences of wrong choices. All old levels remain outside this candidate's ownership.

## Reproduction

- `build-layout.ts` writes the generated base layout. `candidate.json` is the reviewed copy used by all proofs.
- `solve-quarantine.ts` searches the settled continuation and replays the full plan through the actual simulator, writing `first-proof.json`.
- `audit.ts` writes `timed-proof.json`, `audit.json` and `robustness.json`, including winning timing variants and losing alternatives.
- `route-usage.ts` writes `route-usage.json`, recording use of all routes and the long-pause quarantine checks.
- `runtime-review.ts` and `runtime-review.json` retain the independent actual-simulator omission and merged-gesture checks.
- `geometry.ts` compares against the preserved catalog in `catalog-before.json`, writing `geometry-audit.json`.

Run each script from the repository root with `node --import tsx output/crank-decoy-level/<script>.ts`. The production catalog, runtime and browser evidence are integrated and documented separately by the parent task.
