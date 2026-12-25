# Monster Evacuation

The Blender master opens on the baked game mesh and keeps the original sculpt, the 32-bone rig, the 24-column mouth and the two authored clips. The Heavy walk adapts foot contacts from the CC0 Quaternius T. rex used by Dinosaur Keeper, with a 2.83-second cycle. Atomic breath runs for 6.5 seconds. [Donor pack](https://quaternius.com/packs/animateddinosaurs.html)

The published Monster Evacuation skin carries the runtime GLB as its `monster` asset. It contains the reduced skin, baked foam colour and tangent-space normals, both clips, and the mouth morph. The mesh's `mouthRim` extra lists the 24 vertices on the open lip in perimeter order. Regenerate these indices if the vertex order changes. The rig's `crestOutlines` extra describes the eleven luminous plate contours.

The named `createEvent` factory in `src/lte/eventClass/godzilla-evacuation/index.ts` consumes the pinned skin’s verified `monster` bytes and the scene’s root, camera and material output. It exposes `ready`, `update`, `breathe` and `dispose`. The lab exercises this path at `/lab/monster/`. Its target building and camera choreography are preview fixtures.
