# Train chapter acceptance

This records the original two-step chapter acceptance before the opening-scene polish. For the current one-button behavior and its later browser checks, see [opening-polish.md](opening-polish.md). The helper scripts now target the one-button flow; the older screenshots and JSON logs below remain historical evidence.

The complete player flow was exercised in an isolated Chrome profile at 390×844, using normal UI input for navigation, purchases, scene interactions and result dismissal. Puzzle completion used the existing development solution playback through the real puzzle simulator; no gem grants or puzzle-rule changes were used.

`chapter-results.json` records all ten puzzle settlements and all eight quest completions. The chapter finished with all ten levels completed, eight completed quests, no pending quest and zero gems. No page errors were reported.

Verified in that flow:

- Fresh-save entry into Puzzle 1, its result screen and return to Build.
- Rescue map gates open the next unlocked puzzle.
- Insufficient gems navigate to the separate Rescue mode.
- Each quest debit and its subsequent scene interaction.
- Purchased pending actions survive reloads without a second charge.
- Duplicate interaction taps cannot spend gems or finish the next quest.
- Switching to Rescue pauses an active Build animation; returning resumes it.
- Chapter completion survives reload.

Screenshots include every puzzle result and each quest's pending, animated and completed state. Later `fixture` captures are visual checks derived from the already earned chapter save, separate from the acceptance flow. `compact-complete.png` checks the completed layout at 320×568.

Automated validation also passed the game suite (982 tests before the additional interleaved-budget case), all 22 focused save tests including that case, all 226 platform tests, all ten original puzzle solutions, TypeScript and the production build. Native hardware feedback and live store/advertising providers were not exercised by this browser check.

Everybody Through's HEAD, Git status and all 5,877 tracked working-tree file hashes match the recorded baseline. Verification excludes ignored files and Git internals.

The helper scripts under `tools/qa/train-story*` connect only to the dedicated disposable QA Chrome instance on port 9237. Do not point their reset/fixture commands at a user's normal browser profile.
