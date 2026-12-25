# Eight-quest train story

Build tells the first train chapter in one persistent animated scene. It opens on a broken locomotive, an empty carriage and a few identical characters beside the track against a plain background. The train regains power and useful carriages, reopens a railway crossing, passes through a tunnel and brings the destination station back to life. The opening has no depot building; the destination station appears later along the route.

Rescue is a separate mode with its own puzzle screen, controls, boards and progression map. Puzzle doors and exits never appear beside the train. Rescued characters do not transfer into Build. The gem balance connects the two modes; the characters in Build are identical, anonymous figures used to animate the story.

## Quests and approved prices

The authored catalog is `src/game/data/build-progression.json`, validated and exposed by `src/game/build/TrainQuests.ts`. Prices are instantiated as `BigNumber` values. Consumers copy shared prices with `trainQuestCost` before arithmetic.

| Quest | Gems | Scene event |
| --- | ---: | --- |
| 1. Wake the engine | 12 | The camera moves toward the broken engine. A replacement service panel fits into the exposed compartment, four bolts arrive and tighten, then the engine shudders awake, its cab windows light and steam begins. Nearby characters react. |
| 2. Repair the radio | 8 | The camera frames the roof-mounted receiver. Its aerial rises and extends, the tuning dial searches, the signal meter lights and the receiver sends visible signal waves. Nearby characters react to the connection. |
| 3. Restore the passenger carriage | 10 | The empty carriage straightens and settles into place. Three identical waiting characters walk to it one at a time, step aboard, cross the interior and settle into their seats. The seated passengers remain with the train. |
| 4. Open the railway | 10 | The railway switch opens; moving tracks and passing scenery present the first departure. |
| 5. Add the crane carriage | 22 | The crane carriage joins the existing train beside the broken crossing. |
| 6. Repair the bridge | 24 | The missing span lowers into place, followed by travel across the restored route. |
| 7. Light the tunnel | 16 | The searchlight illuminates the route and the journey continues toward the next station. |
| 8. Bring the station back to life | 22 | Station lights activate and the crowd celebrates the completed first journey. |
| **Total** | **124** | **The first chapter is complete.** |

The ten preserved puzzles provide 124 gems in total at their saved best results. More rescued people still earn more gems. A replay pays only the improvement over its previous credited best; repeating an unchanged result is not a gem-farming source. The first full rescue provides the first quest's price. Larger later quests can require earnings from more than one puzzle. No quest requires a character count or worker assignment.

## Player flow

1. A new save starts with Rescue level 1 using the existing board. The new first-run marker is persisted independently from the puzzle result.
2. Puzzle settlement retains the original reward and unlock rules. Returning to the home shell selects Build when its next quest is affordable or an interrupted purchase is pending; otherwise it selects Rescue.
3. Build shows the gem balance at the top, one current quest with its immediate story situation below the scene, and the existing bottom tabs. It has no game-title, profile, settings or chapter heading above the train; Rescue keeps its existing header.
4. The single quest button shows the action and gem price. If gems are insufficient, that same action remains disabled, with a muted amount and shortfall message. The player uses the separate Rescue tab to earn more gems.
5. One accepted tap atomically saves the debit and pending quest, commits completion, then starts its event animation immediately. There is no second scene-target or confirmation tap. Input for the next purchase stays disabled during animation.
6. After the event, the next quest becomes visible. Completing all eight shows the chapter's completed state and leaves the Rescue mode available for replay.

## Continuous scene and presentation ownership

- `src/ui/home/HomeScreen.ts` owns the Build/Rescue tabs and the return-from-Rescue decision.
- `src/ui/home/HomeBuild.ts` connects the single quest action to save callbacks, automatic pending-quest recovery, animations, audio and haptics.
- `src/ui/home/BuildScreen.ts` owns the current quest dock, visible gem costs, disabled insufficient-funds state, save-error feedback and completion state.
- `src/ui/home/BuildQuestCopy.ts` owns short quest situations and action prompts. New UI strings have translations for all supported locales.
- `src/ui/home/train/TrainStoryScene.ts` owns the persistent layered train and quest animation lifecycle. Its art and effects helpers own rails, scenery, crowd and visual reactions.

Build uses native Pixi sprite layers and the existing 390-unit HUD layout. It does not replace the puzzle's Three renderer or add a second simulation loop. The train and completed additions remain visible; travel milestones move the track and surrounding scene. The first three quests have staged repair and boarding sequences lasting 8.4, 8.2 and 9.2 seconds, with a camera that eases toward the work and then returns to the continuous scene. Character walking uses an articulated cutout rig; seated poses and the carriage's near wall preserve the sense that passengers are inside. Departures and crossings are presentation consequences, not additional paid quests.

Build actions reuse the existing `HudInput` interaction path, sound settings and haptic preferences. A saved purchase triggers upgrade feedback, followed by animation reveal/completion feedback. Save failures display the existing translated retry message rather than presenting a successful repair.

## Save transactions and migration

`src/storage/RescueSave.ts` owns the gem balance and Build state in the same standalone save payload:

- `completed`: number of sequential quests already completed, from 0 through 8.
- `pending`: the purchased next quest ID, or `null`.
- `introSeen`: whether the new-game screen handoff has been recorded.

`beginBuildQuest(id)` validates the next quest and affordability, then persists the gem debit and pending ID together. Duplicate purchase taps do not debit gems twice. The same button action calls completion immediately; pending state is a recovery boundary, not a second gameplay step.

`completeBuildQuest(id)` persists completion and clears the pending ID before starting the event animation. Closing the game during animation therefore restores the completed scene without another purchase. A reload with a pending quest automatically resumes it once Build becomes visible. If completion fails, the paid quest stays pending and the same action offers a free retry; repeated frames do not keep retrying storage writes. Failed storage writes do not expose their proposed state or balance to the running game. Account-epoch and stale-window protection remain in effect.

Older version-1 Rescue-only saves without a Build field gain zero completed quests, no pending interaction and an already-seen introduction. Existing puzzle results, profile data and gems are preserved. Invalid ordering, malformed state and unsupported save data are rejected rather than silently replaced.

## Art provenance and packing

The game sprites were recreated with built-in ImageGen from the approved slideshow illustrations. They follow its rounded ivory and orange train, charcoal figures, soft shaded surfaces and plain background. They are independent layered runtime assets, not a pixel-identical copy of the complete slideshow frames.

- Reference illustrations: `output/design-concepts/train-story/images/`.
- Exact generation prompts and source references: `output/design-concepts/train-story/game-art-prompts.json`.
- Opening repair and boarding asset prompts: `output/design-concepts/train-story/opening-polish-assets.json` (broken engine, service panel, empty carriage, seated figure, radio module and steam).
- Registered lit-engine variant prompt: `output/design-concepts/train-story/opening-lighting-asset.json`.
- Editable transparent sprite sources: `assets/raw/train/`.
- Packer: `tools/pack-train.mjs`, included in `npm run assets:pack`.
- Runtime output: `public/assets/generated/train-manifest.json` and its hashed train atlas files.

The packer validates the expected sprite aliases and transparency, trims transparent margins, downsamples in premultiplied-alpha space, adds gutters and produces a dedicated atlas. The broken, repaired and lit engine variants share one source canvas size and a common crop rectangle; the occupied and empty carriage sources use the same registration rule. This keeps the wheelbase and carriage geometry aligned when variants change. Runtime code resolves packed aliases through the shared asset/HUD loading path rather than referencing raw source images.

## Development and validation

The development console's `build` command opens the story without granting gems or completing quests. `progress` reports saved puzzle and Build state. The existing `solve` command continues to replay stored puzzle solutions through the real simulator. Release builds exclude development console and validation hooks.

Useful checks are `npm run test:game`, `npm run test:platform`, `npm run puzzles:verify` and `npm run build`. Browser validation should exercise each one-tap purchase and animation, disabled insufficient-funds actions, Rescue navigation, pending-quest reload, completion reload and the chapter ending. Local mocked-service checks do not establish live store, advertising or native-device behavior.

Everybody Through remains outside the editable scope. Its recorded baseline is in `docs/source-baseline.json`.
