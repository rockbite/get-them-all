# Puzzle 18 — planning notes (spoiler-free)

Five doors, three columns, sixteen people and five zombie groups. Only B and C are linked, and they turn in opposite directions; A, D and E turn alone. No new mechanic, control or timing rule.

**The solution and proven dead ends are in [SOLUTION-AND-PROOF.md](SOLUTION-AND-PROOF.md). Stop here if you want to play it first.**

![Puzzle 18 on a 375×667 phone](initial-375x667.jpg)

## The idea: trading places

Puzzle 17 is about rhythm: two linked pairs, and a group must arrive on the right beat. Puzzle 18 is about **exchange**. Most of the people are packed into one corner and most of the zombies wait around the loop, and everyone shares the same one-way corridors. You cannot simply lead people out. Rooms have to change hands, and the order in which they do so decides the ending.

- **Progress is the bait.** Half the people can be out fairly early. The next obvious move after that is one of the fatal ones.
- **An empty room is a resource.** Filling it with the wrong group is quiet, and costs you much later.
- **Direction matters even on a free door.** Turning a door the short way or the long way changes who leaves first.
- **There is no clock.** You can stop and think between any two turns.

## Compared with Puzzle 17

Both boards were measured with the same model, including doors stopped halfway.

| | Puzzle 17 | Puzzle 18 |
| --- | --- | --- |
| People | 12 | 16 |
| Shortest solution in the model | 23 turns | 28 turns |
| Half-turn steps on a shortest solution that offer a quiet, fatal move | about 17 of 46 | about 32 of 56 |
| Different kinds of fatal move | about 3 | about 5 |
| Simple lookahead player, up to 10 turns ahead | wins occasionally at one depth | never wins |

## Route structures compared

| Candidate | Result | Decision |
| --- | --- | --- |
| Five independent doors, two-zombie gate | 29 turns | Rejected: the last ten turns repeat one exit cycle |
| Five independent doors, long loop | 28 turns (26 with halfway stops) | Rejected: long but forgiving. No fatal quiet moves, and lookahead often wins |
| One link, exit fed only by the loop | 27 turns | Rejected: halfway stops cut it to 19 |
| One link, conveyor to the exit | 26 turns | Rejected: fewer late mistakes and a repetitive ending. Unlinked, it became easy |
| Compact boards with six zombie groups (two) | 23 and 24 turns | Rejected: strong traps, but shorter |
| **Square with an outer return loop, B/C linked** | **28 turns, also with halfway stops** | **Selected** |

The route network differs from all other boards even after relabelling, mirroring or rotating; an automated test covers this.

## Limits of this evidence

These figures support "longer, with more and later consequences than Puzzle 17". They do not measure how hard it feels: nobody has playtested it yet.
