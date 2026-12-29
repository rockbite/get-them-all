# Rescue ticket artwork

`ticket-runner.png` is the selected Rescue runner concept (option 3) from `output/design-concepts/ticket-widget-2026-12-28/icon-options.png`, isolated with the built-in ImageGen tool. It has a transparent background; preserve its violet ticket and ivory runner.

`tools/bake-park-icons.mjs` trims nearly transparent export padding and downsamples with premultiplied area sampling into `assets/raw/hud/rescue-ticket.png`. `npm run assets:pack` includes it in the shared HUD atlas. This icon is separate from the dormant ad-skip `ticket` art.

Generation prompt:

> Use case: background-extraction. Extract and faithfully recreate ONLY option 3, 'Rescue runner', from the supplied comparison sheet as one production-ready transparent PNG game icon. This is the purple admission ticket in the top row, third column, with the ivory running-person emblem. Preserve its exact design, chunky rounded ticket silhouette, side notches, tilted upward-to-the-right orientation, violet gradient, soft bevel/thickness, small top-left highlight and raised warm ivory running person facing right. Match the selected design, do not design a new variation. Output exactly ONE isolated icon, centered and large, with comfortable even transparent padding on all sides, no cropped edges. Background genuinely transparent alpha, NOT beige or white or checkerboard. Remove all labels, numbers, title, other icons, and the background floor/drop shadow. Keep the icon's own dimensional shading and ivory emblem. No detached external shadow, no glow, no added details. The final shape must remain highly readable at 28–32px HUD scale.
