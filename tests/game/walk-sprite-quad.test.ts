import assert from 'node:assert/strict';
import test from 'node:test';
import { Crowd } from '../../src/game/Crowd';
import { readSettings, type SceneSettings } from '../../src/game/settings';
import preferred from '../../src/game/preferred.json';
import { ATLAS_TILE, TILE_TEXELS } from '../../src/game/crowd/WalkSpriteQuad';

test('sprite batches crop the same off-center region in geometry and texture space, including after a lab reshape', t => {
  const crowd = new Crowd();
  t.after(() => crowd.dispose());
  const batches = [crowd['center'], crowd['flying'], crowd['dense']!.street, crowd['dense']!.batch];
  function crop(settings: SceneSettings) {
    crowd.apply(settings);
    const { position, uv } = crowd.walkAtlas.spriteQuad.attributes;
    for (const batch of batches) {
      const geometry = batch['sprite'].geometry;
      assert.equal(geometry.attributes.uv, uv);
      assert.equal(geometry.attributes.position, position);
      assert.equal(geometry.index!.count, 6);
    }
    for (let i = 0; i < uv.count; i++) {
      assert.ok(Math.abs(position.getX(i) - (uv.getX(i) - .5) * ATLAS_TILE) < 1e-6);
      assert.ok(Math.abs(position.getY(i) - (uv.getY(i) - .5) * ATLAS_TILE) < 1e-6);
    }
    return [uv.getX(0), uv.getY(2), uv.getX(1), uv.getY(0)].map(edge => edge * TILE_TEXELS);
  }

  const settings = readSettings(preferred);
  const normal = crop(settings);
  assert.deepEqual(normal, [20, 12, 44, 44]);
  const larger = crop({ ...settings, headWidth: 1.45, headSize: 1.45, bodyHeight: 1.45, legLength: 1.6 });
  assert.ok(larger[0] < normal[0] && larger[2] > normal[2] && larger[3] > normal[3]);
  assert.deepEqual(crop(settings), normal);
});
