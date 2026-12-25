# Get Them Out system inventory

The source project was inspected before extraction. The standalone application owns its boot and Rescue progression; it does not construct the old campaign `GameSession` or `GamePlatform`.

| System | V1 treatment | Retained owner |
| --- | --- | --- |
| Puzzle simulation and authored levels | Active, original mechanics and data | `src/game/minigame/` |
| 3D characters, batches, materials, VFX | Reused by standalone puzzle world | `src/game/`, `src/vfx/`, `nixiefx/` |
| Pixi widgets, typography, input and dialogs | Active original components | `src/ui/HudKit.ts`, `HudInput.ts`, `HudDialog.ts`, `HudModal.ts` |
| Rescue unlocks, replay, completion and gems | Separate player save; no campaign simulation | `src/storage/RescueSave.ts` and Rescue session |
| Local player/device identity | Independent installation and player namespace | `src/shared/constants.ts`, `src/app/services.ts` |
| Currency/reward utilities | BigNumber and original reward presentation retained | `src/game-data/`, `src/ui/rewards/` |
| Notifications and red badges | Marker provider graph reused; campaign providers dormant | `src/game-markers/` |
| Sound/music/haptics | Original synthesis, mixer, device settings, native bridge | `src/audio/`, `DevicePreferences`, `GameHaptics` |
| Localization | All existing languages and font loading retained | `src/localization/`, `public/assets/fonts/` |
| Billing and restore | Providers retained; no products or store requests activated | `src/platform/billing/`, native Play Billing/StoreKit plugins |
| Rewarded/interstitial/banner ads | Providers retained; unavailable in V1, no simulated successful ad | `src/platform/ads/`, `src/app/RewardedAds.ts` |
| Shop, offers and purchase reward transactions | Dormant; no visible offers or new pricing | `src/ui/boxes/`, `src/game/offers/`, billing product adapters |
| Player profiles/accounts/cloud backup | Existing providers and UI retained for future adaptation | `src/accounts/`, `src/ui/player/` |
| Analytics | Capture/delivery contract retained, external transport disabled | `src/analytics/`, `src/app/PuzzleTelemetry.ts` |
| Remote config, A/B membership and exposure reporting | Dormant, original endpoint defaults removed | `src/remote-config/`, `src/lte/contract/remoteConfig.ts` |
| Live ops/events/leaderboards/restrictions | Dormant reusable services; no event or campaign entry points | `src/lte/`, backend source |
| Away earnings, campaign managers/quests/vault/stations | Not started by standalone boot; retained only as dependencies of dormant services | `src/game/session/`, campaign domain modules |
| Privacy/consent/legal | Infrastructure retained; no third-party SDK startup | `src/platform/privacy/`, `src/platform/legal/` |
| Push/local reminders | Infrastructure retained, no registrations or campaign reminder scheduling | `src/platform/notifications/`, native notifications plugin |
| Attribution/crash reports/support/store reviews | Dormant until separately provisioned | Corresponding `src/platform/` providers |
| Live updates and native compatibility policy | Retained, no app IDs or update destination | `src/platform/live-update/` |
| Photo sharing/native text input/keyboard/lifecycle | Reusable native bridges retained | `src/platform/photo-share/`, `src/platform/native/`, native shells |
| Debug console/puzzle tools/render diagnostics | Preserved and adapted to standalone boot | `src/debug/`, `tools/puzzles/` |
| Asset/font/VFX packing | Active local tools | `tools/pack-hud.mjs`, `tools/pack-nixie.mjs`, localization tools |
| Original deployments/build uploads/publishing | Removed from runnable package scripts; original CI publishing tools removed | New deployments require explicit setup |

`createAppServices(storage, providers?)` is the new composition seam. It owns device preferences, installation identity, explicitly unavailable ads, integration status and optional supplied analytics. It never activates old `GamePlatform` automatically. Optional puzzle analytics preserve the original event contract while storing only puzzle attempt counters and pending events under `playerSaveKey('puzzle-analytics')`. Reset invalidates stale telemetry owners.

The empty Build screen has no economy or simulation. Dormant campaign-derived providers are preserved for future adaptation, not represented as working Get Them Out product features.
