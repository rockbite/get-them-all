import assert from 'node:assert/strict';
import test from 'node:test';
import { WheelDetents } from '../../src/engine/WheelDetents';

test('wheel feedback follows forward angular travel independently of pointer sample rate', () => {
  function turn(samples: number) {
    const ticks: boolean[] = [];
    const detents = new WheelDetents((_, accent) => ticks.push(accent));
    detents.begin(0);
    const rotation = 2 * Math.PI + .0001;
    for (let i = 1; i <= samples; i++) detents.advance(rotation / samples, i * 2400 / samples);
    return ticks;
  }
  const slow = turn(72);
  assert.equal(slow.length, 16);
  assert.deepEqual(slow, turn(240));
  assert.deepEqual(slow.flatMap((accent, i) => accent ? [i + 1] : []), [4, 8, 12, 16]);
});

test('dropped teeth never catch up at rest and a new grip starts with fresh travel', () => {
  let count = 0;
  const detents = new WheelDetents(() => count++);
  detents.begin(0);
  detents.advance(Math.PI / 16, 40);
  detents.begin(45);
  detents.advance(Math.PI / 16, 75);
  detents.advance(-Math.PI, 80);
  assert.equal(count, 0);
  detents.advance(Math.PI / 16, 90);
  detents.advance(Math.PI, 91);
  detents.advance(0, 5000);
  assert.equal(count, 1);
  detents.advance(Math.PI, 5010);
  assert.equal(count, 2);
});
