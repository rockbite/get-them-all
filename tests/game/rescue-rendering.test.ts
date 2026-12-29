import assert from 'node:assert/strict';
import test from 'node:test';
import { TSL } from 'three/webgpu';
import { RescueCrowd } from '../../src/game/minigame/RescueCrowd';
import { RescuePuzzle } from '../../src/game/minigame/RescuePuzzle';
import { referenceSettings } from '../../src/game/settings';
import { artBatches, createSceneArt } from '../../src/game/batch/SceneArt';
import { DecalPart } from '../../src/game/batch/DecalBatch';
import { RescueFlowArt } from '../../src/game/minigame/RescueFlowArt';
import { rescueLayouts } from '../../src/game/minigame/RescueLayout';

test('rescue people and zombies render within the core WebGPU vertex-buffer limit', () => {
  const puzzle = new RescuePuzzle();
  const crowd = new RescueCrowd(referenceSettings, TSL.vec4(1), puzzle.actors);
  try {
    const geometry = crowd.batch.geometry;
    const buffers = new Set(Object.values(geometry.attributes).map(attribute => 'data' in attribute ? attribute.data : attribute));
    assert.ok(buffers.size <= 8, `WebGPU allows eight vertex buffers; the rescue crowd uses ${buffers.size}`);
    assert.equal(geometry.instanceCount, puzzle.survivors.length + puzzle.zombies.length);
    puzzle.update(.025);
    crowd.pose(puzzle.actors);
    for (const attribute of Object.values(geometry.attributes)) {
      assert.ok(Array.from(attribute.array).every(Number.isFinite));
    }
  } finally { crowd.destroy(); }
});

test('every puzzle corridor produces visible arrow geometry and supports selecting its doors', () => {
  for (const layout of rescueLayouts) {
    const puzzle = new RescuePuzzle(layout), art = createSceneArt(TSL.vec4(1));
    const flow = new RescueFlowArt(art, puzzle);
    try {
      assert.equal(flow.root.children.length, layout.rooms.length + (layout.roomThreats?.length ?? 0) + 1);
      for (const part of flow.root.children) {
        assert.ok(part instanceof DecalPart);
        assert.ok(part.geometry.getAttribute('position').count > 0, `Empty arrows in puzzle ${layout.id}`);
        assert.ok(Array.from(part.geometry.getAttribute('position').array).every(Number.isFinite));
      }
      for (let frame = 0; frame < 240; frame++) puzzle.update(1 / 60);
      for (let wheel = 0; wheel < layout.wheels.length; wheel++) { flow.select(wheel); flow.pose(puzzle); }
      flow.select(-1); flow.pose(puzzle);
    } finally { flow.destroy(); for (const batch of artBatches(art)) batch.dispose(); }
  }
});
