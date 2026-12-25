import assert from 'node:assert/strict';
import test from 'node:test';
import { ActiveFrameClock } from '../../src/analytics/ActiveFrameClock';

test('loading and foreground returns do not count as active play', () => {
  const clock = new ActiveFrameClock();
  assert.equal(clock.sample(30_000, false, 0), 0);
  assert.equal(clock.sample(30_016, true, 0), 0);
  assert.equal(clock.sample(30_032, true, 0), .016);
  clock.reset();
  assert.equal(clock.sample(300_000, true, 0), 0);
  assert.equal(clock.sample(300_016, true, 0), .016);
});

test('an ad or checkout that suspends every frame still excludes the whole overlay interval', () => {
  const clock = new ActiveFrameClock();
  clock.sample(0, true, 0);
  assert.equal(clock.sample(16, true, 0), .016);
  // Both native open and close callbacks happened while there were no animation frames.
  assert.equal(clock.sample(60_000, true, 2), 0);
  assert.equal(clock.sample(60_016, true, 2), .016);
  assert.equal(clock.sample(90_000, true, 4), 0);
});

test('ordinary menus and foreground idle count, but frames during overlays do not', () => {
  const clock = new ActiveFrameClock();
  clock.sample(0, true, 0);
  assert.equal(clock.sample(1000, true, 0), 1);
  assert.equal(clock.sample(2000, false, 1), 0);
  assert.equal(clock.sample(3000, false, 1), 0);
  assert.equal(clock.sample(4000, true, 2), 0);
  assert.equal(clock.sample(5000, true, 2), 1);
});
