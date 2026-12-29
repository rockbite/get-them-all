# Delayed Drive acceptance

- Add Puzzle 17 only. Preserve all existing level definitions, proof records, rewards and saved results.
- Four or five wheels; at most three columns including return lanes; distinct silhouette and route network.
- Delayed Drive is the next presentation concept: normal driver motion commits equal opposite follower motion two seconds later. Releasing stops the driver; committed follower motion remains. The follower cannot be dragged independently.
- Show the driver/follower relationship, pending direction, remaining motion and countdown. Opposite queued turns must remain visible even when their net angle is zero. Pause freezes the queue; resume continues it. Results/restart clear it.
- Verify the runtime clock, irregular/split cadences, reversals, stopping, independent doors, final cleanup and unchanged ordinary/counter-rotation behavior.
- Require a full-rescue plan with dependent handoffs and meaningful queued consequences. Record incorrect plans with delayed losses. Separate formal turn counts from human difficulty and continuous-input optimality.
- Verify route geometry, floor/arrow containment and no unintended corridor intersections. Inspect initial board and live handoff on 390×844 and 375×667; fit the board and essential HUD without clipping. Also inspect desktop.
- Complete the actual new puzzle through real touch input. Check driven-only follower input, pending countdown, opposite queued motion, exit/continue while pending, a wrong continuation and clean restart.
- Verify normal map progression from 16 to 17, saved bests/replay rewards, and the 17-gate packed road.
- Run all puzzle proofs, relevant runtime/integration/UI/save tests, typecheck and release/debug builds. Reuse the existing 5193 server for the finished preview; use an isolated fixed build and disposable save for QA.
- Record evidence, then close only QA processes started for this task.
