# Puzzle 18 — solution and proof (SPOILERS)

`+` is a clockwise quarter turn on screen, `−` is counterclockwise. B and C are linked, so `B+` also turns C counterclockwise. Let everyone stop between turns; the long loop from E to C takes about nine seconds to walk.

## Verified solution: 28 quarter turns

`D− B+ A+ B− B+ D+ D+ B+ D− E+ E+ B− B− B− A+ D+ A+ B+ B+ E− E− B+ D− D+ E+ E+ B+ D−`

| Turns | What they achieve |
| --- | --- |
| 1–2 | Turn D's zombies aside, then send C's zombies toward D and turn B's aside |
| 3–4 | One group leaves A, crosses B and reaches D |
| 5–9 | D lets that group out, takes the group from C, and lets it out too. **8 of 16 are out** |
| 10–14 | The key step: leave the remaining people where they are, and bring two zombie groups from E through C into A |
| 15–19 | Send the last two groups out of A. The zombies now fill the rooms they left |
| 20–23 | Turn E the *long* way so the first group reaches C ahead of the zombies, then let it out |
| 24–28 | Bring the last group round the loop and out |

At the start A holds three groups of people and no zombies. At the end it holds two groups of zombies and no people.

## The dependencies

1. **The gate must be guarded.** D ends up holding two zombie groups. Turned the wrong way, they walk out of the gate and catch everyone who follows.
2. **B and C move together.** Every handoff from C into A or D also moves whoever is in B, and the reverse.
3. **A must receive before it is emptied.** The zombies from E have only two ways out of C: into A, or into the corridor to D, which is everyone's way out. The solution puts them in A while the last two groups still wait there.
4. **E is shared.** It holds the zombies first and later carries the last two groups of people. Its zombies must be gone, or behind the people, by then.
5. **The last two groups split.** They leave A together but reach the exit on separate trips round the loop.

## Wrong plans

"Dead" means every position reachable afterwards was searched, *including doors stopped halfway*, without finding a full rescue. Each plan was replayed in the game simulator.

| Plan | Why it is tempting | Wrong turn | What happens |
| --- | --- | --- | --- |
| **Send the rest ahead**: `A+` at turn 12 | 8 are out, and the next group has a clear path to B | 12 | Dead. The zombies end up queuing between C and D, across the only way out; the loss comes at turn 18 |
| **Turn E the short way**: `E+` instead of `E−` | One turn puts the people nearer the exit | 20 | Dead. The zombies leave E first and get ahead of the last groups, then block the corridor from C to D. **12 of 16 escape**; the loss comes at turn 28 |
| **Empty the crowded room first**: `A+ A+` early | A is packed and B is free | 4 | Dead. 4 escape; the loss comes at turn 20 |
| **Let the zombies out of the gate** | Clears the board | 4 | The first people to follow them are caught |

Along the recorded solution, 10 of the 28 turns offer a quarter turn that loses nobody and is truly dead (turns 4, 11–14 and 16–20). The full list is in [model/fatal-moves.txt](model/fatal-moves.txt).

Not every wrong turn is fatal. Some, such as opening with `B+` or sending A's people out at turn 10, can still be recovered with careful halfway stops and extra turns. An earlier, simpler search had counted those as dead.

## What was checked

| Check | Result |
| --- | --- |
| Game simulator, 0.35 / 0.7 / 1.2 / 2.25 rad/s × 30 / 60 / 120 fps | 16/16 rescued, 0 lost, in all 12 combinations (155–231 s of play) |
| Turning the opposite handle of the linked pair | 16/16 |
| Merging repeated turns into single swipes | Also 16/16, in 21 drags. It saves drags, not planning: the same 28 quarter turns are needed |
| Browser at 375×667, scripted touch drags | [16/16](full-rescue-375x667.jpg), 28 moves, 16 gems paid; [gate 18](map-gate-375x667.jpg) appears on the map |
| Repeating patterns of up to 6 turns (299,592), as quarter and as halfway turns | None completes the rescue in the model |
| 272 hasty random plays, starting 0–11 turns into the solution | 0 full rescues |
| Zombies through the gate | Six shortest model lines all lose someone in the game simulator |
| Removing one zombie group (quarter turns) | Drops to 15–17 turns for three of them, and to 26 for each of E's two |
| Unlinking B and C (quarter turns) | Drops to 18 turns |

## Solution length

- **Verified:** 28 quarter turns in the real continuous simulator.
- **Minimum in the model:** also 28, with quarter turns only or with doors stopped halfway (42.8 million reachable positions, searched completely).
- **Not proven:** a minimum for the continuous game. The model waits for everyone to settle, allows three groups per corridor, and rejects zombies leaving through the gate. Overlapping, precisely timed drags are outside it.

Turn and position counts describe the search; they are not evidence of difficulty on their own.

## Reproduce

```bash
npm run puzzles:verify
```

The search source and board are in [model/](model/). From that folder (about two minutes and several GB of memory):

```bash
c++ -O3 -std=c++17 deep45.cpp -o /tmp/deep45 && /tmp/deep45 75000000 < board.txt
```
