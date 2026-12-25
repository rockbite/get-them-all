# Railway performance environment

For a fresh installation, follow the [recovery guide](RECOVERY.md). The measured topology used one API, PostgreSQL 18, Redis 8.2, a static web client, an Amsterdam content bucket and a separate load generator. The original baseline was one API replica with a pool of 10 on commit `20c6e97d`. The archive records each subsequent topology and pool change. Tests used fresh synthetic fixtures and the normal one-second scheduler.

Runtime verification confirmed the API, PostgreSQL, Redis and runner enforce
24-vCPU / 24-GB quotas. The static web service has an unresolved Railway mismatch:
its configuration says 24 vCPU, but `cpu.max` is unlimited and Railway reports
240 CPU_LIMIT. Reapplying the limit and redeploying did not resolve it. Do not use
this web service for production-equivalent frontend capacity conclusions. It is
not on the backend load-test request path. Evidence is in `environment.json` and
`runtime-parity.json` in the result archive.

Intentional differences: separate data and credentials; `LTE_ENV=staging`; no
external Firebase, push, analytics or purchase credentials. The purchase-validator
URL points to unused loopback port 9. External identity/store validation is not
covered. The web client points at the performance API and has analytics disabled;
its small static server does not expose the production analytics relay. Manual
database deployment settings place these test databases outside Railway's
managed-database support scope. The separate production pool rollout is documented in the results catalog. The local [performance Grafana](http://localhost:5310/d/et-perf-capacity) reads the performance API and database measurements. See the [monitoring setup](../../tools/perf/monitoring/README.md).

## Run tests

Use Node 22.12+ and an authenticated Railway CLI. From the repository root:

```sh
# Validate every workload with small loads, stopping at the first failure.
node tools/perf/suite.mjs smoke

# One workload, ramping operation arrivals independently of response completion.
node tools/perf/railway.mjs run --scenario lte-mixed --rates 25,50,100,250,500,1000 --seconds 120 --players 20000

# Predefined LTE-focused ramp; stops at the first failing scenario/stage.
node tools/perf/suite.mjs ramp

# Thirty-minute steady load, after selecting a sustainable rate.
node tools/perf/suite.mjs soak

# Include public HTTPS/edge in the measurement.
node tools/perf/railway.mjs run --scenario lte-mixed --rates 25,50 --seconds 120 --players 20000 --public-edge true
```

`npm --prefix backend run perf:remote -- run ...` is an equivalent entry point.
The runner refuses other projects, environments, services, database names or
connection hosts. There is no arbitrary URL/production override. A database
advisory lock permits only one load run at a time. Do not redeploy the API/runner
or change its resources during a run.

Rates are **scheduled operations per second**, not simultaneous players or
multiples of a measured production peak. Most operations issue one HTTP request;
the milestone scenario issues three. Record the actual HTTP counts separately.
The mixed workload rotates actions across synthetic accounts; it is an authored
mixture, not a recording of real player sessions.

| Scenario | Work |
|---|---|
| `lte-mixed` | 40% score updates, 25% standings, 10% calendar, 10% saves, 10% account reads, 5% campaign read/write operations |
| `joins` | First-time event joins, with the real bucket allocation/forecast policy |
| `scores` | Increasing scores distributed across seeded 200-player buckets |
| `hot-bucket` | 200 members in one bucket; 25% score writes, 75% standings reads |
| `standings` | Standings including the requesting player's exact score |
| `cold-standings` | Delete only this fixture's LTE cache keys before each stage, then read standings |
| `milestones-claims` | Cross the first milestone, atomically claim its awards, replay the identical request and verify the same response |
| `finalization` | End the fixture event during account/calendar/save traffic; let the real API scheduler finalize and award all eligible members |
| `saves` | Revision-correct backups, default 8-KiB incompressible padding; `--save-bytes 262144` or `1048576` tests larger saves |
| `campaign` | Campaign progress writes and worldwide leaderboard reads |
| `downloads` | Authenticated 64-KiB range downloads from the isolated S3 bucket |
| `account-calendar` | Alternating authenticated account/calendar reads |

Fresh accounts are seeded directly before timing to avoid confusing the
30-registrations/IP/hour protection with backend saturation. Every measured
request still executes normal authentication. There is no shared live credential.
For `joins` and `milestones-claims`, supply at least `sum(rates) × seconds` players;
the runner refuses to recycle these one-shot operations. Other scenarios reuse
players serially and report drops if an actor is already busy.

Finalization accepts one rate per run so each measurement ends a fresh event:

```sh
node tools/perf/railway.mjs run --scenario finalization --rates 100 --seconds 180 --players 20000
node tools/perf/railway.mjs run --scenario finalization --rates 250 --seconds 180 --players 20000
```

All finalization-fixture members start at the first milestone. This measures the
finalizer and reward throughput, not how players earn points. The fixture ends
one-quarter of the way through the traffic phase. Completion timing includes the
normal ten-second grace period and scheduler delay. Checks cover every final
place, bucket member counts, one rank award per eligible member, save revisions,
acknowledged scores and claim receipt counts. Non-finalization fixtures are
cancelled after the run; synthetic history remains for inspection.

## Pass/fail and escalation

Default thresholds are 1,000-ms p95 and at most 1% failed operations. Thresholds
are configurable with `--p95-ms` and `--max-error-fraction`; agree production SLOs
before interpreting these as release gates. Any generator drop fails the stage.
Request p95 and scheduled-operation p95 both contribute, so generator delay cannot
masquerade as fast server responses. The in-flight cap defaults to 512 and can be
set with `--max-inflight`. HTTP 429s remain failures and appear separately by
status/code; limiter keys are never cleared. Short 15-second pauses separate
stages but do not reset the per-minute player budget.

Exit 0 means passed; exit 2 means measured threshold/integrity failure; exit 1
means setup/runtime failure. A failing stage stops escalation and still exports
its evidence. Inspect whether the bottleneck is the generator, rate protection,
hot-row contention, Redis or the API before changing the test/configuration.
At high rates, use enough players to respect the intended per-player cadence.

## Results and chart data

Every run gets an immutable random `runId`. While a test environment is active, its server files live under
`/results/<runId>/`. The CLI automatically copies non-secret evidence into
`docs/lte/performance/remote/<runId>/` and updates `index.json` there.

| File | Contents |
|---|---|
| `report.json` | Schema version, UTC timestamps, scenario/options, environment and source hashes, each stage's offered/completed load, drops, route percentiles/statuses/errors, database waits, Redis command deltas, generator diagnostics and integrity checks |
| `requests-timeseries.jsonl` | One row per approximately one-second interval, with actual interval duration, offered rate, issued/completed/dropped/failed operations, in-flight count and route latency/count/byte summaries |
| `routes.csv` | One row per run/stage/route for throughput-versus-latency and failure charts |
| `phases.csv` | One row per load stage: offered/actual operations per second, counts, drops, failures, scheduling-aware latency and verdict |
| `infrastructure.json` | Original Railway CPU, RAM, disk, network and resource-limit time series grouped by service; acquisition timestamp and errors remain explicit |
| `infrastructure.csv` | Long-form `serviceId, measurement, timestampUnixSeconds, value` rows |
| `index.json` (parent folder) | Catalog of all locally archived runs and their scenario, dates, parameters and verdict |

Latency is milliseconds, request sizes are bytes, and request timestamps are UTC
ISO strings. Infrastructure timestamps are Unix seconds; CPU usage is vCPU and
RAM/disk/network measurements use Railway's GB units. Infrastructure samples use
60-second windows; database activity and HTTP samples are approximately one second.
The infrastructure window rounds outward to whole minutes, so use phase timestamps
to distinguish setup, traffic, cooldown and verification. Infrastructure telemetry
can arrive late: repeat collection after ingestion without rerunning the load.

New runs also record the pre-seed dataset size (players, events, memberships,
awards and database bytes), PostgreSQL version and key memory/connection settings
in `report.json.dataset`. The initial smoke runs predate that field. The parent
folder's `environment.json` and `source-parity.json` record the setup verification.

```sh
node tools/perf/railway.mjs collect perf012345abcdef
```

Never average percentiles to calculate a combined percentile. Use each saved
stage's aggregate route percentiles for comparisons and the interval percentiles
for time plots. `scheduledP95Ms` includes generator scheduling delay. Count dropped
work in capacity conclusions. Do not graph short smoke runs as sustained capacity.

The secret-bearing fixture manifest is written only to the runner volume with mode
0600 and is never copied into the archive. Failed tests are retained alongside
successful ones. No automatic destructive cleanup is configured.

## Rebuild the test images

The [recovery guide](RECOVERY.md) includes the Dockerfiles, build inputs, service variables, volume mounts, private networking and deployment commands for a replacement environment.
