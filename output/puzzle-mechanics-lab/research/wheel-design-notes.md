# Wheel-door concept revision — editorial design notes

25 December 2026. This is an exploration record for the wheel-only revision. The final teaching-board descriptions live in `src/concepts.json`; some ideas below were narrowed during scenario authoring (notably the ratchet and rendezvous). These notes are not production implementation or a claim that every exploratory scenario is playable.

## Non-negotiable interaction contract

Every teaching board must contain actual four-compartment wheel doors. The player selects a wheel, turns it clockwise or counterclockwise, and stops. The occupants remain in their compartments and travel around with the blades. Real mouth alignment allows entry and exit during a turn; a completed quarter-turn is not a magic trigger. A stopped wheel remains at its current angle. Walls and blades continue separating people and zombies.

There must be no independently clickable key, beacon, bridge, plate, switch, elevator or other substitute mechanic. A proposed secondary effect must follow from wheel angle, wheel movement, wheel occupancy or a clearly visible mechanical connection. Pause, stepping and undo are review controls, not additional in-world powers.

Do not present rotating an occupied compartment as an innovation: the current game already does that. The innovation must change the decision about the rotation's timing, side effects, commitment, resource use or relationship to another wheel.

## Proposed portfolio

### 1. Seal & Handoff (`handoff`)

- **New question:** Which wheel must remain closed while the next transfer finishes?
- **Core:** A donor and receiver share a corridor with a zombie approach. A deliberate intermediate angle puts a blade across the donor mouth while the receiver clears the exposed corridor. The same four pockets remain usable; the player stops before finishing the rotation rather than treating only settled quarter-turns as meaningful states.
- **Wrong attempt:** Complete the next donor turn immediately. Its mouth reopens before the trailing survivors are inside the receiver, giving the zombie access to their room.
- **Correct plan:** Move the required group, stop the donor in the visibly closed interval, let the receiver finish admission, then complete the donor turn.
- **Beginner:** One visible group, one corridor, generous closed interval.
- **Intermediate:** The useful stopping angle differs from the obvious destination angle; a trailing group is still entering.
- **Advanced:** Two handoffs share the same temporary shelter; choose which group takes the shelter first.
- **Combinations:** Occupancy Clutch; Moving Danger.
- **Scope/potential:** Low–medium scope; useful teaching bridge toward real synchronization. It deepens an existing affordance rather than adding a new rule.
- **Risk:** If the closed interval is narrow, this becomes a dexterity test. Show mouth exposure and offer pause/step; do not increase speed.

### 2. Counter-Rotation (`gears`)

- **New question:** What unwanted move will this useful move cause elsewhere?
- **Core:** A visible gear or belt couples two familiar wheels. Turning A carries its occupants clockwise while B carries its occupants counterclockwise. Both retain four pockets, physical ports and admission rules.
- **Wrong attempt:** Turn A directly toward its rescue outlet. B simultaneously discharges a zombie into a shared survivor room.
- **Correct plan:** First stage B's unsafe pocket behind a wall or stage A's group in a safe room; then use the coupled stroke to advance both safely.
- **Beginner:** One linked pair, one occupied wheel and one visibly dangerous pocket on the other.
- **Intermediate:** A helpful stroke must serve two human groups without releasing the third pocket.
- **Advanced:** Reuse the same linked pair after moving one group into an off-wheel bay; the safe action depends on occupancy, not a memorized angle sequence.
- **Combinations:** Occupancy Clutch; Crank Decoy; Passing Bay.
- **Scope/potential:** Medium scope; high potential from simultaneous consequences and phase relationships. Use simple 1:1 coupling before introducing ratios.
- **Risk:** Hidden direction or gear ratio causes surprise. Draw the link and preview both rotations before committing.

### 3. Delayed Drive (`echo`)

- **New question:** What will the wheel I turn now do after I have moved on?
- **Core:** A marked transmission repeats A's angular motion at B after a broad, visible delay. The effect is a real B rotation, carrying its actual occupants and opening its actual mouths.
- **Wrong attempt:** Reverse A to fix a local mistake without checking B's queued movement. The delayed reversal later opens B's dangerous pocket during a crossing.
- **Correct plan:** Prepare B's passengers and downstream route before sending the stroke. Allow the committed movement to resolve before issuing an incompatible reversal.
- **Beginner:** One delayed quarter-turn with a countdown and ghost destination.
- **Intermediate:** A queued forward stroke must finish before a return stroke becomes safe.
- **Advanced:** A group moves through a holding room during the delay, so one early command enables a later transfer.
- **Combinations:** Counter-Rotation; Seal & Handoff.
- **Scope/potential:** Medium–high scope; strong causal planning when the queue is small.
- **Risk:** An invisible action queue is bookkeeping. Show the pending angular motion and countdown; do not hide cancellation semantics.

### 4. Crank Decoy (`noise`)

- **New question:** Can turning an empty wheel make a different wheel safe?
- **Core:** A moving wheel makes a clearly signaled mechanical sound that attracts nearby zombies through available rooms. Stopping silences it; the resulting target rule must be deterministic. There is no beacon control.
- **Wrong attempt:** Rotate the occupied rescue wheel immediately. Its movement draws a zombie into the same receiving room as the survivors.
- **Correct plan:** Briefly rotate an empty decoy wheel to draw the zombie into a side room, stop it in a containing pose, then transfer the survivors through the other wheel.
- **Beginner:** One decoy room and one visible approach; no competing sounds.
- **Intermediate:** The decoy wheel must retain a safe compartment for a later human group.
- **Advanced:** Use the diverted zombie as a temporary mechanical load while a separate wheel moves the rescue group.
- **Combinations:** Occupancy Clutch; Counter-Rotation.
- **Scope/potential:** Medium scope; high potential if the threat's new location changes access or capacity rather than merely starting a short countdown.
- **Risk:** Unclear targeting feels random. Preview the zombie's destination; define range, priority and expiry consistently.

### 5. Occupancy Clutch (`clutch`)

- **New question:** Which group must stay inside a wheel so another wheel can turn?
- **Core:** A marked compartment on A engages a visible mechanical clutch only while occupied. That clutch enables B's drive. The player moves the helper by rotating A, not by assigning a separate hold command or clicking a plate.
- **Wrong attempt:** Rescue the helper as soon as A faces its exit. B loses its drive before the other group is transferred.
- **Correct plan:** Keep the helper inside the marked pocket/position while operating B; use B's completed transfer to secure a permanent release, then rescue the helper through A.
- **Beginner:** One helper pocket, one dependent wheel, explicit engaged/disengaged link.
- **Intermediate:** Another group must take over the clutch before the first can leave.
- **Advanced:** A zombie can safely supply the load from an isolated pocket, freeing the human helper without adding another control.
- **Combinations:** Crank Decoy; Counter-Rotation; Passing Bay.
- **Scope/potential:** Medium scope; high potential from a wheel occupant becoming temporary infrastructure and later needing rescue.
- **Risk:** Hidden occupancy boundaries and abandoned helpers. Make the marked pocket and support state unmistakable and keep every remaining survivor visible.

### 6. Shared Turn Budget (`budget`)

- **New question:** Which useful motions can share the same limited stroke?
- **Core:** A visible finite spring or angular reserve powers all wheel turns. Spending is proportional to absolute angular travel, not the number of taps. Waiting costs nothing; reversing does not refund movement. Every wheel still rotates normally until the shared reserve is exhausted.
- **Wrong attempt:** Empty and reposition each wheel independently, consuming the reserve before the final group's transfer.
- **Correct plan:** Load useful pockets together and choose a direction that advances more than one group per stroke; avoid unnecessary empty rotations.
- **Beginner:** Two routes and a generous reserve that rules out only the obvious wasteful plan.
- **Intermediate:** A short local route causes a costly downstream reset; compare complete plans rather than nearest exits.
- **Advanced:** A coupled rotation serves two groups but creates a temporary hazard, combining efficiency with staging.
- **Combinations:** Counter-Rotation; Passing Bay.
- **Scope/potential:** Low–medium scope; moderate potential. Best as an optional mastery constraint rather than the main campaign pillar.
- **Risk:** Arbitrary budgets punish experimentation. Let undo restore the reserve and communicate the budget in visible wheel sectors.

### 7. Passing Bay (`buffer`)

- **New question:** Where must empty space exist before a group can move?
- **Core:** A clearly bounded holding room between wheels has finite capacity. The player cannot solve the layout by dumping every group into that room and sorting them later. Wheel pockets themselves remain usable buffers.
- **Wrong attempt:** Fill the bay with a group whose exit is blocked. The incoming group and the occupied receiver now prevent one another from moving.
- **Correct plan:** Keep one group inside its wheel, clear the downstream pocket, then transfer through the bay and use the emptied space for the second group.
- **Beginner:** One bay whose capacity is shown by large floor spaces.
- **Intermediate:** The same bay is needed in opposite directions; the first group must leave it before the second enters.
- **Advanced:** A linked pair changes which pocket can accept a group while the one shared bay stays occupied.
- **Combinations:** Counter-Rotation; Occupancy Clutch; Shared Turn Budget.
- **Scope/potential:** Medium scope; high reusable level-design value, but the proposal must be described as adding finite room storage to the existing capacity problem.
- **Risk:** Deadlocks can feel like accidental crowd congestion. Show capacity and the exact blocked dependency; maintain deterministic reservations and undo.

### 8. Ratchet Route (`ratchet`)

- **New question:** What must happen before a rotation permanently changes the route?
- **Core:** A visible ratchet on the wheel's rim is connected to a corridor mechanism. Crossing its marked angle once commits the corridor to a new state; rotating back moves the wheel normally but does not undo the world change.
- **Wrong attempt:** Cross the ratchet to rescue the near group, closing the only return route the far group still needs.
- **Correct plan:** Use the old connection for its final necessary transfer, then rotate through the ratchet and finish through the newly created route.
- **Beginner:** One clearly signposted one-time change and a safe reset.
- **Intermediate:** The seemingly less urgent group must use the old route first.
- **Advanced:** Two irreversible changes have different dependencies; only one ordering preserves both groups' access.
- **Combinations:** Passing Bay; Delayed Drive.
- **Scope/potential:** Medium scope; moderate–high potential through causal commitment.
- **Risk:** Surprise irreversibility is frustrating. Preview exactly which corridor will change and distinguish the ratchet from an ordinary wheel marking.

### 9. Meeting Window (`rendezvous`)

- **New question:** How do two arrivals need to overlap, rather than simply happen in order?
- **Core:** A passive mechanical exit coupling requires two groups to occupy marked, separate wheel pockets during the same broad window. The player creates that overlap by timing releases from upstream rotating wheels. The exit wheel then carries both normally to rescue.
- **Wrong attempt:** Send the first group immediately and turn it out before the second can arrive. The cooperative exit condition is never satisfied.
- **Correct plan:** Hold the first group safely in its pocket, prepare the second approach, and choose release times that overlap before completing the exit turn.
- **Beginner:** Two equal-length approaches and generous dwell time.
- **Intermediate:** Unequal path lengths mean the farther group must leave earlier.
- **Advanced:** One group must first enable a clutch, then join the other without reopening a zombie lane.
- **Combinations:** Occupancy Clutch; Delayed Drive.
- **Scope/potential:** Medium scope; moderate potential if the cooperative mechanism is easy to read.
- **Risk:** A count or timing requirement can feel arbitrary. Establish a physical reason for the paired load, expose arrival forecasts and avoid precision windows.

### 10. Moving Danger (`patrol`)

- **New question:** Which departure phase avoids a future crossing?
- **Core:** A visible, predictable zombie patrol crosses a corridor between two normal wheel doors. Turning the donor exposes the mouth and releases people; turning the receiver controls admission. The player predicts the whole travel interval rather than waiting for the corridor to look empty now.
- **Wrong attempt:** Release while the crossing is currently clear; the group arrives exactly when the zombie returns.
- **Correct plan:** Wait in a protected wheel pocket until the predicted arrival and receiver opening both fit the safe interval, then transfer.
- **Beginner:** One patrol, one crossing, broad safe interval and a visible future path.
- **Intermediate:** Two routes have different travel times; the longer route changes the arrival phase.
- **Advanced:** A linked receiver changes both the route and the shelter schedule while the threat stays predictable.
- **Combinations:** Seal & Handoff; Counter-Rotation.
- **Scope/potential:** Low–medium scope; moderate potential. It should vary relationships between travel and patrol, not movement speed.
- **Risk:** Repetition can become a reflex challenge. Use previews, pause/step and fast replay; never tune it around sub-second reactions.

## Portfolio cautions

1. Seal & Handoff, Passing Bay and Moving Danger need honest labels: they exploit or extend current spatial scheduling. They are not claims that timing, occupancy or zombie prediction were absent from the existing game.
2. Counter-Rotation, Delayed Drive and Occupancy Clutch are the cleanest mechanical extensions because the effect is visible in another wheel's motion or availability.
3. Crank Decoy has the strongest change in intention, but only if its targeting rule is consistent and forecastable. Noise is a simulation cue; the HTML may remain silent with an animated vibration ring.
4. Shared Turn Budget and Meeting Window are lower-confidence proposals. Their rules can become artificial unless the teaching scene gives them a clear physical explanation.
5. The final shortlist should follow the demonstrated scenarios, not force the previous ranking to survive. The selected initial combination (`combo`) is Counter-Rotation (`gears`) + Occupancy Clutch (`clutch`) + Crank Decoy (`noise`), taught separately before a combined board. Exact demonstrations and prose will follow the final scenario configurations.

## Research principles carried forward

Use the already-cited primary sources in `games.json`: The Incredible Machine for visible causal transmission; Lemmings for a temporary helper whose own escape matters; Into the Breach for forecastable danger; Cut the Rope for preparing a later state before release; Portal and Monument Valley for changing relationships between spaces. These are adaptations of reasoning patterns, not copied levels or branded mechanics.


## Proposed comparison scores, subject to demonstrated behavior

These are editorial estimates using the user's weights: depth25%, level potential20%, compatibility15%, originality15%, understanding10%, satisfaction10%, implementation simplicity5%. Originality is freshness within this game, not an invention claim. The baseline-affordance extensions deliberately score lower on originality.

| ID | Depth | Potential | Fit | Originality | Clarity | Satisfaction | Simplicity | Total /100 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| gears |4.5|4.5|5|4|4.5|4.5|3.5|89.0|
| clutch |4.5|4.5|4.5|4|4.5|4.5|4|88.0|
| noise |4.5|4|4.5|4.5|4|4.5|3.5|86.0|
| echo |4.5|4|4.5|4|3.5|4|3|82.0|
| handoff |4|4|5|3|4.5|4|4.5|81.5|
| buffer |4|4.5|5|2.5|4|4|4|80.5|
| ratchet |4|4|4.5|3.5|4|4|3.5|79.5|
| rendezvous |4|3.5|4.5|3.5|3.5|4|3.5|76.5|
| patrol |3.5|3.5|5|2.5|4.5|4|4|75.0|
| budget |3.5|3.5|4.5|2.5|4.5|3.5|4.5|73.0|

Gears earns a high fit score because its entire consequence is another real wheel movement; its implementation is less simple because linked collision/admission must remain continuous. Clutch changes the role of a familiar occupant without expanding controls. Noise adds intention manipulation but has the highest trust risk: forecasts must be dependable. None of these ratings should be called measured player outcomes.
