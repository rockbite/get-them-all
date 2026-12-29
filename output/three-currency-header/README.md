# Three-currency header validation — 2026-12-28

Added Gems between Tickets and Happiness on the park and Rescue map. Reused atlas art and existing balance formatting. Compact pills retain the attached ticket cooldown tab.

- TypeScript check and Vite production build passed.
- All 16 home build/map tests passed.
- Isolated local browser: 390×844 and 320×568 screenshots inspected; all header controls fit with no page overflow.
- Developer console Gems command changed 25 to 75 immediately while Happiness stayed 120.
- Clicking the cooldown tab opened the ticket dialog; closed it and navigated to Rescue using normal pointer input.
- Large balances (1.23T Gems, 9.87ad Happiness) fit at 320px.
- No browser page errors observed. Test save isolated from the user's browser profile.

Evidence: header.png, park-390.png, park-320.png, map-390.png, large-balances-320.png.
