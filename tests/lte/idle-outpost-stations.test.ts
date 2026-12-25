import assert from 'node:assert/strict';
import test from 'node:test';
import zombie from '../../backend/lte/balances/idle-outpost-b3/2/balance.json';
import { BigNumber } from '../../src/game-data/BigNumber';
import type { EventContent } from '../../src/lte/content/types';
import { EventEconomy } from '../../src/lte/economy/EventEconomy';
import { evacuationTuning } from '../../src/lte/content/evacuationTuning';
import { BigNumber as Decimal, loadLteBalance, LteRuntime } from '../../vendor/lte-runner/src/runtime';

const balance = loadLteBalance(zombie);

test('Outpost stations charge the unlock once, then price visible levels one through three at source indices zero through two', () => {
  const r = new LteRuntime(balance);
  const cases = [
    { id: 'station-1', unlock: '5', first: '11.2', three: '34.01052' },
    { id: 'station-2', unlock: '500e9', first: '1080000', three: '3259712' },
    { id: 'station-3', unlock: '60e15', first: '64800000000', three: '195582720000' },
    { id: 'station-4', unlock: '35e21', first: '378e14', three: '11408992e10' },
    { id: 'station-5', unlock: '25e27', first: '11.2e27', three: '34.04928e27' },
  ];
  for (const { id, unlock, first, three } of cases) {
    const opening = r.purchaseCost(id, 1);
    assert.ok(opening.eq(unlock), id);
    assert.ok(r.purchaseCost(id, 4).minus(opening).eq(three), id);
    r.setBusinessLevel(id, 1);
    assert.ok(r.purchaseCost(id, 1).eq(first), id);
    assert.ok(r.getAutomationStatus(id).cost.eq(opening.times(10)), id);
  }
});

test('Outpost trip payouts compound the individual star ladder of each station through level 1500', () => {
  const r = new LteRuntime(balance);
  const cases = [
    { id: 'station-1', seconds: 5, initial: '5', at50: '18000', atCap: '3.981312e20' },
    { id: 'station-2', seconds: 8, initial: '750000', at50: '75e6', atCap: '1.7915904e26' },
    { id: 'station-3', seconds: 20, initial: '900e9', at50: '90e12', atCap: '7.1663616e33' },
    { id: 'station-4', seconds: 30, initial: '787.5e15', at50: '78.75e18', atCap: '1.25411328e51' },
    { id: 'station-5', seconds: 60, initial: '100e27', at50: '20e30', atCap: '1.944e60' },
  ];
  for (const { id, seconds, initial, at50, atCap } of cases) {
    r.setBusinessLevel(id, 1);
    assert.ok(r.getBusinessStats(id).payout.eq(initial), id);
    assert.equal(r.getBusinessStats(id).durationSeconds, seconds, id);
    r.setBusinessLevel(id, 50);
    assert.ok(r.getBusinessStats(id).payout.eq(at50), id);
    r.setBusinessLevel(id, 1500);
    assert.ok(r.getBusinessStats(id).payout.eq(atCap), id);
    assert.equal(r.getBusinessStats(id).nextLevelCost, null, id);
  }
});

test('crossing three stars together pays the three source drops once in their authored order', () => {
  const r = new LteRuntime(balance);
  r.setBusinessLevel('station-1', 24);
  const advance = r.advanceBusinessLevels('station-1', 51);
  assert.deepEqual(advance.openedBreakpointCrates.map(crate => crate.crateId), ['star-manager', 'star-cash', 'star-renovation']);
  assert.equal(r.crates.pendingCount, 0);
});

test('the Outpost wheel charges the displayed opening prices and reloads purchased ranks', t => {
  const content = { balance, stages: [], managers: new Map(), venue: { layoutId: 'ferry-terminal',
    stations: balance.businesses.map((b, slot) => ({ businessId: b.id, slot, stationId: b.id, type: '' })),
  } } as EventContent;
  const deps = { content, gems: { gems: new BigNumber(), onChange: () => () => {} }, commit() {} };
  const economy = new EventEconomy(deps);
  t.after(() => economy.dispose());
  assert.ok(economy.buyStation('station-1', 1));
  const opening = { gear: '3', flywheel: '9', motor: '6', blade: '1800000', size: '6700000' } as const;
  for (const track of ['gear', 'flywheel', 'motor', 'blade', 'size'] as const) {
    const quote = economy.wheelQuote(track);
    assert.equal(quote.price?.toIntegerString(), opening[track], track);
    assert.equal(quote.affordable, false);
  }
  assert.equal(economy.buyWheel('gear'), false);
  assert.ok(economy.sendManualTrip(0));
  economy.transit.admit(0, economy.walkers(0), new BigNumber());
  economy.transit.flush();
  assert.equal(economy.model.wallets.eventRings.toIntegerString(), '6');
  assert.ok(economy.wheelQuote('gear').affordable);
  assert.ok(economy.buyWheel('gear'));
  assert.equal(economy.model.wallets.eventRings.toIntegerString(), '3');
  const saved = economy.save(1000);
  const resumed = new EventEconomy({ ...deps, saved });
  t.after(() => resumed.dispose());
  assert.equal(resumed.model.wallets.eventRings.toIntegerString(), '3');
  assert.equal(resumed.wheelQuote('gear').level, 1);
  assert.equal(resumed.wheelQuote('gear').price?.toIntegerString(), '470');

  // Earlier price lists saved owned ranks and the remaining wallet in this same format.
  const priorRanks = { gear: 1, flywheel: 1, motor: 2, blade: 1, size: 1 };
  const previous = new EventEconomy({ ...deps, saved: { ...saved, wheel: priorRanks } });
  t.after(() => previous.dispose());
  assert.deepEqual(previous.wheel, priorRanks);
  assert.equal(previous.model.wallets.eventRings.toIntegerString(), '3');
  assert.equal(previous.wheelQuote('flywheel').price?.toIntegerString(), '860000');
  assert.equal(previous.wheelQuote('motor').price?.toIntegerString(), '18');
  previous.runtime.setCash('18');
  assert.ok(previous.buyWheel('motor'));
  assert.equal(previous.model.wallets.eventRings.toIntegerString(), '0');
  assert.equal(previous.wheelQuote('motor').price?.toIntegerString(), '1000');
});

test('the final Outpost wheel capacity upgrade still costs the 72-hour fitted station price', () => {
  const r = new LteRuntime(balance);
  const levels = [1028, 1249, 1107, 934, 398];
  const next = levels.map((level, slot) => {
    const id = balance.businesses[slot].id;
    r.setBusinessLevel(id, level);
    return r.purchaseCost(id, 1);
  });
  const fitted = new Decimal(Decimal.maximum(...next).toPrecision(2, Decimal.ROUND_UP)).integerValue(Decimal.ROUND_UP);
  assert.ok(fitted.eq(evacuationTuning(balance).wheel.prices.size.at(-1)!));
});
