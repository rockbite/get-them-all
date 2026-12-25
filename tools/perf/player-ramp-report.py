"""Collect local Grafana measurements and render the player ramp as offline HTML and CSV."""

import argparse
import csv
import datetime as dt
import json
import subprocess
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import urlopen

import plotly.graph_objects as go
from plotly.subplots import make_subplots

QUERIES = {
    "poolWaiters": 'et_db_pool_connections{state="waiting",environment="performance"}',
    "poolUsed": 'et_db_pool_connections{state="used",environment="performance"}',
    "walWaits": 'sum(et_perf_pg_active_sessions{event=~"WALWrite|WALSync|WalSync",environment="performance"})',
    "redisBlocked": 'redis_blocked_clients{environment="performance"}',
    "apiCPU": 'rate(process_cpu_seconds_total{job="api",environment="performance"}[45s])',
}


def collect(folder, r):
    start = dt.datetime.fromisoformat(r["startAt"]).timestamp()
    end = dt.datetime.fromisoformat(r["endAt"]).timestamp()
    result = {}
    for name, query in QUERIES.items():
        params = urlencode({"query": query, "start": start, "end": end, "step": 3})
        with urlopen(
            "http://127.0.0.1:5310/api/datasources/proxy/uid/prometheus/api/v1/query_range?"
            + params,
            timeout=15,
        ) as resp:
            obj = json.load(resp)
        if obj["status"] != "success":
            raise RuntimeError(name)
        result[name] = {"query": query, "series": obj["data"]["result"]}
    path = folder / (r["runId"] + "-grafana.json")
    path.write_text(json.dumps(result, separators=(",", ":")) + "\n")
    return result


def collect_infrastructure(folder, runs):
    target = json.loads(
        (
            Path(__file__).resolve().parents[2] / "backend/perf/remote/target.json"
        ).read_text()
    )
    start = min(dt.datetime.fromisoformat(r["startAt"]) for r in runs).replace(
        second=0, microsecond=0
    )
    end = max(dt.datetime.fromisoformat(r["endAt"]) for r in runs).replace(
        second=0, microsecond=0
    ) + dt.timedelta(minutes=1)
    query = """query($project:String!,$env:String!,$start:DateTime!,$end:DateTime!){
      metrics(projectId:$project,environmentId:$env,startDate:$start,endDate:$end,
        sampleRateSeconds:60,averagingWindowSeconds:60,groupBy:[SERVICE_ID],
        measurements:[CPU_USAGE,CPU_LIMIT,MEMORY_USAGE_GB,MEMORY_LIMIT_GB,DISK_USAGE_GB,NETWORK_RX_GB,NETWORK_TX_GB]){
        measurement tags{serviceId region} values{ts value}
      }}"""
    variables = {
        "project": target["projectId"],
        "env": target["environmentId"],
        "start": start.isoformat(),
        "end": end.isoformat(),
    }
    raw = json.loads(
        subprocess.check_output(
            ["railway", "api", query, "--variables", json.dumps(variables)], text=True
        )
    )
    if not any(m["values"] for m in raw["data"]["metrics"]):
        raise RuntimeError("Railway metrics have not arrived yet")
    (folder / "infrastructure.json").write_text(
        json.dumps(
            {"variables": variables, "windowSeconds": 60, "data": raw["data"]}, indent=2
        )
        + "\n"
    )


def main():
    p = argparse.ArgumentParser()
    p.add_argument("folder", type=Path)
    p.add_argument("--offline", action="store_true")
    a = p.parse_args()
    base = json.loads((a.folder / "baseline.json").read_text())
    runs = sorted(
        (json.loads(x.read_text()) for x in a.folder.glob("stage-*.json")),
        key=lambda x: x["multiplier"],
    )
    if not runs:
        raise SystemExit("No stages found")
    if not a.offline:
        collect_infrastructure(a.folder, runs)
    rows = []
    routes = []
    for r in runs:
        gpath = a.folder / (r["runId"] + "-grafana.json")
        series = json.loads(gpath.read_text()) if a.offline else collect(a.folder, r)
        maxima = {
            name: max(
                (
                    float(v)
                    for s in metric["series"]
                    for _, v in s["values"]
                    if v != "NaN"
                ),
                default=None,
            )
            for name, metric in series.items()
        }
        by_status = {}
        for name, s in r["routes"].items():
            routes.append(
                {
                    "multiplier": r["multiplier"],
                    "route": name,
                    "requests": s["count"],
                    "failed": s["failed"],
                    "p95Ms": s["p95Ms"],
                    "statuses": json.dumps(s["statuses"]),
                }
            )
            for status, n in s["statuses"].items():
                by_status[status] = by_status.get(status, 0) + n
        rows.append(
            dict(
                multiplier=r["multiplier"],
                players=r["players"],
                seconds=60 * r["minutes"],
                offeredRps=r["planned"] / (60 * r["minutes"]),
                successfulRps=r["successfulRps"],
                scheduled=r["planned"],
                completed=r["completed"],
                errors=r["failed"],
                drops=r["dropped"],
                http429=by_status.get("429", 0),
                http5xx=sum(n for code, n in by_status.items() if code.startswith("5")),
                worstP95ms=r["worstP95"],
                aggregatePassed=r["passed"],
                allRoutesClean=r["failed"] == r["dropped"] == 0,
                **maxima,
            )
        )
    for name, data in [("stages", rows), ("routes", routes)]:
        with (a.folder / (name + ".csv")).open("w", newline="") as f:
            w = csv.DictWriter(f, fieldnames=list(data[0]))
            w.writeheader()
            w.writerows(data)
    fig = make_subplots(
        rows=2,
        cols=2,
        subplot_titles=[
            "Offered and successful requests/s",
            "Slowest p95 (ms)",
            "HTTP 429 and 5xx responses",
            "Sampled database and Redis waits",
        ],
    )
    x = [str(r["multiplier"]) + "× · " + str(r["players"]) + " players" for r in rows]
    for row, col, keys in [
        (1, 1, ["offeredRps", "successfulRps"]),
        (1, 2, ["worstP95ms"]),
        (2, 1, ["http429", "http5xx"]),
        (2, 2, ["poolWaiters", "walWaits", "redisBlocked"]),
    ]:
        for k in keys:
            fig.add_trace(go.Bar(name=k, x=x, y=[r[k] for r in rows]), row=row, col=col)
    fig.update_layout(
        title=f"LTE player ramp · {base['activePlayers']} observed active players at 1×",
        template="plotly_white",
        height=800,
    )
    fig.write_html(a.folder / "player-ramp.html", include_plotlyjs=True)
    print(json.dumps(rows))


if __name__ == "__main__":
    main()
