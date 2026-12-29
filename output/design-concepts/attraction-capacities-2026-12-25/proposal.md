# Attraction capacity proposal — 2026-12-25

Status: visual proposal only. No gameplay or production source changed.
Image generated with the built-in image_gen tool using the user's screenshots as visual references. The image illustrates the design; the exact capacity contract is the table below.

| Order | Ride | Current capacity | Proposed capacity | Proposed hardware |
|---|---|---:|---:|---|
| 1 | Slide | 4 | 4 | Existing slide |
| 2 | Teacups | 6 | 6 | Existing three cups, two riders each; moves before trampoline |
| 3 | Trampoline / batut | 6 | 10 | Five columns × two rows; extend left, retain depth and divider-side clearance |
| 4 | Ferris wheel | 8 | 15 | Fifteen single-rider gondolas on an enlarged wheel |
| 5 | Bumper cars | 4 | 20 | Twenty single-rider cars in an expanded arena; four rows of five shown parked |
| 6 | Flying swings | 8 | 25 | Twenty-five individual chairs on an enlarged ring/canopy |
| 7 | Dance stage | 8 | 35 | Seven columns × five rows of dance pads |

## Layout and behavior

- Swap the teacup and trampoline plots and their place in the unlock/visit sequence.
- Keep the trampoline right aligned at the same distance from the separator wall; add the extra two columns to its left. Its front-to-back depth stays the same.
- Grow later attractions enough to retain full-size riders and adequate physical separation. Keep the divider-side walking corridor open and adjust plot spacing and outer routes where necessary.
- Capacity means actual distinct rider slots within one ride cycle. Visible seats, simulation admission, rider poses and animation must agree.
- Preserve existing ride durations, rewards, build prices and completed construction by attraction identity. Retain each ride's existing construction part identities when regrouping new visible components into those parts.
- Preserve the existing warm beige ground, ivory/orange shapes, ride accents, instanced crowd and shared geometry batches.
- Before shipping implementation: validate admission/exit counts, nonoverlapping ride poses, saved progress through the swap, queue/path clearance, and visual fit at mobile viewport sizes.

## Art review note

The concept board is an illustrative art proposal, not a verified game render. Exact hardware counts must follow the table above; generated artwork may approximate repeated parts.
