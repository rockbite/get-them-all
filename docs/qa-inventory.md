# Acceptance inventory

- Startup: standalone identity, original typography/art, no external requests; fresh Rescue map fits viewport.
- Navigation: Build has empty body, both tabs switch repeatedly; Rescue has 10 states and locked levels reject entry.
- Gameplay: level entry, first two intro visits, normal drag controls, replay/restart, exit/resume/return, full rescue result and lost-survivor result.
- Progress: full rescue alone unlocks next; partial rewards, best-only replay deltas, level 10 completion, persistence after reload, isolated reset.
- Settings/profile: sound/music sliders, vibration, quality/FPS, language selection, name edit and persistence; modal blocks underlying map.
- All 10 levels: original deterministic solution verifier plus in-browser board rendering and completion presentation using development playback through the real simulation.
- Exploratory cases: cancel a door drag, cancel exit, repeated tab/level entry, resize to small phone, locale switch, replay completed level, reset invalidates pending writes.
- Platform: retained service tests for ads, purchases/restoration, analytics, notifications, configuration and live updates. Live store/backend/device calls remain disabled pending separate provisioning.
- Integrity: source tracked hashes and Git status match baseline; new level data and simulation match source; debug code excluded from release.
