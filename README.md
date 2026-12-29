# Get Them Out

Standalone puzzle and train-story prototype extracted from Everybody Through. It preserves the ten authored Rescue puzzles and original Three/Pixi visual, audio and UI foundation, and adds eight gem-funded quests in Build.

## Run

Requires Node.js 22.12 or newer.

```sh
npm ci
npm run dev
```

Open http://127.0.0.1:5193. `npm run build` produces `dist/`.

For a single playable file, run `npm run export:html`. This creates
`output/standalone/get-them-out.html` with the game, art, fonts, splash and audio
embedded. Open the file directly in a modern browser; no server is required.
Progress uses the browser's local storage. Developer tools and live services
are excluded from this export.

Fresh players begin in Rescue level 1. Complete a full rescue to unlock the next level. Completed boards can be replayed; gems are granted only when improving a level's saved best. Partial rescues still earn their best-only reward. Every new Rescue attempt, including the first level, retries and replays, consumes one ticket on entry. Tickets start at five and restore one every 30 minutes up to five, including offline time; resuming an attempt is free. The header shows the balance and refill timer, and tapping it explains the cost. Retry uses tickets without an ad button. Existing saves receive five tickets while retaining their gems, puzzles, tutorials, park and legacy train progress. Ticket balance settings live in `src/game/data/minigames.json`.

Build is one continuous animated train story. One tap on a quest action spends its gems and immediately animates the repair. Its price stays visible; if the balance is too low, the action is disabled and players can use the Rescue tab to earn more. The header pairs the page currency with the Rescue ticket balance and refill timer. The train persists while the station, bridge and tunnel move through the scene. Rescue remains a separate gameplay screen with its existing header; only gems connect the two modes. Returning from Rescue selects Build when a quest is affordable or an interrupted purchase is waiting.

The opening shows the broken train and waiting characters on a plain background. The first repairs fit and fasten an engine panel, light the cab and start its steam, then raise and tune the radio. Restoring the empty carriage lets three identical characters walk aboard and take their seats. The camera follows each sequence within the same scene.

The eight quests cost **12, 8, 10, 10, 22, 24, 16 and 22 gems**: 124 total, matching all available rewards from the ten preserved puzzles. Saving more people still earns more gems. Build never requires a rescued-person count, workers or passenger capacity. Purchases atomically save the gem debit and pending quest, then save completion before animation. An interrupted pending quest resumes automatically on opening Build without another charge. See the [train story implementation notes](docs/train-story.md) for the quest list, progression and art pipeline.

Drag or scroll the Rescue road to reach all nineteen gates. The original ten layouts are preserved: level 7 has 16 people and the other original levels have 12. Level 11 retains the four-survivor **Seal & Handoff** board and its saved scores. Level 12 is the **Seal & Handoff — Three-Loop Challenge**: five wheels in a three-column portrait footprint, three survivor groups, and return routes that reuse occupied receivers. Prepare downstream space, evacuate the source before sending hazards back into it, then coordinate the shared junction and exit. Level 13 is **Counter-Rotation**: the same compact five-wheel board with two linked pairs turning in opposite directions, twelve survivors and several dependent exchanges before escape. Puzzles 14–16 use distinct Counter-Rotation layouts: a four-wheel square with one linked pair, a five-wheel cross circuit, and a five-wheel U with a lower return loop. Puzzle 17 combines two linked pairs with one independent door in a five-wheel zigzag inside three columns; its planning notes and separate spoiler proof are in `output/puzzle17-planning/`. Puzzle 18 has sixteen survivors and a single linked pair: the people and the zombies start in each other's places and must swap through the same corridors; see `output/puzzle18-planning/`. Puzzle 19 has only four doors in two linked pairs, so there are just two handles and no door ever turns alone; see `output/puzzle19-planning/`. Played levels show their best rescued count. Mouse wheel, touch dragging, arrow keys, Page Up/Down and Home/End move the map. The current available gate is brought into view when progression advances.

Settings include sound, music, haptics, quality, frame rate and all original languages. The local profile supports a saved player name. Progress and settings use independent Get Them Out storage keys.

## Validate

```sh
npm run puzzles:verify
npm run test:game
npm run test:platform
npm run build
```

In development, press backtick or touch with five fingers for the console. `help`, `fps`, `progress`, `puzzle 1`, `unlock-all`, `solve`, `build`, `gems` and `reset` support iteration. `unlock-all` saves access to every puzzle until reset, preserving results and rewards; attempts still cost tickets. The **Add gems +50** button (or `gems` command) adds 50 saved gems per use. `solve` replays the original solution against the real simulation. `build` opens the saved train story. The console and validation hooks are excluded from production builds.

For a direct five-wheel Seal & Handoff review, open `http://127.0.0.1:5193/?puzzle=12&webgl` with the development server running. The `puzzle` entry uses temporary in-memory progress; reload starts fresh and the saved player is untouched. Normal progression unlocks level 12 after level 11. Its `solve` playback uses the authored sequence through the real wheel controls. Design and validation evidence is in [the level notes](output/seal-handoff-level/README.md).

For Counter-Rotation, use `http://127.0.0.1:5193/?puzzle=13&webgl` for a temporary direct playtest, or complete Puzzle 12 to unlock Puzzle 13 through the normal map. Paired door badges identify the two opposite transmissions; dragging either partner and releasing uses the ordinary game controls. Puzzles 1–12 remain independent. The three additional boards are documented in [the redesigned layout notes](output/counter-layout-redesign/README.md). Integration evidence is in [the campaign notes](output/counter-rotation-integration/README.md).

## Native and services

Android and iOS shells use `com.rockbite.getthemout`. Use `npm run android:sync` or `npm run ios:sync` after installing the appropriate native tooling.

Ads, billing/restore, analytics, account/cloud save, notifications, remote configuration/A-B tests, live updates and other reusable infrastructure are retained. Live integrations are intentionally disabled until this product has dedicated credentials, endpoints and purchase identifiers. No original game service is contacted by the standalone app.

See [train story implementation notes](docs/train-story.md), [validation results](docs/validation.md), [implementation plan](docs/implementation-plan.md), [systems inventory](docs/systems-inventory.md), [integration setup](docs/integration-setup.md), and [acceptance inventory](docs/qa-inventory.md).

The Delayed Drive and Crank Decoy experiments (former Puzzles 17 and 18) have been removed from the playable catalog. Save version 2 archives their historical results by mechanic identity, preserving earned gems and rescued park population without counting them toward the campaign or assigning their bests to later boards, including the new Puzzles 17 and 18. Version 1 saves migrate on the next normal save; loading never resets or overwrites player data.
