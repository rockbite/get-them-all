import test from 'node:test';
import assert from 'node:assert/strict';
import { BigNumber } from '../../src/game-data/BigNumber';
import { levels } from '../../src/game/economy/Balance';
import { EvacuationEffects } from '../../src/game/economy/EvacuationEffects';
import { LevelRun } from '../../src/game/economy/LevelRun';
import { PassengerFares } from '../../src/game/economy/PassengerFares';
import { WalkerStations } from '../../src/game/stations/WalkerStations';

test('quality bonuses stack across sources, higher rolls take priority, released value survives unequipping and reload', () => {
  const rolls = [0.1, 0.9, 0.4, 0.9, 0.7];
  const effects = new EvacuationEffects(() => {
    assert.ok(rolls.length);
    return rolls.shift()!;
  });
  const run = new LevelRun(levels[0], undefined, effects);
  const ledger = new PassengerFares(run, [0]);
  effects.replaceSources([{ highValueChance: .25, highestValueChance: .2 }, { highValueChance: .25, highValueBonus: 1 }]);
  ledger.release(0, 3);
  assert.equal(rolls.length, 0);
  effects.replaceSources([]);
  ledger.release(0, 1);
  const restored = new PassengerFares(run, [4], ledger.snapshot());
  const unit = run.stationValue(0), paid = new BigNumber();
  for (const multiplier of [26, 12, 1, 1]) {
    assert.equal(restored.settle(0, 1, 1, paid).compareTo(new BigNumber().set(unit).mul(multiplier)), 0);
  }
  assert.deepEqual(restored.snapshot(), [[]]);
  effects.replaceSources([{ highestValueChance: .8 }, { highestValueChance: .6, highestValueBonus: .5 }]);
  assert.equal(effects.circleMultiplier(), 39);
});

test('the campaign income estimate accounts for a premium fare anywhere in each ten, while offline income keeps its base rate', () => {
  const run = new LevelRun(levels[0]), base = run.productionPerSecond(new BigNumber());
  const away = run.offlineProductionPerSecond(new BigNumber());
  run.effects.replaceSources([{ highestValueChance: .1, outbreakBonus: 1 }]);
  const expectedOrdinary = .9 + .1 * 26;
  const expectedPeak = .9 ** 10 + (1 - .9 ** 10) * 26;
  assert.equal(run.productionPerSecond(new BigNumber()).compareTo(base.mul(expectedOrdinary + expectedPeak / 10)), 0);
  assert.equal(run.offlineProductionPerSecond(new BigNumber()).compareTo(away), 0);
});

test('an instant doubled trip becomes ready on its first step, keeps full circle value and unloads once across a save', () => {
  const run = new LevelRun(levels[0]), normal = run.outingCount(0);
  run.effects.replaceSources([{ instantArrival: 1, doubleGroup: 1 }]);
  const station = new WalkerStations(run);
  const blocked = () => 0, releaseAll = (_i: number, n: number) => n;
  station.tick(1/60, blocked, releaseAll);
  assert.equal(station.readyAt(0), normal * 2);
  const restored = new WalkerStations(run, station.snapshot(), [], station.dispatchSnapshot());
  run.effects.replaceSources([]);
  const ledger = new PassengerFares(run, [0]);
  let released = 0;
  const take = (i: number, count: number) => {
    released += count;
    ledger.release(i, count);
    return count;
  };
  for (let i = 0; i < 12; i++) restored.tick(1/60, () => 1, take);
  assert.equal(released + restored.held, 2 * normal);
  const after = new WalkerStations(run, restored.snapshot(), [], restored.dispatchSnapshot());
  assert.equal(after.readyAt(0), 2 * normal - released);
  for (let i = 0; i < 12; i++) after.tick(1/60, () => 100, take);
  assert.equal(released, 2 * normal);
  assert.equal(ledger.settle(0, released, 1, new BigNumber()).compareTo(new BigNumber().set(run.stationValue(0)).mul(released)), 0);
});

test('a saved unlock delivers one opening load and the next load takes a full cycle', () => {
  const run = new LevelRun(levels[1]);
  let station = new WalkerStations(run);
  run.upgradeStation(1);
  // A purchase saves the new level before the station advances its clock.
  const reload = () => new WalkerStations(run, station.snapshot(), [], station.dispatchSnapshot());
  station = reload();
  let released = 0;
  const take = (i: number, count: number) => {
    if (i === 1) released += count;
    return count;
  };
  const opening = run.outingCount(1);
  station.tick(.01, () => 0, take);
  assert.equal(station.readyAt(1), opening);
  station = reload();
  run.upgradeStation(1);
  station.tick(.13, () => Infinity, take);
  assert.equal(released, opening);
  station = reload();
  const period = run.outingSeconds(1);
  station.tick(period - .15, () => Infinity, take);
  assert.equal(released + station.heldAt(1), opening);
  station.tick(.01, () => Infinity, take);
  assert.equal(station.readyAt(1), run.outingCount(1));
});

test('a failed instant roll waits the full interval, including after a mid-cycle restore', () => {
  let attempts = 0;
  const effects = new EvacuationEffects(() => { attempts++; return .99; });
  effects.replaceSources([{ instantArrival: .5 }]);
  const run = new LevelRun(levels[0], undefined, effects);
  const first = new WalkerStations(run), room = () => 0, spawn = () => 0;
  first.tick(.01, room, spawn);
  const next = new WalkerStations(run, first.snapshot(), [], first.dispatchSnapshot());
  for (let i = 0; i < 10; i++) next.tick(.01, room, spawn);
  assert.equal(attempts, 1);
  assert.equal(next.held, 0);
  next.tick(run.outingSeconds(0) - .11, room, spawn);
  assert.equal(next.held, run.outingCount(0));
});

test('the next ten upgraded-station passengers earn the Triage fare across saves, mixed manifests and a refresh', () => {
  const effects = new EvacuationEffects();
  effects.replaceSources([{ postUpgradeFareBonus: 1, highValueChance: 1 }]);
  const run = new LevelRun(levels[1], undefined, effects);
  run.upgradeStation(1); // unlocking another station does not spend the first station's window.
  assert.equal(run.triageRemainingAt(1), 0);
  const paidSnapshot = run.stationPurchaseSnapshot(0);
  run.upgradeStation(0);
  assert.deepEqual(run.snapshot(), paidSnapshot);
  const ledger = new PassengerFares(run, [0, 0]);
  ledger.release(0, 3);
  ledger.release(1, 1);
  const nextRun = new LevelRun(levels[1], run.snapshot(), effects);
  const after = new PassengerFares(nextRun, [3, 1], ledger.snapshot());
  after.release(0, 10, 3); // marked trip overlaps only the seven remaining Triage fares
  const unit = run.stationValue(0), payout = new BigNumber();
  for (const [n, multiplier] of [[3, 12], [7, 36], [3, 18]]) {
    assert.equal(after.settle(0, n, 1, payout).compareTo(new BigNumber().set(unit).mul(multiplier).round().mul(n)), 0);
  }
  assert.equal(nextRun.triageRemainingAt(0), 0);
  nextRun.upgradeStation(0);
  nextRun.upgradeStation(0);
  assert.equal(nextRun.triageRemainingAt(0), 10);
});

test('Blasting Engineer discounts the purchase of level 25 onward and leaves the finish fee and other purchases alone', () => {
  const effects = new EvacuationEffects();
  effects.replaceSources([{ deepLevelDiscount: .30 }]);
  const full = new LevelRun(levels[1]);
  const cheaper = new LevelRun(levels[1], undefined, effects);
  for (let target = 2; target <= 26; target++) {
    const expected = new BigNumber().set(full.stationCost(0)!);
    if (target >= 25) expected.mul(.7);
    assert.equal(cheaper.stationCost(0)!.compareTo(expected), 0, 'target ' + target);
    full.upgradeStation(0);
    cheaper.upgradeStation(0);
  }
  assert.equal(cheaper.stationCost(1)!.compareTo(full.stationCost(1)!), 0);
  assert.equal(cheaper.finishPrice.compareTo(full.finishPrice), 0);
  assert.equal(cheaper.doorPrice('gear')!.compareTo(full.doorPrice('gear')!), 0);
});

test('Dispatch samples strictly below half a turn at the start of each trip', () => {
  const run = new LevelRun(levels[0]);
  run.effects.replaceSources([{ expressTripTimeReduction: 1/3, expressTripFareBonus: .2 }]);
  assert.deepEqual([0, 3, 4, 5].map(n => run.effects.expressFareFactor(n, 8)), [1.2, 1.2, 1, 1]);
  assert.deepEqual([3, 4].map(n => run.effects.expressFareFactor(n, 7)), [1.2, 1]);
  const period = run.outingSeconds(0), held = () => 0;
  const first = new WalkerStations(run);
  first.tick(period / 3, held, held, undefined, 3, 8);
  assert.equal(first.held, 0);
  const restored = new WalkerStations(run, first.snapshot(), [], first.dispatchSnapshot());
  restored.tick(period / 3, held, held, undefined, 4, 8);
  assert.equal(restored.held, run.outingCount(0));
  assert.deepEqual(restored.dispatchSnapshot().tripFares, [[1.2]]);
  restored.tick(period * .7, held, held, undefined, 4, 8);
  restored.tick(period * .29, held, held, undefined, 0, 8);
  assert.equal(restored.held, run.outingCount(0));
  restored.tick(period * .01, held, held, undefined, 0, 8);
  assert.equal(restored.held, run.outingCount(0) * 2);
  assert.deepEqual(restored.dispatchSnapshot().tripFares, [[1.2, 1]]);
});

test('an express manifest pays the locked fare after a manager upgrade, stage reload and partial release', () => {
  const run = new LevelRun(levels[1]);
  run.effects.replaceSources([{ expressTripTimeReduction: 1/3, expressTripFareBonus: .2, fourthTripFareBonus: 2, postUpgradeFareBonus: 1 }]);
  do { run.upgradeStation(0); } while (run.outingCount(0) < 2);
  const period = run.outingSeconds(0), count = run.outingCount(0), blocked = () => 0;
  const before = new WalkerStations(run, [0, 0], [], {
    phases: [0, 0], ready: [0, 0], subwayRemainders: [0, 0], nextDispatch: 0, firstOutlet: 0,
    fourthTripProgress: [3, 0],
  });
  before.tick(period / 3, blocked, blocked, undefined, 1, 8);
  const saved = before.dispatchSnapshot();
  assert.equal(saved.expressTrips?.[0]?.fare, 1.2);
  run.effects.replaceSources([{ expressTripTimeReduction: .5, expressTripFareBonus: .23, fourthTripFareBonus: 2, postUpgradeFareBonus: 1 }]);
  const resumed = new WalkerStations(run, before.snapshot(), [], saved);
  resumed.tick(period / 3, blocked, blocked, undefined, 4, 8);
  const held = resumed.dispatchSnapshot();
  assert.equal(held.tripFares?.[0][0], 3 * 1.2);
  const restored = new WalkerStations(run, resumed.snapshot(), [], held);
  const ledger = new PassengerFares(run, [0, 0]);
  let paid = 0;
  const release = (i: number, n: number, _weight: number, fare: number) => {
    assert.equal(fare, 3 * 1.2);
    ledger.release(i, n, fare);
    paid += n;
    return n;
  };
  restored.tick(.13, () => 1, release, undefined, 5, 8);
  const final = new WalkerStations(run, restored.snapshot(), [], restored.dispatchSnapshot());
  final.tick(.13, () => 100, release, undefined, 5, 8);
  assert.equal(paid, count);
  assert.equal(ledger.settle(0, count, 1, new BigNumber()).compareTo(
    new BigNumber('7.2').mul(run.stationValue(0)).round().mul(new BigNumber().set(count))), 0);
});

test('a speed-only save finishes its original trip at the original fare before new Robot rewards begin', () => {
  const run = new LevelRun(levels[0]);
  run.effects.replaceSources([{ expressTripTimeReduction: 1/3, expressTripFareBonus: .2 }]);
  const saved = { phases: [.5], ready: [0], subwayRemainders: [0], nextDispatch: 0, firstOutlet: 0,
    rollOnStart: [false], tripTimeFactors: [2/3] };
  const restored = new WalkerStations(run, [0], [], saved);
  const charged: number[] = [];
  const take = (_i: number, n: number, _weight: number, fare: number) => { charged.push(fare); return n; };
  restored.tick(run.outingSeconds(0) / 3, () => 100, take, undefined, 1, 8);
  restored.tick(run.outingSeconds(0) * 2/3, () => 100, take, undefined, 1, 8);
  restored.tick(.13, () => 100, take, undefined, 1, 8);
  assert.deepEqual(charged, [1, 1.2]);
});

test('Raptor marks the fourth actual station load and preserves its fare on partial dispatch and reload', () => {
  const run = new LevelRun(levels[1]);
  run.effects.replaceSources([{ fourthTripFareBonus: 2 }]);
  while (run.outingCount(0) < 2) assert.ok(run.upgradeStation(0));
  const period = run.outingSeconds(0), load = run.outingCount(0), blocked = () => 0;
  let station = new WalkerStations(run);
  const multipliers: number[] = [];
  const take = (_i: number, n: number, _weight: number, fee: number) => {
    for (let j = 0; j < n; j++) multipliers.push(fee);
    return n;
  };
  for (let trip = 0; trip < 3; trip++) {
    station.tick(period, () => 100, take);
  }
  station = new WalkerStations(run, station.snapshot(), [], station.dispatchSnapshot());
  station.tick(period, () => 100, take);
  station.tick(.13, () => 1, take);
  assert.deepEqual(multipliers, [...Array(3 * load).fill(1), 3]);
  station = new WalkerStations(run, station.snapshot(), [], station.dispatchSnapshot());
  station.tick(.13, blocked, take);
  station.tick(.13, () => 100, take);
  assert.deepEqual(multipliers, [...Array(3 * load).fill(1), ...Array(load).fill(3)]);
});
