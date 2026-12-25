import assert from 'node:assert/strict';
import test from 'node:test';
import { SynthTickSimulation } from '../../src/debug/SynthTickSimulation';

test('simulation repeats with current controls and accents every fourth tick', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const ticks: { accent: boolean; pitch: number }[] = [];
  let pitch = 1000;
  const loop = new SynthTickSimulation(accent => ticks.push({ accent, pitch }));
  t.after(() => loop.stop());
  loop.start();
  loop.start();
  assert.equal(ticks.length, 1, 'starting twice must not create another timer');
  t.mock.timers.tick(249);
  assert.equal(ticks.length, 1);
  pitch = 2000;
  t.mock.timers.tick(1);
  t.mock.timers.tick(250);
  t.mock.timers.tick(250);
  assert.deepEqual(ticks, [
    { accent: false, pitch: 1000 }, { accent: false, pitch: 2000 },
    { accent: false, pitch: 2000 }, { accent: true, pitch: 2000 },
  ]);
});

test('interval changes replace the timer and stopping cancels pending audio', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const signals: AbortSignal[] = [];
  const loop = new SynthTickSimulation((_accent, signal) => signals.push(signal));
  t.after(() => loop.stop());
  loop.start();
  t.mock.timers.tick(100);
  loop.intervalMs = 72;
  t.mock.timers.tick(71);
  assert.equal(signals.length, 1);
  t.mock.timers.tick(1);
  assert.equal(signals.length, 2);
  loop.stop();
  assert.ok(signals.every(signal => signal.aborted));
  t.mock.timers.tick(5000);
  assert.equal(signals.length, 2);
  loop.start();
  assert.equal(signals.length, 3);
  assert.equal(signals[2].aborted, false);
  assert.notEqual(signals[2], signals[0]);
});

test('a delayed timer produces one tick instead of a catch-up burst', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let count = 0;
  const loop = new SynthTickSimulation(() => { ++count; });
  t.after(() => loop.stop());
  loop.start();
  t.mock.timers.tick(10000);
  assert.equal(count, 2);
  t.mock.timers.tick(249);
  assert.equal(count, 2);
  t.mock.timers.tick(1);
  assert.equal(count, 3);
});

test('invalid tick intervals cannot replace a valid cadence', () => {
  const loop = new SynthTickSimulation(() => {});
  for (const value of [0, 71, 1001, NaN, Infinity]) assert.throws(() => { loop.intervalMs = value; });
  assert.equal(loop.intervalMs, 250);
  assert.equal(loop.running, false);
});
