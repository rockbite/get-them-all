# Replay reward receipt

Option A is implemented in the existing Pixi result dialog. It keeps the collected-gem ring and shows the previous paid best, the amount actually added to the bank, and contextual replay guidance. Retry displays the existing purple Rescue ticket and the one-ticket cost. All 15 supported locales include the new copy.

The receipt retains successful background checkpoint grants independently of analytics. Failed saves do not appear as new credit. Starting an accepted retry resets the receipt; rejected entry retains it. Exit previews use “New gems” for the combined credited/pending reward instead of claiming an uncommitted amount was added to the bank. Buffered rewards from earlier unfinished attempts retain the existing settlement behavior.

Validation completed:

- TypeScript check and Vite production build passed. Vite reports its existing large-chunk advisory. No artwork changed, so atlas rebuilding was unnecessary.
- 75 focused tests passed: receipts, rewards, save transactions, navigation, analytics, tickets, localization coverage, placeholders and packaged glyphs.
- All 18 current puzzles passed the original continuous-simulation verifier.
- 12 browser evidence checks passed with no page errors. The browser used an isolated save against the existing local server. Puzzle outcomes were staged through the real minigame settlement methods; Retry, Continue, resume and ticket rejection used real touch/keyboard input.
- Screenshots cover first reward, previous best 4/current 3/+0, previous best 4/current 5/+1, exit preview, background checkpoint credit, and fully claimed rewards. Real retries consumed tickets down to zero and preserved the result when further entry was rejected.
- Reviewed 390×844 and 320×568 layouts, including Armenian, German, Arabic and Japanese. Labels, gem amounts, ticket icon, explanations and buttons fit without clipping or document overflow; Arabic receipt columns mirror correctly.
- Existing HudInput button audio and result/dialog feedback are preserved. No listening pass was performed.

Primary previews: `replay-no-new-gems.png`, `replay-new-best.png`, `replay-small-phone.png`, and `all-claimed-small-phone.png`. Exact browser observations are in `browser-results.json`; the repeatable isolated fixture is in `browser-check.mjs` (expects a local Chrome debugging endpoint on port 9339).

The validation browser was closed. The existing dev server was left running.
