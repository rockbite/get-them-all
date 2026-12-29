# Puzzle 17 — Delayed Drive

Five wheels form a descending stair: A above B on the left; C sits beside B; D sits below C, with E to its right. The board occupies exactly three columns and is 20.2 world units wide. The directed route graph differs from every Counter-Rotation board 13–16 even when wheel labels and orientations are ignored.

A is the driver. C follows A in the opposite direction two seconds later. B, D and E remain independent. The driver has real passengers, and the follower is an occupied transfer hub rather than an empty animation.

Routes: A→B→C→D→E→exit. C also returns to A; E returns to C; D returns to B. The two upper returns recirculate traffic, while the lower D→B route stages zombies. All seven connecting corridors carry traffic in the reference solution. No unmarked route crossing or fourth outer column is used.

The initial state contains 12 people and 20 zombies. The reference rescue takes 20 quarter turns. Every control is needed in the settled surrogate model, and the player must clear receiving pockets several handoffs before the last rescue. That model gives a synchronized 20-turn lower bound; it does not establish the shortest possible solution with continuous delayed input.

There are two recorded approaches. The baseline permits observing each completed transfer before the next action. The alternate plan commits A's positive turn before preparing D: C is still waiting for that command while D turns into its safe receiving arrangement. The delayed version rescues all 12 people, while the same commands with immediate counter-rotation lose a person. This is a useful temporal option, not a forced reaction deadline; the slower, fully settled plan remains available.

Read `robustness.json` for the measured timing window, speed/cadence matrix, omitted controls and wrong continuations. `timed-proof.json` contains the stable baseline, the delay-specific alternate sequence and intentionally unsafe plans. Browser checks and campaign integration are performed by the parent task.

## Measured challenge and timing

The settled model finds the first partial rescue after 9 turns and the complete rescue after 20. Removing A, B, D or E from the available controls exhausts its respective state graph without a win. None of 384 fixed-order, fixed-direction cycling probes wins. In the real simulator, an incorrect turn at move 4 can remain visibly safe through move 17 before losing people on move 18; another move-6 error first loses someone on move 12.

Both baseline and overlapping plans pass at 30, 60 and 120 Hz with input rates of 0.7, 1.2 and 2.25 radians/second. The overlap shifts the original A-positive stroke ahead of D's negative stroke and waits 0.6 seconds between them. In the measured 60 Hz sweep, pauses of 0, 0.3, 0.6 and 1 second all work at every input rate. This is a planning choice with a broad observed interval, not a demand to perform every move quickly. Pausing three seconds after that early commitment fails; preparing D first, as in the baseline, allows long observation pauses. The baseline was tested with waits up to 60 seconds after every move and an initial 120-second idle.

The same overlapping commands with synchronous counter-rotation fail at the selected 0.6-second gap. The difference establishes a real use for the delay on this board. It does not claim that every winning solution must exploit overlap or that the entire puzzle is impossible with synchronous coupling.

The overlapping option is sensitive to gesture speed: C can begin its queued turn while a very slow A drag is still held. Additional testing at 0.25, 0.35, 0.5 and 0.6 radians/second confirms that the fully settled baseline remains safe at every tested rate. The overlapping variant fails at 0.25/0.35; at 0.5 it succeeds with 0/0.2-second gaps but fails with the recorded 0.6-second gap. At 0.6 it accepts gaps up to the tested 0.6 seconds. Thus the 0–1-second shared timing interval applies to the audited 0.7–2.25 rates, not arbitrarily slow gestures or extra pauses while dragging. `slow-gesture-audit.json` records these limits. Preparing D before committing A, as in the baseline, avoids overlapping the two turns.

## Reproduction

`build-layout.ts` defines the route geometry; `search-return.ts` produced the selected trial 95. `candidate.json` and `proof.json` hold the final selected board and settled-model witness. Run `geometry.ts`, `audit.ts`, then `finalize-overlap.ts` for final acceptance artifacts. `usage.ts` records which passages the successful baseline actually uses. Earlier search and experiment files are retained as design evidence and should not overwrite the final selection during routine validation.
