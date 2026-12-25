import assert from 'node:assert/strict';
import test from 'node:test';
import { BigNumber } from '../../src/game-data/BigNumber';
import { startingCredit } from '../../src/game/economy/LevelDef';
import { PlayerSave, SAVE_KEY } from '../../src/storage/PlayerSave';
import { admit, analyticsFixture, walker } from './analyticsFixture';

const empty = { gear: 0, flywheel: 0, motor: 0, size: 0, blade: 0 };
const bus = { gear: 4, flywheel: 4, motor: 4, size: 0, blade: 0 };
const metro = { ...bus, motor: 7, size: 1, blade: 1 };
const plane = { ...metro, size: 3 };
const bands = [
  { promo: 5, index: 0, door: empty, boxes: [], cash: '0' },
  { promo: 6, index: 1, door: bus, boxes: [], cash: '50' },
  { promo: 9, index: 1, door: bus, boxes: [], cash: '50' },
  { promo: 10, index: 2, door: metro, boxes: [0], cash: '100' },
  { promo: 15, index: 2, door: metro, boxes: [0], cash: '100' },
  { promo: 16, index: 3, door: plane, boxes: [0, 1, 2], cash: '150' },
  { promo: 0, branches: 1, index: 3, door: plane, boxes: [0, 1, 2], cash: '150' },
  { promo: 0, blade: 4, index: 2, door: { ...metro, blade: 4 }, boxes: [0], cash: '100' },
];
for (const band of bands) {
  test('gate migration replays ' + JSON.stringify({ promo: band.promo, blade: band.blade, branches: band.branches }), () => {
    const f = analyticsFixture({ version: 2, levels: { promo: band.promo, blade: band.blade },
      pass: { branches: band.branches, lifetime: 1200 }, admitted: 37, rings: 55824, traffic: {},
      balloonOffer: { rings: 12, until: Date.now() + 60_000, seconds: 30 } }, false);
    for (const game of [f.game, f.reload(false)]) {
      assert.equal(game.levelIndex, band.index);
      assert.deepEqual(game.run.door, band.door);
      assert.deepEqual(game.data.managerGiftBoxes, band.boxes);
      assert.deepEqual(game.data.managers, {});
      assert.equal(game.data.cash.toIntegerString(), band.cash);
      assert.equal(game.data.admitted, 1237);
      assert.equal(game.data.levelAdmitted, 0);
      assert.equal(game.data.legacyGateMigration, 1);
      assert.equal(game.wallet.toSave(), '0');
      assert.deepEqual(game.data.questsClaimed, []);
      assert.deepEqual(game.run.stationLevels, game.level.stations.map((_, i) => i === 0 ? 1 : 0));
      assert.deepEqual(game.data.stationCredit, startingCredit(game.level));
      assert.equal(game.tutorial.isRevealed('upgrade-dock'), band.index > 0);
      assert.equal(game.data.tutorials.dismissed.includes('station-hint'), false);
      assert.equal(game.data.balloonOffer, undefined);
    }
    f.game.destroy();
  });
}

test('legacy gear can satisfy the Subway gear quest following its admission quest', () => {
  const f = analyticsFixture({ version: 2, levels: { gear: 1 } }, false);
  assert.equal(f.game.data.crankHintDone, true);
  admit(f.game, 0, 0, false, walker(0, 3));
  const [admission] = f.game.quests.active();
  assert.equal(admission.id, 'admit');
  assert.equal(f.game.claimQuest(admission), true);
  const [gear] = f.game.quests.active();
  assert.equal(gear.id, 'first-gear');
  assert.equal(f.game.claimQuest(gear), true);
  f.game.destroy();
});

test('retained gate hardware permits station upgrades, first manager reveal and the next venue', () => {
  const f = analyticsFixture({ version: 2, levels: { gear: 7, flywheel: 1, size: 10, blade: 4 } }, false);
  const game = f.game, expected = { ...metro, gear: 7, size: 10, blade: 4 };
  assert.deepEqual(game.run.door, expected);
  assert.equal(game.run.snapshot().retainedDoor?.size, 10);
  assert.deepEqual(game.inventory.openManagerGift()?.cards, ['rail-conductor', 'rail-conductor']);
  assert.equal(game.managersUnlocked, true);
  game.wallet.earn(BigNumber.fromSaveString('1e50'));
  for (let i = 0; i < game.level.stations.length; i++) {
    while (game.run.stationLevels[i] < game.level.maxStationLevel) assert.ok(game.buyStation(i));
  }
  assert.ok(game.finishLevel());
  const next = f.reload(false);
  assert.equal(next.levelIndex, 3);
  assert.deepEqual(next.run.door, { ...empty, gear: 3 });
  assert.deepEqual(next.data.managerGiftBoxes, [1, 2]);
  next.destroy();
});

test('original rank caps, malformed independent fields, and v1 pass compatibility match the released reader', () => {
  const f = analyticsFixture({ version: 2, levels: { promo: '16', gear: -1, flywheel: 2.5, motor: 15, size: 30, blade: 12 },
    pass: { branches: -8, lifetime: 88 }, admitted: '13', incomeBoostUntil: 10 }, false);
  assert.equal(f.game.levelIndex, 2);
  assert.deepEqual(f.game.run.door, { ...metro, motor: 9, size: 10, blade: 4 });
  assert.equal(f.game.data.admitted, 88);
  assert.equal(f.game.data.incomeBoostUntil, 0);
  f.game.destroy();
  const v1 = analyticsFixture({ version: 1, pass: { branches: 1, lifetime: 88 }, admitted: 13,
    levels: { promo: 20, gear: 9 }, incomeBoostUntil: Date.now() + 60000 }, false);
  assert.deepEqual(v1.game.run.door, plane);
  assert.equal(v1.game.data.admitted, 88);
  assert.equal(v1.game.data.incomeBoostUntil, 0);
  v1.game.destroy();
});

test('failed backup or campaign commit preserves the original JSON and retries the migration once', () => {
  const original = JSON.stringify({ version: 2, createdAt: 101, levels: { promo: 10 } });
  const backup = SAVE_KEY + ':legacy-gate-source';
  for (const fail of [backup, SAVE_KEY]) {
    const map = new Map([[SAVE_KEY, original]]);
    let failed = false;
    const storage = { getItem: (key: string) => map.get(key) ?? null, setItem(key: string, value: string) {
      if (!failed && key === fail) { failed = true; throw Error('quota'); }
      map.set(key, value);
    } } as Storage;
    const save = new PlayerSave(storage);
    assert.throws(() => save.load(), /quota/);
    assert.equal(map.get(SAVE_KEY), original);
    if (fail === SAVE_KEY) assert.equal(map.get(backup), original);
    assert.equal(save.load().cash.toIntegerString(), '100');
    assert.equal(map.get(backup), original);
    assert.equal(save.readLegacyGateBackup(101)?.levelIndex, 2);
    assert.equal(save.readLegacyGateBackup(102), undefined);
    assert.deepEqual(save.load().managerGiftBoxes, [0]);
  }
});

test('surviving original route receipts supply a placement floor after a rank reset', () => {
  const f = analyticsFixture({ version: 2, createdAt: 123, levels: { promo: 0 },
    analytics: { version: 1, trackingStarted: true, features: ['route_metro'], pending: [], highestLevel: 88,
      tutorial: {}, nextTutorialStep: 1 } }, false);
  assert.equal(f.game.levelIndex, 2);
  assert.deepEqual(f.game.run.door, metro);
  assert.equal(f.game.data.cash.toIntegerString(), '100');
  f.game.destroy();
});

test('restoring an explicit Start Over keeps the Subway even with a matching original saved locally', () => {
  const f = analyticsFixture({ createdAt: 123, legacyGateMigration: 1 }, false);
  f.store.set(SAVE_KEY + ':legacy-gate-source', JSON.stringify({ version: 2, createdAt: 123, pass: { branches: 1 } }));
  f.game.destroy();
  const restored = f.reload(false);
  assert.equal(restored.levelIndex, 0);
  assert.equal(restored.legacyCatchUpIndex, undefined);
  assert.equal(restored.chooseLegacyCatchUp(true), false);
  assert.deepEqual(restored.data.managerGiftBoxes, []);
  restored.destroy();
});
