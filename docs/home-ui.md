# Home UI

`HomeScreen` is the product shell. It owns the header, gem balance, local profile,
settings, and Build/Rescue tabs. The default tab is Rescue. `BuildScreen` has an
empty root and a layout/disposal owner ready for future gameplay; it does not
contain placeholder actions or economy mechanics.

```ts
new HomeScreen(kit, host, stage, progress, {
  openLevel: id => openPuzzle(id),
  setProfileName: name => progress.setProfileName(name),
}, { device, applyDisplay });
```

The host calls `update(dt)` and `destroy()`. `HomeModel` is read-only: `status(id)`,
`gems`, `completedCount`, `revision`, and optional `profileName`. The presentation
does not mutate rewards or decide when a level is complete. Persisted changes
advance `revision`; the shell then refreshes wallet, map, and marker providers.
The gameplay composition root owns entering a board and settling its result.

`RescueMapScreen` reads the original `rescueLayouts` catalog. Its ten level widgets
fit in one visible window, with a shared transform for art and hit areas. Locked
levels reject input; completed levels remain playable. Hiding the page also
disables its controls through the existing `HudInput` visibility checks. A map
refresh retains input targets and replaces only the changed visual tree.
Between rows, the route passes outside the cards so status captions cannot hide
the connection. Compact layouts enlarge status copy modestly. At 320×568 CSS
pixels, tap targets remain at least 44×44 pixels, including a 44-pixel top and
34-pixel bottom safe area; all ten stay inside the content window.

`homeMarkerProviders` creates one leaf per level under `home:rescue`. Only an
available, unfinished level contributes attention. The existing
`GameMarkerManager` propagates that count to the Rescue tab, and
`registerMarker` releases subscriptions when map art or its containing control
is destroyed. Refresh requests are coalesced rather than evaluated each frame.

All screens use the original HUD atlas, `HudKit`, `GameLabel`, `HudInput`, and
modal owners. Buttons and tabs inherit their shared audio cues. Settings uses
the original volume/display sliders and native device preferences; it exposes
music, sound, graphics quality, frame rate, vibration, and language. It has no
old-product support, social, store, or online-account destinations. Local profile
editing uses the original `PlayerTextEntry`/`GameTextField` and lays out the edit
panel before requesting native keyboard focus. Keyboard occlusion and native
safe-area changes stay with the existing viewport/inset contracts.

New messages are translated in every supported locale. Catalog, placeholder,
and bundled-font coverage checks pass without adding font glyphs. Arabic uses
the existing RTL placement and shaped-text path; other scripts use bitmap text.

Validation:

- `tests/game/home-map.test.ts` exercises locked/hidden input, replay and newly
  unlocked controls, retained input targets, marker propagation through all ten
  completions, repeated redraw subscription counts, and queued-refresh disposal.
  It also checks the compact phone's target sizes and content bounds with three
  safe-area configurations.
- The existing `game-markers.test.ts` covers marker graph validation and badge
  destruction; `hud-input.test.ts` covers keyboard, modal, and cancelled presses.
- The full selectable-catalog test verifies translation keys, placeholders and
  glyph availability. Atlas aliases used by the home screens were checked
  against the generated manifest.
- Browser/device visual and complete-flow validation is recorded with the
  overall prototype verification, not inferred from these logic tests.

Home adds no render target, clipping mask, filter, or extra render pass. Its
panels, nodes and connecting lines use retained atlas sprites; text and visual
trees are refreshed on locale or saved-state changes, not on every frame.
