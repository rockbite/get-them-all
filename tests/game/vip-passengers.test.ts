import test from 'node:test';
import assert from 'node:assert/strict';
import { BigNumber } from '../../src/game-data/BigNumber';
import { GameSession } from '../../src/game/GameSession';
import { World } from '../../src/game/World';
import { levels } from '../../src/game/economy/Balance';
import { LevelRun } from '../../src/game/economy/LevelRun';
import { EvacuationEffects } from '../../src/game/economy/EvacuationEffects';
import { PassengerFares, VipRole, type FareCarrier } from '../../src/game/economy/PassengerFares';
import { WalkerStations } from '../../src/game/stations/WalkerStations';
import { Wallet } from '../../src/game/economy/Wallet';
import { PlayerSave, SAVE_KEY } from '../../src/storage/PlayerSave';

test('one winning batch locks its whole rescue bonus, including independent manager fares', () => {
  const quality = [.75, .2, .9];
  const effects = new EvacuationEffects(() => quality.shift()!);
  const run = new LevelRun(levels[0], undefined, effects);
  effects.replaceSources([{ highValueChance: .5 }]);
  let piggy = 1.2;
  const ledger = new PassengerFares(run, [0], undefined, { effect: id => id === 'vip' ? .12 : piggy }, () => .01);
  const vip = ledger.rollVip()!;
  const people: FareCarrier[] = [{}, {}, {}];
  ledger.track(people[0], 0);
  ledger.release(0, 1, 1, vip, 3);
  piggy = 10;
  for (const body of people.slice(1)) ledger.track(body, 0);
  ledger.release(0, 2, 1, vip, 2);
  assert.deepEqual(people.map(p => p.fare!.role), [VipRole.Ordinary, VipRole.Ordinary, VipRole.Vip]);
  assert.deepEqual(quality, []);
  const total = new BigNumber().set(run.stationValue(0)).mul(8);
  const bonus = new BigNumber().set(total).mul(.48);
  assert.equal(people[2].fare!.rescueBonus!.compareTo(bonus), 0);
  assert.equal(new PassengerFares(run, [3], ledger.snapshot()).settle(0, 3, 1, new BigNumber()).compareTo(total.add(bonus)), 0);
  const paid = new BigNumber();
  const expected = new BigNumber().set(run.stationValue(0)).mul(1.5).round().add(bonus.mul(1.5)).mul(2);
  assert.equal(ledger.settleAtDoor(0, 1, 1.5, paid, 2, people[2]).compareTo(expected), 0);
  assert.throws(() => ledger.settleAtDoor(0, 1, 1, paid, 1, people[2]), /already settled/);
});

test('a weighted traveler shows a single VIP and retains all four fares across a reload', () => {
  const run = new LevelRun(levels[0]);
  const ledger = new PassengerFares(run, [0], undefined, { effect: id => id === 'vip' ? .12 : 1 }, () => 0);
  const party: FareCarrier = {};
  ledger.track(party, 0, false, 4);
  ledger.release(0, 4);
  assert.deepEqual([party.fare!.role, ...party.additionalFares!.map(member => member.role)],
    [VipRole.Vip, VipRole.Ordinary, VipRole.Ordinary, VipRole.Ordinary]);
  const restored = new PassengerFares(run, [4], JSON.parse(JSON.stringify(ledger.snapshot())));
  const expected = new BigNumber().set(run.stationValue(0)).mul(5.6);
  assert.equal(ledger.settleAtDoor(0, 4, 1, new BigNumber(), 1, party).compareTo(expected), 0);
  assert.equal(restored.settle(0, 4, 1, new BigNumber()).compareTo(expected), 0);
});

test('a persisted marked passenger restores onto the pavement and pays the same role at the physical exit', () => {
  const run = new LevelRun(levels[1]);
  run.upgradeStation(1);
  const queued = [2, 1], units = ['1e0', '6e0'];
  let raw = JSON.stringify({ version: 3, savedAt: Date.now(), levelIndex: 1, run: run.snapshot(), rings: '0',
    stationCreditUnit: 'passengers', stationCredit: queued, vaultTestMode: 'off',
    plaza: { queued, slotRemainders: [0, 0], fares: [[[1, units[0]], [1, units[0], 1, .4]], [[1, units[1], 2, .48]]] } });
  Object.assign(globalThis, { document: new EventTarget(), window: new EventTarget(), localStorage: {
    getItem: (key: string) => key === SAVE_KEY ? raw : null, setItem: (key: string, value: string) => { if (key === SAVE_KEY) raw = value; },
  } });
  const game = new GameSession(new PlayerSave(), new World());
  const tick = 1 / 60, paid = new Wallet(), seen = new Set<number>(), admitted: number[] = [];
  const traffic = game.world.plaza!.dense!.traffic;
  const receive = traffic.onAdmission!;
  const dispatch = game.world.stations!.tick;
  game.world.stations!.tick = () => {};
  traffic.onAdmission = (x, z, fling, body) => {
    const fare = body.fare!;
    admitted.push(fare.role);
    const amount = new BigNumber().set(fare.unitFare);
    if (fling) amount.mul(game.run.flingPay).round();
    amount.mul(1 + fare.extra);
    paid.earn(amount);
    receive(x, z, fling, body);
  };
  try {
    for (let i = 0; i < 180 * 60 && admitted.length < 3; i++) {
      game.world.crank(1, tick);
      game.world.update(tick);
      for (const p of game.world.plaza!.dense!.people) seen.add(p.fare!.role);
    }
    assert.deepEqual([...seen].sort(), [0, 1]);
    assert.deepEqual(admitted.sort(), [0, 1, 1]);
    assert.equal(game.wallet.toSave(), paid.toSave());
    game.flush();
    assert.deepEqual(JSON.parse(raw).plaza.fares, [[], []]);
  } finally {
    game.world.stations!.tick = dispatch;
    game.destroy(); game.world.dispose();
  }
});

test('a blocked 100-person station load survives a partial unload and reload with one roll', () => {
  const run = new LevelRun(levels[0]);
  run.outingCount = run.outingCapacity = () => 100;
  run.outingSeconds = () => 100;
  run.walkersPerSecond = () => 1;
  const rolls = [.119, .12];
  const ledger = new PassengerFares(run, [0], undefined, { effect: id => id === 'vip' ? .12 : 1 }, () => {
    assert.ok(rolls.length, 'unexpected VIP reroll');
    return rolls.shift()!;
  });
  const roll = () => ledger.rollVip();
  let station = new WalkerStations(run, [0], [], undefined, undefined, roll);
  const bodies: FareCarrier[] = [];
  const unload: Parameters<WalkerStations['tick']>[2] = (i, figures, weight, multiplier, vip, remaining) => {
    const accepted = Math.min(17, figures);
    for (let j = 0; j < accepted; j++) {
      const body = {}; bodies.push(body); ledger.track(body, i);
    }
    if (accepted) ledger.release(i, accepted * weight, multiplier, vip, remaining);
    return accepted;
  };
  station.tick(100, () => 0, unload);
  assert.equal(rolls.length, 1);
  station.tick(100, () => 0, unload);
  assert.equal(rolls.length, 1, 'a full platform cannot produce another load');
  station.tick(.15, () => 100, unload);
  const snapshot = JSON.parse(JSON.stringify(station.dispatchSnapshot()));
  assert.equal(bodies.length, 17);
  assert.equal(snapshot.tripVips[0][0].releasedValue, new BigNumber().set(run.stationValue(0)).mul(17).toSaveString());
  station = new WalkerStations(run, station.snapshot(), [], snapshot, undefined, roll);
  while (station.held) station.tick(.15, () => 100, unload);
  assert.equal(bodies.length, 100);
  assert.deepEqual(bodies.filter(b => b.fare!.role === VipRole.Vip), [bodies[99]]);
  const unit = run.stationValue(0), payout = new BigNumber();
  assert.equal(ledger.settleAtDoor(0, 1, 1, payout, 1, bodies[99]).compareTo(new BigNumber().set(unit).mul(41)), 0);
  assert.equal(ledger.settle(0, 99, 1, payout).compareTo(new BigNumber().set(unit).mul(99)), 0);

  station.tick(100, () => 0, unload);
  while (station.held) station.tick(.15, () => 100, unload);
  assert.deepEqual(rolls, []);
  assert.equal(bodies.length, 200);
  assert.ok(bodies.slice(100).every(body => body.fare!.role === VipRole.Ordinary));
  assert.equal(ledger.settle(0, 100, 1, payout).compareTo(new BigNumber().set(unit).mul(100)), 0);
});

test('idle collection pays legacy fares and the entire unfinished VIP batch bonus exactly once', () => {
  const run = new LevelRun(levels[0]);
  let raw = JSON.stringify({ version: 3, run: run.snapshot(), savedAt: Date.now(),
    stationCreditUnit: 'passengers', stationCredit: [2], rings: '0', vaultTestMode: 'off',
    plaza: { queued: [1], slotRemainders: [0], fares: [[[1, '6e0', 1, .48]]], stationDispatch: { phases: [0], ready: [1], subwayRemainders: [0], nextDispatch: 0, firstOutlet: 0, trips: [[1]], tripVips: [[{fraction: .4, releasedValue: '1e1'}]] } } });
  Object.assign(globalThis, { document: new EventTarget(), window: new EventTarget(), localStorage: {
    getItem: (key: string) => key === SAVE_KEY ? raw : null, setItem: (key: string, value: string) => { if (key === SAVE_KEY) raw = value; },
  } });
  const game = new GameSession(new PlayerSave(), new World());
  try {
    game.away.tick(180);
    game.away.recordInput();
    const expected = new BigNumber('8.88').add(run.stationValue(0)).add(new BigNumber('10').add(run.stationValue(0)).mul(.4)).mul(.5);
    assert.equal(game.away.report!.rings.compareTo(expected), 0);
    game.finishAwayReport(game.away.report!, false);
    assert.equal(game.wallet.balance(new BigNumber()).compareTo(expected), 0);
    const save = JSON.parse(raw);
    assert.equal(BigNumber.fromSaveString(save.rings).compareTo(expected), 0);
    assert.deepEqual(save.stationCredit, [0]);
  } finally { game.destroy(); game.world.dispose(); }
});
