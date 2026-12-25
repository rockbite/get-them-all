import assert from 'node:assert/strict';
import test from 'node:test';
import { BigNumber } from '../../src/game-data/BigNumber';
import { levelForCity } from '../../src/game/economy/Balance';
import { doorUpgradeIds } from '../../src/game/economy/types';
import { wheelAfterLevel } from '../../src/game/economy/WheelSteps';
import { haykBalloonEnabled } from '../../src/experiments/hayk-balloon/HaykBalloonExperiment';
import { remoteConfig } from '../../src/remote-config/RemoteConfig';
import { analyticsFixture } from './analyticsFixture';

const minimumReward = new BigNumber('1');

function activate(enabled: boolean) {
  remoteConfig.activate({ entries: [
    { key: 'early_game_enabled', kind: 'flag', value: enabled, groups: [], test: 0 },
    { key: 'early_v9_wheel', kind: 'flag', value: false, groups: [], test: 0 },
    { key: 'hayk_balloon_enabled', kind: 'flag', value: false, groups: [], test: 0 },
  ] }, 'player');
}

test('local play defaults a fresh campaign to combined unless assigned to control', t => {
  t.after(() => remoteConfig.activate({ entries: [] }, ''));
  for (const control of [false, true]) {
    const groups = control ? [{ name: 'control', percent: 100, value: false }] : [];
    remoteConfig.activate({ entries: [{ key: 'early_game_enabled', kind: 'flag', value: false, groups, test: 1 }] }, 'player');
    remoteConfig.setUnassignedFlag('early_game_enabled', true);
    const f = analyticsFixture();
    try { assert.equal(f.game.data.earlyGameEnabled, !control); }
    finally { f.game.destroy(); }
  }
});

for (const enabled of [false, true]) test(`combined ${enabled ? 'treatment' : 'control'} stays consistent through levels 1–4 and reloads`, t => {
  activate(enabled);
  const f = analyticsFixture();
  t.after(() => { f.game.destroy(); remoteConfig.activate({ entries: [] }, ''); });
  assert.equal(f.game.data.earlyV9Wheel, false, 'the combined flag needs no standalone wheel assignment');
  for (let index = 0; index < 3; index++) {
    const { game } = f;
    assert.equal(game.levelIndex, index);
    assert.equal(game.data.earlyGameEnabled, enabled);
    assert.equal(haykBalloonEnabled(game.data), enabled);
    assert.equal(game.level, levelForCity(index, 1, undefined, false, enabled));
    const pace = enabled && index < 2 ? 1.3 : 1;
    assert.equal(game.run.walkSpeed, pace);
    assert.ok(game.run.stationWalkSpeeds.every(speed => speed === pace));
    if (enabled && index === 2) {
      // The two additional size ranks come from the original v9 catalog, not the v12 table.
      assert.equal(game.level.door.size.length, 3);
      assert.ok(game.run.doorPrice('size')!.equals(new BigNumber('4297117')));
      assert.ok(game.level.door.size[2].equals(new BigNumber('72750000')));
    }
    game.wallet.earn(BigNumber.fromSaveString('1e100'));
    for (const part of doorUpgradeIds) while (game.run.doorPrice(part)) assert.ok(game.buyDoor(part));
    const installed = { ...game.run.door };
    for (let i = 0; i < game.run.stationLevels.length; i++) {
      while (game.run.stationLevels[i] < game.level.maxStationLevel) game.run.upgradeStation(i);
    }
    const expected = enabled && index < 2 ? installed : { gear: 3, flywheel: 0, motor: 0, size: 0, blade: 0 };
    assert.ok(game.finishLevel());
    assert.deepEqual(f.persisted().run.door, expected);
    game.continueToNextLevel();
    assert.deepEqual(game.run.door, expected);
    assert.ok(game.wallet.rings.equals(BigNumber.ZERO));
    activate(!enabled);
    game.destroy();
    f.reload();
    assert.deepEqual(f.game.run.door, expected);
    assert.equal(f.persisted().earlyGameEnabled, enabled);
  }
  assert.equal(f.game.level, levelForCity(3, 1));
  assert.equal(f.game.run.walkSpeed, 1);
  assert.deepEqual(f.events('level_start').slice(0, 3).map(row => row.params.early_wheel_profile),
    Array(3).fill(enabled ? 'combined' : 'current'));
});

for (const [levelIndex, threshold, seconds] of [[1, 50, 200], [2, 10, 220]]) {
  test(`combined level ${levelIndex + 1} keeps Hayk's natural arrival and first reward`, t => {
    activate(false);
    let now = 1_000_000;
    t.mock.method(Date, 'now', () => now);
    const f = analyticsFixture({ earlyGameEnabled: true, haykBalloonTestMode: 'off', levelIndex,
      run: { stations: [threshold - 1, 1, ...Array(levelIndex - 1).fill(0)], upgrades: [],
        door: { gear: 1, flywheel: 1, motor: 2, size: 0, blade: 0 } } });
    t.after(() => { f.game.destroy(); remoteConfig.activate({ entries: [] }, ''); });
    f.game.tick(120);
    assert.equal(f.game.balloonOfferAmount, undefined);
    f.game.wallet.earn(BigNumber.fromSaveString('1e100'));
    assert.ok(f.game.buyStation(0));
    f.game.tick(15);
    f.game.destroy();
    now += 3_600_000;
    f.reload();
    assert.equal(f.game.data.haykBalloonArrival?.remainingSeconds, 15);
    f.game.tick(14);
    assert.equal(f.game.balloonOfferAmount, undefined);
    f.game.tick(1);
    const expected = f.game.run.productionPerSecond(new BigNumber()).mul(new BigNumber().set(seconds))
      .mul(new BigNumber().set(f.game.doorIncomeMultiplier)).round();
    if (expected.compareTo(minimumReward) < 0) expected.set(minimumReward);
    assert.ok(f.game.balloonOfferAmount!.equals(expected));
    assert.equal(f.game.balloonOfferSeconds, 30);
  });
}

test('new combined assignments do not rewrite an existing control or standalone wheel campaign', t => {
  activate(true);
  t.after(() => remoteConfig.activate({ entries: [] }, ''));
  for (const earlyV9Wheel of [false, true]) {
    const f = analyticsFixture({ earlyV9Wheel });
    try {
      assert.equal(f.game.data.earlyGameEnabled, false);
      assert.equal(f.game.data.earlyV9Wheel, earlyV9Wheel);
      assert.equal(haykBalloonEnabled(f.game.data), false);
      assert.equal(f.game.level, levelForCity(0, 1, undefined, earlyV9Wheel));
    } finally { f.game.destroy(); }
  }
});

test('combined wheel changes stop after level 3 and never affect later cities or difficulty scaling', () => {
  const installed = { gear: 4, flywheel: 4, motor: 7, size: 3, blade: 1 };
  for (const location of [0, 1, 59]) for (const levelIndex of [0, 1, 2, 3, 6]) {
    if (location === 0 && levelIndex < 3) continue;
    assert.deepEqual(levelForCity(levelIndex, location + 1, undefined, false, true), levelForCity(levelIndex, location + 1));
    assert.deepEqual(wheelAfterLevel(installed, { location, levelIndex, earlyGameEnabled: true }),
      { gear: 3, flywheel: 0, motor: 0, size: 0, blade: 0 });
  }
  const difficulty = { priceMultiplier: .6, smoothEarlyRanks: true };
  const scaled = levelForCity(2, 1, difficulty, false, true);
  assert.deepEqual(scaled.door, levelForCity(2, 1, undefined, false, true).door);
  assert.ok(scaled.finishPrice.equals(levelForCity(2, 1, difficulty).finishPrice));
});

test('sequential console level jumps preserve the combined wheel into levels 2 and 3', () => {
  const installed = { gear: 4, flywheel: 4, motor: 4, size: 0, blade: 0 };
  const f = analyticsFixture({ earlyGameEnabled: true,
    run: { stations: [1], upgrades: [], door: installed } });
  try {
    f.game.jumpToLevel(1);
    assert.deepEqual(f.game.run.door, installed);
    f.game.jumpToLevel(2);
    assert.deepEqual(f.game.run.door, installed);
    f.game.jumpToLevel(3);
    assert.deepEqual(f.game.run.door, { gear: 3, flywheel: 0, motor: 0, size: 0, blade: 0 });
  } finally { f.game.destroy(); }
});
