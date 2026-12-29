# Get Them Out

Standalone puzzle and train-story prototype extracted from Everybody Through. It preserves the ten authored Rescue puzzles and original Three/Pixi visual, audio and UI foundation, and adds eight gem-funded quests in Build.

## Run

Requires Node.js 22.12 or newer.

```sh
npm ci
npm run dev
```

Open http://127.0.0.1:5193. `npm run build` produces `dist/`.

Fresh players begin in Rescue level 1. Complete a full rescue to unlock the next level. Completed boards can be replayed; gems are granted only when improving a level's saved best. Partial rescues still earn their best-only reward. Retries are free in this prototype. Existing saves retain their puzzle progression and gain a new train chapter without replaying the first-run handoff.

Build is one continuous animated train story. One tap on a quest action spends its gems and immediately animates the repair. Its price stays visible; if the balance is too low, the action is disabled and players can use the Rescue tab to earn more. The gem balance is the only top-header element, leaving the scene above the quest card open for the train. The train persists while the station, bridge and tunnel move through the scene. Rescue remains a separate gameplay screen with its existing header; only gems connect the two modes. Returning from Rescue selects Build when a quest is affordable or an interrupted purchase is waiting.

The opening shows the broken train and waiting characters on a plain background. The first repairs fit and fasten an engine panel, light the cab and start its steam, then raise and tune the radio. Restoring the empty carriage lets three identical characters walk aboard and take their seats. The camera follows each sequence within the same scene.

The eight quests cost **12, 8, 10, 10, 22, 24, 16 and 22 gems**: 124 total, matching all available rewards from the ten preserved puzzles. Saving more people still earns more gems. Build never requires a rescued-person count, workers or passenger capacity. Purchases atomically save the gem debit and pending quest, then save completion before animation. An interrupted pending quest resumes automatically on opening Build without another charge. See the [train story implementation notes](docs/train-story.md) for the quest list, progression and art pipeline.

Drag or scroll the Rescue road to reach all gates. Played levels show their best rescued count; levels 7 and 31 to 40 have 16 people and the other levels have 12. On levels 31 to 36 every quarter turn of a door costs one energy, and the attempt ends when the energy is gone. On levels 37 to 40 the rusty doors jam after three quarter turns. In development, `?try=31` opens a level at once without saving a result. Mouse wheel, touch dragging, arrow keys, Page Up/Down and Home/End move the map. The current available gate is brought into view when progression advances.

Settings include sound, music, haptics, quality, frame rate and all original languages. The local profile supports a saved player name. Progress and settings use independent Get Them Out storage keys.

## Validate

```sh
npm run puzzles:verify
npm run test:game
npm run test:platform
npm run build
```

In development, press backtick or touch with five fingers for the console. `help`, `fps`, `progress`, `puzzle 1`, `solve`, `build`, `gems` and `reset` support iteration. The **Add gems +50** button (or `gems` command) adds 50 saved gems per use. `solve` replays the original solution against the real simulation. `build` opens the saved train story. The console and validation hooks are excluded from production builds.

## Native and services

Android and iOS shells use `com.rockbite.getthemout`. Use `npm run android:sync` or `npm run ios:sync` after installing the appropriate native tooling.

Ads, billing/restore, analytics, account/cloud save, notifications, remote configuration/A-B tests, live updates and other reusable infrastructure are retained. Live integrations are intentionally disabled until this product has dedicated credentials, endpoints and purchase identifiers. No original game service is contacted by the standalone app.

See [train story implementation notes](docs/train-story.md), [validation results](docs/validation.md), [implementation plan](docs/implementation-plan.md), [systems inventory](docs/systems-inventory.md), [integration setup](docs/integration-setup.md), and [acceptance inventory](docs/qa-inventory.md).
