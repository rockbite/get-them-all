import test from 'node:test';
import assert from 'node:assert/strict';
import { BigNumber } from '../../src/game-data/BigNumber';
import { GameSession } from '../../src/game/GameSession';
import { World } from '../../src/game/World';
import { levelForCity, levels } from '../../src/game/economy/Balance';
import { doorUpgradeIds } from '../../src/game/economy/types';
import { LevelRun } from '../../src/game/economy/LevelRun';
import { PassengerFares, type FareCarrier } from '../../src/game/economy/PassengerFares';
import { Wallet } from '../../src/game/economy/Wallet';
import { PlayerSave, SAVE_KEY } from '../../src/storage/PlayerSave';

const tick = 1 / 60;

test('Nasser counts paid passengers across stations and saved weighted groups, keeping the higher quality', () => {
  const run = new LevelRun(levels[1]);
  run.upgradeStation(1);
  run.effects.replaceSources([{ eighthPassengerFare: 6 }]);
  const ledger = new PassengerFares(run, [0, 0]), paid = new BigNumber();
  const rankOne = new BigNumber().set(run.stationValue(0)), other = new BigNumber().set(run.stationValue(1));
  const ordinary: FareCarrier = {}, premium: FareCarrier = {};
  ledger.track(ordinary, 1);
  ledger.release(1, 1);
  run.effects.replaceSources([{ highestValueChance: 1, eighthPassengerFare: 6 }]);
  ledger.track(premium, 1);
  ledger.release(1, 1);
  run.effects.replaceSources([{ eighthPassengerFare: 6 }]);
  ledger.release(0, 15);
  ledger.settleAtDoor(0, 7, 1, paid);
  assert.equal(run.snapshot().guestFareProgress, 7);
  const next = new LevelRun(run.def, run.snapshot(), run.effects);
  const resumed = new PassengerFares(next, [8, 2], ledger.snapshot());
  const restoredOrdinary: FareCarrier = {}, restoredPremium: FareCarrier = {}, group: FareCarrier = {};
  resumed.track(restoredOrdinary, 1, true);
  resumed.track(restoredPremium, 1, true);
  resumed.track(group, 0, true, 8);
  assert.equal(resumed.settleAtDoor(1, 1, 1, paid, 1, restoredPremium).compareTo(other.mul(26)), 0);
  assert.equal(resumed.settleAtDoor(0, 8, 1, paid, 2, group).compareTo(rankOne.mul(13).mul(2)), 0);
  assert.equal(next.snapshot().guestFareProgress, undefined);
  assert.throws(() => resumed.settleAtDoor(0, 8, 1, paid, 2, group));
  assert.equal(resumed.settleAtDoor(1, 1, 1, paid, 1, restoredOrdinary).compareTo(run.stationValue(1)), 0);
  assert.equal(next.snapshot().guestFareProgress, 1);
});

test('Nasser applies the fare guarantee before the fling tip is rounded', () => {
  const run = new LevelRun(levels[0]);
  run.effects.replaceSources([{ eighthPassengerFare: 6 }]);
  run.guestFares.progress = 7;
  const ledger = new PassengerFares(run, [1], [[[1, '1e0']]]);
  assert.equal(ledger.settleAtDoor(0, 1, 1.5, new BigNumber(), 2).toIntegerString(), '18');
});

test('bulk Nasser and Outbreak payouts match individual fares across partially filled batches', () => {
  const effects = new LevelRun(levels[0]).effects;
  effects.replaceSources([{ eighthPassengerFare: 6, outbreakBonus: 1.25 }]);
  for (let eighth = 0; eighth < 8; eighth++) for (let tenth = 0; tenth < 10; tenth++) {
    const save = { ...new LevelRun(levels[0]).snapshot(), guestFareProgress: eighth,
      outbreak: tenth ? { count: tenth, highestFare: '2.5e3' } : undefined };
    const single = new LevelRun(levels[0], save, effects), grouped = new LevelRun(levels[0], save, effects);
    const people = 122 + eighth;
    const groupFares = new PassengerFares(grouped, [people], [[[people, '2e0']]]);
    const singleFares = new PassengerFares(single, [people], [[[people, '2e0']]]);
    const expected = new BigNumber(), payment = new BigNumber();
    for (let i = 0; i < people; i++) expected.add(singleFares.settleAtDoor(0, 1, 1, payment));
    assert.equal(groupFares.settleAtDoor(0, people, 1, payment).compareTo(expected), 0);
    assert.deepEqual(grouped.snapshot(), single.snapshot());
  }
});

test('Nasser settles a maximum safe saved queue in bulk with exact cadence', () => {
  const run = new LevelRun(levels[0]);
  run.effects.replaceSources([{ eighthPassengerFare: 6, outbreakBonus: 1 }]);
  run.guestFares.progress = 6;
  const people = Number.MAX_SAFE_INTEGER;
  const ledger = new PassengerFares(run, [people], [[[people, '1e0']]]);
  const n = BigInt(people);
  const expected = new BigNumber(String(n)).add(new BigNumber('5').mul(new BigNumber(String((n + 6n) / 8n))))
    .add(new BigNumber('6').mul(new BigNumber(String(n / 10n))));
  assert.equal(ledger.settleAtDoor(0, people, 1, new BigNumber()).compareTo(expected), 0);
  assert.equal(run.guestFares.progress, Number((n + 6n) % 8n));
});

test('Nasser’s grouped, forecast and offline income honor the one-in-eight guarantee', () => {
  const run = new LevelRun(levels[0]);
  const away = run.offlineProductionPerSecond(new BigNumber());
  run.effects.replaceManagers([{ eighthPassengerFare: 6 }], .15);
  run.refreshEffects();
  const ledger = new PassengerFares(run, [0]), paid = new BigNumber();
  ledger.release(0, 24);
  const expected = new BigNumber().set(run.stationValue(0)).mul(39);
  assert.equal(ledger.settleAtDoor(0, 24, 1, paid).compareTo(expected), 0);
  assert.equal(run.effects.expectedCampaignFareFactor, 13 / 8);
  assert.equal(run.offlineProductionPerSecond(paid).compareTo(away.mul(1.15 * 13 / 8)), 0);
  run.effects.replaceSources([{ highValueChance: .5, outbreakBonus: 1 }]);
  // Half of the eighth passengers were already going to pay sixfold. Each batch of ten now peaks at six.
  assert.ok(Math.abs(run.effects.expectedCampaignFareFactor - (3.5 + 2.5 / 8 + .6)) < 1e-12);
  run.effects.replaceSources([{ outbreakBonus: 1 }]);
  ledger.release(0, 40);
  assert.equal(ledger.settleAtDoor(0, 40, 1, paid).compareTo(new BigNumber().set(run.stationValue(0)).mul(65 + 24)), 0);
});

test('a physical group pays the upgraded station fare across old and new releases and reload', () => {
  const run = new LevelRun(levels[1]), out = new BigNumber();
  const first = new BigNumber().set(run.stationValue(0));
  const ledger = new PassengerFares(run, [0, 0]);
  ledger.release(0, 2);
  ledger.release(0, 1);
  while (!first.lessThen(run.stationValue(0))) assert.ok(run.upgradeStation(0));
  const second = run.stationValue(0);
  assert.notEqual(second.toSaveString(), first.toSaveString());
  ledger.release(0, 4);
  assert.deepEqual(ledger.snapshot(), [[[3, second.toSaveString(), 0, 0, 1, '1e0'], [4, second.toSaveString(), 0, 0, 1, '1e0']], []]);
  const restored = new PassengerFares(run, [7, 0], JSON.parse(JSON.stringify(ledger.snapshot())));
  restored.settle(0, 5, 1, out);
  assert.equal(out.compareTo(new BigNumber().set(second).mul(new BigNumber('5'))), 0);
  assert.deepEqual(restored.snapshot(), [[[2, second.toSaveString(), 0, 0, 1, '1e0']], []]);
  assert.throws(() => restored.settle(0, 3, 1, out), /No released fare/);
  assert.equal(restored.settle(0, 2, 1, out).compareTo(new BigNumber().set(second).mul(2)), 0);
  assert.throws(() => restored.settle(0, 1, 1, out), /No released fare/);
});

test('Patient Zero pays the highest actual fare across stations, save boundaries and multiple tens in one group', () => {
  const run = new LevelRun(levels[1]), paid = new BigNumber();
  run.effects.replaceSources([{ outbreakBonus: 1.25, highestValueChance: 1, highestValueBonus: 1 }]);
  const ledger = new PassengerFares(run, [0, 0]);
  ledger.release(0, 1, 3);
  const rare = new BigNumber().set(run.stationValue(0)).mul(52 * 3).round().mul(1.5).round().mul(2);
  assert.equal(ledger.settleAtDoor(0, 1, 1.5, paid, 2).compareTo(rare), 0);
  assert.deepEqual(run.snapshot().outbreak, { count: 1, highestFare: rare.toSaveString() });

  const resumed = new LevelRun(levels[1], JSON.parse(JSON.stringify(run.snapshot())), run.effects);
  const next = new PassengerFares(resumed, [0, 32], [[], [[32, '3e0']]]);
  assert.equal(next.settleAtDoor(1, 8, 1, paid).compareToNumber(24), 0);
  // The boost has expired. Passenger ten still awards the actual boosted fare of passenger one.
  assert.equal(next.settleAtDoor(1, 24, 1, paid).compareTo(new BigNumber('72').add(rare.mul(1.25)).add(7.5)), 0);
  assert.deepEqual(resumed.snapshot().outbreak, { count: 3, highestFare: '3e0' });
  assert.throws(() => next.settleAtDoor(1, 1, 1, paid), /No released fare/);
  assert.deepEqual(resumed.snapshot().outbreak, { count: 3, highestFare: '3e0' });
  assert.equal(new LevelRun(levels[1], undefined, run.effects).snapshot().outbreak, undefined);
});

test('Patient Zero preserves the greater of two closely spaced huge fares and clears the batch on the tenth admission', () => {
  const run = new LevelRun(levels[0]), paid = new BigNumber();
  run.effects.replaceSources([{ outbreakBonus: 1 }]);
  const peak = '1.1234567892e950', justBelow = '1.1234567891e950';
  const ledger = new PassengerFares(run, [10], [[[1, justBelow], [1, peak], [8, '1e0']]]);
  ledger.settleAtDoor(0, 9, 1, paid);
  assert.deepEqual(run.snapshot().outbreak, { count: 9, highestFare: peak });
  assert.equal(ledger.settleAtDoor(0, 1, 1, paid).toSaveString(), peak);
  assert.equal(run.snapshot().outbreak, undefined);
});

test('older fractional campaign fares migrate once and fling tips settle per whole-ring passenger', () => {
  const run = new LevelRun(levels[1]);
  const ledger = new PassengerFares(run, [5, 2], [[[2, '2.5e-1'], [3, '1.25e0']], [[2, '1.2345678912e390']]]);
  assert.deepEqual(ledger.snapshot()[1], [[2, '1.2345678912e390']]);
  const payment = new BigNumber();
  assert.equal(ledger.settle(0, 5, 1.5, payment).compareTo(BigNumber.fromSaveString('1e1')), 0);
  assert.equal(ledger.settle(1, 2, 1, payment).compareTo(BigNumber.fromSaveString('2.4691357824e390')), 0);
});

test('the live station upgrades waiting fares across a purchase and short absence, paying the boost at exit', t => {
  let now = 1_700_000_000_000;
  t.mock.method(Date, 'now', () => now);
  const store = new Map<string, string>(), key = 'get-them-out:player';
  let capturePurchase = false, purchased: string | undefined;
  Object.assign(globalThis, { window: new EventTarget(), document: new EventTarget(), localStorage: {
    getItem: (key: string) => store.get(key) ?? null, setItem: (savedKey: string, value: string) => {
      if (capturePurchase && savedKey === key && purchased === undefined) purchased = value;
      store.set(savedKey, value);
    },
  } });
  const start = () => new GameSession(new PlayerSave(), new World());
  const game = start();
  const unit = new BigNumber().set(game.run.stationValue(0));
  let snapshot = game.world.plazaSnapshot();
  for (let i = 0; i < 60 * 30 && !snapshot.queued[0]; i++) {
    game.world.update(tick);
    snapshot = game.world.plazaSnapshot();
  }
  const count = snapshot.queued[0];
  assert.ok(count > 0);
  assert.deepEqual(snapshot.fares, [[[count, unit.toSaveString(), 0, 0, 1, '1e0']]]);
  assert.equal(game.data.admitted, 0);
  assert.equal(game.wallet.toSave(), '0');
  game.topUpRings(game.run.stationCost(0)!);
  capturePurchase = true;
  assert.equal(game.buyStation(0), true);
  capturePurchase = false;
  assert.notEqual(game.run.stationValue(0).toSaveString(), unit.toSaveString());
  // The durable purchase holds the new rank and the pre-purchase quote. Restore that exact save.
  assert.ok(purchased);
  assert.deepEqual(JSON.parse(purchased).plaza.fares, snapshot.fares);
  game.destroy(); game.world.dispose();
  store.set(key, purchased);
  now += 179_999;
  const resumed = start();
  try {
    const upgraded = new BigNumber().set(resumed.run.stationValue(0));
    assert.deepEqual(resumed.world.plazaSnapshot().fares, [[[count, upgraded.toSaveString(), 0, 0, 1, '1e0']]]);
    assert.equal(resumed.data.admitted, 0);
    assert.equal(resumed.wallet.toSave(), '0');
    assert.equal(resumed.away.report, undefined);
    resumed.data.incomeBoostUntil = now + 300_000;
    // Every observation runs at the real physical exit, after the liability is removed.
    let firstPayment: string | undefined;
    resumed.onReward = (_x, _z, value) => {
      if (firstPayment === undefined) {
        assert.ok(resumed.data.admitted <= count);
        firstPayment = value.toSaveString();
        assert.equal(value.compareTo(new BigNumber().set(upgraded).mul(2 * resumed.data.admitted)), 0);
        resumed.flush();
        const saved = JSON.parse(store.get(key)!);
        assert.equal(saved.plaza.queued[0], saved.plaza.fares[0].reduce((sum: number, row: [number, string]) => sum + row[0], 0));
      }
    };
    for (let i = 0; i < 90 * 60 && firstPayment === undefined; i++) {
      resumed.world.crank(1, tick);
      resumed.world.update(tick);
    }
    assert.ok(firstPayment);
  } finally { resumed.destroy(); resumed.world.dispose(); }
});

test('the live wheel credits Patient Zero once and saves the wallet, paid liability and new batch together', t => {
  const now = 1_700_000_000_000;
  t.mock.method(Date, 'now', () => now);
  const level = levels[0], run = new LevelRun(level);
  let raw = JSON.stringify({ version: 3, savedAt: now, rings: '0', stationCreditUnit: 'passengers',
    managers: { 'barricade-marshal': { level: 1, cards: 0 } }, incomeBoostUntil: now + 60_000,
    run: { ...run.snapshot(), outbreak: { count: 9, highestFare: '7.3e1' } }, stationCredit: [1],
    plaza: { queued: [1], slotRemainders: [0], fares: [[[1, '3e0']]] } });
  Object.assign(globalThis, { document: new EventTarget(), window: new EventTarget(), localStorage: {
    getItem: (key: string) => key === SAVE_KEY ? raw : null,
    setItem: (_key: string, value: string) => { raw = value; },
  } });
  const open = () => new GameSession(new PlayerSave(), new World());
  const game = open();
  try {
    for (let i = 0; i < 90 * 60 && !game.data.admitted; i++) {
      game.world.crank(1, tick);
      game.world.update(tick);
    }
    assert.equal(game.data.admitted, 1);
    // The arriving passenger pays 3 × 2. The previous peak of 73 was already fully priced.
    assert.equal(game.wallet.balance(new BigNumber()).compareToNumber(79), 0);
    game.flush();
    const saved = JSON.parse(raw);
    assert.equal(saved.run.outbreak, undefined);
    assert.equal(saved.plaza.fares[0].some(([, fare]: [number, string]) => fare === '3e0'), false);
  } finally { game.destroy(); game.world.dispose(); }
  const again = open();
  try {
    assert.equal(again.wallet.balance(new BigNumber()).compareToNumber(79), 0);
    assert.equal(again.run.snapshot().outbreak, undefined);
  } finally { again.destroy(); again.world.dispose(); }
});

test('long absences settle outstanding marked manifests and preserve the next trip and Triage window', t => {
  const now = 1_700_000_301_000;
  t.mock.method(Date, 'now', () => now);
  const run = new LevelRun(levels[0]);
  const outbreak = { count: 9, highestFare: '8.5e99' };
  let raw = JSON.stringify({ version: 3, savedAt: now - 301_000, run: { ...run.snapshot(), triageRemaining: [8], outbreak },
    rings: '0', managers: { 'raptor-wrangler': { level: 1, cards: 0 }, 'triage-captain': { level: 1, cards: 0 },
      'dispatch-automaton': { level: 1, cards: 0 }, 'barricade-marshal': { level: 1, cards: 0 } },
    stationCreditUnit: 'passengers', stationCredit: [5], plaza: { queued: [1], slotRemainders: [0],
      fares: [[[1, '7e0']]], stationDispatch: { ready: [4], phases: [.3], subwayRemainders: [0],
        nextDispatch: 0, firstOutlet: 0, trips: [[3, 1]], tripFares: [[3.6, 1]], fourthTripProgress: [1],
        tripTimeFactors: [2/3], expressTrips: [{ seconds: 1.25, fare: 1.2 }], rollOnStart: [false] } },
  });
  Object.assign(globalThis, { document: Object.assign(new EventTarget(), { hidden: false }), window: new EventTarget(),
    localStorage: { getItem: (key: string) => key === SAVE_KEY ? raw : null, setItem: (_key: string, value: string) => { raw = value; } } });
  const session = new GameSession(new PlayerSave(), new World());
  try {
    const unit = session.run.stationValue(0);
    const expected = new BigNumber('7.2').mul(unit).round().mul(new BigNumber('3'))
      .add(new BigNumber('2').mul(unit)).add(new BigNumber('7')).mul(new BigNumber('0.5'));
    expected.add(session.run.offlineProductionPerSecond(new BigNumber()).mul(new BigNumber('30.1')).round());
    assert.equal(session.away.report!.rings.compareTo(expected), 0);
    assert.equal(session.run.triageRemainingAt(0), 4);
    assert.deepEqual(session.run.snapshot().outbreak, outbreak);
    assert.deepEqual(JSON.parse(raw).run.outbreak, outbreak);
    assert.deepEqual(session.world.plazaSnapshot().stationDispatch!.fourthTripProgress, [1]);
    assert.deepEqual(session.world.plazaSnapshot().stationDispatch!.expressTrips, [{ seconds: 1.25, fare: 1.2 }]);
    assert.deepEqual(session.world.stationCredit(), [0]);
  } finally { session.destroy(); session.world.dispose(); }
});

for (const mode of ['reopen', 'resume', 'idle'] as const) {
  test(mode + ' settles waiting passengers once at half fare', t => {
    let now = 1_700_000_000_000;
    t.mock.method(Date, 'now', () => now);
    const run = new LevelRun(levels[0]);
    const expected = new BigNumber().set(run.stationValue(0)).mul(3).add(BigNumber.fromSaveString('3.5e1')).mul(.5);
    let raw = JSON.stringify({ version: 3, savedAt: now, run: run.snapshot(), rings: '2e0',
      stationCreditUnit: 'passengers', stationCredit: [5],
      plaza: { queued: [2], slotRemainders: [0], fares: [[[1, '1.7e1'], [1, '1.8e1']]] } });
    const doc = Object.assign(new EventTarget(), { hidden: false });
    let failWrite = false;
    Object.assign(globalThis, { document: doc, window: new EventTarget(), localStorage: {
      getItem: (key: string) => key === SAVE_KEY ? raw : null, setItem: (_key: string, value: string) => {
        if (failWrite) throw Error('unavailable');
        raw = value;
      },
    } });
    const open = () => new GameSession(new PlayerSave(), new World());
    if (mode === 'reopen') now += 301_000;
    const game = open();
    try {
      if (mode === 'resume') {
        doc.hidden = true;
        doc.dispatchEvent(new Event('visibilitychange'));
        now += 301_000;
        doc.hidden = false;
        doc.dispatchEvent(new Event('visibilitychange'));
      } else if (mode === 'idle') {
        game.away.tick(180);
        failWrite = true;
        assert.throws(() => game.away.recordInput(), /unavailable/);
        failWrite = false;
        assert.equal(game.away.report, undefined);
        assert.deepEqual(game.world.stationCredit(), [5]);
        assert.equal(game.wallet.toSave(), '2e0');
        game.away.recordInput();
      }
      const report = game.away.report!;
      assert.equal(report.waiting, 5);
      if (mode !== 'idle') expected.add(36); // 301 seconds at 10% of 6 rings per 5 seconds.
      assert.equal(report.rings.compareTo(expected), 0);
      assert.equal(game.wallet.rings.compareTo(mode === 'idle' ? new BigNumber().set(expected).add(2) : new BigNumber().set(2)), 0);
      assert.equal(game.data.admitted, 0);
      assert.deepEqual(JSON.parse(raw).stationCredit, [0]);
      assert.deepEqual(game.world.plazaSnapshot().fares, [[]]);
      game.world.update(tick);
      assert.equal(game.world.liveWalkerCount(), 0);
      game.finishAwayReport(report, false);
      assert.equal(game.wallet.rings.compareTo(expected.add(2)), 0);
    } finally { game.destroy(); game.world.dispose(); }
    now += 180_000;
    const again = open();
    try {
      assert.equal(again.wallet.rings.compareTo(expected), 0);
      assert.equal(again.away.report, undefined);
      assert.deepEqual(again.world.stationCredit(), [0]);
      for (let i = 0; i < 60 * 30 && !again.world.liveWalkerCount(); i++) again.world.update(tick);
      assert.ok(again.world.liveWalkerCount() > 0);
    } finally { again.destroy(); again.world.dispose(); }
  });
}

test('a legacy plaza keeps its passengers and updates their restored fare on purchase', t => {
  const run = new LevelRun(levels[1]);
  const base = run.stationValue(0).toSaveString();
  const ledger = new PassengerFares(run, [3, 0]);
  assert.deepEqual(ledger.snapshot(), [[[3, base, 0, 0, 1, '1e0']], []]);
  run.upgradeStation(0);
  assert.deepEqual(ledger.snapshot(), [[[3, run.stationValue(0).toSaveString(), 0, 0, 1, '1e0']], []]);
  const warn = t.mock.method(console, 'warn', () => {});
  const mixed = new PassengerFares(run, [3, 2], [[[1, '1e20']], [[2, '2.5e80']]]);
  assert.deepEqual(mixed.snapshot(), [[[3, run.stationValue(0).toSaveString(), 0, 0, 1, '1e0']], [[2, '2.5e80']]]);
  assert.equal(warn.mock.callCount(), 1);
});

test('extending a legacy layout preserves the old stations’ held credit, wheel groups and unpaid fares', () => {
  const run = new LevelRun(levels[4]).snapshot();
  run.stations = [6, 5, 0, 0];
  const queued = [2, 1, 0, 0], slotRemainders = [.25, .5, 0, 0];
  const wheelGroups = [[2], [], [], []], fares = [[[2, '8.1e123']], [[1, '9e4']], [], []];
  const held = [3.125, 1.5, 0, 0];
  let raw = JSON.stringify({ version: 3, run, levelIndex: 4, stationCreditUnit: 'passengers', stationCredit: held,
    plaza: { queued, slotRemainders, wheelGroups, fares } });
  Object.assign(globalThis, { localStorage: { getItem: (key: string) => key === SAVE_KEY ? raw : null, setItem: (_key: string, value: string) => { raw = value; } } });
  const extra = levels[4].stations.slice(4);
  const padded = <T>(values: T[], blank: T) => [...values, ...extra.map(() => blank)];
  for (let read = 0; read < 2; read++) {
    const saved = new PlayerSave().load();
    assert.deepEqual(saved.stationCredit, padded(held, 0));
    assert.deepEqual(saved.plaza, { queued: padded(queued, 0), slotRemainders: padded(slotRemainders, 0),
      wheelGroups: padded(wheelGroups, []), fares: padded(fares, []) });
  }
});

test('a late-airport reload pays every already-released passenger exactly once', t => {
  // Includes a full Jumbo alongside the other arrivals at the subway landing.
  let dispatchSeed = 7523;
  t.mock.method(Math, 'random', () => {
    dispatchSeed = (Math.imul(dispatchSeed, 1664525) + 1013904223) >>> 0;
    return dispatchSeed / 4294967296;
  });
  const level = levelForCity(6, 60), run = new LevelRun(level).snapshot();
  run.stations.fill(level.maxStationLevel);
  run.upgrades = level.upgrades.map(u => u.id);
  for (const key of doorUpgradeIds) run.door[key] = level.door[key].length;
  let saved = JSON.stringify({ version: 3, wheelCatalog: 1, venueLayout: 'itinerary', location: 59, levelIndex: 6, run, stationCreditUnit: 'passengers',
    stationCredit: level.stations.map(() => 0), gems: '0', rings: '0' });
  Object.assign(globalThis, { document: new EventTarget(), window: new EventTarget(), localStorage: {
    getItem: (key: string) => key === SAVE_KEY ? saved : null, setItem: (_key: string, value: string) => { saved = value; },
  } });
  const open = () => new GameSession(new PlayerSave(), new World());
  const first = open();
  for (let frame = 0; frame < 120; frame++) first.world.update(1 / 15);
  const snapshot = first.world.plazaSnapshot();
  const count = snapshot.queued.reduce((sum, n) => sum + n, 0);
  assert.ok(count > 1000, `expected a loaded airport, found ${count} people`);
  const admitted = first.data.levelAdmitted;
  const expectedWallet = new Wallet(first.wallet.toSave());
  const stationFares = snapshot.fares!.map((batches, station) => {
    if (!snapshot.queued[station]) return undefined;
    assert.equal(batches.length, 1);
    assert.equal(batches[0][0], snapshot.queued[station]);
    return BigNumber.fromSaveString(batches[0][1]);
  });
  first.destroy();
  first.world.dispose();
  const resumed = open();
  try {
    assert.deepEqual(resumed.world.plazaSnapshot().fares, snapshot.fares);
    // Keep the door running and drain just the pre-save population.
    t.mock.method(resumed.world.stations!, 'tick', () => {});
    const receive = resumed.world.crowd.traffic.onAdmission!;
    const paid = snapshot.queued.map(() => 0), expectedFare = new BigNumber();
    resumed.onReward = (_x, _z, amount) => assert.equal(amount.compareTo(expectedFare), 0);
    resumed.world.crowd.traffic.onAdmission = (x, z, fling, person) => {
      paid[person.station] += person.weight;
      expectedFare.set(stationFares[person.station]!);
      if (fling) expectedFare.mul(resumed.run.flingPay).round();
      expectedFare.mul(person.weight);
      expectedWallet.earn(expectedFare);
      receive(x, z, fling, person);
    };
    for (let frame = 0; frame < 240 * 15 && resumed.data.levelAdmitted < admitted + count; frame++) {
      resumed.world.update(1 / 15);
    }
    assert.equal(resumed.data.levelAdmitted - admitted, count);
    assert.deepEqual(paid, snapshot.queued);
    assert.ok(resumed.world.plazaSnapshot().queued.every(n => n === 0));
    assert.equal(resumed.wallet.toSave(), expectedWallet.toSave());
  } finally {
    resumed.destroy();
    resumed.world.dispose();
  }
});

test('a saved Subway uses its own stairs for sparse and packed returns and holds excess people when stopped', () => {
  const level = levels[0], backlog = 160;
  for (const rank of [1, level.maxStationLevel]) {
    const run = new LevelRun(level).snapshot();
    run.stations[0] = rank;
    let saved = JSON.stringify({ version: 3, location: 0, levelIndex: 0, run, stationCreditUnit: 'passengers',
      stationCredit: [backlog], plaza: { queued: [backlog], slotRemainders: [0] } });
    Object.assign(globalThis, { window: new EventTarget(), document: new EventTarget(), localStorage: {
      getItem: (key: string) => key === SAVE_KEY ? saved : null, setItem: (_key: string, value: string) => { saved = value; },
    } });
    const world = new World(), game = new GameSession(new PlayerSave(), world);
    try {
      const plaza = world.plaza!, exit = plaza.places[0].exit!;
      const serials = new Set<number>();
      let births = 0;
      function checkBirth(x: number, y: number, z: number) {
        assert.ok(y < 0, 'below the pavement');
        const dx = x - exit.x, dz = z - exit.z;
        assert.ok(Math.abs(dx*exit.acrossZ - dz*exit.acrossX) < .001, 'at the first tread');
        assert.ok(Math.hypot(dx, dz) <= exit.width/2 + .001, 'between the rails');
        births++;
      }
      for (let frame = 0; frame < 90*60; frame++) {
        world.update(tick);
        for (const p of plaza.people) if (p.age <= tick && !p.consumed) checkBirth(p.previousX, p.previousFloorY, p.previousZ);
        for (const p of plaza.dense!.people) if (!serials.has(p.serial)) {
          serials.add(p.serial); checkBirth(p.startX, p.startY, p.startZ);
        }
        assert.ok(world.liveWalkerCount() <= game.run.liveWalkerLimit);
      }
      assert.ok(births > 0);
      assert.equal(world.plazaSnapshot().queued[0], backlog);
      if (rank === level.maxStationLevel) assert.equal(world.liveWalkerCount(), 100);
    } finally { game.destroy(); world.dispose(); }
  }
});
