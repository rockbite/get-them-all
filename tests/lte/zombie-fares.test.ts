import assert from 'node:assert/strict';
import test from 'node:test';
import raw from '../../backend/lte/balances/idle-outpost-b3/2/balance.json';
import zombie from '../../backend/lte/skins/zombie-outbreak/10/skin.json';
import { BigNumber } from '../../src/game-data/BigNumber';
import { readSkin } from '../../src/lte/content/readSkin';
import type { EventContent } from '../../src/lte/content/types';
import { EventEconomy } from '../../src/lte/economy/EventEconomy';
import { Decimal } from '../../src/lte/economy/EventAmounts';
import { TransitLedger } from '../../src/lte/economy/TransitLedger';
import { WalkerDispatch } from '../../src/lte/economy/WalkerDispatch';
import { loadLteBalance } from '../../vendor/lte-runner/src/runtime';
import { eventVenue } from '../../tools/sim/lte-player';

test('the Subway shows one ring on unlock and pays its opening five passengers one, two and three rings', t => {
  const balance = loadLteBalance(raw);
  const skin = readSkin(zombie);
  const stations = balance.businesses.map(b => ({ slot: b.visualSlot, businessId: b.id, stationId: '', type: '' }));
  const content = { balance, skin, venue: { layoutId: skin.venues[0].layoutId, stations }, managers: new Map(), stages: [] } as unknown as EventContent;
  const deps = { content, commit() {}, gems: { gems: new BigNumber(), onChange: () => () => {} } };
  const event = new EventEconomy(deps);
  t.after(() => event.dispose());
  const locked = event.model.stations[0], simulated = eventVenue(balance.businesses, event.tuning);
  assert.equal(locked.state, 'locked');
  assert.equal(locked.nextWalkers, 5);
  assert.equal(locked.quote.toIntegerString(), '5');
  assert.equal(new BigNumber().set(locked.quote).div(new BigNumber().set(locked.nextWalkers)).floor().toIntegerString(), '1');
  event.runtime.setCash('1000');
  const { businessId } = stations[0];
  for (let level = 1; level <= 3; level++) {
    assert.equal(event.buyStation(businessId, 1)?.level, level);
    const station = event.model.stations[0];
    assert.equal(station.walkers, 5);
    assert.equal(simulated.load(event.runtime, 0), station.walkers);
    assert.equal(station.ringsPerWalker.toIntegerString(), String(level));
    assert.equal(station.quote.toIntegerString(), ['5', '10', '15'][level - 1]);
    if (level > 1) event.advanceLive(event.cycleSeconds(0));
    if (level === 1) {
      // A parked pre-update Subway still owns six people and its original five rings.
      const old = event.save(0);
      old.restingLoads![0] = 6;
      const returning = new EventEconomy({ ...deps, saved: old });
      t.after(() => returning.dispose());
      assert.ok(returning.sendManualTrip(0));
      assert.equal(returning.transit.unpaid(0), 6);
      assert.equal(returning.transit.admit(0, 6, new BigNumber()).toIntegerString(), '5');
    }
    assert.ok(event.sendManualTrip(0));
    const before = event.runtime.lifetimeCashEarned;
    for (let rider = 0; rider < station.walkers; rider++)
      assert.equal(event.transit.admit(0, 1, new BigNumber()).toIntegerString(), String(level));
    event.transit.flush();
    assert.equal(event.runtime.lifetimeCashEarned.minus(before).toFixed(), station.quote.toIntegerString());
  }
  assert.equal(event.model.stations[0].nextWalkers, 6);
  assert.equal(event.walkers(1, 1), 12);
  event.runtime.setBusinessLevel(businessId, 1);
  event.runtime.setHostAutomation(businessId, true);
  let count = 0;
  const dispatch = new WalkerDispatch(event, { releaseWalkers: (_slot, walkers) => { count += walkers; } }, 1);
  event.advanceLive(event.cycleSeconds(0));
  dispatch.step(event.cycleSeconds(0));
  assert.equal(count, 5);
  assert.equal(event.transit.admit(0, count, new BigNumber()).toIntegerString(), '5');
});

test('resume redistributes only the unpaid part of an older load and preserves fractional quotes across group admissions', () => {
  let total = new Decimal(0);
  const pay = (amount: Decimal) => { total = total.plus(amount); };
  const legacy = new TransitLedger(1, pay);
  legacy.collect(0, new Decimal(11), new Decimal(1));
  legacy.dispatch(0, 6);
  legacy.admit(0, 2, new BigNumber());
  legacy.flush();
  assert.equal(total.toFixed(), '2');
  let current = new TransitLedger(1, pay, legacy.snapshot(), true);
  current.collect(0, new Decimal('10.625'), new Decimal(1));
  current.dispatch(0, 6);
  const out = new BigNumber();
  assert.equal(current.admit(0, 1, out).toIntegerString(), '3');
  assert.equal(current.admit(0, 3, out).toIntegerString(), '6');
  assert.equal(current.admit(0, 2, out).toIntegerString(), '4');
  current.flush();
  current = new TransitLedger(1, pay, current.snapshot(), true);
  assert.equal(current.admit(0, 3, out).toIntegerString(), '5');
  current.admit(0, 1, out);
  current.flush();
  assert.equal(total.toFixed(), '21.625');
});

test('merged fares retain every fractional ring above native integer precision across group admissions', () => {
  let total = new Decimal(0);
  const pay = (amount: Decimal) => { total = total.plus(amount); };
  let ledger = new TransitLedger(1, pay, undefined, true);
  ledger.addWalkers(0, 6, new BigNumber('1'));
  const bonus = new Decimal('1e150').plus('5.375');
  ledger.collect(0, bonus, new Decimal(1));
  ledger.dispatch(0, 0);
  ledger.admit(0, 3, new BigNumber());
  ledger.flush();
  const quote = bonus.plus(6);
  assert.ok(total.eq(quote.idiv(6).times(3).plus(3)));
  ledger = new TransitLedger(1, pay, ledger.snapshot(), true);
  ledger.admit(0, 3, new BigNumber());
  ledger.flush();
  assert.ok(total.eq(quote));
});
