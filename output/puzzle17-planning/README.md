# Puzzle 17 — planning notes (spoiler-free)

Five doors, three columns, twelve people and five zombie groups. Doors A/C and D/E are linked and turn in opposite directions; B turns alone. No new mechanic, control or timing rule.

**The solution, proven dead ends and turn-by-turn dependencies are in [SOLUTION-AND-PROOF.md](SOLUTION-AND-PROOF.md). Stop here if you want to play it first.**

![Puzzle 17 on a 375×667 phone](initial-375x667.jpg)

## Why it needs planning

- **Every linked turn does two jobs.** Moving someone at one end of a pair also moves whoever is at the other end. The move you want is often right for one door and wrong for its partner.
- **When a group arrives matters as much as where.** The same compartment can be a way through or a dead end, depending on what you did before the group entered.
- **People and zombies share the same corridors.** The zombies have to be moved and parked too, and the parking places are ones people need.
- **Mistakes stay quiet.** Natural-looking openings keep working for many turns, and can even rescue most of the people, before the last group turns out to be stuck.
- **There is no clock.** Everyone stops at closed doors, so you can pause as long as you like between turns.

## What the existing sixteen levels showed

Turn counts are shortest solutions in a compartment model of the rules, in 90° turns.

| Level | Shortest found |
| --- | --- |
| 5, 6, 7 | 15, 13, 13 |
| 9, 13, 14 | 15, 19, 17 |
| 15, 16 | 21, 21 |

- The strongest levels (12, 13, 15, 16) make you prepare a receiver, reuse return loops and account for a linked door.
- The easier ones become a chain: avoid the loss you can already see, then repeat the exit turn.
- Even the strong levels had almost no *quiet* mistakes along their shortest solution: moves that lose nobody but already make a full rescue impossible. That is the gap Puzzle 17 aims at. Levels 8 and 10 (six doors) were too large for this comparison.

## Route structures compared

| Candidate | Result | Decision |
| --- | --- | --- |
| Staircase, 5 doors, A/C + D/E | 23 turns; rescued 16/16 in the game simulator | Rejected: its wrong turns were one mistake in different places, with none after turn 12 |
| Five-door return loop | Many quiet mistakes | Rejected: solution was one four-turn loop repeated four times |
| Long-circuit five-door board | 23 quarter turns | Rejected: stopping doors halfway cut it to 17, and the last seven turns were repetitive |
| Five independent doors | 22 turns | Rejected: depended on crowding several groups into short corridors |
| **Zigzag, A/C + D/E linked, B alone** | **23 turns, also with halfway stops** | **Selected**, then revised: 51 one-change variants checked, and the start changed so that every zombie group matters |

The selected route network differs from all sixteen earlier boards even after relabelling, mirroring or rotating; an automated test covers this.

## Limits of this evidence

The evidence shows long dependencies, delayed consequences and no cheap shortcut found. It does not measure how hard the level feels: nobody has playtested it yet.
