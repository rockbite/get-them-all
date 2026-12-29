# Puzzle 19 — planning notes (spoiler-free)

Four doors, four roads, twelve people and five zombie groups. The doors form two linked pairs, A/D and B/C, and linked doors turn in opposite directions. No new mechanic, control or timing rule.

**The solution and proven dead ends are in [SOLUTION-AND-PROOF.md](SOLUTION-AND-PROOF.md). Stop here if you want to play it first.**

![Puzzle 19 on a 375×667 phone](initial-375x667.jpg)

## The idea: nothing moves alone

Puzzle 17 is about rhythm and Puzzle 18 about trading places. Puzzle 19 is about **having almost no controls**. It is the smallest board of the three, with only two handles, so at any moment there are just four possible quarter turns. The difficulty is that none of them does only what you want.

- **Every turn has a side effect**, always on the other half of the board.
- **The small loop is a juggling act.** People and zombies share it, and it never empties by itself.
- **The easy start proves little.** The first group gets out within a few turns. The other two are the puzzle.
- **There is no clock.** You can stop and think between any two turns.

## Compared with Puzzles 17 and 18

All three were measured with the same kind of model, including doors stopped halfway.

| | 17 | 18 | 19 |
| --- | --- | --- | --- |
| Doors / independent handles | 5 / 3 | 5 / 4 | 4 / 2 |
| Shortest solution in the model | 23 turns | 28 turns | 27 turns |
| Reachable positions that are already lost | 59% | 64% | 87% |
| Half-turn steps on a shortest solution that offer a quiet, fatal move | about 36% | about 57% | about 41% |
| Shortest solutions in quarter turns | not compared | 11,232 | 27 |

So 19 is not longer than 18, and it offers fewer choices per turn. It is far less forgiving: most positions are lost, and there are very few shortest ways through.

## Route structures compared

| Candidate | Result | Decision |
| --- | --- | --- |
| Five doors, almost every room full (several boards) | Up to 30 quarter turns | Rejected: the ones audited with halfway stops shrank to 16–26 turns, with few late fatal mistakes, because corridors quietly acted as extra rooms |
| Four doors, loop beside the gate | 28 turns, 26 with halfway stops | Rejected: only a few turns offer a fatal mistake |
| Four doors, sixteen people | 21 turns | Rejected: shorter, and a simple lookahead player sometimes wins |
| Four doors, square loop | 25 turns | Rejected: a lookahead player often wins |
| Selected layout, earlier start | 27 turns, 25 with halfway stops | Replaced by a stricter start |
| **Selected layout** | **27 turns, also with halfway stops** | **Selected** |

An early version had a fifth road, from B down to D. The search showed nobody could ever use it, so it was removed.

The route network differs from all other boards even after relabelling, mirroring or rotating; an automated test covers this.

## Limits of this evidence

These figures describe the board, not how hard it feels. Nobody has playtested it yet. With only four possible turns, some players may find it easier to explore than 18.
