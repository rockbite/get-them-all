# Puzzle 19 — solution and proof (SPOILERS)

`+` is a clockwise quarter turn on screen, `−` is counterclockwise. A/D and B/C are linked, so `A+` also turns D counterclockwise and `B+` also turns C counterclockwise. Let everyone stop between turns.

## Verified solution: 27 quarter turns

`B− B+ B+ A+ A− B− B− B+ B+ A− A+ B− A+ B+ A− B− B+ A− A− B− A+ B− B+ A+ B+ B− B−`

| Turns | What they achieve |
| --- | --- |
| 1–3 | Let C's group out while B's zombies return towards A. **4 of 12 are out** |
| 4–11 | Pass zombies around the A–B loop until A has a free room for the first group from D |
| 12–14 | Send that group through B to C, where it waits |
| 15–19 | Use the loop again so the last group can leave D and enter A, while C's group is still waiting |
| 20–22 | Let the waiting group out. **8 of 12 are out** |
| 23–27 | Send the last group through B and C, and out |

## The dependencies

1. **D empties only through A.** A starts with three zombie groups. One must be out of the way, at the right angle, before anyone from D can enter.
2. **A and D turn together.** The turn that lets a group out of D also moves A, so A must already be right *after* that turn.
3. **B sends groups two ways.** One direction leads to A and the other to C. Zombies must go to A and people to C, and each choice also turns C.
4. **C keeps a zombie group for good.** Turned too far the wrong way, it walks out of the gate and catches whoever follows.
5. **Two groups overlap.** The second group has to wait in C while the third enters A.

## Wrong plans

"Dead" means every position reachable afterwards was searched, *including doors stopped halfway*, without finding a full rescue. Each plan was replayed in the game simulator.

| Plan | Why it is tempting | Wrong turn | What happens |
| --- | --- | --- | --- |
| **Empty the lower room first**: open with `A+` | D's people start moving towards A at once | 1 | Dead. 4 escape; the loss comes at turn 10 |
| **Repeat the handoff**: `A−` at turn 8 | It brings D's people into A straight away | 8 | Dead. 4 escape; the loss comes at turn 21 |
| **Clear the last room early**: `A−` at turn 22 | The last group is already in A | 22 | Dead. 8 escape; the loss comes at turn 27 |
| **Let the zombies out of the gate** | Clears the board | 1 | The next group through the gate is caught, at turn 9 |

Opening with `B+` is dead too. Along the recorded solution, 7 of the 27 turns offer a quarter turn that loses nobody and is dead: turns 1, 2, 6, 7, 8, 22 and 23. The full list is in [model/fatal-moves.txt](model/fatal-moves.txt). Other wrong turns can be repaired, usually for two to four extra turns.

## What was checked

| Check | Result |
| --- | --- |
| Game simulator, 0.35 / 0.7 / 1.2 / 2.25 rad/s × 30 / 60 / 120 fps | 12/12 rescued, 0 lost, in all 12 combinations (258–297 s of play) |
| All 27 shortest quarter-turn solutions, at three speeds | 12/12 every time |
| Turning the opposite handle of each linked pair | 12/12 |
| Merging repeated turns into single swipes | Also 12/12, in 22 drags; the same 27 quarter turns are needed |
| Browser at 375×667, scripted touch drags | [12/12](full-rescue-375x667.jpg), 27 moves, 12 gems paid; [gate 19](map-gate-375x667.jpg) appears on the map |
| Repeating patterns of up to 6 turns (5,460), as quarter and as halfway turns | None completes the rescue in the model |
| 286 hasty random plays, starting 0–11 turns into the solution | 0 full rescues |
| Zombies through the gate | Ten shortest model lines all lose someone in the game simulator |
| Removing any one zombie group | Drops to 13–22 turns |
| Unlinking A/D, B/C or both | Drops to 23, 16 or 18 turns |
| Closing any one road | No full rescue exists |

The people who start in C are a warm-up: without them the solution is still 27 turns.

## Two physical details

- **The short road from B to A holds two groups.** Force in a third zombie group and one zombie visibly stays behind in B, where it can catch people later. The solution never does this. The minimum is 27 whether the model allows three groups there or only two.
- **Fast swipes are not a reliable shortcut.** In an idealised model where a fast half turn carries whole groups past an opening, 20 turns would be enough. In the game simulator that line loses someone on its second drag at 1.2, 1.7 and 2.25 rad/s.

Solutions that use halfway stops are more sensitive: two of the eight sampled lost someone at one of three tested speeds. The recorded solution uses none.

## Solution length

- **Verified:** 27 quarter turns in the real continuous simulator.
- **Minimum in the model:** also 27, with quarter turns only or with doors stopped halfway (12,011 reachable positions, searched completely).
- **Not proven:** a minimum for the continuous game. The model waits for everyone to settle and rejects zombies leaving through the gate. Overlapping, precisely timed drags are outside it.

Turn and position counts describe the search; they are not evidence of difficulty on their own.

## Reproduce

```bash
npm run puzzles:verify
```

The search source and board are in [model/](model/). From that folder (a few seconds):

```bash
c++ -O3 -std=c++17 full-search.cpp -o /tmp/full-search && /tmp/full-search 9000000 < board.txt
```
