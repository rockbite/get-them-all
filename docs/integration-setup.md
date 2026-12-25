# Integration setup

Approved identity: **Get Them Out**, **com.rockbite.getthemout**, local save prefix **get-them-out**. Development port: **5193**. These are independent copies of source assets, dependencies and native plugins; the original project is not a runtime dependency.

## Current state

All external services are deliberately inactive. `src/app/runtimeConfig.ts` describes this state and `src/app/services.ts` provides the injection boundary. Ads return `unavailable`; purchases cannot be initiated; no analytics, login, remote-config, push, support or live-update traffic starts from standalone boot.

`config/integrations.json` blocks native configuration from accepting ambient SDK environment variables. The source game's ad IDs, Firebase registration, API endpoints, social destinations, App Store ID, SDK setup keys, signing configuration references and deployment scripts were removed or changed to the independent identity. No source credentials were adopted. Shared provider SDK code and dependencies remain available.

## Before enabling a service

Provision dedicated Get Them Out resources, then adapt the provider at the composition boundary. Switching the native configuration flag alone does not enable gameplay or monetization.

| Service | Dedicated values and product work required |
| --- | --- |
| Backend/auth/profile/cloud saves/remote config | New endpoint/database/Redis namespace; client identity `com.rockbite.getthemout`; Google/Firebase/Apple/Facebook registrations as applicable; standalone progression/backup schema integration |
| Analytics | App registration, ingestion credentials/environment, consent-ready transport, new game context; inject the retained `AnalyticsEvents` provider |
| Billing | Approved catalog and reward grants, new platform SKUs, validation URL/client identity, sandbox restore/recovery verification |
| AppLovin ads | SDK configuration, new rewarded/interstitial/banner units, AdMob app IDs where required, privacy/consent; approved placement/cadence rules |
| AppsFlyer | Dedicated app registration, dev key, iOS store app ID, attribution/receipt settings |
| Crash reporting | Dedicated ingestion key and `get-them-out@<version>` release/source maps |
| Push/reminders | Dedicated Firebase/APNs registrations; Rescue-relevant reminder policy; notification permission flow |
| Live updates | Dedicated Capawesome app/channel/public key and deployment process; verify native compatibility metadata |
| Support/store reviews/legal/social | Dedicated support project/routes, store listing IDs, approved legal documents and social destinations |
| Android distribution | New signing configuration, store listing and build allocation; source project signing material is not reused |
| iOS distribution | Dedicated bundle registration/team/profiles/entitlements and App Store listing |

Local native scripts retain Capacitor sync/build support. Android and iOS platform services require their SDK/toolchain and device validation; installing JavaScript dependencies is not validation of billing, ads, notifications or store restoration. The backend source is retained without a running deployment or copied database credentials.

## Validation available locally

`npm run build`, `npm run test:game`, `npm run test:platform`, and `npm run puzzles:verify` exercise the standalone and preserved reusable contracts. `tests/platform/standaloneServices.test.ts` specifically verifies old-save isolation, unavailable unconfigured ads, disabled analytics, optional telemetry retry persistence, and reset protection. Store-provider contract tests use fakes and do not claim live store transactions.

## Native validation from this extraction

Both `cap sync android` and `cap sync ios` completed. Generated Capacitor config uses `com.rockbite.getthemout` and contains no configured external SDK IDs or credentials; generated iOS entitlements are empty. The retained Google Mobile Ads Android launch provider is suppressed while no app registration exists. Revisit that manifest declaration and the iOS privacy declaration when dedicated monetization is activated.

An offline Android debug build reached dependency resolution but could not complete because required mediation/privacy/support Maven artifacts were not present in the local cache. No APK or device launch was verified. iOS compilation was not attempted because Xcode is unavailable on this machine.
