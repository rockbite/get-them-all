import assert from 'node:assert/strict';
import test from 'node:test';
import { BigNumber } from '../../src/game-data/BigNumber';
import { levelForCity } from '../../src/game/economy/Balance';
import { remoteConfig } from '../../src/remote-config/RemoteConfig';
import { analyticsFixture } from './analyticsFixture';

function activate(enabled: boolean) {
  remoteConfig.activate({ entries: [{ key: 'early_v9_wheel', kind: 'flag', value: enabled, groups: [], test: 0 }] }, 'player');
}

for (const enabled of [false, true]) {
  test('fresh wheel profile survives reload and both venue transitions: ' + (enabled ? 'B' : 'A'), () => {
    activate(enabled);
    const f = analyticsFixture();
    try {
      const { game } = f;
      const expectedPace = enabled ? 1.3 : 1;
      assert.equal(game.run.walkSpeed, expectedPace);
      assert.deepEqual(game.run.stationWalkSpeeds, [expectedPace]);
      assert.equal(f.persisted().earlyV9Wheel, enabled);
      assert.equal(f.events('level_start')[0].params.early_wheel_profile, enabled ? 'v9' : 'current');
      game.wallet.earn(BigNumber.fromSaveString('1e8'));
      for (const part of ['gear', 'flywheel', 'motor', 'motor'] as const) assert.ok(game.buyDoor(part));
      const motor2 = new BigNumber(enabled ? '186' : '296');
      assert.equal(game.data.levelSpentRings.compareTo(new BigNumber('18').add(motor2)), 0);
      assert.equal(new BigNumber(String(f.events('upgrade').at(-1)!.params.price)).compareTo(motor2), 0);
      const closeVenue = () => {
        const { game } = f;
        for (let i = 0; i < game.run.stationLevels.length; i++) {
          while (game.run.stationLevels[i] < game.level.maxStationLevel) game.run.upgradeStation(i);
        }
        game.wallet.earn(BigNumber.fromSaveString('1e8'));
        assert.ok(game.finishLevel());
        game.destroy();
        f.reload();
      };
      activate(!enabled);
      game.destroy();
      f.reload();
      assert.equal(f.game.run.doorPrice('motor')!.compareTo(new BigNumber(enabled ? '296' : '373')), 0);
      closeVenue();
      assert.deepEqual(f.game.run.door, { gear: 1, flywheel: enabled ? 1 : 0, motor: enabled ? 2 : 0, size: 0, blade: 0 });
      assert.equal(f.game.run.walkSpeed, expectedPace);
      assert.deepEqual(f.game.run.stationWalkSpeeds, [expectedPace, expectedPace]);
      assert.equal(f.game.run.doorPrice('size')!.compareTo(new BigNumber(enabled ? '485' : '51')), 0);
      assert.equal(f.game.run.doorPrice('blade')!.compareTo(new BigNumber(enabled ? '20626' : '60')), 0);
      f.game.wallet.earn(BigNumber.fromSaveString('1e8'));
      for (const part of ['gear', 'gear', 'gear', 'motor', 'size', 'blade'] as const) assert.ok(f.game.buyDoor(part));
      closeVenue();
      assert.deepEqual(f.game.run.door, { gear: 3, flywheel: 0, motor: 0, size: 0, blade: 0 });
      assert.equal(f.game.level, levelForCity(2, 1));
      assert.equal(f.game.run.walkSpeed, 1);
      assert.deepEqual(f.game.run.stationWalkSpeeds, [1, 1, 1]);
      assert.equal(f.game.wallet.rings.compareTo(BigNumber.ZERO), 0);
    } finally {
      f.game.destroy();
      remoteConfig.activate({ entries: [] }, '');
    }
  });
}

test('pre-existing saves stay on current prices when B is assigned', () => {
  activate(true);
  const f = analyticsFixture({});
  try {
    assert.equal(f.game.data.earlyV9Wheel, false);
    assert.equal(f.game.level, levelForCity(0, 1));
    assert.deepEqual(levelForCity(0, 2, undefined, true).door, levelForCity(0, 2).door);
  } finally {
    f.game.destroy();
    remoteConfig.activate({ entries: [] }, '');
  }
});
