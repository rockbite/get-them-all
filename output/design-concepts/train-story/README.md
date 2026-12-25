# Get Them Out — The Rescue Train

[Open the eight-slide presentation](page://page_5c8117d3fd0881918523731daa015024)

A proposed story for Build mode, illustrated in the game's cream, ivory and orange visual style. All survivors are identical, faceless charcoal figures. This presentation does not implement or commit new gameplay.

**Latest revision:** [one continuous animated Build story](continuous-story.md), based on the user's puzzle-first, gem-driven flow. More rescued people still earn more gems, while Build tasks require gems only. The live deck and `slides-continuous/` contain this revision; `slides/` preserves the original presentation images below.

**Mode separation correction:** Rescue has its own puzzle screen. Build has its own animated train scene. Gems connect them; puzzle rooms and rescued-character transfers never appear inside Build. `images/03-rescue-separate-mode.png` replaces the rejected mixed illustration in the live deck. Its exact built-in ImageGen edit prompt is in `mode-separation-prompt.json`. Older source images remain archived and are not the current direction.

## Story

1. **The Rescue Train** — Rescue people, build their moving home, and keep the journey going.
2. **The evacuation stopped here** — A zombie outbreak has cut off the city. An abandoned train offers a way out.
3. **Get them out** — Solve rescue puzzles, earn gems, and bring the rescued crowd aboard.
4. **A moving home** — Build carriages, arrange useful rooms, and see the crowd use them.
5. **The route is broken** — Build a crane carriage to repair a collapsed bridge.
6. **The first departure** — The train crosses the repaired bridge. A new rescue signal arrives from farther ahead.
7. **The next destination** — Possible later chapters include a flooded station and a dark tunnel, each requiring a useful addition to the train.
8. **A route to safety** — Reach the safe terminal and leave working stations along the route.

## Files

- `slides/slide-1.png` through `slides/slide-8.png`: final slide images with captions.
- `images/`: eight original illustrations without presentation text.
- `story-and-prompts.json`: exact ImageGen prompt set, source references, saved asset paths and presentation identifiers.
- `author-deck.mjs`: authoring callback for the live Spaces presentation; captions remain editable in the deck.
- `integrate-continuous-story.mjs`: latest storyboard captions and session update callback.
- `continuous-story.md`: confirmed requirements, proposed events, one-screen staging and unresolved balance decisions.

Illustrations were generated using **built-in ImageGen**, not the fallback CLI. All eight slide renders were visually reviewed; the departure caption was shortened to avoid the crane illustration. No game source files or Everybody Through files were changed for this presentation.
