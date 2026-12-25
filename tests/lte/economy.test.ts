import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEconomy } from '../../src/lte/economy/EventEconomy';
import { remoteConfig } from '../../src/remote-config/RemoteConfig';
import { TransitLedger } from '../../src/lte/economy/TransitLedger';
import { Decimal } from '../../src/lte/economy/EventAmounts';
import { BigNumber } from '../../src/game-data/BigNumber';
import balance from '../../backend/lte/balances/tpb-b2/1/balance.json';
import wrestling from '../../backend/lte/balances/tpb-mini-wrestling/1/balance.json';
import idleOutpost from '../../backend/lte/balances/idle-outpost-b3/2/balance.json';
import { loadLteBalance, LteRuntime } from '../../vendor/lte-runner/src/runtime';
import type { EventContent } from '../../src/lte/content/types';

const b = loadLteBalance(balance);
const stations = b.businesses
  .filter((x) => b.season.activeBusinessIds.includes(x.active.id))
  .sort((a, b) => a.visualSlot - b.visualSlot)
  .map((x, i) => ({ businessId: x.id, slot: i, type: '', stationId: '' }));
const content = {
  balance: b,
  venue: { layoutId: 'ferry-terminal', stations },
  managers: new Map(),
  stages: b.settings.milestoneThresholds.map((threshold, i) => ({ threshold, stage: i + 1, items: [] })),
} as EventContent;
function economy(commit: () => void = () => {}) {
  return new EventEconomy({ content, commit, gems: { gems: new BigNumber('1000'), onChange: () => () => {} }, random: () => 0.2 });
}
test('Zombie blue-cash ads unlock at station two level eight and quote the saved claim tier', () => {
  const balance = loadLteBalance(idleOutpost);
  const zombie = { ...content, balance, stages: [], venue: { ...content.venue, stations:
    balance.businesses.map((b, slot) => ({ businessId: b.id, slot, stationId: b.id, type: '' })) } } as EventContent;
  let fail = false;
  const deps = { content: zombie, gems: { gems: new BigNumber(), onChange: () => () => {} }, random: () => .25,
    commit() { if (fail) throw Error('save failed'); } };
  let e = new EventEconomy(deps);
  assert.deepEqual(e.model.shop.blueCashAd.lock, { stationId: 'station-2', level: 8 });
  assert.equal(e.grantBlueCashAd('locked'), false);
  e.runtime.setCash('1e20');
  assert.equal(e.buyStation('station-2', 7)?.level, 7);
  assert.equal(e.grantBlueCashAd('locked'), false);
  assert.equal(e.buyStation('station-2', 1)?.level, 8);
  assert.equal(e.model.shop.blueCashAd.lock, undefined);
  const rewards = ['12', '15', '18', '21', '24'];
  const cooldowns = [240, 300, 360, 420, 480];
  for (let count = 1; count <= 51; count++) {
    const id = 'claim-' + count, before = e.runtime.softCurrency;
    const tier = Math.min(4, Math.floor((count - 1) / 10));
    assert.equal(e.model.shop.blueCashAd.reward.toIntegerString(), rewards[tier]);
    if (count === 10) {
      fail = true;
      assert.throws(() => e.grantBlueCashAd(id), /save failed/);
      fail = false;
      assert.ok(e.runtime.softCurrency.eq(before));
      assert.equal(e.model.shop.blueCashAd.secondsLeft, 0);
      assert.equal(e.model.shop.blueCashAd.reward.toIntegerString(), '12');
    }
    assert.ok(e.grantBlueCashAd(id));
    assert.equal(e.runtime.softCurrency.minus(before).toFixed(), rewards[tier]);
    const cooldown = count % 10 === 0 ? 3600 : cooldowns[tier];
    assert.equal(e.model.shop.blueCashAd.secondsLeft, cooldown);
    assert.equal(e.grantBlueCashAd('still-cooling'), false);
    if (count === 30) {
      const saved = e.save(0);
      e.dispose();
      e = new EventEconomy({ ...deps, saved });
      assert.ok(e.grantBlueCashAd('claim-1'));
      assert.ok(e.grantBlueCashAd(id));
      assert.equal(e.runtime.softCurrency.minus(before).toFixed(), rewards[tier]);
      assert.equal(e.model.shop.blueCashAd.secondsLeft, cooldown);
    }
    e.creditAway(cooldown);
  }
  e.dispose();
});

test('manual collection pays at admission and survives re-entry', () => {
  const e = economy(),
    id = stations[0].businessId;
  assert.equal(e.model.wallets.eventRings.toIntegerString(), '10');
  assert.equal(e.buyStation(id, 1)?.level, 1);
  assert.equal(e.transit.potIsEmpty(0), false);
  assert.ok(e.sendManualTrip(0));
  assert.equal(e.score, '0');
  assert.equal(e.model.wallets.eventRings.toIntegerString(), '8');
  const count = e.walkers(0);
  const save = e.save(1000);
  const restored = new EventEconomy({
    content,
    saved: save,
    commit: () => {},
    gems: { gems: new BigNumber('10'), onChange: () => () => {} },
  });
  assert.equal(restored.transit.unpaid(0), count);
  restored.transit.admit(0, count, new BigNumber());
  restored.transit.flush();
  assert.equal(restored.score, '15');
  assert.equal(restored.model.wallets.eventRings.toIntegerString(), '23');
});
test('manual production waits for wake across idle time, save failure and re-entry', () => {
  let fail = false;
  const e = economy(() => { if (fail) throw Error('save failed'); }), id = stations[0].businessId;
  assert.equal(e.manualTripProgress(0), undefined);
  e.buyStation(id, 1);
  const seconds = e.cycleSeconds(0), count = e.walkers(0);
  e.advanceLive(seconds * 10);
  assert.equal(e.manualTripProgress(0), 1);
  assert.equal(e.restingLoads[0], count);
  assert.equal(e.transit.unpaid(0), 0);
  fail = true;
  assert.throws(() => e.sendManualTrip(0), /save failed/);
  assert.equal(e.restingLoads[0], count);
  const restored = new EventEconomy({ content, saved: e.save(0), commit() {},
    gems: { gems: new BigNumber(), onChange: () => () => {} } });
  restored.creditAway(seconds * 10);
  assert.equal(restored.restingLoads[0], count);
  assert.ok(restored.sendManualTrip(0));
  assert.equal(restored.sendManualTrip(0), false);
  assert.equal(restored.transit.unpaid(0), count);
  assert.equal(restored.manualTripProgress(0), 0);
  restored.advanceLive(seconds / 2);
  assert.equal(restored.manualTripProgress(0), .5);
  restored.advanceLive(seconds / 2);
  assert.equal(restored.restingLoads[0], count);
  assert.ok(restored.sendManualTrip(0));
  assert.equal(restored.transit.unpaid(0), 2 * count);
  restored.settleAllTransit();
  assert.equal(restored.score, '30');
});

test('a manual crew unloads in full despite earlier unpaid walkers and restores older clipped loads', () => {
  const e = economy(), id = stations[0].businessId;
  e.buyStation(id, 1);
  const count = e.walkers(0), saved = e.save(0);
  saved.restingLoads![0] = 1;
  delete saved.fullManualLoads;
  const restored = new EventEconomy({content, saved, commit() {},
    gems: { gems: new BigNumber(), onChange: () => () => {} }});
  assert.equal(restored.restingLoads[0], count);
  assert.ok(restored.sendManualTrip(0));
  const cap = restored.tuning.walkers.unpaidVehicles * count;
  restored.transit.addWalkers(0, cap - count - 1, new BigNumber('1'));
  restored.advanceLive(restored.cycleSeconds(0));
  assert.equal(restored.restingLoads[0], count);
  assert.ok(restored.sendManualTrip(0));
  assert.equal(restored.transit.unpaid(0), cap - 1 + count);
});

test('opening fare in a legacy save waits for the first tap', () => {
  const e = economy(), id = e.stationIds[0];
  assert.ok(e.buyStation(id, 1));
  const save = e.save(0);
  delete save.restingLoads;
  delete save.fullManualLoads;
  const restored = new EventEconomy({content, saved: save, commit() {},
    gems: {gems: new BigNumber(), onChange: () => () => {}}});
  restored.advanceLive(restored.cycleSeconds(0) * 3);
  assert.equal(restored.cycleProgress(0), 0);
  assert.equal(restored.restingLoads[0], restored.walkers(0));
  assert.equal(restored.transit.unpaid(0), 0);
  assert.ok(restored.sendManualTrip(0));
  restored.advanceLive(restored.cycleSeconds(0) / 2);
  assert.equal(restored.cycleProgress(0), .5);
});

test('partial transit, merge and end settlement conserve exact earnings', () => {
  let paid = new Decimal(0);
  const ledger = new TransitLedger(1, (v) => {
    paid = paid.plus(v);
  });
  ledger.collect(0, new Decimal(305), new Decimal(1));
  ledger.dispatch(0, 10);
  ledger.admit(0, 4, new BigNumber());
  ledger.flush();
  assert.equal(paid.toFixed(), '120');
  const restored = new TransitLedger(
    1,
    (v) => {
      paid = paid.plus(v);
    },
    ledger.snapshot(),
  );
  restored.collect(0, new Decimal('1.5e109'), new Decimal(1));
  restored.dispatch(0, 0);
  restored.settleAll();
  assert.ok(paid.eq(new Decimal('1.5e109').plus(305)));
});
test('simultaneous station breakpoints each apply their modifier and pay one star box', () => {
  const raw = structuredClone(balance);
  const station = raw.businesses[1];
  const [first, second] = station.active.breakpoints;
  second.level = first.level;
  const e = new EventEconomy({
    content: { ...content, balance: loadLteBalance(raw) },
    commit() {}, gems: { gems: new BigNumber(), onChange: () => () => {} }, random: () => 0.25,
  });
  e.runtime.setCash('1e10');
  assert.deepEqual(e.buyStation(station.id, first.level - 1)?.stars, []);
  const before = e.runtime.getBusinessStats(station.id).breakpointMultiplier;
  const bought = e.buyStation(station.id, 1)!;
  assert.deepEqual(bought.stars.map(s => [s.level, s.starIndex]), [[first.level, 1], [first.level, 2]]);
  assert.ok(e.runtime.getBusinessStats(station.id).breakpointMultiplier.eq(before.times(4)));
  assert.deepEqual(e.buyStation(station.id, 1)?.stars, []);
  e.dispose();
  second.level = first.level - 1;
  assert.throws(() => loadLteBalance(raw), /breakpoint levels/);
});
test('Mini-Wrestling store stacks grant one unlock per manager and keep the remaining copies as cards', () => {
  const runtime = new LteRuntime(wrestling, undefined, () => 0.51);
  runtime.setBusinessLevel(wrestling.businesses[0].id, 1);
  const receipt = runtime.grantCrate('MINI-Wrestling Store Crate');
  // This roll selects the single unlock and a twelve-copy stack for each manager.
  for (const id of ['MINI-Wrestling-W4', 'MINI-Wrestling-W5']) {
    const unlocks = receipt.rewards.filter(r => r.kind === 'character' && r.characterId === id);
    assert.deepEqual(unlocks.map(r => r.quantity.toFixed()), ['1']);
    assert.equal(runtime.getCharacterProgress(id).level, 1);
    assert.equal(runtime.getCardCount(id).toFixed(), '12');
  }
});
test('failed store box commit restores gems, inventory and quests', () => {
  const e = economy(() => {
      throw Error('disk');
    }),
    before = e.save(1000);
  assert.throws(() => e.buyStoreBox(e.model.shop.storeBoxes[0].id), /disk/);
  assert.deepEqual(e.save(1000), before);
});
test('automation, star rewards, away timers and forward purchase use authored B2 values', () => {
  const wallet = { gems: new BigNumber('100'), onChange: () => () => {} };
  const e = new EventEconomy({
    content,
    gems: wallet,
    commit: (change) => {
      if (change) wallet.gems.set(change.gems);
    },
    random: () => 0.25,
  });
  const station = stations[1].businessId;
  e.runtime.setCash('1e10');
  e.buyStation(station, 20);
  const openingFare = e.runtime.getBusinessStats(station).payout;
  const bought = e.buyStation(station, 60)!;
  assert.deepEqual(
    bought.stars.map((star) => star.level),
    [25, 50, 75],
  );
  e.buyStation(station, 1);
  assert.equal(e.automate(station), true);
  e.advanceLive(4);
  assert.equal(e.score, '0');
  assert.equal(e.save(10).transit.pots[1][0], '9720');
  assert.equal(e.save(10).transit.batches[1][0][2], openingFare.toFixed());
  const product = e.model.shop.timeForwards[0];
  assert.equal(product.rings.toIntegerString(), '8748000');
  const savedTransit = e.save(10).transit;
  assert.equal(e.buyTimeForward(product.id)?.rings.toIntegerString(), '8748000');
  assert.equal(wallet.gems.toIntegerString(), '81');
  assert.deepEqual(e.save(10).transit, savedTransit);
  e.grantAdBoost('ad-1');
  e.grantAdBoost('ad-1');
  assert.equal(e.model.adBoost.secondsPerAd, 1800);
  assert.equal(e.boostLeft, 1800);
  const restore = () => new EventEconomy({ content, saved: e.save(10), gems: wallet, commit: () => {}, random: () => 0.25 });
  const together = restore(),
    split = restore();
  together.creditAway(1804);
  split.creditAway(1800);
  split.creditAway(4);
  assert.equal(together.score, split.score);
  assert.equal(together.boostLeft, 0);
  together.settleAllTransit();
  assert.equal(together.buyStation(station, 1), null);
});
test('uneven batch pays its original unit and final remainder even across reopening', () => {
  let sum = new Decimal(0);
  const pay = (n: Decimal) => {
    sum = sum.plus(n);
  };
  const l = new TransitLedger(1, pay);
  l.collect(0, new Decimal(305), new Decimal(1));
  l.dispatch(0, 10);
  l.admit(0, 8, new BigNumber());
  l.flush();
  const after = new TransitLedger(1, pay, l.snapshot());
  assert.equal(after.admit(0, 1, new BigNumber()).toIntegerString(), '30');
  assert.equal(after.admit(0, 1, new BigNumber()).toIntegerString(), '35');
  after.flush();
  assert.equal(sum.toFixed(), '305');
});
test('rounding protects both sides of the exact quote and gems reject fractions', async () => {
  const { toGame, gemsToExact, exactFromSave, exactToSave } = await import('../../src/lte/economy/EventAmounts');
  for (const n of [
    '1e72',
    '1.5e212',
    '1.23456789012345e36',
    '1.2345678901e36',
    '1e120',
    '1.00000000000001',
    '0.00000275449999999',
  ]) {
    const x = new Decimal(n);
    assert.ok(exactFromSave(exactToSave(x)).eq(x));
    assert.ok(new Decimal(toGame(x, new BigNumber(), 'down').toSaveString()).lte(x));
    assert.ok(new Decimal(toGame(x, new BigNumber(), 'up').toSaveString()).gte(x));
  }
  assert.throws(() => gemsToExact(new BigNumber('2.5')));
  assert.throws(() => gemsToExact(new BigNumber('10000000000')));
});
test('ten thousand deterministic transit operations conserve late-event quotes', () => {
  let seed = 113;
  const random = (max: number) => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) % max;
  let paid = new Decimal(0),
    quoted = new Decimal(0);
  const pay = (value: Decimal) => {
    paid = paid.plus(value);
  };
  let ledger = new TransitLedger(5, pay);
  const out = new BigNumber();
  for (let step = 0; step < 10000; step++) {
    const slot = random(5);
    const action = random(5);
    if (action <= 1) {
      const amount = new Decimal('1e109').plus(random(195937)).plus('.375');
      quoted = quoted.plus(amount);
      ledger.collect(slot, amount, new Decimal(1));
    } else if (action === 2 && !ledger.potIsEmpty(slot)) {
      ledger.dispatch(slot, ledger.unpaid(slot) > 10 ? 0 : 1 + random(10));
    } else if (action === 3 && ledger.unpaid(slot)) {
      ledger.admit(slot, 1 + random(ledger.unpaid(slot)), out);
    } else if (step % 97 === 0) {
      ledger.flush();
      ledger = new TransitLedger(5, pay, ledger.snapshot());
    }
  }
  ledger.settleAll();
  assert.ok(paid.eq(quoted));
});
test('runner collection sink preserves the original snapshot when paid immediately', async () => {
  const { LteRuntime } = await import('../../vendor/lte-runner/src/runtime');
  const direct = new LteRuntime(
    balance,
    undefined,
    () => 0.5,
    () => 0.5,
    () => 0.5,
  );
  const gated = new LteRuntime(
    balance,
    undefined,
    () => 0.5,
    () => 0.5,
    () => 0.5,
  );
  gated.collectionSink = (v) => gated.creditCollected(v);
  for (const runner of [direct, gated]) {
    runner.setCash('1e12');
    runner.buyLevels(stations[1].businessId, 81);
    runner.purchaseAutomation(stations[1].businessId);
    runner.tick(9);
  }
  assert.deepEqual(gated.snapshot(123), direct.snapshot(123));
});
test('stage notifications, score floor and quest opening use banked value', () => {
  const e = economy(),
    notifications: number[] = [];
  e.onStageReached((n) => notifications.push(n));
  e.transit.collect(0, new Decimal('10000.99'), new Decimal(1));
  assert.equal(e.score, '0');
  assert.deepEqual(notifications, []);
  e.transit.dispatch(0, 1);
  e.transit.admit(0, 1, new BigNumber());
  e.transit.flush();
  assert.equal(e.score, '10000');
  assert.deepEqual(notifications, [1]);
  assert.equal(e.model.quests.easy?.claimable, true);
  const before = e.runtime.goals.completedGoalCount;
  const claim = e.claimQuest('easy');
  assert.ok(claim?.box?.rewards.length);
  assert.equal(e.runtime.goals.completedGoalCount, before + 1);
});
test('locked time forward and timed-product ID leave the shared gems untouched', () => {
  const e = economy(),
    s = e.save(0);
  assert.equal(e.buyTimeForward(e.model.shop.timeForwards[0].id), null);
  assert.equal(e.buyStoreBox(e.content.balance.storeCrates.find((p) => p.purchaseCurrencyType !== 1)!.id), null);
  assert.deepEqual(e.save(0), s);
});
test('a retained wallet and station view update after a successful purchase', () => {
  const e = economy();
  const model = e.model,
    wallet = model.wallets.eventRings,
    station = model.stations[0];
  e.buyStation(station.id, 1);
  assert.strictEqual(e.model, model);
  assert.strictEqual(e.model.wallets.eventRings, wallet);
  assert.strictEqual(e.model.stations[0], station);
  assert.equal(station.level, 1);
  assert.equal(wallet.toIntegerString(), '8');
});
test('a new LTE duration applies to the next claim and preserves banked time and receipts', t => {
  t.after(() => remoteConfig.activate({ entries: [] }, ''));
  const e = economy();
  e.grantAdBoost('a');
  e.grantAdBoost('b');
  remoteConfig.activate({ entries: [
    { key: 'lte_x2_boost_rewarded_ad_duration', kind: 'number', value: 12, test: 0, groups: [] },
    { key: 'campaign_x2_boost_rewarded_ad_duration', kind: 'number', value: 8, test: 0, groups: [] },
  ] }, 'test');
  const restored = new EventEconomy({
    content,
    saved: e.save(0),
    gems: { gems: new BigNumber(), onChange: () => () => {} },
    commit: () => {},
  });
  assert.ok(restored.grantAdBoost('a'));
  assert.equal(restored.boostLeft, 3600);
  assert.equal(restored.model.adBoost.secondsPerAd, 720);
  assert.ok(restored.grantAdBoost('c'));
  assert.equal(restored.boostLeft, 4320);
});
test('maxed station cycles conserve all quotes and cap outgoing traffic through the late event', async () => {
  const { WalkerDispatch } = await import('../../src/lte/economy/WalkerDispatch');
  const e = economy(),
    r = e.runtime;
  for (const manager of r.getCharacters()) r.setCharacter(manager.id, true, manager.cardBonuses.length);
  for (const id of e.stationIds) {
    r.setBusinessLevel(id, r.getBusinessStats(id).maxLevel);
    r.setBusinessCardLevel(id, r.businessById.get(id)!.cardBonuses.length);
    r.setHostAutomation(id, true);
  }
  let walkers = 0,
    batches = 0,
    quoted = new Decimal(0);
  const out = new BigNumber(),
    sink = r.collectionSink!;
  r.collectionSink = (amount, id, cycles) => {
    quoted = quoted.plus(amount);
    sink(amount, id, cycles);
  };
  const dispatch = new WalkerDispatch(
    e,
    {
      releaseWalkers(slot, count) {
        walkers += count;
        batches++;
        e.transit.admit(slot, count, out);
      },
    },
    4,
  );
  for (let frame = 0; frame < 1200; frame++) {
    e.advanceLive(1 / 60);
    dispatch.step(1 / 60);
    e.transit.flush();
  }
  e.settleAllTransit();
  assert.equal(batches, 25);
  // A four-second trip carries a station's walkers per second, which is less than its vehicle seats.
  const perTrip = e.stationIds.map((_, slot) => e.walkers(slot));
  assert.ok(perTrip.every((count, slot) => count > 0 && count < e.seats[slot]));
  assert.equal(walkers, 5 * perTrip.reduce((sum, count) => sum + count, 0));
  assert.ok(quoted.gte('1e109'));
  assert.ok(r.lifetimeCashEarned.eq(quoted));
});

test('the event wheel stays locked until a station opens, even with enough rings', () => {
  const e = economy();
  e.runtime.setCash('1e100');
  const before = e.save(1000);
  assert.equal(e.wheelUpgradesUnlocked, false);
  assert.equal(e.wheelQuote('gear').affordable, false);
  assert.equal(e.buyWheel('gear'), false);
  assert.deepEqual(e.save(1000), before);

  assert.ok(e.buyStation(stations[1].businessId, 1));
  assert.equal(e.stationLevel(0), 0);
  assert.equal(e.wheelUpgradesUnlocked, true);
  assert.ok(e.buyWheel('gear'));
  e.dispose();
});

test('event wheel spending survives re-entry and legacy saves get the starter wheel', () => {
  let failCommit = false;
  const e = economy(() => { if (failCommit) throw new Error('disk full'); });
  const id = stations[0].businessId;
  assert.equal(e.buyWheel('gear'), false);
  assert.ok(e.buyStation(id, 1));
  assert.ok(e.sendManualTrip(0));
  e.transit.admit(0, e.walkers(0), new BigNumber());
  e.transit.flush();
  const quote = e.wheelQuote('gear'), price = e.tuning.wheel.prices.gear[0];
  const left = String(23 - Number(price));
  assert.equal(quote.price?.toIntegerString(), price);
  assert.ok(quote.affordable);
  const beforePurchase = e.save(1000);
  failCommit = true;
  assert.throws(() => e.buyWheel('gear'), /disk full/);
  assert.deepEqual(e.save(1000), beforePurchase);
  failCommit = false;
  assert.ok(e.buyWheel('gear'));
  assert.equal(e.score, '15');
  assert.equal(e.model.wallets.eventRings.toIntegerString(), left);
  const saved = e.save(1000);
  const restore = () => new EventEconomy({ content, saved, commit() {}, gems: {
    gems:new BigNumber(), onChange:() => () => {},
  }});
  assert.equal(restore().wheel.gear, 1);
  delete saved.wheel;
  const legacy = restore();
  assert.ok(legacy.wheelUpgradesUnlocked);
  assert.equal(legacy.wheel.gear, 0);
  assert.equal(legacy.wheel.motor, 1);
  assert.equal(legacy.model.wallets.eventRings.toIntegerString(), left);
});

for (const treatment of [false, true]) test(`${treatment ? 'Hayk' : 'base'} event balloons lock at ${treatment ? 'display' : 'launch'} and pay once after departure or reload`, t => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
  let failSave = false;
  const e = economy(() => { if (failSave) throw Error('save failed'); });
  e.balloon.finalizeOnDisplay = treatment;
  t.after(() => e.dispose());
  const [first, second] = e.stationIds;
  e.balloon.tick(120, () => true);
  assert.equal(e.balloon.rings, undefined);
  e.runtime.setBusinessLevel(first, 1);
  e.runtime.setHostAutomation(first, true);
  e.runtime.setBusinessLevel(second, 25);
  e.balloon.tick(119, () => true);
  assert.equal(e.balloon.rings, undefined);
  e.balloon.tick(1, () => false);
  assert.equal(e.balloon.rings, undefined);
  e.balloon.tick(.1, () => true);
  const until = e.balloon.until, expected = Decimal.max(e.runtime.previewAutomatedProduction(600),
    e.runtime.purchaseCost(first, 1).times(3), e.runtime.purchaseCost(second, 1).times(3)).integerValue(Decimal.ROUND_CEIL);
  assert.ok(new Decimal(e.balloon.rings!.toSaveString()).minus(expected).abs().lte(1));
  const scheduled = e.balloon.rings!.toSaveString(), cash = e.runtime.cash;
  e.runtime.setBusinessLevel(first, 10);
  const selected = e.balloon.open(until)!;
  const quoted = selected.toSaveString();
  if (treatment) assert.notEqual(quoted, scheduled, 'Hayk includes upgrades before display');
  else assert.equal(quoted, scheduled, 'base retains the launch quote');
  const atDisplay = Decimal.max(e.runtime.previewAutomatedProduction(600),
    e.runtime.purchaseCost(first, 1).times(3), e.runtime.purchaseCost(second, 1).times(3)).integerValue(Decimal.ROUND_CEIL);
  assert.ok(new Decimal(quoted).minus(treatment ? atDisplay : expected).abs().lte(1));
  e.runtime.setBusinessLevel(first, 20);
  t.mock.timers.tick(31_000);
  e.balloon.tick(1, () => false);
  assert.equal(e.balloon.rings, undefined);
  assert.equal(e.balloon.open(until), selected, 'the shown amount survives later upgrades and departure');
  e.balloon.tick(120, () => false); // The dialog is still open.
  assert.equal(e.reserveBalloon(until), false);
  assert.equal(e.reserveBalloon(until, selected), true);
  failSave = true;
  assert.throws(() => e.grantBalloon('ad-1', until), /save failed/);
  assert.ok(e.runtime.cash.eq(cash));
  const restored = new EventEconomy({content, saved: e.save(1), commit() {},
    gems: { gems: new BigNumber(), onChange: () => () => {} }});
  restored.balloon.finalizeOnDisplay = treatment;
  t.after(() => restored.dispose());
  assert.ok(restored.grantBalloon('ad-1', until));
  assert.ok(restored.grantBalloon('ad-1', until));
  assert.equal(restored.grantBalloon('different-receipt', until), false);
  assert.ok(restored.runtime.cash.eq(cash.plus(quoted)));
  assert.equal(restored.score, new Decimal(quoted).toFixed(0));
  assert.equal(restored.balloon.state.claims?.count, 1);
});

test('event reload refreshes only unshown Hayk quotes, including when switching back to control', () => {
  for (const treatment of [false, true]) for (const legacy of [false, true]) {
    const e = economy();
    e.balloon.finalizeOnDisplay = true;
    const id = e.stationIds[0];
    e.runtime.setBusinessLevel(id, 1);
    e.runtime.setHostAutomation(id, true);
    e.balloon.tick(120, () => true);
    const scheduled = new BigNumber().set(e.balloon.rings!);
    const saved = e.save(1);
    if (legacy) delete saved.balloon!.offer!.liveQuote;
    e.dispose();
    const restored = new EventEconomy({ content, saved, commit() {},
      gems: { gems: new BigNumber(), onChange: () => () => {} } });
    restored.balloon.finalizeOnDisplay = treatment;
    try {
      restored.runtime.setBusinessLevel(id, 10);
      const shown = restored.balloon.open(restored.balloon.until)!;
      assert.equal(shown.compareTo(scheduled), treatment && !legacy ? 1 : 0);
      assert.equal(restored.balloon.state.offer!.liveQuote, treatment || legacy ? undefined : true);
      assert.ok(restored.reserveBalloon(restored.balloon.until, shown));
    } finally { restored.dispose(); }
  }
});

test('daily balloon allowance spans events, ignores missed visits and reopens the next UTC day', t => {
  const day = 14, now = day * 86_400_000;
  t.mock.timers.enable({ apis: ['Date'], now });
  const e = new EventEconomy({content, commit() {}, otherBalloonClaims: { day, count: 5 },
    gems: { gems: new BigNumber(), onChange: () => () => {} }});
  const first = e.stationIds[0];
  e.runtime.setBusinessLevel(first, 10);
  e.runtime.setHostAutomation(first, true);
  e.balloon.tick(120, () => true);
  assert.ok(e.balloon.rings);
  t.mock.timers.tick(30_001);
  e.creditAway(7200);
  e.balloon.tick(119, () => true);
  assert.equal(e.balloon.rings, undefined);
  e.balloon.tick(1, () => true);
  const until = e.balloon.until;
  assert.ok(e.reserveBalloon(until));
  assert.ok(e.grantBalloon('ticket-1', until, 'ad-ticket'));
  e.balloon.tick(120, () => true);
  assert.equal(e.balloon.rings, undefined);
  t.mock.timers.tick(86_400_000);
  e.balloon.tick(120, () => true);
  assert.ok(e.balloon.rings);
});

test('restoring permanent profit during an event updates station quotes and pays the doubled fare once', () => {
  let multiplier = 1;
  const e = new EventEconomy({ content, commit() {}, profitMultiplier: () => multiplier,
    gems: { gems: new BigNumber(), onChange: () => () => {} } });
  const id = stations[0].businessId;
  e.buyStation(id, 1);
  const base = new BigNumber().set(e.model.stations[0].quote);
  assert.ok(e.sendManualTrip(0));
  multiplier = 2;
  const doubled = new BigNumber().set(base).mul(2);
  assert.equal(e.model.stations[0].quote.compareTo(doubled), 0);
  e.advanceLive(e.cycleSeconds(0));
  assert.ok(e.sendManualTrip(0));
  e.settleAllTransit();
  assert.equal(e.score, base.add(doubled).toIntegerString());
  e.dispose();
});

test('event away production and balloon quotes include the premium profit bonus with either ownership combination', () => {
  for (const factor of [2, 4]) {
    let multiplier = 1;
    const e = new EventEconomy({ content, commit() {}, profitMultiplier: () => multiplier,
      gems: { gems: new BigNumber(), onChange: () => () => {} } });
    const id = e.stationIds[0];
    e.runtime.setBusinessLevel(id, 1);
    e.runtime.setHostAutomation(id, true);
    const base = e.runtime.previewAutomatedProduction(600);
    multiplier = factor;
    const expected = base.times(factor);
    assert.ok(e.runtime.previewAutomatedProduction(600).eq(expected));
    e.balloon.tick(120, () => true);
    assert.equal(e.balloon.rings!.toIntegerString(), expected.integerValue(Decimal.ROUND_CEIL).toFixed());
    assert.ok(new Decimal(e.creditAway(600).rings.toSaveString()).eq(expected));
    e.dispose();
  }
});

test('event loads grow to the station limit, and a door above the fitted list still loads', () => {
  const e = economy(), r = e.runtime, id = e.stationIds[0], full = e.tuning.walkers.fullAtLevel!;
  r.setBusinessLevel(id, 1);
  assert.equal(e.walkers(0), 6);
  let count = 6, fare = new Decimal(0);
  for (const level of [2, 50, 99, 100, full - 1, full, full + 200]) {
    r.setBusinessLevel(id, level);
    const next = r.getBusinessStats(id).payout.div(e.walkers(0));
    assert.ok(e.walkers(0) >= count && next.gte(fare), 'Level ' + level + ' lowered the load or the rings per walker');
    count = e.walkers(0);
    fare = next;
  }
  r.setBusinessLevel(id, full);
  // A four-second trip at the first station's 30 walkers per second.
  assert.equal(e.walkers(0), 120);
  r.setBusinessLevel(id, full + 200);
  assert.equal(e.walkers(0), 120);

  const saved = e.save(0), cap = e.tuning.wheel.prices.size.length;
  saved.wheel = { ...saved.wheel!, size: 12 };
  const older = new EventEconomy({ content, saved, commit() {}, gems: { gems: new BigNumber(), onChange: () => () => {} } });
  assert.ok(cap < 12);
  assert.deepEqual({ ...older.wheelQuote('size'), price: undefined }, { level: 12, cap: 12, price: undefined, affordable: false });
  assert.equal(older.buyWheel('size'), false);
});
