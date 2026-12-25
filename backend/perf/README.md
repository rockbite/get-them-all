# Local backend performance tests

For the isolated production-sized Railway server, LTE load ramps and structured
chart-ready result archives, see [REMOTE.md](REMOTE.md). This file describes only
the existing local diagnostic harness.

Run from `backend/` with Node 22.12+ and Docker. This runner uses the real HTTP
routes, authentication, PostgreSQL transactions and Redis scripts. It creates a
temporary database schema and Redis namespace, seeds synthetic accounts, and
removes its data when finished. It does not load `dev.env` or use Railway.

Use a dedicated PostgreSQL instance: the diagnostic collector resets
`pg_stat_statements` between scenarios. The runner requires loopback URLs and a
database named `lte_perf`. The supplied Compose project gives PostgreSQL 2 CPUs /
1 GiB and Redis 1 CPU / 256 MiB. API and load-generator Node processes run separately
on the host without CPU quotas.

```sh
docker compose -p get-them-out-perf -f perf/compose.yaml up -d --wait
PERF_PG_ADDRESS="$(docker compose -p get-them-out-perf -f perf/compose.yaml port postgres 5432)"
PERF_REDIS_ADDRESS="$(docker compose -p get-them-out-perf -f perf/compose.yaml port redis 6379)"

DATABASE_URL="postgres://lte_perf:local-perf-only@${PERF_PG_ADDRESS}/lte_perf" \
REDIS_URL="redis://${PERF_REDIS_ADDRESS}" \
npm run perf:local -- /tmp/get-them-out-perf.json

# Optional second run with a different mixture and larger saves/downloads:
DATABASE_URL="postgres://lte_perf:local-perf-only@${PERF_PG_ADDRESS}/lte_perf" \
REDIS_URL="redis://${PERF_REDIS_ADDRESS}" \
npm run perf:local -- /tmp/get-them-out-perf-followup.json followup

docker compose -p get-them-out-perf -f perf/compose.yaml down -v
```

Run one benchmark at a time. `npm run lint` also checks the benchmark sources.

## Workloads and interpretation

- Seed 6,000 accounts, including 4,000 members in 20 buckets of 200 players.
- Full mode adds 600 joins; tests same-bucket and distributed scores, warm and cold
  standings, accounts, calendars, awards, 8 KiB / 256 KiB / 1 MiB save padding,
  64 KiB asset ranges, milestone vesting, 200 claims, and finalization.
- Endpoint bursts use 8, 32 or 64 concurrent requests. Their request latency
  excludes time waiting for a generator worker; these are closed-loop bursts.
- Mixed traffic is offered independently of response completion in 8-second
  phases. It uses 40% score updates, 20% standings, 20% account reads, 10% calendar
  reads and 10% saves. The heavy mixture replaces half the account reads with
  asset requests and increases save padding to 256 KiB.
- Mixed traffic has a 128-request in-flight cap. `dropped` counts work the
  generator could not issue at the requested rate. It is not an HTTP error and
  must not be omitted when reporting whether a target rate was sustained.
- Rate limits remain enabled. Only the fixture's limiter keys are cleared between
  independent scenarios, so an earlier burst does not consume a later scenario's
  per-player budget. Shared test credentials are synthetic and omitted from results.
- The fixture clock holds an event open during load, then advances past its end.
  All participants are made eligible for rank rewards before the real finalizer
  runs. This tests finalization throughput, not whether players earned their scores.
- Final checks cover HTTP failures, membership counts, final places, Redis bucket
  sizes, claim receipt counts and rank-award counts. Overload drops remain a
  reported measurement rather than making the runner exit unsuccessfully.

Each JSON report contains per-route percentiles, HTTP status/error counts,
throughput, generator drops, SQL statement timings, sampled pool queues and
database waits, Redis EVAL execution time, API CPU/memory/event-loop observations,
cache rebuild counts, and finalization integrity results. `sourceCommit` identifies
the checkout base; `setup.leaderboardSourceSha256` also identifies the actual cache
module when testing uncommitted fixes.

These are short local tests, not production capacity guarantees. Logging and the
normal background scheduler are disabled; finalization is invoked explicitly.
Assets use the PostgreSQL fallback instead of S3. Random snapshot padding is
deliberately difficult to compress. The small fixture does not model years of
history, multiple live API replicas, external identity/purchase providers or
network latency to Railway. Do not equate request rates with concurrent players.

See the [December 1 findings and results](../../docs/lte/backend-performance-2026-12-01.md)
for the measured baseline, fixes, remaining issues and next validation steps.
