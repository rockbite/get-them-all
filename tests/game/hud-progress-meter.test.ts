import assert from 'node:assert/strict';
import test from 'node:test';
import { Container, Mesh, Texture, TextureSource, type Spritesheet } from 'pixi.js';
import { HudKit } from '../../src/ui/HudKit';

test('collector progress clips the rounded atlas caps and stays batchable across a timer reset', () => {
  const meter = new Texture({ source: new TextureSource({ width: 6, height: 5 }),
    defaultBorders: { left: 2.5, right: 2.5, top: 2, bottom: 2 } });
  const kit = new HudKit({ textures: { meter } } as Spritesheet);
  const parent = new Container();
  const progress = kit.progressMeter(parent, 0, 0, 80, 10, 0xc4bbb3, 0x52a1e5);
  const fill = parent.children[1];
  assert.ok(fill instanceof Mesh && fill.batched && fill.texture === meter);
  assert.ok(!fill.mask);

  // At 29:56 only a fraction of the left cap should be sampled, never the full texture.
  const start = 4 / 1800;
  const startU = 80 * start / 12;
  for (const [fraction, expectedU] of [[start, startU], [.5, .5], [1 - start, 1 - startU], [1, 1], [0, 0], [start, startU]]) {
    progress(fraction);
    assert.equal(fill.visible, fraction > 0);
    if (!fraction) continue;
    const { positions, uvs } = fill.geometry;
    const right = 80 * fraction;
    for (let row = 0; row < 4; row++) {
      const end = row * 8 + 6;
      assert.ok(Math.abs(positions[end] * fill.scale.x - right) < .0001);
      assert.ok(Math.abs(uvs[end] - expectedU) < .0001);
    }
  }
  parent.destroy({ children: true });
  meter.destroy(true);
});
