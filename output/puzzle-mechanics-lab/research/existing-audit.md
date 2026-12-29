# Existing puzzle audit

2026-12-25 · Read-only inspection of all ten current authored puzzles and their real continuous simulator. No production files changed.

**The game already has spatial scheduling. The missing progression is new kinds of decisions.**

Observed code and replay results are facts. Difficulty, predictability and novelty judgments below are design inferences, not player-study findings. Stored proofs are valid solutions, not claimed shortest or unique solutions.

## Verified behavior

- All ten original solutions passed npm run puzzles:verify in the real continuous simulation. The seven stored unsafe order swaps for levels 4–10 also produced losses as required by the verifier.

- There are 2, 2, 3, 3, 4, 4, 5, 6, 5 and 6 rotating gates across levels 1–10. Every gate has four compartments and capacity 4 per compartment.

- Every level uses walkSpeed 3.6. Levels 4–10 set maxAngularSpeed 2.25. All levels have 12 survivors except level 7, which has 16.

- The player directly drags one gate at a time. Gates stop when drag ends and do not coast; they are not simple open/closed doors.

- Actors move continuously and may enter or leave during rotation when a mouth is sufficiently exposed; quarter-turn completion is not the passage trigger.

- In explicit-outlet levels, nearest outlet geometry selects the route for every passenger. Species and entry history do not select different routes.

- Zombies pursue survivors in the same physical room, or the same wheel pocket while both are riding. Walls and blades separate otherwise nearby actors.

- All full-rescue proofs use one quarter-turn followed by 6 seconds of settling (levels 1–3) or 12 seconds (levels 4–10). These successful plans do not require tight inter-gate timing.

- Move count is measured after a drag turns a gate by 22.5 degrees, but no finite activation budget or global countdown exists in the puzzle engine. A stored proof turn is not the same metric as arbitrary player gestures.

## Every current level

| Puzzle | Gates | People / zombies | Proof turns | Topology and thinking |
|---|---:|---:|---:|---|
| 1. Two-stage relay | 2 | 12 / 4 | 9 | Two gates in a chain; eight people upstream, four in the second holding room, four zombies beside the exit gate. Separate passenger pockets, transfer batches of four, and alternate the downstream rotation direction as occupancy changes. |
| 2. Contamination at both stages | 2 | 12 / 4 | 9 | The same two-gate chain, now with one zombie at the first gate and three at the second. Clear the downstream gate first, then use the opposite feeder direction from Puzzle 1. |
| 3. Longer contaminated pipeline | 3 | 12 / 8 | 21 | Three gates in series, eleven people at the head and one already in the middle; zombies at all three gates. Prepare the middle gate, then interleave batches through the pipeline. |
| 4. First recirculating junction | 3 | 12 / 8 | 10 | Three gates; the exit gate can send passengers back to gate 2 instead of the exit. Stage upstream transfers before using the shared return/exit gate; preserve safe pockets on revisited corridors. |
| 5. Four-gate return circuit | 4 | 12 / 12 | 15 | A feeder enters a three-gate cycle; survivors start at both the feeder and exit-side gate, with zombies on three approaches. Feed two turns before moving gate 2, then coordinate the cycle with passengers already near the exit. |
| 6. Split, rejoin, circulate | 4 | 12 / 12 | 13 | Gate 1 branches toward gates 2 and 3; both feed gate 4, which can return traffic to gate 2. Prepare gates 2 and 4 repeatedly before releasing the feeder and side group. |
| 7. Two branches, one exit | 5 | 16 / 16 | 13 | Five gates split into left and right branches, rejoin at gate 5, and return to the branch point. Sixteen people and sixteen zombies, including extra preloaded pockets. Preserve the shared exit state while alternating branch deliveries; one extra human group begins inside a pocket without a source corridor. |
| 8. Two coupled loops | 6 | 12 / 12 | 17 | Six gates form two overlapping loops around a routing junction; people begin at three locations. Prepare top-loop circulation, then transfer through the lower exit loop without mixing the returning streams. |
| 9. Return through the source | 5 | 12 / 12 | 15 | Five gates form two loops; one outlet returns traffic to the first survivor room and another feeds the exit approach. Empty and reuse source-side space while preserving an exit-side holding group. |
| 10. Three-loop junction | 6 | 12 / 12 | 21 | Six gates create three independent cycles; four groups of three survivors include one already inside an otherwise unconnected pocket. Prepare gate 4 before the top pair, move groups through junctions, then repeatedly manage the final exit gate. |

G1 is source wheel index 0. + / − are signed quarter-turns in simulator coordinates, not claims about screen clockwise direction. Each stored move is followed by the listed settling interval. Cycle rank counts independent cycles in the connected outlet graph including its exit; it is not a difficulty score.

## Decision process

1. Read compartment occupancy and floor arrows.

2. Predict where every occupant of a selected gate will go, including zombies.

3. Prepare the receiving gate or an empty holding space.

4. Choose gate and rotation direction; move a batch; allow transfer.

5. Re-evaluate the same separation invariant after each transfer.

## Recurring solutions

- Batch four people through a gate while keeping zombies in separate pockets.

- Prepare or clear the receiver before feeding more people.

- Reverse direction to retain an unsafe group while discharging a safe one.

- Use an emptied source/holding room as temporary storage.

- Circulate unwanted traffic around a loop while advancing survivors.

- Delay one branch until a shared junction is safe.

## Why it can become predictable

- The objective and failure predicate remain stable: deliver all people while preventing reachable human–zombie contact. Once a player recognizes that invariant, many new diagrams become variations of one scheduling problem.

- All survivors have the same relevant capabilities. A group identity does not change a route, goal, switch effect or resource; most differences are position and count.

- Most actions affect the chosen rotor and its transported occupants. There are no remote causal links, consumable tools, rewritable route rules or persistent environmental transformations.

- Settled moves let the player repeatedly reduce a continuous scene to a static occupancy diagram. Waiting often removes rather than adds uncertainty.

- More gates and longer paths add visual search and working-memory load. Only additional dependencies, competing uses of space, or genuinely different action consequences increase reasoning depth.

Layout complexity can increase intellectual difficulty when it introduces coupled loops, a shared bottleneck, or a return route that invalidates local progress. It does not guarantee it. Puzzle 3 has 3 gates and a 21-turn stored proof; Puzzle 7 has 5 gates, more actors and a 13-turn stored proof. These are illustrative proof lengths, not optimal-difficulty measurements.

## Level-specific design assessment

### 1. Two-stage relay

Establishes the central invariant: never let a survivor and zombie share a reachable compartment. Repeated ferrying already forms much of the solution.

Verified sequence: `G1− G2− G2− G1− G2+ G2+ G1− G2− G2−`. Settle 6 seconds after each turn.

### 2. Contamination at both stages

Adds an upstream threat and changes orientation decisions, but retains the same batch-transfer mental model.

Verified sequence: `G2− G1+ G2− G1+ G2+ G2+ G1+ G2− G2−`. Settle 6 seconds after each turn.

### 3. Longer contaminated pipeline

More state to remember and more actions, but no new action or rule. Its 21-turn stored proof is longer than several later, larger boards.

Verified sequence: `G2− G2− G1+ G3− G2− G1+ G2+ G3− G2+ G1+ G2− G3+ G3+ G2− G1+ G2+ G3− G3− G2+ G3+ G3+`. Settle 6 seconds after each turn.

### 4. First recirculating junction

A meaningful topology change: local progress can contaminate a future route. Still solved through settled sequential turns.

Verified sequence: `G1− G2− G2− G1− G3− G3− G2− G3+ G2− G3−`. Settle 12 seconds after each turn.

### 5. Four-gate return circuit

Adds nonlocal dependencies and a second survivor origin. Repetition risks becoming bookkeeping once the circulation invariant is recognized.

Verified sequence: `G1− G1− G2− G4− G3− G2+ G2− G4+ G2− G3− G4+ G3− G3− G4− G4−`. Settle 12 seconds after each turn.

### 6. Split, rejoin, circulate

Route choice and return-state preparation matter more than physical distance. Independent groups create useful scheduling pressure without a new rule family.

Verified sequence: `G2− G4+ G2− G2− G4+ G4+ G2− G1− G3+ G3+ G4− G4− G4−`. Settle 12 seconds after each turn.

### 7. Two branches, one exit

The largest population does not imply the longest plan: its stored proof uses 13 turns. Distinct branch states are the real challenge.

Verified sequence: `G1− G2− G1− G5− G3− G4+ G4+ G2− G5+ G4− G5+ G3+ G5−`. Settle 12 seconds after each turn.

### 8. Two coupled loops

Greater dependency span and visual tracking load, but the controls and safety invariant remain familiar.

Verified sequence: `G1− G1− G2− G4− G2+ G1+ G3− G1+ G3− G3− G5+ G3− G5+ G5+ G6− G6− G6−`. Settle 12 seconds after each turn.

### 9. Return through the source

Reusing an emptied source as safe routing space is a useful reversal of an early assumption; the loop pattern itself is already established.

Verified sequence: `G1− G2− G2− G4− G3+ G4− G3+ G3+ G5+ G4− G4+ G4+ G5− G5− G5−`. Settle 12 seconds after each turn.

### 10. Three-loop junction

Most promising existing seed for future depth: spare pocket capacity, recirculation and multiple origins. Complexity is still predominantly occupancy scheduling.

Verified sequence: `G4− G1− G1− G2+ G2+ G3− G1+ G3− G1+ G3− G3− G6+ G5+ G5+ G3− G5+ G6− G5+ G6− G6− G6−`. Settle 12 seconds after each turn.

## Existing seeds for new decisions

- **Compartment capacity and holding rooms:** Reserve finite safe space; make a room a reusable buffer or temporarily assign a group to hold a plate. New question: Where can a group wait without consuming a route another group needs?

- **Directed outlets and loops:** Reconfigure a bridge/junction or let one mechanism change another route. New question: Which topology should exist now, and which will be needed later?

- **Continuous passage and walking:** Use visible broad phase windows or a plan/pause/step system; teach synchronization without reaction-speed demands. New question: What must overlap in time, rather than merely happen earlier?

- **Blade separation and zombie pursuit:** Use predictable lures or shelter states to change threat destinations. New question: Can a threat become a tool for changing another state?

- **Multiple survivor origins:** Assign temporary, visibly distinct roles or interdependent destinations. New question: Which group enables another, and when can its enabling role be released?

- **Persistent rescued state:** Introduce reversible routing before commitment and optional constraints for advanced mastery. New question: Which actions can be undone, and what must be secured before a one-way commitment?

## Evidence

- [src/game/data/minigames.json](/Users/haykkirakosyan/StudioProjects/get-them-out/src/game/data/minigames.json) — All ten layout, population, route and speed facts.

- [src/game/minigame/RescuePuzzle.ts](/Users/haykkirakosyan/StudioProjects/get-them-out/src/game/minigame/RescuePuzzle.ts:60) — Continuous gate control, actors, rescue resolution, move counting and stopping.

- [src/game/minigame/RescueTraffic.ts](/Users/haykkirakosyan/StudioProjects/get-them-out/src/game/minigame/RescueTraffic.ts:16) — Mouth admission, four-place reservations, independent walking and outlet transfer.

- [src/game/minigame/RescueRoutes.ts](/Users/haykkirakosyan/StudioProjects/get-them-out/src/game/minigame/RescueRoutes.ts:10) — Geometric route choice shared by all actors.

- [src/game/minigame/RescueEncounters.ts](/Users/haykkirakosyan/StudioProjects/get-them-out/src/game/minigame/RescueEncounters.ts:9) — Target eligibility, physical compartment protection and bite resolution.

- [src/game/minigame/RescueLayout.ts](/Users/haykkirakosyan/StudioProjects/get-them-out/src/game/minigame/RescueLayout.ts:64) — Layout validation, capacity 4, explicit-outlet constraints and serial cycle restriction.

- [tools/puzzles/solutions.json](/Users/haykkirakosyan/StudioProjects/get-them-out/tools/puzzles/solutions.json) — Stored acceptance sequences, settling times, unsafe swaps.

- [tools/puzzles/replay.ts](/Users/haykkirakosyan/StudioProjects/get-them-out/tools/puzzles/replay.ts:5) — Quarter-turn replay with settling through the actual simulator.

- [tools/puzzles/verify.ts](/Users/haykkirakosyan/StudioProjects/get-them-out/tools/puzzles/verify.ts:6) — All-ten validation and unsafe-order assertions.
