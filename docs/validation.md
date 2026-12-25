# Validation — 2026-12-23

The standalone web prototype passes the implemented player flow. All ten original puzzle layouts and solutions are preserved. Everybody Through remains unchanged against the snapshot taken before extraction.

## Automated checks

| Check | Result |
| --- | --- |
| `npm run test:game` | 971 passed; no failures or skips |
| `npm run test:platform` | 226 passed; no failures or skips |
| `npm run puzzles:verify` | All ten original solutions and unsafe move-order cases passed |
| `npm run build` | TypeScript, asset packing and production bundle passed |
| `npx cap sync android` / `npx cap sync ios` | Passed; all 71 production bundle files match `dist/` on both platforms |
| Source integrity | 5,877/5,877 tracked files, Git HEAD and original working-tree status match the baseline |

The suites cover puzzle simulation, input, rewards, save failures, unlocking, replay, checkpoint settlement, analytics accounting, UI lifecycle and retained service contracts. Store, ad and backend tests use fakes; they do not represent live transactions.

## Browser acceptance

Chrome ran the game at 390×844, a touch-enabled 320×568 viewport and a 1200×900 desktop viewport. The fixed QA build enables only the development inspection/playback tools; the final production build was tested separately.

- Fresh startup opens Rescue with level 1 available and levels 2–10 locked. Locked clicks are rejected. Both tabs work and Build has an empty body.
- The original first-two-visits animated introduction works. Door dragging, Replay, exit confirmation, Continue, return to map, win and Retry work.
- Level 1 was completed using actual mouse drag input: 12 rescued, zero lost. Levels 2–10 were opened from the map and completed using the original recorded solution through the running simulation, without assigning result state. Every board and completion screen was visually inspected.
- Level 7 rescues 16 people; each other board rescues 12. All ten complete with 124 gems. Reload preserves all ten completions and the wallet. Replaying a completed board grants no duplicate reward.
- A separate five-turn pointer sequence naturally finished level 1 with four rescued and eight lost. The loss result and free Retry worked; Retry reset counters and doors. Exit returned to the map.
- Sound/music, quality, frame rate and haptic settings persist after reload. Arabic settings/map and return to English work. Editing and reloading the local profile name work.
- Touch navigation opens Build, Rescue, level 10 and its exit dialog at 320×568. All ten map widgets remain visible. The original portrait frame remains centered on desktop.
- Console help, FPS and reset work. Reset returns to zero gems with only level 1 available. The production build exposes no debug hook and passes Home → Build → Rescue → introduction → gameplay → exit → map.
- No uncaught browser errors or external HTTP requests were recorded in these sessions. Local blob URLs are asset decoding, not service requests.

See [browser results](../output/qa/browser-results.json), [completed map](../output/qa/rescue-map-completed.png), [manual win](../output/qa/level-1-manual-win.png), [loss result](../output/qa/level-1-loss.png), [small-phone map](../output/qa/mobile-map.png), and [production gameplay](../output/qa/production-playing.png). Screenshots for every board are in `output/qa/`.

## Remaining external validation

Live integrations are intentionally dormant under the approved defaults. Dedicated credentials, endpoints, purchase products and activation rules are required before testing real purchases/restoration, ads, analytics ingestion, authentication, cloud saves, remote configuration, push or live updates.

The Android offline build stopped at missing Maven artifacts for retained mediation/privacy/support dependencies; no APK or device launch was validated. Xcode is unavailable, so iOS compilation was not validated. Both native shells were synced successfully and use `com.rockbite.getthemout`, with no configured source-game service IDs.

Audio behavior has automated/runtime coverage but was not assessed by listening in this headless session. Native vibration, on-device performance and store behavior require hardware validation. Presentation retains the original portrait composition rather than a dedicated landscape layout. Vite reports its existing large-bundle advisory; the production build succeeds.

## Source preservation

[Source integrity](source-integrity.json) records the exact scope and results. The original pre-existing `.idea/misc.xml` edit remains byte-identical. The audit covers tracked file contents and Git HEAD/status; ignored files and Git internals are outside that audit. [Puzzle preservation](puzzle-preservation.md) details byte-identical gameplay/assets and the narrow standalone adapters.
