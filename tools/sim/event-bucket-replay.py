"""Replay event joins in timestamp order. Defaults to the first production Flash Freeze."""

import argparse
import json
from collections import deque
from datetime import datetime
from pathlib import Path


HOUR_MS = 3_600_000
FIXTURE = Path(__file__).with_name("flash-freeze-joins.json")


def replay(joins, duration, target, window_hours, minimum):
    """Each decision sees only earlier joins in the trailing window. No player moves."""
    recent = deque()
    sizes = []
    decisions = []
    window = window_hours * HOUR_MS
    for index, now in enumerate(joins):
        while recent and recent[0] < now - window:
            recent.popleft()
        if not sizes:
            sizes.append(0)
        if sizes[-1] >= target:
            observed = min(window, now)
            remaining = duration - now
            # Include the current entrant as one confirmed seat in the prospective board.
            projected = 1 + len(recent) * remaining / observed if observed else 1
            open_new = projected >= minimum
            # Log the first overflow and any later opening, without repeating identical decisions.
            if open_new or sizes[-1] == target:
                decisions.append((index + 1, remaining / HOUR_MS, len(recent), projected, open_new))
            if open_new:
                sizes.append(0)
        sizes[-1] += 1
        recent.append(now)
    return sizes, decisions


def load_joins(path):
    data = json.loads(path.read_text())
    start, end = (datetime.fromisoformat(data[key].replace("Z", "+00:00"))
                  for key in ("startsAt", "endsAt"))
    duration = round((end - start).total_seconds() * 1000)
    buckets = data["joinOffsetsMsByBucket"]
    joins = sorted(t for bucket in buckets for t in bucket)
    if duration <= 0 or any(type(t) is not int or not 0 <= t < duration for t in joins):
        raise ValueError("Expected millisecond offsets inside the event window")
    return data["occurrence"], duration, joins, [len(bucket) for bucket in buckets]


def positive_int(value):
    number = int(value)
    if number < 1:
        raise argparse.ArgumentTypeError("expected a positive integer")
    return number


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", type=Path, default=FIXTURE,
                        help="JSON with occurrence, startsAt, endsAt and joinOffsetsMsByBucket")
    parser.add_argument("--target", type=positive_int, default=180,
                        help="start considering a new board once the current one reaches this size")
    parser.add_argument("--window-hours", type=positive_int, default=3)
    parser.add_argument("--minimum", type=positive_int, default=50,
                        help="minimum forecast size of a new board, including its first entrant")
    args = parser.parse_args()
    occurrence, duration, joins, actual = load_joins(args.input)
    sizes, decisions = replay(joins, duration, args.target, args.window_hours, args.minimum)
    print(f"{occurrence} | {len(joins)} joins | target {args.target} | "
          f"lookback {args.window_hours}h | minimum forecast {args.minimum}")
    print("Production:", actual)
    print("Replay:    ", sizes)
    for entrant, hours_left, recent, projected, open_new in decisions:
        action = "open next board" if open_new else "keep current board"
        print(f"Join {entrant}: {hours_left:.2f}h left, {recent} recent joins, "
              f"projected field {projected:.1f} -> {action}")


if __name__ == "__main__":
    main()
