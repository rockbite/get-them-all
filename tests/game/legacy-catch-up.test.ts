import assert from 'node:assert/strict';
import test from 'node:test';
import { legacyAnalyticsVenue } from '../../src/storage/legacyAnalyticsVenue';
import { analyticsFixture } from './analyticsFixture';

const analytics = (features: string[] = [], pending: object[] = []) => ({
  version: 1, trackingStarted: true, features, pending, highestLevel: 99, nextTutorialStep: 1, tutorial: {},
});

test('only original routes, final blades and recorded branch completions establish a catch-up destination', () => {
  for (const [features, target] of [
    [['motor', 'blade'], undefined], [['route_bus'], 1], [['new_gate'], 2], [['gate_pass'], 2],
    [['route_ferry'], 1], [['automatic_rush'], 1], [['route_metro'], 2], [['route_train'], 2],
    [['route_plane', 'new_gate'], 3], [['world_tours'], 3], [['campaign'], 3],
  ] as const) assert.equal(legacyAnalyticsVenue(analytics([...features])), target);
  const event = (name: string, params: object) => legacyAnalyticsVenue(analytics([], [{ name, params }]));
  assert.equal(event('level', { level: 2, level_name: 'level_2' }), undefined);
  assert.equal(event('level', { level: 2, level_name: 'gate_2' }), 3);
  assert.equal(event('gate_reset', { from_gate: 1, to_gate: 2 }), 3);
  assert.equal(event('gate_reset', { from_gate: 1, to_gate: 4 }), undefined);
  assert.equal(event('feature_unlock', { feature_id: 'route_plane' }), 3);
});

test('a converted player advances only on acceptance and receives just the skipped finishes', () => {
  const f = analyticsFixture({ levelIndex: 1, analytics: analytics(['route_plane']), admitted: 81,
    cash: '1e1', gems: '7e0', adTickets: '9e0', managerGiftBoxes: [], gemPurchaseReceipts: ['store'],
    lastAdGrant: 'reward', questsClaimed: ['admit'] }, false);
  const game = f.game;
  assert.equal(game.legacyCatchUpIndex, 3);
  assert.equal(f.persisted().levelIndex, 1);
  f.controls.failingSave = true;
  assert.throws(() => game.chooseLegacyCatchUp(true), /quota/);
  assert.equal(game.levelIndex, 1);
  assert.equal(game.data.cash.toSaveString(), '1e1');
  f.controls.failingSave = false;
  assert.equal(game.chooseLegacyCatchUp(true), true);
  assert.equal(game.levelIndex, 3);
  assert.deepEqual(game.run.stationLevels, [1, 0, 0, 0]);
  assert.equal(game.tutorial.isShowing('upgrade-dock'), true);
  assert.deepEqual(game.data.managerGiftBoxes, [0, 1, 2]);
  assert.equal(game.data.cash.toSaveString(), '1.1e2');
  assert.equal(game.data.admitted, 81);
  assert.deepEqual(game.data.gemPurchaseReceipts, ['store']);
  assert.equal(game.data.lastAdGrant, 'reward');
  assert.equal(game.data.gems.toSaveString(), '7e0');
  assert.equal(game.data.adTickets.toSaveString(), '9e0');
  assert.equal(game.chooseLegacyCatchUp(true), false);
  game.destroy();
  assert.equal(f.reload(false).legacyCatchUpIndex, undefined);
  assert.deepEqual(f.game.data.managerGiftBoxes, [0, 1, 2]);
  f.game.destroy();
});

test('Later leaves the invitation on reload, decline keeps the current venue permanently', () => {
  const f = analyticsFixture({ analytics: analytics(['route_bus']), rings: '3e5' }, false);
  f.game.destroy();
  const game = f.reload(false);
  assert.equal(game.legacyCatchUpIndex, 1);
  assert.equal(game.chooseLegacyCatchUp(false), true);
  assert.equal(game.levelIndex, 0);
  assert.equal(game.buyStation(0), true);
  game.destroy();
  assert.equal(f.reload(false).legacyCatchUpIndex, undefined);
  assert.equal(f.game.levelIndex, 0);
  f.game.destroy();
});

test('a matching original takes precedence and only its admissions are added to earned campaign admissions', () => {
  const f = analyticsFixture({ createdAt: 123, admitted: 23, analytics: analytics(['route_bus']) }, false);
  const key = 'get-them-out:player:legacy-gate-source';
  const backup = { version: 2, levels: { blade: 4 }, pass: { lifetime: 100 }, admitted: 11 };
  f.store.set(key, JSON.stringify({ ...backup, createdAt: 456 }));
  f.game.destroy();
  assert.equal(f.reload(false).legacyCatchUpIndex, 1);
  f.store.set(key, JSON.stringify({ ...backup, createdAt: 123 }));
  f.game.destroy();
  const game = f.reload(false);
  assert.equal(game.legacyCatchUpIndex, 2);
  assert.equal(game.chooseLegacyCatchUp(true), true);
  assert.equal(game.data.admitted, 134);
  assert.equal(game.run.door.blade, 4);
  game.destroy();
  assert.equal(f.reload(false).data.admitted, 134);
  f.game.destroy();
});

test('current or later campaign venues stay put and an active venue reward delays an advance', t => {
  for (const save of [{ levelIndex: 1 }, { location: 1 }]) {
    const f = analyticsFixture({ ...save, analytics: analytics(['route_bus']) }, false);
    assert.equal(f.game.legacyCatchUpIndex, undefined);
    f.game.destroy();
  }
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  const until = now + 60000;
  const f = analyticsFixture({ analytics: analytics(['route_bus']), balloonOffer: { rings: '3e4', seconds: 60, until } }, false);
  assert.equal(f.game.chooseLegacyCatchUp(true), false);
  assert.equal(f.persisted().balloonOffer.until, until);
  assert.equal(f.game.levelIndex, 0);
  now = until + 1;
  assert.equal(f.game.chooseLegacyCatchUp(true), true);
  assert.equal(f.game.balloonOfferRings, undefined);
  assert.equal(f.persisted().balloonOffer, undefined);
  f.game.destroy();
});
