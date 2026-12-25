"""Measure active session minutes from aggregate ClickHouse telemetry and fetch the matching edge mix."""

import argparse
import base64
import collections
import datetime as dt
import json
import os
import pathlib
import re
import subprocess
import urllib.parse
import urllib.request
from zoneinfo import ZoneInfo

APP = "com.rockbite.getthemout"
ZONE = ZoneInfo("Asia/Yerevan")
UTC = dt.UTC


def query(sql):
    raw = os.environ.get("CLICKHOUSE_URL")
    if not raw:
        config = pathlib.Path(os.environ["ANALYTICS_ENV_FILE"])
        raw = next(
            line.split("=", 1)[1].strip().strip('"').strip("'")
            for line in config.read_text().splitlines()
            if line.startswith("CLICKHOUSE_URL=")
        )
    url = urllib.parse.urlsplit(raw)
    endpoint = urllib.parse.urlunsplit(
        (
            url.scheme,
            url.netloc.split("@")[-1],
            "/",
            "readonly=1&max_execution_time=75",
            "",
        )
    )
    req = urllib.request.Request(endpoint, data=(sql + " FORMAT JSONEachRow").encode())
    if url.username:
        pair = (
            urllib.parse.unquote(url.username)
            + ":"
            + urllib.parse.unquote(url.password or "")
        )
        req.add_header(
            "Authorization", "Basic " + base64.b64encode(pair.encode()).decode()
        )
    with urllib.request.urlopen(req, timeout=90) as resp:
        return [json.loads(row) for row in resp if row.strip()]


def iso(time):
    return time.astimezone(UTC).isoformat(timespec="seconds").replace("+00:00", "Z")


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--date", type=dt.date.fromisoformat, required=True)
    ap.add_argument("--inspect", action="store_true")
    ap.add_argument(
        "--until",
        type=dt.datetime.fromisoformat,
        help="UTC cutoff for repeating a historical measurement",
    )
    ap.add_argument("--output", type=pathlib.Path)
    a = ap.parse_args()
    start = dt.datetime.combine(a.date, dt.time(), ZONE)
    end = min(
        start + dt.timedelta(days=1),
        dt.datetime.now(UTC).replace(second=0, microsecond=0) - dt.timedelta(minutes=5),
    )
    if a.until:
        if not a.until.tzinfo:
            ap.error("Supply a time zone with --until")
        end = min(end, a.until.replace(second=0, microsecond=0))
    lo = int(start.timestamp())
    hi = int(end.timestamp())
    if hi <= lo:
        raise SystemExit("No completed minutes for this date")
    where = f"app_id='{APP}' AND time>=toDateTime({lo}) AND time<toDateTime({hi})"
    if a.inspect:
        print(
            query(
                f"SELECT env,platform,count() AS events,uniqExact(user_id) AS users FROM source.event_proto WHERE {where} GROUP BY env,platform ORDER BY events DESC"
            )
        )
        raise SystemExit
    if not a.output:
        ap.error("--output is required")
    # Server-side aggregation only. Distinct players in the same minute are deduplicated across sessions.
    result = query(f"""
        SELECT minute,uniqExact(user_id) AS players FROM (
          SELECT user_id,arrayJoin(range(toUInt32(greatest(first,{lo})/60),
                       toUInt32(least(last,{hi}-1)/60)+1)) AS minute
          FROM (SELECT user_id,session_id,min(toUnixTimestamp(time)) AS first,max(toUnixTimestamp(time)) AS last
                FROM source.event_proto
                WHERE app_id='{APP}' AND env='prod' AND user_id!='' AND session_id!=''
                  AND time>=toDateTime({lo - 86400}) AND time<toDateTime({hi})
                GROUP BY user_id,session_id HAVING last>={lo}))
        GROUP BY minute ORDER BY players DESC,minute ASC
    """)
    if not result:
        raise RuntimeError("No measured sessions")
    peak = int(result[0]["minute"]) * 60
    peak_start = dt.datetime.fromtimestamp(peak, UTC)
    peak_end = peak_start + dt.timedelta(minutes=1)
    cfg = [
        "-p",
        "c8447ae9-3d1e-4082-b0f6-f1014bc2a705",
        "-e",
        "a45d2d31-6717-4877-ab6f-c0ce2b9c021d",
        "-s",
        "189c3245-8de9-4bd9-a29d-579df731f8a8",
    ]
    deps = json.loads(
        subprocess.check_output(
            [
                "railway",
                "deployment",
                "list",
                "--project",
                cfg[1],
                "--environment",
                cfg[3],
                "--service",
                cfg[5],
                "--limit",
                "100",
                "--json",
            ]
        )
    )
    before = sorted(
        (
            d
            for d in deps
            if d["createdAt"] < iso(peak_end) and d["status"] in ["REMOVED", "SUCCESS"]
        ),
        key=lambda d: d["createdAt"],
        reverse=True,
    )
    if not before:
        raise RuntimeError("Historical API deployment unavailable")
    routes = collections.Counter()
    seen = set()
    for d in before[:3]:
        lines = subprocess.check_output(
            [
                "railway",
                "logs",
                *cfg,
                d["id"],
                "--http",
                "--since",
                iso(peak_start),
                "--until",
                iso(peak_end),
                "--lines",
                "5000",
                "--json",
            ],
            text=True,
        ).splitlines()
        if len(lines) >= 5000:
            raise RuntimeError("HTTP log window truncated")
        for line in lines:
            r = json.loads(line)
            if r["requestId"] in seen or not (
                peak_start <= dt.datetime.fromisoformat(r["timestamp"]) < peak_end
            ):
                continue
            seen.add(r["requestId"])
            path = r["path"].split("?")[0]
            if r["method"] == "OPTIONS" or not path.startswith("/v1/"):
                continue
            path = re.sub(r"/occurrences/[^/]+", "/occurrences/:id", path)
            if path.startswith("/v1/content/"):
                path = "/v1/content/:asset"
            path = re.sub(r"^/v1/awards/[^/]+/ack$", "/v1/awards/:id/ack", path)
            if not re.fullmatch(r"/v1/(?:[a-z:-]+/)*[a-z:-]+", path):
                path = "/v1/:other"
            routes[r["method"] + " " + path] += 1
    if not routes:
        raise RuntimeError("No matching production API edge traffic")
    n = int(result[0]["players"])
    report = {
        "date": str(a.date),
        "zone": str(ZONE),
        "fromUTC": iso(start),
        "untilUTC": iso(end),
        "peakStartUTC": iso(peak_start),
        "peakEndUTC": iso(peak_end),
        "activePlayers": n,
        "playerDefinition": "Distinct production analytics users with an observed session spanning any part of the minute, from first through last recorded event. Includes a 24h lookback; no extrapolation after last event. Earliest peak minute wins ties.",
        "minuteCounts": [
            {"epochMinute": int(r["minute"]), "players": int(r["players"])}
            for r in sorted(result, key=lambda x: x["minute"])
        ],
        "requests": sum(routes.values()),
        "routes": dict(routes.most_common()),
        "excluded": "OPTIONS and non-/v1 routes",
    }
    a.output.parent.mkdir(parents=True, exist_ok=True)
    a.output.write_text(json.dumps(report, indent=2) + "\n")
    print(
        json.dumps(
            {
                k: v
                for k, v in report.items()
                if k not in ("minuteCounts", "playerDefinition")
            }
        )
    )
