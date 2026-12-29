# Independent review of Puzzle 14

The final candidate has exactly one linked pair, A/B, with C/D/E independent. The paired wheels are adjacent at the top, which makes their relationship visually immediate. All three starting human groups interact with that pair, so the new rule cannot be ignored while an easier independent group is rescued. E begins obstructed by zombies, preventing an effortless exit sweep.

A fresh settled-occupancy BFS using the level16 review harness adapted to data-authored pairs reproduced the level14 claims: first rescue requires nine quarter-turns, and a complete rescue requires nineteen. The first-rescue and shortest complete routes both replay correctly in production RescuePuzzle. Omitting A/B, C, D or E exhausts the reachable graph without a full rescue; none of these controls is decorative.

This is a demanding introduction to one relationship, rather than an easy introductory level. Its lower independent doors let the player separate the receiving-door tasks from the one coupled decision, while the upper pair must reverse and exchange occupants through C. The constraints teach why every paired turn requires inspecting both wheels. No accidental short full-rescue route was found; the 19-turn lower bound is limited to settled quarter-turn occupancy states and is not a proof about every possible continuous gesture.

Evidence: `level14-independent-audit.json` and `level14-independent-log.txt`. Other agent folders and production files were read-only throughout this review.
