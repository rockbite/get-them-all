"""Render archived load runs to offline HTML. Install plotly, then pass output.html and run IDs."""
import argparse
import csv
import html
import json
from datetime import datetime, timezone
from pathlib import Path

import plotly.graph_objects as go
import plotly.io as pio
from plotly.subplots import make_subplots

root = Path(__file__).resolve().parents[2]
archive = root / "docs/lte/performance/remote"
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("output", type=Path)
parser.add_argument("run_ids", nargs="+")
parser.add_argument("--findings", type=Path, help="Optional JSON array of findings for this report")
args = parser.parse_args()
output = args.output
findings = json.loads(args.findings.read_text()) if args.findings else []
interpretation = "<ul>" + "".join("<li>" + html.escape(f) + "</li>" for f in findings) + "</ul>" if findings else ""
sections = []
mixed = []
links = []
colors = ["#147a73", "#335cc0", "#b04b22", "#855192", "#516077", "#729530", "#b93766"]
for run_id in args.run_ids:
    folder = archive / run_id
    report = json.loads((folder / "report.json").read_text())
    phases = report["phases"]
    if not phases:
        continue
    options = report["options"]
    if options["scenario"] == "lte-mixed":
        mixed.extend(phases)
    links.append(f'<a href="#{html.escape(run_id)}">{html.escape(options["scenario"])} · {phases[0]["rate"]}–{phases[-1]["rate"]}/s</a>')
    fig = make_subplots(rows=3, cols=2, vertical_spacing=.14, horizontal_spacing=.13,
                        subplot_titles=["Offered and completed work", "95th percentile latency by route",
                                        "CPU usage over time", "Active database sessions by wait type",
                                        "Concurrent operations during each stage", "Dropped arrivals per interval"])
    rates = [str(p["rate"]) for p in phases]
    fig.add_trace(go.Bar(x=rates, y=[p["rate"] for p in phases], name="Offered", marker_color="#c9d6de"), 1, 1)
    fig.add_trace(go.Bar(x=rates, y=[p["operationsPerSecond"] for p in phases], name="Completed", marker_color=colors[0]), 1, 1)
    for i, route in enumerate(sorted(set.union(*(set(p["routes"]) for p in phases)))):
        fig.add_trace(go.Scatter(x=rates, y=[p["routes"].get(route, {}).get("p95Ms") for p in phases],
                                 mode="lines+markers", name=route, line_color=colors[i % len(colors)]), 1, 2)
    fig.add_hline(y=options["p95Ms"], line_dash="dot", line_color="#a94a30", row=1, col=2)
    target = report["target"]
    with (folder / "infrastructure.csv").open() as f:
        samples = list(csv.DictReader(f))
    for i, svc in enumerate(["api", "postgres", "redis", "runner"]):
        pts = sorted((int(float(s["timestampUnixSeconds"])), float(s["value"])) for s in samples
                     if s["measurement"] == "CPU_USAGE" and s["serviceId"] == target[svc + "ServiceId"])
        fig.add_trace(go.Scatter(x=[datetime.fromtimestamp(t, timezone.utc) for t, _ in pts], y=[v for _, v in pts],
                                 name=svc.upper(), mode="lines+markers", line_color=colors[i]), 2, 1)
    for i, wait in enumerate(sorted({w for p in phases for w in p["resources"]["database"]["activeWaitSamples"]})):
        dbs = [p["resources"]["database"] for p in phases]
        fig.add_trace(go.Bar(x=rates, y=[db["activeWaitSamples"].get(wait, 0) / max(1, db["samples"]) for db in dbs],
                             name=wait, marker_color=colors[i % len(colors)]), 2, 2)
    fig.update_xaxes(title_text="Offered operations/s", type="category", row=1, col=1)
    fig.update_xaxes(title_text="Offered operations/s", type="category", row=1, col=2)
    fig.update_xaxes(title_text="UTC · 60-second samples", row=2, col=1)
    fig.update_xaxes(title_text="Offered operations/s", type="category", row=2, col=2)
    intervals = [json.loads(line) for line in (folder / "requests-timeseries.jsonl").read_text().splitlines()]
    for index, phase in enumerate(phases):
        points = [row for row in intervals if row["phase"] == index]
        start = datetime.fromisoformat(phase["startedAt"])
        elapsed = [(datetime.fromisoformat(row["timestamp"]) - start).total_seconds() for row in points]
        for col, field in [(1, "inflight"), (2, "dropped")]:
            fig.add_trace(go.Scatter(x=elapsed, y=[row[field] for row in points], name=f"{phase['rate']} ops/s",
                                     mode="lines", legendgroup=f"stage{index}", showlegend=col == 1,
                                     line_color=colors[index % len(colors)]), 3, col)
            fig.update_xaxes(title_text="Seconds into stage", row=3, col=col)
    fig.add_hline(y=options["maxInflight"], line_dash="dot", line_color="#a94a30", row=3, col=1)
    for row, col, title in [(1, 1, "Operations/s"), (1, 2, "Milliseconds"), (2, 1, "vCPU"), (2, 2, "Mean sessions")]:
        fig.update_yaxes(title_text=title, rangemode="tozero", row=row, col=col)
    fig.update_layout(template="plotly_white", height=980, margin=dict(l=65, r=20, b=45, t=45),
                      font_family="system-ui", legend=dict(orientation="h", y=-.10), hovermode="closest")
    body = pio.to_html(fig, full_html=False, include_plotlyjs=True if not sections else False,
                       config={"responsive": True, "displaylogo": False})
    rows = []
    for p in phases:
        rows.append("<tr>" + "".join(f"<td>{v}</td>" for v in [
            p["rate"], round(p["operationsPerSecond"], 1), p["failures"], p["dropped"], p["scheduledP95Ms"],
            max(r["p95Ms"] for r in p["routes"].values()), "Pass" if p["passed"] else "Fail"]) + "</tr>")
    sections.append(f'<section id="{html.escape(run_id)}"><h2>{html.escape(options["scenario"])}</h2><p>{options["players"]:,} synthetic players · {options["seconds"]} seconds per stage · {run_id}</p>' +
                    '<table><tr><th>Offered/s</th><th>Completed/s</th><th>Failures</th><th>Drops</th><th>Operation p95, ms</th><th>Worst route p95, ms</th><th>Stage</th></tr>' +
                    "".join(rows) + "</table>" + body + "</section>")
passed = max((p["rate"] for p in mixed if p["passed"]), default=None)
failed = min((p["rate"] for p in mixed if not p["passed"]), default=None)
capacity = f'<p><strong>Highest passing mixed load</strong> &nbsp; {passed or "—"} ops/s &emsp; <strong>Lowest failing mixed load</strong> &nbsp; {failed or "—"} ops/s</p>' if mixed else ""
navigation = "<nav>" + " &nbsp; · &nbsp; ".join(links) + "</nav>"
output.write_text('<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>LTE capacity report</title><style>body{background:#f1f5f6;color:#152934;font:16px system-ui;margin:auto;padding:3vw;max-width:1400px}section{background:white;border-radius:12px;padding:2vw;margin:1.5rem 0;overflow:auto}h1{font-size:2.7rem}p{color:#435866}table{border-collapse:collapse}td,th{padding:.55rem .85rem;text-align:right;border-bottom:1px solid #dbe4e8}th{font-size:.86rem}</style><h1>LTE capacity report</h1><p>Private network · 1,000 ms p95 limit · 1% operation error budget · zero dropped arrivals. CPU samples span whole minutes and can include cooldown. Database CPU denotes an active session with no reported wait.</p>' + capacity + interpretation + navigation + "".join(sections) + "</html>")
