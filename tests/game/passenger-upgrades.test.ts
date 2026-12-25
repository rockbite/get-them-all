import test from 'node:test';
import assert from 'node:assert/strict';
import { BigNumber } from '../../src/game-data/BigNumber';
import { levels } from '../../src/game/economy/Balance';
import { LevelRun } from '../../src/game/economy/LevelRun';
import { PassengerFares, VipRole, type FareCarrier } from '../../src/game/economy/PassengerFares';

test('twenty waiting passengers pay 30 after spawning at 10, while paid passengers and other stations stay unchanged', t => {
  const run = new LevelRun(levels[1]);
  run.upgradeStation(1);
  const base = new BigNumber('10'), otherBase = new BigNumber('7');
  t.mock.method(run, 'stationValue', (station: number) => station === 0 ? base : otherBase);
  const ledger = new PassengerFares(run, [0, 0]), paid = new BigNumber();
  const alreadyPaid: FareCarrier = {}, waiting: FareCarrier = {}, other: FareCarrier = {}, fresh: FareCarrier = {};
  ledger.track(alreadyPaid, 0);
  ledger.track(waiting, 0, false, 20);
  ledger.release(0, 21);
  ledger.track(other, 1);
  ledger.release(1, 1);
  assert.equal(ledger.settleAtDoor(0, 1, 1, paid, 1, alreadyPaid).compareTo(new BigNumber('10')), 0);

  run.upgradeStation(0);
  base.set(30);
  ledger.track(fresh, 0);
  ledger.release(0, 1);
  // Actual wheel order can differ from spawn order.
  assert.equal(ledger.settleAtDoor(0, 1, 1, paid, 1, fresh).compareTo(new BigNumber('30')), 0);
  assert.equal(ledger.settleAtDoor(0, 20, 1, paid, 1, waiting).compareTo(new BigNumber('600')), 0);
  assert.equal(ledger.settleAtDoor(1, 1, 1, paid, 1, other).compareTo(otherBase), 0);
  assert.throws(() => ledger.settleAtDoor(0, 1, 1, paid, 1, alreadyPaid));
  assert.deepEqual(ledger.snapshot(), [[], []]);
});

test('repeated upgrades preserve rolled quality and trip bonuses without accumulating rounding error across saves', t => {
  const run = new LevelRun(levels[0]);
  const base = new BigNumber('3');
  t.mock.method(run, 'stationValue', () => base);
  run.effects.replaceSources([{ highValueChance: 1, postUpgradeFareBonus: 1 }]);
  run.upgradeStation(0);
  let ledger = new PassengerFares(run, [0]);
  ledger.release(0, 3, 1.2);
  // 3 base × 1.2 trip × 2 Triage × 6 quality rounds to 43 at spawn.
  assert.equal(BigNumber.fromSaveString(ledger.snapshot()[0][0][1]).compareTo(new BigNumber('43')), 0);
  run.effects.replaceSources([]);
  run.upgradeStation(0);
  base.set(10);
  ledger = new PassengerFares(run, [3], JSON.parse(JSON.stringify(ledger.snapshot())));
  const paid = new BigNumber();
  assert.equal(ledger.settleAtDoor(0, 1, 1, paid).compareTo(new BigNumber('144')), 0);
  run.upgradeStation(0);
  base.set(11);
  // Recompute 11 × 14.4, then apply the fling tip and income boost.
  const expected = new BigNumber('11').mul(new BigNumber('14.4')).round().mul(new BigNumber('1.5')).round().mul(new BigNumber('2'));
  assert.equal(ledger.settleAtDoor(0, 1, 1.5, paid, 2).compareTo(expected), 0);
  ledger = new PassengerFares(run, [1], JSON.parse(JSON.stringify(ledger.snapshot())));
  run.upgradeStation(0);
  base.set(13);
  assert.equal(ledger.settle(0, 1, 1, paid).compareTo(new BigNumber('187')), 0);
});

test('an unpaid VIP gets the upgraded base fare and retains its captured rescue bonus', t => {
  const run = new LevelRun(levels[0]), base = new BigNumber('10');
  t.mock.method(run, 'stationValue', () => base);
  const ledger = new PassengerFares(run, [0], undefined, { effect: () => 1 }, () => 0);
  const vip: FareCarrier = {};
  ledger.track(vip, 0);
  ledger.release(0, 1);
  assert.equal(vip.fare!.role, VipRole.Vip);
  const bonus = new BigNumber().set(vip.fare!.rescueBonus!);
  const saved = JSON.parse(JSON.stringify(ledger.snapshot()));
  run.upgradeStation(0);
  base.set(30);
  const restored = new PassengerFares(run, [1], saved), paid = new BigNumber();
  assert.equal(restored.settleAtDoor(0, 1, 1, paid).compareTo(new BigNumber('30').add(bonus)), 0);
  assert.equal(ledger.settleAtDoor(0, 1, 1, paid, 1, vip).compareTo(new BigNumber('30').add(bonus)), 0);
});

test('legacy unpaid fares keep their relative bonus when upgraded and saved with the new rank', t => {
  const run = new LevelRun(levels[0]), base = new BigNumber('10');
  t.mock.method(run, 'stationValue', () => base);
  const ledger = new PassengerFares(run, [2], [[[1, '1e1'], [1, '6e1', 0, 0, 6]]]);
  const saved = JSON.parse(JSON.stringify(ledger.snapshot()));
  run.upgradeStation(0);
  base.set(30);
  const restored = new PassengerFares(run, [2], saved);
  assert.equal(restored.settle(0, 2, 1, new BigNumber()).compareTo(new BigNumber('210')), 0);
});

test('a legacy passenger already behind the saved station rank receives the next full upgraded fare', t => {
  const run = new LevelRun(levels[0]), base = new BigNumber('20');
  t.mock.method(run, 'stationValue', () => base);
  const ledger = new PassengerFares(run, [2], [[[1, '1e1'], [1, '6e1', 0, 0, 6]]]);
  run.upgradeStation(0);
  base.set(30);
  assert.equal(ledger.settle(0, 2, 1, new BigNumber()).compareTo(new BigNumber('210')), 0);
});

test('unpaid fares follow station value purchases and remain BigNumbers beyond native range', () => {
  const run = new LevelRun(levels[1]);
  const ledger = new PassengerFares(run, [0, 0]), paid = new BigNumber();
  ledger.release(0, 2);
  const upgrade = run.def.upgrades.find(entry => entry.value !== undefined && run.upgradeOffered(entry))!;
  assert.ok(upgrade);
  assert.ok(run.buyUpgrade(upgrade.id));
  assert.equal(ledger.settle(0, 1, 1, paid).compareTo(run.stationValue(0)), 0);
  run.upgradeStation(0);
  run.stationValue(0).set(BigNumber.fromSaveString('3e400'));
  const restored = new PassengerFares(run, [1, 0], JSON.parse(JSON.stringify(ledger.snapshot())));
  assert.equal(restored.settleAtDoor(0, 1, 1, paid).toSaveString(), '3e400');
});
