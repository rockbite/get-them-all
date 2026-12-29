# Puzzle 17 — solution and proof (SPOILERS)

`+` is a clockwise quarter turn on screen, `−` is counterclockwise. A/C and D/E are linked in opposite directions, so `A−` also turns C clockwise. Let everyone stop between turns.

## Verified solution: 23 quarter turns

`A− D+ A+ B− A− D+ D− B− A+ D− B− D− D− B+ D− B+ A− A+ B+ A− A+ B+ A−`

| Turns | What they achieve |
| --- | --- |
| 1 | Rock A/C so C is ready to receive people from E |
| 2–3 | E's first group enters C; D's group reaches B; C sends its group round the outer loop |
| 4–5 | B passes its first group into C, and C sends it round the same loop. B's zombies are now facing the wrong way for later |
| 6–8 | Swing D/E out and back to push D's zombies up behind B, then clear B's zombies into C's corridor |
| 9 | C parks a zombie group on its closed side |
| 10–13 | E and D carry the people west, while B removes the second zombie group before the people arrive |
| 14–16 | B fills with people and sends the first group to A |
| 17–23 | A releases one group per rocking cycle, while each half-cycle also moves zombies through C |

The developer `solve` command plays this sequence.

## The dependencies

1. **A can only rock.** Its two zombie groups leave one free compartment that can reach the gate. Two turns the same way send zombies out of the gate, and they catch anyone who leaves later. So A alternates `−`, `+`, `−`, …
2. **Therefore C can only rock too.** A group from E gets through C only if it enters while A is in its *left* position. Otherwise it swings between two compartments forever. A group from B needs the opposite position.
3. **B is a junction for both kinds.** `B−` sends a group to C and `B+` sends it to A. Its zombies must go to C before people can use it to reach A.
4. **D's zombies follow D's people into B.** They must be let through and cleared before the main group travels west.
5. **D/E feeds two places.** `D+` pushes people into C; `D−` moves them west. The same pair must do both, in the right order.

## Wrong plans

The full sequences are stored as `failures` for level 17 in `tools/puzzles/timed-solutions.json`. All three were continued with the best play found, and replayed in the game simulator. "Dead" means every position reachable afterwards was searched, including doors stopped halfway, without finding a full rescue.

| Plan | Why it is tempting | Wrong turn | What happens |
| --- | --- | --- | --- |
| **Release the waiting people first**: `D+` | Clears E and D at once and loses nobody | 1 | Dead (105,176 positions). Play continues for 17 more turns and **8 of 12 escape**. The last group is stuck rocking in C, because it entered with A in the wrong position; turn 19 loses someone |
| **Send B straight to the exit**: `A− D+ A+ B+` | B's upper corridor leads directly to A | 4 | Dead (3,719 positions). B's zombies take A's only useful compartment, so A and C can no longer move. Six more turns look fine; turn 11 loses someone |
| **Repeat the handoff that just worked**: `A− D+ A+ B− A− D+ D+` | The same turn helped at turns 2 and 6 | 7 | Dead (106,328 positions). 8 of 12 escape before the last group is found stuck in C |

A late mistake exists too: doubling `B+` at turn 20 sends two groups to A at once, and is dead with 8 people still inside. In total, 13 of the 23 solution turns offer at least one move that loses nobody yet makes a full rescue impossible.

## What was checked

| Check | Result |
| --- | --- |
| Game simulator, 0.35 / 0.7 / 1.2 / 2.25 rad/s × 30 / 60 / 120 fps | 12/12 rescued, 0 lost, in all 12 combinations (93–151 s of play) |
| In-browser play through pointer events at 390×844 | 12/12, 23 turns, 12 gems paid. An earlier attempt lost two people because the hidden page ran at 2.5 fps and the script turned A while a group was still walking; let groups arrive before turning |
| Turning the opposite handle of each linked pair | 12/12 |
| Six different 23-turn solutions, three speed and frame-rate settings each | 12/12 each |
| Merging the repeated `D− D−` into one swipe | No help: only 10 (1.2 rad/s) or 8 (2.25 rad/s) escape by the end |
| Repeated sweeps: every repeating pattern of up to 6 turns (55,986), as quarter and as halfway turns | None rescues even one group in the model |
| 476 hasty random plays, starting 0–11 turns into the solution | 0 full rescues |
| Dumping zombies through the gate | Six shortest model lines all lose someone in the game simulator |
| Removing any one zombie group | Shortest solution drops to 15–21 turns, so each group matters |
| Unlinking the pairs | Drops to 16 turns |

## Solution length

- **Verified:** 23 quarter turns, in the real continuous simulator.
- **Minimum in the model:** also 23. Breadth-first search of the compartment model finds nothing shorter, with quarter turns only or with doors stopped halfway (500,604 positions).
- **Not proven:** a minimum for the continuous game. The model waits for everyone to settle, limits each corridor to three groups, and rejects zombies leaving through the gate. Overlapping, precisely timed drags are outside it.

The turn count and position counts describe the search. They are not evidence of difficulty on their own; the dependencies and delayed failures above are.

## Reproduce

```bash
npm run puzzles:verify
```

The search source and board are in [model/](model/). From that folder:

```bash
c++ -O2 -std=c++17 prove.cpp -o /tmp/prove17 && /tmp/prove17 p 25000000 "" "D+ " "A- D+ A+ B+ " < board.txt
```
