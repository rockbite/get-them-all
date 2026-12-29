# Seal & Handoff — acceptance checks

- **Real level11:** open the developer playtest URL; inspect the existing game HUD, two four-pocket wheel doors, four survivors, one visible side-corridor zombie and a blue rescue exit. Capture desktop and390px mobile views.
- **Safe planning:** wait before any turn; the source passengers stay protected, the receiver stays at its closed45° orientation and the pursuer remains in its starting corridor.
- **Manual wheel input:** use normal pointer/touch drags to prepare the receiver, release the source passengers, then turn the receiver after boarding. Inspect motion and verify releasing stops rotation. The successful handoff must visibly finish and return to the park through normal settlement.
- **Meaningful danger:** release toward the closed receiver, or wait too long before sealing it. Verify the game records actual lost survivors. Separate simulator timing sweeps cover several frame rates and drag speeds.
- **Review/retry controls:** Replay restores starting pockets, the receiver angle and the waiting pursuer. Exit pauses the attempt; Continue resumes it. No substitute gate buttons are added.
- **Catalogue integration:** original ten solution proofs remain valid. Level11 appears fully inside the extended Rescue map, unlocks after10, and rewards only improvement over the saved best.
- **Save isolation:** the direct playtest uses memory-backed progress. Compare persistent storage before/after play, replay and completion; reloading starts a fresh review attempt. Release bundles exclude this developer entry.
- **Visual evidence:** initial board, transfer in progress, sealed receiver, failed handoff, completed handoff/park, mobile board and map11. Check clipping, legibility, corridor connections and actor visibility separately from assertions.

Exploratory cases: close the receiver too early; reverse/release a partial drag; pause during a transfer; reload after completion. Automated simulator proofs are separate from normal-input browser acceptance. Desktop/mobile emulation does not establish physical-device performance.
