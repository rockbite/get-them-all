"""Replay and collect each measured player tier. Rerunning the same command resumes completed tiers."""

import argparse
import base64
import hashlib
import json
import re
import subprocess
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
TARGET = json.loads((ROOT / "backend/perf/remote/target.json").read_text())
FLAGS = ["-p", TARGET["projectId"], "-e", TARGET["environmentId"]]


def railway(*args):
    return subprocess.check_output(["railway", *args], text=True)


def ssh(service, *args):
    return railway("ssh", *FLAGS, "-s", TARGET[service], "--", *args)


def live(service):
    return json.loads(
        ssh(
            service,
            "node",
            "-e",
            "console.log(JSON.stringify({deployment:process.env.RAILWAY_DEPLOYMENT_ID,pool:process.env.LTE_DB_POOL_MAX,validator:process.env.PURCHASE_VALIDATION_BASE_URL}))",
        )
    )


def save(path, r):
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(r, indent=2) + "\n")
    tmp.replace(path)


def main():
    a = argparse.ArgumentParser()
    a.add_argument("baseline", type=Path)
    a.add_argument("--minutes", type=int, default=2)
    a.add_argument("--multipliers", type=int, nargs="+", default=[2, 5, 10, 20])
    a.add_argument("--api-deployment", required=True)
    a.add_argument("--runner-deployment", required=True)
    args = a.parse_args()
    folder = args.baseline.parent
    base = json.loads(args.baseline.read_text())
    payload = base64.b64encode(
        json.dumps({k: base[k] for k in ["activePlayers", "routes"]}).encode()
    ).decode()
    config = {
        "baselineSHA256": hashlib.sha256(args.baseline.read_bytes()).hexdigest(),
        "minutes": args.minutes,
        "apiDeployment": args.api_deployment,
        "runnerDeployment": args.runner_deployment,
        "project": TARGET["projectId"],
    }
    for _ in range(36):
        state = json.loads(
            railway(
                "service",
                "list",
                "--project",
                TARGET["projectId"],
                "--environment",
                TARGET["environmentId"],
                "--json",
            )
        )
        active = {s["id"]: s for s in state}
        wanted = [
            (TARGET["apiServiceId"], args.api_deployment),
            (TARGET["runnerServiceId"], args.runner_deployment),
        ]
        if all(
            active[i]["status"] == "SUCCESS" and active[i]["deploymentId"] == d
            for i, d in wanted
        ):
            break
        if any(
            active[i]["status"] in ["FAILED", "CRASHED"]
            and active[i]["deploymentId"] == d
            for i, d in wanted
        ):
            raise RuntimeError("Deployment failed")
        time.sleep(5)
    else:
        raise RuntimeError("Exact healthy deployments not found")
    api = live("apiServiceId")
    assert (
        api["deployment"] == args.api_deployment
        and api["pool"] == "20"
        and api["validator"] == "http://performance-runner.railway.internal:8080"
    ), api
    assert live("runnerServiceId")["deployment"] == args.runner_deployment
    for m in args.multipliers:
        path = folder / f"stage-{m}x-{args.minutes}min.json"
        if path.exists():
            r = json.loads(path.read_text())
            if r["configuration"] != config:
                raise RuntimeError("Existing stage belongs to another configuration")
        else:
            receipt = path.with_suffix(".receipt")
            if receipt.exists():
                previous = json.loads(receipt.read_text())
                if previous["configuration"] != config:
                    raise RuntimeError(
                        "Prior remote run belongs to another configuration"
                    )
                rid = previous["runId"]
            else:
                output = ssh(
                    "runnerServiceId",
                    "node",
                    "--import",
                    "tsx",
                    "perf/remote/playerRamp.ts",
                    payload,
                    str(m),
                    str(args.minutes),
                )
                event = next(
                    json.loads(s)
                    for s in output.splitlines()
                    if s.startswith('{"event":"result"')
                )
                rid = event["runId"]
                save(receipt, {"runId": rid, "configuration": config})
            assert re.fullmatch("perf[a-f0-9]{12}", rid)
            r = json.loads(
                ssh(
                    "runnerServiceId",
                    "node",
                    "-e",
                    "process.stdout.write(require('fs').readFileSync('/results/player-ramp-"
                    + rid
                    + "/report.json'))",
                )
            )
            assert (
                r["runnerDeployment"] == args.runner_deployment
                and r["multiplier"] == m
                and r["minutes"] == args.minutes
            )
            r["configuration"] = config
            save(path, r)
            receipt.unlink(missing_ok=True)
        print(
            json.dumps(
                {
                    k: r[k]
                    for k in [
                        "runId",
                        "multiplier",
                        "players",
                        "planned",
                        "completed",
                        "failed",
                        "dropped",
                        "worstP95",
                        "errors",
                        "passed",
                    ]
                }
            ),
            flush=True,
        )
        unexpected = [
            (tag, s["errors"])
            for tag, s in r["routes"].items()
            if s["failed"]
            and (tag != "registration" or s["failed"] != s["statuses"].get("429", 0))
        ]
        if (
            unexpected
            or not r["checks"]["passed"]
            or r["dropped"]
            or r["worstP95"] > 4000
        ):
            raise SystemExit(f"Inspect stage before escalation: {unexpected}")


if __name__ == "__main__":
    main()
