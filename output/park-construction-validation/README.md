# Park construction acceptance — 2026-12-25

Implemented park-first navigation with one Rescue button, automatic return after puzzle completion/exit, and a station-inspired construction popup. Slide is first; the seven attractions use 2/3/4/5/5/5/5 parts. Total gem prices are unchanged. The Slide costs 6 + 6 gems. Every stage adds real geometry; popup previews are baked from those same groups.

## Verification

- Production build and TypeScript checks passed. The existing large-bundle warning remains.
- 1,023 game tests passed, including stage transactions, failed writes, stale taps, legacy migration, localization/glyph coverage, geometry stages, visitor routes and puzzle settlement.
- 226 platform tests passed with local mocked providers.
- All ten original puzzle solutions passed the continuous simulator.
- Browser acceptance used a disposable save on the existing local server. It verified first-run park entry, Rescue map navigation, real puzzle playback and automatic return, insufficient funds, partial-stage reload, all 29 stages, progressive plot visibility and operational route expansion.
- All 12 test visitors completed all seven rides: 84 interactions, with no missing visitors or browser page errors. The 320×568 park view was captured.
- One Three scene pass is retained, with 16–81 reported scene draws across the staged/progressed views and 75 in the final measured view. These are scene counters, not whole-frame GPU timing. Static part previews add no runtime 3D pass.
- All 5,877 tracked Everybody Through reference files and its recorded Git status match the extraction baseline.

## Evidence

- 01-fresh-park.png — primary screen and next plot only.
- 02-unaffordable.png — visible gem price, disabled Build.
- 04-rescue-return.png — automatic return and permanent rescued population.
- 05-slide-supports.png / 06-partial-reload.png — meaningful partial geometry, saved across reload.
- 07-slide-open-next-slot.png — operational Slide and newly revealed Trampoline.
- ride-N-part-M.png — every subsequent paid construction stage.
- 09-small-screen.png — 320×568 park.
- checks.json, source-integrity.json and the accompanying logs contain the recorded results.

Shared button/modal, upgrade, slot-reveal and collection sounds are reused; construction invokes the existing haptics service. No audible listening pass or physical-device haptic test was performed. Browser contexts created for validation were closed; the existing server was left running.

## Fresh-start follow-up

Fresh data now opens Puzzle 1 directly, once. Browser checks confirmed automatic return after the briefing, real solution playback and reward animation, plus park entry on a subsequent reload. Type checking and all 16 save tests passed. The full acceptance script now expects this first-run flow. Capture: ../park-validation/fresh-start-puzzle-one.png.
