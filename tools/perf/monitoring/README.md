# Local Grafana for the Railway performance backend

Open [the capacity dashboard](http://localhost:5310/d/et-perf-capacity) on the Mac running Docker. Grafana and Prometheus use dedicated Docker volumes and bind to localhost on ports 5310 and 5311. Prometheus scrapes the performance API over HTTPS with the performance-only METRICS_TOKEN in ~/.local/share/et-perf-monitor/metrics-token (mode 0600). The API refreshes its metrics snapshot every 15 seconds.

The bridge runs on the Mac and opens Railway SSH to the fixed performance runner. Its sampler queries PostgreSQL system views and Redis INFO every three seconds. It sends aggregate numbers to a private Compose endpoint. The endpoint returns HTTP 503 if a sample is over 12 seconds old. The database dashboards use the performance database name lte_perf. The bridge supplies the metrics used by those dashboards and samples WAL and row-lock waits. Local Docker must be running and the Railway CLI authenticated for the bridge to reconnect.

To restart from the repository root with the existing performance token:

~~~sh
python3 tools/perf/monitoring/dashboard.py
mkdir -p ~/.local/share/et-perf-monitor/samples
docker compose -f tools/perf/monitoring/compose.yml up -d --build
# Run in its own terminal only if the existing bridge is stopped.
python3 tools/perf/monitoring/bridge.py
~~~

After running a workload through tools/perf/railway.mjs, run python3 tools/perf/monitoring/capture.py RUN_ID. This queries the local Grafana datasource over the recorded phase windows and saves the series, queries and summary next to the original report. The overlapping 30–45 second rate windows can include preceding traffic. Pool gauges are point samples. A zero sample does not exclude shorter waits between observations.

To stop local monitoring, stop the bridge and run docker compose -f tools/perf/monitoring/compose.yml down. The named data volumes survive this command.
