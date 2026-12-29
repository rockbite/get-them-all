# Initial multi-wheel research rubric

**Scope correction:** mandatory interleaving of human groups below was an experimental screening criterion, stricter than the user requested. The final acceptance is documented in `FINAL-AUDIT.md`: a serial human-group solution is acceptable when it still requires multi-wheel hazard circulation, occupied receiver reuse, and delayed consequences. This file preserves the initial investigation rubric.

The previous revision passed its safety and bypass checks but still contained only one local quarantine decision. That was insufficient for the user's difficulty target. Adding wheels or extending a replay is not enough.

## Required planning structure

1. **Five interacting wheels.** Four is acceptable only if the dependency is as strong. A wheel must change another wheel's available choices; an empty transit wheel does not count as extra puzzle depth.
2. **Forced receiver reuse.** At least one wheel receives different survivor groups through different transfers, and its retained occupancy makes the later transfer different from the first. Eight or twelve survivors are available; four-survivor save compatibility is not a design constraint for this exploration.
3. **Occupied buffer.** A survivor group or hazard remains deliberately parked while the player performs meaningful work on at least two other wheels. The parked state must later constrain a required transfer.
4. **A delayed consequence.** Provide two plausible, initially safe choices at one decision point. The inferior choice must cause a real loss or a restricted unsolvable state at least two completed handoffs later. Immediate collision alone demonstrates a local rule, not planning depth.
5. **Test group-at-a-time alternatives.** Attempt to rescue each starting group completely before moving the next, in every source order. Inspect the winning preparation, not merely its existence. A serial human-group solution can still require deep planning if hazards and occupied buffers must be transferred and reused across several wheels. Reject only when the alternative reduces the board to independent local preparation followed by a routine pipeline.
6. **Shared constraints survive shortcuts.** Preclearing every hazard, dumping hazards into an unused wheel, merging all survivors, reversing half-turns, and fast continuous spins must not erase the intended dependency. Alternative thoughtful solutions remain welcome.

## Fairness and readability

- Initial idle is safe for at least 120 seconds.
- A correct plan works at slow and fast input rates and at 30/60/120 Hz.
- Safe planning states tolerate long pauses. Any required active handoff window is broad and demonstrated separately from the planning dependency.
- Geometry and visible occupants explain why an early decision matters. Do not depend on hidden species routing, actor tags, arbitrary locks, or a scripted timer.
- Failure must be attributable to a decision the player could understand. A longer obscure sequence is not harder in the useful sense.

## Candidate evidence to provide

- Layout JSON and a real-input replay.
- Group identities by their initial actor positions, not labels that change routing.
- A short dependency description: "parking group X in wheel B leaves pocket Y unavailable when group Z returns from D."
- Two successful interleaved transfers showing the receiver being reused with different occupancy.
- One tempting safe prefix and the later consequential divergence.
- Results from group-at-a-time policies, preclear-all-hazards policies, turn reversal, fast passing and long settling.

For a claimed deadlock, a single failed continuation is insufficient. Either demonstrate an unavoidable physical block, or report a bounded action search and label it as bounded evidence. Do not describe a search limit as proof of impossibility.

## What the existing tools establish

`tools/puzzles/model.ts` uses four world-facing pockets, fixed twelve people, south-only departure and a directed tree. `solver.ts` finds a shortest quarter-turn solution only in that abstraction. Its random-rollout score rewards length, explored states and immediate rejected moves; it does not measure delayed consequences or forced interleaving.

Those tools cannot certify an explicit multi-outlet return loop or a 45° sealed position. Such candidates must be evaluated with the production `RescuePuzzle` and ordinary drag playback. Bounded discrete searches can propose plans, but continuous traffic is the acceptance authority.

## Useful nonlocal structures

**Two loops sharing a router.** Five wheels A/B/C/D/E; A and B feed C through different mouths. C can send passengers to D or E. E returns to A; D can return to B or send survivors to the exit. Clearing D can occupy B's future receiving pocket, so B's people must be staged through C/E/A first. That occupied buffer then constrains A's own group. Every route remains species-neutral.

**Exit is also a return junction.** A hazard can be diverted safely only into an upstream wheel that is needed later. The player must arrange its receiving compartment before that diversion; simply emptying the exit is not sufficient.

**Capacity creates interleaving.** More than four survivors share the router, with safe staging pockets already partly occupied. Receiving one group changes which buffer is available for the other. Use actual capacity and persistent occupancy, not a new lock rule.

Avoid three independent instances of the previous two-wheel quarantine. Local correctness repeated three times is still local reasoning.

## Interpretation of group-order search

The group-order audit is a diagnostic, not an extra user requirement. The user asked for several handoffs of planning across four or five wheels; mathematically mandatory interleaving of human groups would be a stronger standard. In seed53, the serial C-first alternative still transfers hazards B→C and D→E→C→D while people move C→D→E. Clearing D temporarily contaminates the exit E, which must be cleared back into C before people enter. That alternate solution preserves the requested nonlocal reasoning even though other human groups remain in their source wheels.

## Original level 10 benchmark

The existing level 10 uses six wheels, twelve survivors, multiple preloaded human and zombie compartments, and three return loops. The exit wheel also sends traffic upstream. Its 21-turn witness illustrates shared occupied buffers and route reuse. Neither its move count nor one unsafe swapped pair alone proves planning depth; inspect the state transitions that cause those constraints.

No production changes are part of this audit.
