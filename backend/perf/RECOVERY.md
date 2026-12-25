# Recreate the ET-4650 Railway test environment

The December 4 measurements can be read offline. Open the [run catalog and charts](../../docs/lte/performance/remote/README.md) or extract the evidence ZIP from [ET-4650](https://wagglet.com/w/rockbite/tickets/ET/4650). Recreate infrastructure only to take new measurements. A new installation generates fresh synthetic players and history. The archive preserves the historical measurements and configuration, rather than a database backup.

## 1. Provision an isolated project

In the Railway workspace create a **new project** named `get-them-out-performance`, with a single environment named `performance`. Record the new UUIDs. The archived [inventory and limits](../../docs/lte/performance/remote/environment.json) describe the reference topology. In the new project, set the region to `europe-west4-drams3a`, one replica per service and 24 vCPU / 24 GB ceilings. Use the following service names so the private DNS names match the runner guards.

| Service | Source | Persistent storage and networking |
|---|---|---|
| Postgres | Railway PostgreSQL SSL template, image `ghcr.io/railwayapp-templates/postgres-ssl:18` | 50,000 MB at `/var/lib/postgresql/data`, private port 5432 |
| Redis | Redis template, image `redis:8.2` | 50,000 MB at `/data`, password authentication and RDB saves every 60 seconds after one change, private port 6379 |
| get-them-out-api | Upload prepared context, Dockerfile `backend/Dockerfile` | Generate a Railway domain targeting port 8080, health path `/readyz` |
| performance-runner | Same context, Dockerfile `backend/perf/Dockerfile` | 5,000 MB at `/results`, health path `/healthz`, private service |
| get-them-out | Built static web context, Dockerfile from `tools/perf/web` | Generate a second domain targeting port 8080, health path `/` |

Add an Amsterdam (`ams`) Railway bucket named `event-content`. Before the first Postgres start on the empty volume, set `POSTGRES_DB=lte_perf`, `PGDATABASE=lte_perf` and `PGDATA=/var/lib/postgresql/data/pgdata`. Set both the template's private connection URL and the clients' database path to `/lte_perf`. The original SSL certificate lifetime was 820 days, deployment draining 60 seconds and PostgreSQL max_connections 100. Use newly generated passwords and bucket credentials, confined to this project. Retain the templates’ private DNS references.

## 2. Configure the API and runner

Set these variables on both services. Replace angle-bracket fields with references or values from the **new performance environment**. Use Railway variable references for credentials. The template private URLs must resolve to `postgres.railway.internal` and `redis.railway.internal`.

```dotenv
DATABASE_URL=${{Postgres.DATABASE_URL}}
REDIS_URL=${{Redis.REDIS_URL}}
NODE_ENV=production
LTE_ENV=staging
HOST=0.0.0.0
PORT=8080
LTE_CONTENT_DIR=./lte
LTE_GAME_CLIENT_ID=com.rockbite.getthemout
LTE_REDIS_PREFIX=et-performance:
LTE_SWEEP_MS=1000
LTE_CALENDAR_POLL_S=60
LTE_NEXT_LOOKAHEAD_DAYS=14
LTE_MIN_LEAD_S=60
LTE_MIN_DURATION_S=3600
LTE_END_CHANGE_NOTICE_S=300
LTE_FINALIZE_GRACE_S=10
LTE_TRUST_PROXY=true
LTE_CORS_ORIGINS=https://<new-performance-web-domain>
LTE_BUCKET=<new S3 bucket name>
LTE_BUCKET_ENDPOINT=<new S3 endpoint>
LTE_BUCKET_KEY=<new bucket access-key reference>
LTE_BUCKET_SECRET=<new bucket secret-key reference>
LTE_BUCKET_REGION=ams
LTE_BUCKET_PATH_STYLE=true
PURCHASE_VALIDATION_BASE_URL=http://127.0.0.1:9
```

On the API, set `LTE_DB_POOL_MAX=20` to reproduce the deployed production pool, or 10 / 40 for the comparison trials. Set `METRICS_TOKEN` to a new 32–128 character base64url-compatible secret, and store the same value locally in `~/.local/share/et-perf-monitor/metrics-token` with mode 0600. On the runner, set `PERF_PROJECT_ID` and `PERF_ENVIRONMENT_ID` to the new IDs. Leave external identity, push, analytics and store integrations disabled.

Set the API pre-deploy command to the following. It creates the schema and publishes the versioned content and assets to the new bucket.

```sh
sh -ec 'node --import tsx src/cli/migrate.ts && node --import tsx src/cli/content-sync.ts'
```

## 3. Bind the tools and deploy

From the repository root, replace the archived project, environment, five service IDs and public API URL in `backend/perf/remote/target.json` with the new ones. Keep the private API URL and Redis prefix aligned with the service names above. Replace both old public host references in `tools/perf/monitoring/prometheus.yml`. The load runner and sampling bridge use the target file. The two-replica archive contains historical addresses. For that experiment specifically, resolve each new replica's private IPv4 via Railway SSH, check each replica's readiness, and update the IDs and addresses in a working copy of the archived balanced-client adapter before preloading it.

```sh
target=./backend/perf/remote/target.json
perf_project=$(jq -r .projectId "$target")
perf_env=$(jq -r .environmentId "$target")
perf_api=$(jq -r .apiServiceId "$target")
perf_runner=$(jq -r .runnerServiceId "$target")
perf_web=$(jq -r .webServiceId "$target")
perf_url=$(jq -r .publicApiUrl "$target")
perf_build=$(mktemp -d)
node tools/perf/prepare.mjs "$perf_build" checkout
railway up "$perf_build" --path-as-root -p "$perf_project" -e "$perf_env" -s "$perf_api" --detach --json
railway up "$perf_build" --path-as-root -p "$perf_project" -e "$perf_env" -s "$perf_runner" --detach --json

npm ci
VITE_LTE_BASE_URL="$perf_url" VITE_DEPLOY_ENV=staging VITE_ANALYTICS_ENABLED=false VITE_WEB_PLAYTEST=true npm run build
perf_web_build=$(mktemp -d)
cp -R dist tools/perf/web/. "$perf_web_build/"
railway up "$perf_web_build" --path-as-root -p "$perf_project" -e "$perf_env" -s "$perf_web" --detach --json
```

Check that each exact returned deployment is successful. Confirm `curl -fsS "$perf_url/readyz"` returns `{"ok":true}`, the API startup log reports the chosen pool size, the runner volume is mounted, and the new performance bucket contains the synchronized content. Compare runtime quotas with [the reference checks](../../docs/lte/performance/remote/runtime-parity.json). The original web container reported a different runtime CPU limit from its configured ceiling.

## 4. Validate and measure

Install backend dependencies with `npm ci --prefix backend`. Run `npm --prefix backend run test:perf`, start [local monitoring](../../tools/perf/monitoring/README.md), then run `node tools/perf/suite.mjs smoke`. Check Grafana's API, Postgres, Redis and readiness targets. Each new run seeds its own fixtures. A small new database can behave differently from the accumulated December dataset. Record the pre-seed counts and bytes, pool size, replica count, commit and duration with each comparison.

For a repeat of the 20-connection mixed test, use `node tools/perf/railway.mjs run --scenario lte-mixed --rates 500,550,600 --seconds 60 --players 20000`. Run the score-only scenario separately. Use a longer steady run to validate any sustained planning target. The [test runbook](REMOTE.md) covers workloads, thresholds, collection, chart inputs and failure handling. Archive the new catalogued reports, per-second files and Grafana exports before retiring the replacement project.

## Replay a measured production peak

The player-ramp tools consume aggregate analytics and exercise synthetic accounts on the isolated project. From the repository root, give the baseline script a read-only ClickHouse URL in `CLICKHOUSE_URL` or the path to a local env file containing it in `ANALYTICS_ENV_FILE`. The script groups sessions inside ClickHouse and reads production API edge logs for the selected minute. It writes only minute counts and route totals. `--date` is a Yerevan calendar date. For the December 4 replay the historical cutoff was `2026-12-04T10:30:00+00:00`.

```sh
python3 tools/perf/player-peak.py --date 2026-12-04 --until 2026-12-04T10:30:00+00:00 --output /tmp/et-replay/baseline.json
```

Deploy the API and runner from the same checkout and current target file. For this workload, set the **performance API** pool to 20 and `PURCHASE_VALIDATION_BASE_URL=http://performance-runner.railway.internal:8080`. The private runner accepts only the synthetic test receipt format and simulates a successful 75-ms Google verification. The real API validates the response and performs its ordinary wallet transaction. External store services and federated identity providers are outside this measurement. Keep the service private. Start the local Grafana stack and bridge before the first stage.

```sh
python3 tools/perf/player-ramp.py /tmp/et-replay/baseline.json \
  --api-deployment "$perf_api_deployment" --runner-deployment "$perf_runner_deployment" \
  --minutes 2 --multipliers 2 5 10 20
python3 tools/perf/player-ramp-report.py /tmp/et-replay
```

Use the API and runner deployment UUIDs from the successful uploads. Re-run the same driver command to resume from the last collected stage. The driver checks the target and configuration before reuse. Use a new output folder for another experiment. The report script requires Python Plotly and can rerender from archived Grafana JSON with `--offline`. Each stage has its own synthetic event and accounts, exact per-minute route counts, normal authentication, registration and rate limits. Aggregate thresholds and per-route errors are both reported. The single load generator shares one network origin for first-time registrations. A single-origin rejection is meaningful for that client topology.
