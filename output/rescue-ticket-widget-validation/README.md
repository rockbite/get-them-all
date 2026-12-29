# Approved Rescue ticket widget

Implemented option 3 (Rescue runner) and the approved narrower cooldown tab tucked behind the main ticket pill. Tickets are on the left; Happiness is on the right in the park and gems remain on the right in Rescue. The same dedicated runner asset appears in the ticket dialog.

The icon source is `assets/raw/rescue/ticket-runner.png`; its generation prompt and provenance are in that folder's README. The asset pipeline trims/downsamples it into `assets/raw/hud/rescue-ticket.png` and packs the shared HUD atlas. The tab reuses the existing pill nine-slice. It adds one retained atlas sprite with no filters, runtime vector drawing, masks or additional render passes.

Validation:

- `npm run build` passed, including asset packing and TypeScript. The existing large-chunk advisory remains.
- All 23 focused ticket, home-map and home-build tests passed.
- Reused the server on port 5193 with an isolated Chrome profile/save. Checked the park, Rescue map, attached-tab tap target, dialog runner icon, Escape dismissal, live countdown, and full-ticket state.
- Reviewed screenshots at 390×844 and 320×568. The header and tab fit without clipping or document overflow; the Rescue map heading clears the tab.
- Existing shared button/dialog feedback remains in use. No listening pass was performed.

Screenshots in this folder are from the actual game. Browser fixtures changed only the isolated review save; no user progress was changed.
