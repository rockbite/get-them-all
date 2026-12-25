# LTE runtime

This is the runtime from `arc-world/packages/lte-runner` at commit
`3894f481f22596a01822ec03b738fa357b20ec5f`. To install its standalone
dependencies from the repository root, run `npm ci --prefix vendor/lte-runner`.

[Event balances](../../backend/lte/balances/) are backend content. Each
version is stored under its balance ID, which the runtime stores in snapshots. The
runtime accepts a parsed balance object through `new LteRuntime(balance)`.

The vendored source uses its upstream decimal implementation internally.
Get Them Out uses `src/game-data/BigNumber.ts` for game progression.

## Local changes

`LteRuntime.collectionSink` defers online collection payouts to the host. Collection counts advance immediately. `creditCollected` settles the amount at admission and advances the earned-currency goals. The host regression tests are in `tests/lte/economy.test.ts`.

Content is versioned at `backend/lte/balances/<id>/<version>/balance.json`. The host uses the exported `goalRequirementType` to validate playable quest requirements.
