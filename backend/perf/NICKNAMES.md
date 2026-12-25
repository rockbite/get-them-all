# Player lookup · ET-4801

## Rollout and rollback

The normal deployment handles all setup. The API database role needs permission to create indexes and enable `pg_trgm` if it is absent.

1. The pre-deploy migration job applies 0257 (empty history table, current-name and history indexes, triggers) and 0258 (one shared checkpoint). The triggers record new registrations, renames, legacy imports and deletions even during a rolling deployment with older clients.
2. After the API starts listening, a worker on a dedicated PostgreSQL connection takes a session advisory lock. Only one replica runs the job. It commits at most 500 players and the last processed ID together, then pauses for 50 ms. A busy row aborts the batch for retry. A rename wins over the backfill. Unknown start dates stay null and profiles without stored names keep their generated defaults on ID lookup.
3. The worker refreshes table statistics and reconciles all current names, including those before the checkpoint. On a mismatch it retries from the beginning. Investigate persistent `NICKNAME_MISMATCH` warnings against the authoritative profiles. The worker never overwrites recorded history to force a match.
4. The worker builds the registration B-tree, exact-name B-tree and trigram GIN concurrently, outside migration transactions. It skips valid indexes and repairs interrupted builds. Failures log a code and retry with backoff up to one minute. Gameplay, readiness and exact ID lookup stay available. Browsing becomes available when `players_registered` is valid.
5. The worker records `nickname_rollout.ready_at` after reconciliation and indexing. Search is enabled by default only with this marker and valid search indexes. Subsequent starts check indexes and skip the completed backfill. Inspect plain plans with representative names as described below.
6. To disable nickname search, set `ADMIN_NICKNAME_SEARCH=false` and restart the API replicas. This leaves the worker, ID links, profiles and moderation available. Rolling back the application image also works with the additive schema. Leave the tables, indexes and triggers in place to retain history.

At most two nickname searches run per process, each with a 500 ms local statement timeout. A partial search matching over 10,000 history rows asks for more characters. Exact matches page independently.

Page numbers use the live position of the first displayed player. Nickname totals combine distinct IDs in the indexed exact-name range and the bounded partial results, excluding overlap. When partial matches require narrowing, the displayed pages cover exact matches only. The unfiltered list reads the live registration index for an exact total and position in the same snapshot. This adds work proportional to the number of active accounts. If the tally exceeds 500 ms, the links still work and the counter is omitted.

## Repeat the comparison locally

Use a fresh dedicated loopback database named `et4801` and local Redis. The current QA instance uses PostgreSQL port 5481 and Redis port 6481. For a fresh run install dependencies with `npm ci` at the root and in `vendor/lte-runner` and `backend`. From `backend/` set the following variables, adjusting the local user and ports as needed.

```sh
export DATABASE_URL=postgres://et4801@127.0.0.1:5481/et4801
export REDIS_URL=redis://127.0.0.1:6481
export LTE_REDIS_PREFIX=et4801
export PORT=5203
npm run migrate
npm run content:sync
psql "$DATABASE_URL" -X -f perf/nicknames.sql
# Run the same worker once when benchmarking without starting the API.
node --env-file=dev.env --import tsx src/cli/nicknames.ts
```

On the prepared database, repeat just these commands from `backend/` with the same environment. The last command starts the dashboard if it is stopped.

```sh
node --env-file=dev.env --import tsx perf/nicknames.ts plans
node --env-file=dev.env --import tsx perf/nicknames.ts plans --sql
node --env-file=dev.env --import tsx perf/nicknames.ts
node --env-file=dev.env --import tsx src/main.ts
```

The first command prints the five labeled plain plans. The second prints copyable SQL from those same queries. The benchmark checks the fixture and concurrency limit, warms the app, then times authenticated Fastify requests with local PostgreSQL and Redis. It creates 12 disposable accounts and removes them afterward. Each 12-second phase sends 50 gameplay requests/s. The second adds 10 searches/s across eight exact, partial, short and former-name terms including three-character fragments. Each lane awaits its previous response. The timings include server-side rendering and exclude network and browser time.

### Local results, 17 December 2026

PostgreSQL 18.3, pg_trgm 1.6, Apple silicon, Node 24.8.0. The fixture contained 1,000,002 live fictional players, 1,000,000 former names and one deleted player before warm-up.

| Route | Requests per phase | Search off p95 | Search on p95 |
| --- | ---: | ---: | ---: |
| GET /v1/account | 240 | 3.65 ms | 3.24 ms |
| GET /v1/calendar | 240 | 5.92 ms | 4.84 ms |
| PUT /v1/account/backup | 120 | 5.45 ms | 5.04 ms |
| GET /admin/players | 0 / 120 | — | 29.78 ms |

With page numbers, search median was 5.51 ms and maximum was 33.65 ms. The unfiltered list took 19–22 ms per page in a separate five-request check. Its tally used a parallel index-only scan of players_registered. An earlier account/backup-only mix measured search p95 at 13.47 ms, account p95 at 2.81 / 2.89 ms and backup p95 at 2.92 / 3.94 ms. These short warm runs characterize this machine. Production traffic mix, cold caches and network latency remain unmeasured.

Plain EXPLAIN access paths with default planner settings

```text
Player ID       p-qa0000001    Index Scan using players_pkey on players
Exact current   Luna           Index Scan using player_nicknames_exact on player_nicknames
Exact former    River_Fox      Index Scan using player_nicknames_exact on player_nicknames
Partial current %una%          Bitmap Index Scan on player_nicknames_substring
Partial former  %iver!_%       Bitmap Index Scan on player_nicknames_substring
```

Both partial plans recheck the GIN matches in a bitmap heap scan. Sorting and deduplication use the bounded result. No sequential scan of either base table appeared.

## Local QA

Sign in with the normal Rockbite Google account at http://127.0.0.1:5203/admin/players. The admin pages follow existing silent dashboard controls.

- Open Players with an empty field to browse 25 accounts at a time, newest first. Check Page 1 of 40,001 on the initial fixture. Use Next page and Previous page to verify the page number and the same rows in both directions, then search for a player and clear the field to return to the first page.
- Search `LuNa` for 59 players over three pages. Check Page 1 of 3 through Page 3 of 3, then go back to Page 2 of 3. Both exact Luna accounts lead. The first is `p-qa0000001`, installation `c4ca4238-a0b9-2382-0dcc-509a6f75849b`, iOS 0.2.1, pilot, Armenia, Google and Apple, City 2 · Venue 2. Registration was 1 January 2026 00:00:10 UTC and backup was one day later. Expand Previous names and compare both copied IDs in a fresh signed-in tab.
- `iver_` finds its former name River_Fox and excludes RiverXFox on `p-qa0000002`. `Li` is exact. `Lu` and `Missing4801` return no matches. `sky` asks for more characters. The installation ID and Firebase UID `fictional4801` return no matches.
- `p-qa0000005` is a guest without a save. Block and unblock this sample. `p-qadeleted` and `Vanished4801` should be absent.
- `p-qalegacy` is a backfilled Harbor Finch with no recorded prior name. After the local rename below, search both names. History shows an unknown start and the actual change date. Run against the local fixture only.

```sh
psql postgres://et4801@127.0.0.1:5481/et4801 -c "UPDATE players SET public_profile=jsonb_set(public_profile,'{name}',to_jsonb('Harbor Swift'::text)) WHERE id='p-qalegacy'"
```

Compatibility checks used the repository's 0.1.3 web fixture with a v1 backup, v3 campaign and missing optional fields, a 0.1.11 Android request fixture with lookup disabled, and a 0.2.1 iOS request fixture without search indexes. Registration, profile edits, legacy import, save round trips and deletion used existing client fields. Physical devices and every historical binary were outside this local fixture run.
