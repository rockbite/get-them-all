"""Freeze the checkout, execute calibration offline, and export a reversible patch."""
import argparse
import difflib
import fcntl
import hashlib
import json
import math
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[3]
BOOK = Path("src/game/data/crowd-wheel-prices.json")
PLAN = Path("tools/sim/campaign-door-plan.json")
INPUTS = ["src", "tools/sim", "vendor/lte-runner/src", "config/app.json",
          "assets/runtime/managers/field-cards.json", "assets/runtime/managers/celebration.json",
          "assets/source/managers/field-idle.json", "config/android-ads.json", "public/assets/generated/manifest.json",
          "docs/eatventure-plan/campaign-door-replays.csv", "package.json", "package-lock.json", "tsconfig.json"]


def arguments():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--out", type=Path, required=True, help="new run directory outside the repository")
    action = p.add_mutually_exclusive_group()
    action.add_argument("--apply", action="store_true", help="apply an already verified proposal to its exact input checkout")
    action.add_argument("--restore", action="store_true", help="reverse that proposal, checking the current book and plan")
    action.add_argument("--resume", action="store_true", help="continue the frozen run with its original parameters")
    p.add_argument("--target-percent", type=float, help="signed percentage above the selected reference")
    p.add_argument("--reference", choices=["capacity", "traffic"], default="capacity")
    p.add_argument("--prices", choices=["keep", "refit"], default="keep")
    p.add_argument("--city", type=int)
    p.add_argument("--level", type=int)
    p.add_argument("--radius", type=int, default=1, help="search +/- this many native ranks per drive part")
    p.add_argument("--tolerance", type=float, default=3, help="allowed error in percentage points")
    p.add_argument("--warm", type=int, help="warm-up seconds (default at least 80, using longer archived venue windows)")
    p.add_argument("--seconds", type=int, help="measurement seconds (default at least 50, using longer archived venue windows)")
    p.add_argument("--seed", type=int, default=1977)
    p.add_argument("--workers", type=int, default=2)
    p.add_argument("--max-fill-loss", type=float, default=.05, help="permitted drop in carrying-floor occupancy, 0..1")
    p.add_argument("--min-fill", type=float, default=0, help="minimum mean carrying-side occupancy (0..1)")
    p.add_argument("--min-paid-share", type=float, default=0, help="minimum share of actual arrivals served (0..1)")
    p.add_argument("--min-supply-share", type=float, default=0, help="minimum share of scheduled arrivals released (0..1)")
    args = p.parse_args()
    if args.resume or args.apply or args.restore:
        if any(a.split("=")[0] not in ("--resume", "--apply", "--restore", "--out") for a in sys.argv[1:] if a.startswith("--")):
            p.error("this action uses the original run parameters")
    elif args.target_percent is None or not math.isfinite(args.target_percent) or args.target_percent <= -100:
        p.error("--target-percent must be finite and greater than -100")
    if (not 0 <= args.radius <= 12 or not 0 <= args.tolerance <= 100 or (args.seconds is not None and args.seconds < 1) or (args.warm is not None and args.warm < 0)
            or not 1 <= args.workers <= 32 or not 0 <= args.seed <= 4294967295
            or any(not 0 <= x <= 1 for x in (args.min_fill, args.min_paid_share, args.min_supply_share, args.max_fill_loss))):
        p.error("invalid search range, replay duration, worker count, seed, or acceptance threshold")
    return args


def digest(paths, base):
    h = hashlib.sha256()
    for path in sorted(paths):
        if path.is_file():
            h.update(str(path.relative_to(base)).encode() + b"\0")
            h.update(hashlib.sha256(path.read_bytes()).digest())
    return h.hexdigest()


def freeze(out, options):
    with tempfile.TemporaryDirectory(dir=out) as tmp:
        stage = Path(tmp)
        for name in INPUTS:
            src, dst = ROOT / name, stage / name
            dst.parent.mkdir(parents=True, exist_ok=True)
            if src.is_dir():
                shutil.copytree(src, dst, ignore=shutil.ignore_patterns("__pycache__"))
            else:
                shutil.copy2(src, dst)
        source_hash = digest(stage.rglob("*"), stage)
        (stage / "node_modules").symlink_to(ROOT / "node_modules", target_is_directory=True)
        manifest = dict(options=options, sha256=source_hash,
                        commit=subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT, text=True).strip(),
                        node=subprocess.check_output(["node", "-v"], text=True).strip())
        (stage / "run.json").write_text(json.dumps(manifest, indent=2))
        stage.rename(out / "baseline")


def patch_text(baseline, proposal):
    lines = []
    for name in [PLAN, BOOK]:
        old, new = baseline / name, proposal / name
        before = old.read_text().splitlines(True) if old.exists() else []
        lines.extend(difflib.unified_diff(before, new.read_text().splitlines(True),
                     fromfile="a/" + str(name) if old.exists() else "/dev/null", tofile="b/" + str(name)))
    return "".join(lines)


def main():
    args = arguments()
    out = args.out.resolve()
    if out == ROOT or ROOT in out.parents or out in ROOT.parents:
        raise ValueError("--out must be outside the repository")
    fresh = not (args.resume or args.apply or args.restore)
    if fresh:
        out.mkdir(parents=True, exist_ok=False)
    with (out / ".lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        opts = {k: v for k, v in vars(args).items() if k not in ("resume", "out", "apply", "restore")}
        if fresh:
            freeze(out, opts)
        baseline = out / "baseline"
        manifest = json.loads((baseline / "run.json").read_text())
        # The manifest and shared installed dependencies are outside the input hash.
        files = (p for p in baseline.rglob("*") if p != baseline / "run.json")
        if digest(files, baseline) != manifest["sha256"]:
            raise ValueError("frozen inputs changed; start a new run")
        if args.apply or args.restore:
            result = json.loads((out / "summary.json").read_text())
            proposal = out / "proposal"
            patch = (out / "proposal.patch").read_bytes()
            if (result["status"] != "verified" or hashlib.sha256(patch).hexdigest() != result["patchSha256"]
                    or patch != patch_text(baseline, proposal).encode()):
                raise ValueError("verified proposal does not match its recorded patch")
            if args.apply:
                # Compare the whole measured input set, including new source files.
                paths = (p for name in INPUTS for p in
                         ((ROOT / name).rglob("*") if (ROOT / name).is_dir() else [ROOT / name])
                         if "__pycache__" not in p.parts)
                if digest(paths, ROOT) != manifest["sha256"]:
                    raise ValueError("checkout inputs changed since measurement; start a new run")
            else:
                for name in (BOOK, PLAN):
                    if not (ROOT / name).is_file() or (ROOT / name).read_bytes() != (proposal / name).read_bytes():
                        raise ValueError(f"current {name} differs from the proposal; restore would overwrite edits")
            if patch:
                command = ["git", "apply", *(["--reverse"] if args.restore else [])]
                subprocess.run([*command, "--check", "-"], cwd=ROOT, input=patch, check=True)
                subprocess.run([*command, "-"], cwd=ROOT, input=patch, check=True)
            print("Restored the baseline." if args.restore else "Applied the verified door proposal.")
            return
        if subprocess.check_output(["node", "-v"], text=True).strip() != manifest["node"]:
            raise ValueError("resume with the recorded Node version")
        work = out / "proposal"
        if not work.exists():
            with tempfile.TemporaryDirectory(dir=out) as tmp:
                candidate = Path(tmp) / "copy"
                shutil.copytree(baseline, candidate, symlinks=True)
                candidate.rename(work)
        if (ROOT / "package-lock.json").read_bytes() != (baseline / "package-lock.json").read_bytes():
            raise ValueError("installed dependency lock changed; start a new run")
        def other_inputs(folder):
            return digest((p for p in folder.rglob("*") if p.relative_to(folder) not in (BOOK, PLAN)), folder)
        if work.is_symlink() or other_inputs(work) != other_inputs(baseline):
            raise ValueError("proposal source was edited; start a new run")
        for name in (BOOK, PLAN):
            if (baseline / name).exists():
                shutil.copy2(baseline / name, work / name)
            else:
                (work / name).unlink(missing_ok=True)
        (out / "proposal.patch").unlink(missing_ok=True)
        print(f"Frozen campaign {manifest['commit'][:10]} ({manifest['sha256'][:12]}). Results in {out}", flush=True)
        (out / "summary.json").write_text(json.dumps({"status": "running"}))
        with (out / "suite.stderr").open("w") as stderr:
            child = subprocess.run(["node", "--import", "tsx", "tools/sim/door-suite/suite.ts", str(out)],
                                   cwd=work, stderr=stderr)
        if child.returncode:
            result = json.loads((out / "summary.json").read_text())
            if result.get("status") != "failed":
                result.update(status="failed", error=(out / "suite.stderr").read_text().strip())
                (out / "summary.json").write_text(json.dumps(result, indent=2) + "\n")
            raise ValueError(result["error"])
        patch = patch_text(baseline, work).encode()
        (out / "proposal.patch").write_bytes(patch)
        result = json.loads((out / "summary.json").read_text())
        result["patchSha256"] = hashlib.sha256(patch).hexdigest()
        (out / "summary.json").write_text(json.dumps(result, indent=2) + "\n")
        print(f"Verified proposal: {out / 'proposal.patch'}", flush=True)


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, subprocess.CalledProcessError) as error:
        sys.exit(str(error))
