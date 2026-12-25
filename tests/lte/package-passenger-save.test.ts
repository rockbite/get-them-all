import assert from 'node:assert/strict';
import test from 'node:test';
import { Container } from 'pixi.js';
import type { World } from '../../src/game/World';
import type { EventContent } from '../../src/lte/content/types';
import type { EventEconomy } from '../../src/lte/economy/EventEconomy';
import type { EventClassFactory } from '../../src/lte/eventClass/EventClass';
import { EventClassHost } from '../../src/lte/eventClass/EventClassHost';
import { savePackageProgress } from '../../src/lte/eventClass/EventGameplay';

test('a package can save and release diverted passengers without owning an encounter state counter', () => {
  const loads = { unpaid: [0, 2], resting: [1, 0] };
  const saved = savePackageProgress({ state: {} }, () => loads).packageProgress;
  assert.deepEqual(saved?.divertedLoads, loads);
  assert.deepEqual(savePackageProgress(saved!, () => ({ unpaid: [0, 0], resting: [0, 0] })), {});
});

test('an unmounted package preserves a pending video-only action and migrates historical station loads', () => {
  const old = { state: {}, rewardedRound: 2, infectionLoads: { unpaid: [2], resting: [0] } };
  const forRollback = savePackageProgress(old, undefined, 17).packageProgress!;
  assert.deepEqual(forRollback.infectionLoads, old.infectionLoads);
  assert.equal(forRollback.divertedLoads, undefined);
  const saved = savePackageProgress(old).packageProgress!;
  assert.equal(saved.rewardedRound, 2);
  assert.deepEqual(saved.divertedLoads, old.infectionLoads);
  assert.equal(saved.infectionLoads, undefined);
  old.infectionLoads.unpaid[0] = 0;
  assert.equal(saved.divertedLoads!.unpaid[0], 2);
  assert.equal(savePackageProgress({ state: {}, rewardedRound: 2 }).packageProgress?.rewardedRound, 2);
});

test('unmounting a package removes its arrival callback and releases riders even without package cleanup', () => {
  let arrival: (() => number | null) | null = null;
  let released = false;
  const crowd = {
    setArrivalDiversion(handler: typeof arrival) { arrival = handler; },
    releaseDiverted() { released = true; },
    setDiversionEffects() {},
  };
  const world = {
    gate: {}, plaza: { dense: crowd },
    eventScene: () => ({ frame() {}, release() {} }),
  } as unknown as World;
  const factory: EventClassFactory = ({ gameplay }) => ({
    onStart() { gameplay.passengers.onArrival(() => 42); }, update() {}, dispose() {},
  });
  const content = { skin: { eventClass: 'test', requiresCatalog: 18 }, installed: { factory } } as unknown as EventContent;
  const economy = { content, packageProgress: { state: {} } } as unknown as EventEconomy;
  const parent = new Container();
  const host = new EventClassHost();
  host.mount(content, world, parent, economy);
  assert.equal(typeof arrival, 'function');
  host.unmount();
  assert.equal(arrival, null);
  assert.equal(economy.readDivertedLoads, undefined);
  assert.ok(released);
  parent.destroy();
});
