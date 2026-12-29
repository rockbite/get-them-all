# Build gem shortfall

An unaffordable gem Build tap opens a nested, dismissible suggestion above the construction card:

- “Not enough gems”
- “Need {amount} more gems” using the configured part cost minus the saved balance
- “Play new puzzles or improve your best to earn gems.”
- “Play Rescue” opens the Rescue map; X or Escape returns to construction. The Later button was removed and the dialog shortened to fit the single action.

The rejected action does not purchase a part or spend gems/tickets. Busy controls and save-error retries keep their existing behavior. Becoming affordable closes the suggestion; programmatically closing construction also closes its child dialog. Shared HudInput and HudDialog audio are reused, with the existing shortfall cue. No listening pass was performed.

Validation: TypeScript and Vite production build passed. The focused test run had 27 passes and one unrelated full-catalog failure: Japanese “SAFE ZONE” uses the unbundled glyph 帯. All five messages used by this dialog separately passed translation, placeholder and packaged-glyph checks for all 15 supported locales.

Nine isolated browser checks passed with no page errors: a 70-gem Ferris wheel part against a 20-gem balance shows a 50-gem shortfall; opening, dismissing and choosing Rescue preserve the balance, tickets and construction progress. Screenshots were reviewed at 390×844 and 320×568, including Armenian, German, Arabic and Japanese. The suggestion and its controls fit without clipping; Arabic mirrors the close button. Rescue navigation was confirmed through real touch input without starting a puzzle.

The screenshots and browser results below record the initial two-button layout, before Later was removed. The updated browser script uses X for dismissal. The button removal was checked with the focused Build tests and TypeScript.

See `need-gems-390.png`, `need-gems-320.png`, `rescue-map.png`, and `browser-results.json`. The local Chrome validation browser was closed; the existing dev server was left running.
