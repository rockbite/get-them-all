# Construction progress artwork

Approved visual: `reference.png` (five-part path concept selected on 2026-12-28).

The six transparent source sprites were generated with the built-in image generator using that image as their reference. Shared prompt: extract/recreate the specified element without redesign, preserve warm orange/ivory clay shading, isolate on true transparent alpha, no background or labels. Per-sprite instructions:

- `built.png`: completed orange milestone including its white check.
- `future.png`: neutral ivory milestone, remove the number.
- `current.png`: current milestone with two orange rims, remove number, badge and hammer.
- `next.png`: ivory/orange capsule, remove the word Next.
- `hammer.png`: diagonal grey/orange hammer with four orange impact rays.
- `flag.png`: neutral ivory finish flag on its rounded base.

`tools/bake-build-progress.mjs`, called by `tools/bake-park-icons.mjs`, normalizes transparent padding and downsamples these sources at the actual HUD's 2× resolution. It also bakes the orange/beige curved connectors. `npm run assets:pack` publishes the sprites into the normal HUD atlas. Text remains live and localized; no runtime filters, masks or extra render passes are used.
