# Rescue ticket validation

Implemented balance: 5 tickets initially, regeneration capped at 5, one ticket per 30 minutes. The reference was Whirlpool's `EconomyService` and authored economy rules; this game spends on entry instead of on loss.

## Automated checks

- TypeScript check and production build passed. Vite retains its existing large-chunk advisory.
- All 1,154 game tests passed.
- All 13 authored puzzle solutions passed the real continuous-simulation verifier.
- Ticket tests cover migration without changing other save domains, entry/replay costs, locked/empty rejection, offline regeneration, cap and cadence, atomic failed writes, stale windows, reset, clock rollback and scratch-pool ownership.
- UI flow tests cover retry debit, free resume/checkpoint, and retention of the result when entry is denied.
- Every supported locale passes translation, placeholder and packaged glyph coverage checks.

## Browser evidence

Used the existing local server on port 5193 with an isolated Chrome profile and save. Verified with pointer/keyboard input at 390×844 and 320×568:

- Fresh automatic Puzzle 1 entry persisted 4 tickets; subsequent map entry persisted 3.
- Exit preview and Continue/resume kept the same ticket balance.
- Result retry visibly says “Retry · 1 ticket”; three retry presses debited 3→2→1→0.
- The next retry opened the ticket dialog and retained the previous result. Map entry at zero was also blocked.
- Reload retained zero tickets and the pending refill timestamp.
- Advancing the isolated browser clock past the refill timestamp, then reloading, restored one ticket. Longer offline time restored only five and cleared the timer.
- A one-shot injected storage failure blocked entry without spending the ticket, showed retry guidance, and allowed normal entry after closing and trying again.
- Locked map gates did not spend tickets. The map remained scrollable to the available gate at the smaller size.
- Counter, cost copy, countdown, info dialog, error message and result retry fit the tested viewports. No document overflow at 320×568.

Loss results were staged through a one-shot call to the real puzzle's `finish()` for repeatable retry UI checks. Retry/map/close/resume actions used normal input. The browser clock and storage failure were isolated test fixtures, not production changes. Shared button/dialog audio and the existing shortfall cue were reused; no listening pass was performed.

Screenshots in this folder show first/second entry, map and ticket info, result retry, empty-wallet rejection, regeneration, write failure and the smaller viewport.
