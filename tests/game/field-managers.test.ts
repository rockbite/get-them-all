import assert from 'node:assert/strict';
import test from 'node:test';
import { TSL, Vector3, type InstancedBufferAttribute } from 'three/webgpu';
import atlas from '../../assets/runtime/managers/field-cards.json';
import { FieldManagers } from '../../src/game/managers/FieldManagers';
import { ManagerModels } from '../../src/game/managers/ManagerModels';

test('moving a reassigned wall slot before upload keeps the new manager artwork', t => {
  const models = new ManagerModels(TSL.vec4(1));
  const field = new FieldManagers(models);
  t.after(() => { field.dispose(); models.dispose(); });

  const station = { id: 'transit-vest', position: new Vector3(3, 0, 20) };
  const wall = { id: 'dispatcher', position: new Vector3(2, 0, 3) };
  field.set([station, wall]);
  const placement = field.mesh.geometry.getAttribute('placement') as InstancedBufferAttribute;
  const uploaded = new Float32Array(placement.array);
  placement.clearUpdateRanges();

  field.set([wall]);
  field.move(0, new Vector3(4, 0, 3));
  // Three uploads the whole attribute when no ranges are specified.
  if (!placement.updateRanges.length) uploaded.set(placement.array);
  for (const { start, count } of placement.updateRanges) {
    uploaded.set(placement.array.subarray(start, start + count), start);
  }
  assert.equal(field.mesh.geometry.instanceCount, 1);
  assert.deepEqual(Array.from(uploaded.slice(0, 4)), [4, 0, 3, atlas.managers.indexOf('dispatcher')]);
});

test('each manager keeps its own strip and pivot through resizing and reassignment', t => {
  const models = new ManagerModels(TSL.vec4(1));
  const field = new FieldManagers(models);
  t.after(() => { field.dispose(); models.dispose(); });
  const cards = atlas.managers.map(id => ({ id, position: new Vector3() }));
  assert.equal(atlas.strips.length, cards.length);
  assert.ok(atlas.width * atlas.height * atlas.frameCount <= 3240 * 3192);
  let x = 0;
  for (const strip of atlas.strips) {
    assert.equal(strip.x, x);
    assert.ok(strip.width > 0 && strip.left >= 0 && strip.left + strip.width <= atlas.cellSize);
    x += strip.width;
  }
  assert.equal(x, atlas.width);
  field.set([...cards, cards[0]]);
  field.set(cards.reverse());
  const attr = field.mesh.geometry.getAttribute('strip');
  for (const [i, card] of cards.entries()) {
    const strip = atlas.strips[atlas.managers.indexOf(card.id)];
    assert.deepEqual([attr.getX(i), attr.getY(i), attr.getZ(i)], [strip.x, strip.left, strip.width]);
  }
});
