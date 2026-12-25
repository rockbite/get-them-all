# Get Them Out HUD effects

Open this folder in the [NixieFX editor](https://nixiefx.com/editor/) and select the Pixi preview. The editable effects are in [effects](effects/) and their original shape textures are in [assets](assets/). One Nixie world unit spans 48 logical HUD units in the game.

| Effect | Game trigger |
| --- | --- |
| Button Tap | Tap anywhere on the game screen, at the finger or cursor position |
| Quest Collect | Two rounded green outlines expand from the button’s edge on a successful claim |
| Slot Ready | A visible upgrade becomes affordable |
| Slot Reveal | A dock icon starts its staggered entrance |
| Manager Level Up Gold | Campaign manager portrait on a successful level-up |
| Confetti | Successful campaign shop purchases, event shop purchases and free boxes, and completed trades |
| Activation 2× | The centered income boost button when an inactive boost starts |
| Idle 2× | Loops on the centered boost button after activation, while the timer is running |
| Upgrade General | General list purchases, completed Upgrade immediately offers, campaign station and door purchases below the level cap, and all event station and wheel purchases |
| Upgrade General Max | A campaign station or door purchase reaches its level cap |
| Combo / Hundred Combo | Fling combo crosses 10 or 50, or reaches 100 |

The reference demo’s shop code calls separate routines for expanding rings, speed-dependent streaks, tumbling stars, motes, confetti and screen-wide focus lines. The playable port uses the local burst requested during review. The rings sample a shared 32-frame stroke-weight sheet as their diameters ease outward. The frame index changes the thickness independently of the diameter. Nixie 0.1.25 reports a general partial-support warning for sheet animation. These effects use the Pixi adapter’s supported tile grid and frame-over-time curve.

## Export to the game

Save the effect in the editor. From the repository root run `npm run vfx:export` to compile the project into `nixiefx/out/vfx` and pack the game atlas and bundle. `npm run vfx:status` compares each export to its editable source. If you use the editor’s Export button with a running game, run `npm run vfx:pack` to refresh the game files. Development startup and production builds also run the packer. The packer checks that every game cue has both an editable source and an exported effect. Keep the editable project and Nixie export together in version control.

The HUD loads the complete particle bundle and shared atlas during startup, preallocates effect instances, and warms the main particle buffer and the separate tap buffers before attaching the shop. The tap buffers cover all three overlapping tap instances. Each shop owns its confetti instance. During play, consecutive emitters with the same blend mode share one particle batch. An additive emitter starts a new batch so its glow appears in authored order. Station purchases can start an ordinary burst every 100 ms. Twenty instances of Upgrade General can overlap. Max-level purchases use two reserved instances of Upgrade General Max and their own sound. A full pool reuses its oldest instance. The game also prepares the Three node-material adapter on its existing world renderer at startup. The package override shares the game’s Three r187 installation. NixieFX 0.1.25 declares r184–185, and the r187 adapter was checked by spawning and rendering a four-particle world effect on desktop.

The [in-game capture](../docs/round-and-round/ui/upgrade-feedback.webp) shows a normal purchase. Desktop WebGL instrumentation recorded one native draw with the original 576-particle batch, with one texture source, ten distinct sampled ring frames, and zero new buffers, texture uploads or shader compilations during that draw.
