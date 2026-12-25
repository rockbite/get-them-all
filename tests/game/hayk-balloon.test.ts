import assert from 'node:assert/strict';
import test from 'node:test';
import { Vector3 } from 'three/webgpu';
import { BigNumber } from '../../src/game-data/BigNumber';
import type { Gate } from '../../src/game/Gate';
import type { GameSession } from '../../src/game/GameSession';
import { remoteConfig } from '../../src/remote-config/RemoteConfig';
import { haykBalloonEnabled, haykBalloonKey } from '../../src/experiments/hayk-balloon/HaykBalloonExperiment';
import { bindHaykBalloonDock, placeHaykBalloonDock } from '../../src/experiments/hayk-balloon/HaykBalloonDock';
import { analyticsFixture } from './analyticsFixture';

const door = { gear: 0, flywheel: 0, motor: 0, size: 0, blade: 0 };
const treatment = { haykBalloonTestMode: 'on' };
const minimumReward = new BigNumber('1');

function expectedReward(game: GameSession, seconds: number) {
  const reward = game.run.productionPerSecond(new BigNumber()).mul(new BigNumber().set(seconds))
    .mul(new BigNumber().set(game.doorIncomeMultiplier)).mul(new BigNumber().set(game.vault.effect('suitcase'))).round();
  return reward.compareTo(minimumReward) < 0 ? reward.set(minimumReward) : reward;
}

test('control is the default; remote assignment and saved QA overrides select the treatment', () => {
  try {
    assert.equal(haykBalloonEnabled({}), false);
    remoteConfig.activate({ entries: [{ key: haykBalloonKey, kind: 'flag', value: true, groups: [], test: 0 }] }, 'player');
    assert.equal(haykBalloonEnabled({}), true);
    assert.equal(haykBalloonEnabled({ haykBalloonTestMode: 'off' }), false);
    const f = analyticsFixture({ levelIndex: 2 });
    f.game.previewBalloonOffer();
    assert.equal(f.game.balloonOfferSeconds, 30);
    f.game.destroy();
  } finally { remoteConfig.activate({ entries: [] }, ''); }
  assert.equal(haykBalloonEnabled({ haykBalloonTestMode: 'on' }), true);
});

for (const [levelIndex, threshold, stations] of [[1, 50, 2], [2, 10, 3]]) {
  test(`level ${levelIndex + 1} waits for ${threshold} paid progress steps, then 30 active seconds, once per venue`, t => {
    let now = 1_000_000;
    t.mock.method(Date, 'now', () => now);
    const f = analyticsFixture({ ...treatment, levelIndex,
      run: { stations: [threshold - 1, 1, ...Array(stations - 2).fill(0)], upgrades: [], door } });
    t.after(() => f.game.destroy());
    const tick = (seconds: number) => { now += seconds * 1000; f.game.tick(seconds); };
    tick(120);
    assert.equal(f.game.balloonOfferAmount, undefined);
    assert.equal(f.game.data.haykBalloonArrival?.remainingSeconds, 30);
    f.game.wallet.earn(BigNumber.fromSaveString('1e100'));
    assert.ok(f.game.buyStation(0));
    tick(15);
    assert.equal(f.game.balloonOfferAmount, undefined);
    f.game.destroy();
    now += 3_600_000;
    f.reload();
    assert.equal(f.game.data.haykBalloonTestMode, 'on');
    assert.equal(f.game.data.haykBalloonArrival?.remainingSeconds, 15);
    Object.assign(document, { hidden: true });
    tick(100);
    assert.equal(f.game.data.haykBalloonArrival?.remainingSeconds, 15);
    Object.assign(document, { hidden: false });
    tick(14);
    assert.equal(f.game.balloonOfferAmount, undefined);
    f.game.canStartBalloonOffer = () => false;
    tick(1);
    assert.equal(f.game.balloonOfferAmount, undefined);
    f.game.canStartBalloonOffer = () => true;
    tick(0);
    assert.ok(f.game.balloonOfferAmount);
    assert.ok(f.game.balloonOfferAmount!.equals(expectedReward(f.game, levelIndex === 1 ? 200 : 220)));
    assert.equal(f.game.balloonOfferSeconds, 30);
    assert.equal(f.persisted().haykBalloonArrival.shown, true);
    const until = f.game.balloonOfferUntil;
    now = until - 1;
    assert.ok(f.game.balloonOfferAmount);
    now = until;
    assert.equal(f.game.balloonOfferAmount, undefined);
    // The expired first offer does not repeat the progress gate or 30-second delay.
    tick(59);
    assert.equal(f.game.balloonOfferAmount, undefined);
    f.game.destroy();
    f.reload();
    tick(1);
    assert.ok(f.game.balloonOfferAmount);
    assert.ok(f.game.balloonOfferAmount!.equals(expectedReward(f.game, 150)));
  });
}

test('level 1 stays locked and entering level 3 starts its independent first-arrival gate', () => {
  const f = analyticsFixture(treatment);
  try {
    f.game.tick(120);
    f.game.startBalloonOffer();
    assert.equal(f.game.balloonOfferAmount, undefined);
    assert.equal(f.game.data.haykBalloonArrival, undefined);
    f.game.jumpToLevel(1);
    f.game.previewBalloonOffer();
    assert.equal(f.game.data.haykBalloonArrival?.shown, true);
    f.game.jumpToLevel(2);
    f.game.tick(120);
    assert.equal(f.game.balloonOfferAmount, undefined);
    assert.equal(f.game.data.haykBalloonArrival?.shown, false);
    assert.equal(f.game.data.haykBalloonArrival?.remainingSeconds, 30);
  } finally { f.game.destroy(); }
});

test('later campaign venues retain the normal 60-second arrival and get 30-second visits', () => {
  for (const [location, levelIndex] of [[0, 3], [1, 0], [1, 1], [1, 2]]) {
    const f = analyticsFixture({ ...treatment, location, levelIndex, balloonCooldown: 60 });
    try {
      f.game.tick(59);
      assert.equal(f.game.balloonOfferAmount, undefined);
      f.game.tick(1);
      assert.ok(f.game.balloonOfferAmount);
      assert.ok(f.game.balloonOfferAmount!.equals(expectedReward(f.game, 150)));
      assert.equal(f.game.balloonOfferSeconds, 30);
      assert.equal(f.game.data.haykBalloonArrival, undefined);
    } finally { f.game.destroy(); }
  }
});

test('150 times calculated income and cargo stays exact beyond native range, locks on selection and pays once', () => {
  const f = analyticsFixture({ ...treatment, levelIndex: 3, vaultRanks: { suitcase: 2 },
    incomeBoostUntil: Date.now() + 300_000 });
  const originalProduction = f.game.run.productionPerSecond;
  const income = BigNumber.fromSaveString('2e400');
  f.game.run.productionPerSecond = out => out.set(income);
  try {
    // The treatment owns the whole formula; old formula/multiplier experiments do not stack onto it.
    remoteConfig.activate({ entries: [
      { key: 'balloon_formula', kind: 'string', value: 'eatventure', groups: [], test: 0 },
      { key: 'balloon_reward_multiplier', kind: 'number', value: 3, groups: [], test: 0 },
    ] }, 'player');
    const expected = new BigNumber().set(income).mul(new BigNumber('150'))
      .mul(new BigNumber().set(f.game.doorIncomeMultiplier)).mul(new BigNumber().set(f.game.vault.effect('suitcase'))).round();
    f.game.startBalloonOffer();
    assert.ok(f.game.balloonOfferAmount!.equals(expected));
    const until = f.game.balloonOfferUntil;
    const selected = f.game.openBalloonOffer(until)!;
    f.game.data.incomeBoostUntil = 0;
    f.game.tick(.1);
    assert.ok(f.game.balloonOfferAmount!.equals(expected));
    f.game.run.productionPerSecond = originalProduction;
    f.game.destroy();
    f.reload();
    assert.ok(f.game.grantBalloonOfferAd('hayk-reward', selected, undefined, until));
    assert.ok(f.game.wallet.rings.equals(expected));
    assert.ok(f.game.grantBalloonOfferAd('hayk-reward', selected, undefined, until));
    assert.ok(f.game.wallet.rings.equals(expected));
    assert.equal(f.game.data.balloonCooldown, 60);
  } finally {
    f.game.destroy();
    remoteConfig.activate({ entries: [] }, '');
  }
});

for (const [levelIndex, multiplier] of [[1, 200], [2, 220]]) for (const collect of [false, true]) {
  test(`level ${levelIndex + 1} keeps its first ${multiplier}× quote through reload and uses 150× after ${collect ? 'collection' : 'expiry'}`, t => {
    let now = 1_000_000;
    t.mock.method(Date, 'now', () => now);
    const f = analyticsFixture({ ...treatment, levelIndex, vaultRanks: { suitcase: 2 } });
    t.after(() => f.game.destroy());
    f.game.startBalloonOffer();
    const until = f.game.balloonOfferUntil;
    assert.ok(f.game.balloonOfferAmount!.equals(expectedReward(f.game, multiplier)));
    assert.equal(f.persisted().haykBalloonArrival.firstOfferUntil, until);
    // The first-flight marker must survive the arrival being marked shown and production changing.
    f.game.run.upgradeStation(0);
    f.game.data.incomeBoostUntil = now + 300_000;
    f.game.tick(0);
    assert.ok(f.game.balloonOfferAmount!.equals(expectedReward(f.game, multiplier)));
    f.game.destroy();
    f.reload();
    f.game.tick(0);
    assert.ok(f.game.balloonOfferAmount!.equals(expectedReward(f.game, multiplier)));
    const selected = f.game.openBalloonOffer(until)!;
    f.game.data.incomeBoostUntil = 0;
    f.game.tick(0);
    assert.ok(f.game.balloonOfferAmount!.equals(selected));
    f.game.destroy();
    f.reload();
    assert.ok(f.game.balloonOfferAmount!.equals(selected));
    if (collect) assert.ok(f.game.grantBalloonOfferAd('first-bonus', selected, undefined, until));
    else now = until;
    now += 60_000;
    f.game.tick(60);
    assert.ok(f.game.balloonOfferAmount!.equals(expectedReward(f.game, 150)));
    assert.equal(f.game.data.haykBalloonArrival?.firstOfferUntil, undefined);
    f.game.destroy();
    f.reload();
    f.game.tick(0);
    assert.ok(f.game.balloonOfferAmount!.equals(expectedReward(f.game, 150)));
  });
}

test('a legacy shown receipt does not award another first-offer bonus', () => {
  const f = analyticsFixture({ ...treatment, levelIndex: 1,
    haykBalloonArrival: { location: 0, levelIndex: 1, remainingSeconds: 0, shown: true } });
  try {
    f.game.startBalloonOffer();
    assert.ok(f.game.balloonOfferAmount!.equals(expectedReward(f.game, 150)));
  } finally { f.game.destroy(); }
});

test('replacing a first preview does not carry its bonus into a second offer with the same timestamp', t => {
  t.mock.method(Date, 'now', () => 1_000_000);
  const f = analyticsFixture({ ...treatment, levelIndex: 1 });
  try {
    f.game.previewBalloonOffer();
    assert.ok(f.game.balloonOfferAmount!.equals(expectedReward(f.game, 200)));
    f.game.previewBalloonOffer();
    assert.ok(f.game.openBalloonOffer(f.game.balloonOfferUntil)!.equals(expectedReward(f.game, 150)));
  } finally { f.game.destroy(); }
});

test('a failed first launch does not consume its arrival gate', () => {
  const f = analyticsFixture({ ...treatment, levelIndex: 1,
    run: { stations: [50, 1], upgrades: [], door } });
  try {
    f.game.canStartBalloonOffer = () => false;
    f.game.tick(30);
    const before = f.game.data.haykBalloonArrival;
    f.controls.failingSave = true;
    assert.throws(() => f.game.startBalloonOffer(), /quota/);
    assert.equal(f.game.data.balloonOffer, undefined);
    assert.equal(f.game.data.haykBalloonArrival, before);
    assert.equal(before?.shown, false);
    f.controls.failingSave = false;
    f.game.canStartBalloonOffer = () => true;
    f.game.tick(0);
    assert.ok(f.game.balloonOfferAmount);
    assert.ok(f.game.balloonOfferAmount!.equals(expectedReward(f.game, 200)));
    assert.equal(f.game.data.haykBalloonArrival?.firstOfferUntil, f.game.balloonOfferUntil);
  } finally { f.controls.failingSave = false; f.game.destroy(); }
});

test('the dock binding leaves control and event worlds unchanged', () => {
  const gate = { radius: 4, height: 1.2 } as Gate;
  const dock = new Vector3(1, 2, 3), original = dock.clone();
  const campaign = { data: { haykBalloonTestMode: 'off' as 'off' | 'on' }, suspended: false };
  bindHaykBalloonDock(gate, campaign);
  placeHaykBalloonDock(gate, dock);
  assert.deepEqual(dock, original);
  campaign.data.haykBalloonTestMode = 'on';
  bindHaykBalloonDock(gate, campaign);
  placeHaykBalloonDock(gate, dock);
  assert.notEqual(dock.x, original.x);
  assert.notEqual(dock.z, original.z);
  assert.equal(dock.y, original.y);
  campaign.suspended = true;
  dock.copy(original);
  placeHaykBalloonDock(gate, dock);
  assert.deepEqual(dock, original);
});
