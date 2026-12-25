"""Extract the rank-to-time clock from one complete purchase trace produced by tools/sim."""
import argparse
import csv
import json
import math
from pathlib import Path
import re

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("trace", type=Path)
parser.add_argument("--level", required=True, type=int, choices=range(1, 8))
parser.add_argument("--player", default="No ads")
args = parser.parse_args()
root = Path(__file__).resolve().parents[2]
spec = json.loads((root / f"src/game/data/levels/level-{args.level}.json").read_text())
ranks = {s["id"].upper(): int(i == 0) for i, s in enumerate(spec["stations"])}
cap = spec["maxStationLevel"]
anchors = [{"purchasedRanks": 0, "seconds": 0.0}]
previous = 0.0
with args.trace.open(newline="") as stream:
    for row in csv.DictReader(stream):
        if row["player"] != args.player:
            continue
        t = float(row["time (seconds)"])
        if not math.isfinite(t) or t < previous:
            raise ValueError("Times for the selected player must be finite and chronological")
        previous = t
        opened = re.fullmatch(r"Open Station (\w+)", row["purchase"])
        ranked = re.fullmatch(r"Station (\w+) level (\d+)(?:: .* star)?", row["purchase"])
        if not opened and not ranked:
            continue
        station, rank = (opened[1], 1) if opened else (ranked[1], int(ranked[2]))
        if station not in ranks or rank != ranks[station] + 1 or rank > cap:
            raise ValueError(f"Inconsistent station purchase at {t}s: {row['purchase']}")
        ranks[station] = rank
        anchors.append({"purchasedRanks": sum(ranks.values()) - 1, "seconds": t})
if any(rank != cap for rank in ranks.values()) or anchors[-1]["seconds"] <= 0:
    raise SystemExit("Incomplete purchase trace. A finish-time calibration cannot be inferred.")
print(json.dumps({"trace": str(args.trace), "player": args.player, "level": args.level,
                  "rankTimeAnchors": anchors}, indent=2))
