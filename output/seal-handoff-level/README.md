# Seal & Handoff — five-wheel challenge

Play the new board locally at **http://127.0.0.1:5194/?puzzle=12&webgl&revision=4**. Port 5194 serves an isolated debug build so concurrent work cannot reload an attempt. The normal development entry is **http://127.0.0.1:5193/?puzzle=12&webgl**. Both direct entries use temporary in-memory progress and restart fresh on reload.

The selected level has **five wheels, twelve survivors, twelve zombies, and three return loops**. The current portrait layout uses two wheel columns plus one return-lane column. Its total width is 18.7 world units, down from 25.7; the unchanged camera consequently shows larger doors. Two survivor groups start in A and one in C. Hazard groups occupy B and D. A–E refer to wheel indices 0–4 in the data; no character-specific routing, new controls or timer was added.

```mermaid
flowchart LR
  A["A · source / later quarantine"] --> B["B · occupied receiver"]
  B --> C["C · shared junction"]
  C --> A
  C --> D["D · return junction"]
  D --> A
  D --> E["E · exit / return"]
  E --> C
  E --> Exit
```

## What makes the plan matter

C initially contains survivors in the receiving compartment B needs for a hazard transfer. Those survivors must be staged separately before B can be cleared. B then receives A's two groups in different compartments. Emptying A creates space for hazards returned through C and later from D. The same receivers are reused with different occupants, and capacity prevents simply merging all three survivor groups into one compartment.

An early source turn can look safe and stay safe through several subsequent handoffs, yet leave people in the compartment needed by D's later return. The tested wrong continuation loses a survivor only after several intervening handoffs. The consequence comes from the occupied route, not a countdown.

The reference solution contains 19 quarter-turns and takes about 79 seconds with short walking pauses. A settled count model found a 19-turn minimum, but this is not a claim about arbitrary continuous player inputs. More than one thoughtful solution works. In particular, rescuing C's group first still requires hazards to circulate through four wheels, temporarily use the exit wheel, and return to the shared junction before that first rescue. Human-group interleaving is optional; multi-wheel route preparation remains necessary in that observed alternative.

## Selected files and verification

- Live catalog: `src/game/data/minigames.json`, Puzzle 12.
- Recorded input: `tools/puzzles/timed-solutions.json`, Puzzle 12.
- Current compact geometry: `revision-04/design-a/candidate.json`. It preserves the routes, ports, occupants and inputs of `revision-03/design-b/final-plan.json`.
- Geometry and framing audit: `revision-04/critic/README.md`.
- Independent dependency and shortcut audit: `revision-03/critic/FINAL-AUDIT.md` and `final-audit.json`.
- Current integration and actual-input acceptance: `revision-04/README.md` and `browser-results.json`.
- The wider five-wheel version’s original difficulty acceptance remains in `revision-03/acceptance.md`.

The real simulator rescues all twelve at 30/60/120 Hz and 0.7/1.2/2.25 rad/s. It also succeeds after 120 seconds of initial idle and with 60-second pauses after every correct turn. Three wrong-turn plans produce delayed losses; the two source-turn cases exercise the same evacuation mistake. Bounded omission and fixed-direction sweep probes found no full rescue. This is targeted evidence, not a proof of a unique solution or of human difficulty.

## Progression and earlier revisions

The hard board is Puzzle 12. The earlier four-survivor Puzzle 11 remains unchanged because replacing its maximum reward would invalidate existing completed saves. Existing progress opens Puzzle 12 normally after Puzzle 11; the direct review link bypasses this only in temporary memory. The new full rescue awards twelve gems, with the usual improvement-only settlement and population accounting.

Original puzzles 1–10 are unchanged. `revision-01` and `revision-02` retain the earlier timing demonstration and two-wheel quarantine board. `revision-03/design-a` contains unselected research variants. Old root screenshots and measurements describe earlier versions; the five-wheel evidence is under `revision-03`.
