import assert from 'node:assert/strict';
import test from 'node:test';
import raw from '../../backend/lte/balances/idle-outpost-b3/2/balance.json';
import { evacuationTuning } from '../../src/lte/content/evacuationTuning';
import { EventOffers } from '../../src/lte/economy/EventOffers';
import { eventLoad } from '../../src/lte/economy/WalkerDispatch';
import { LteRuntime, loadLteBalance } from '../../vendor/lte-runner/src/runtime';

test('a different event can author its opening passenger load and paid offer presentation', () => {
  const policy = {
    distributeWholeRings: true,
    openingLoad: { slot: 1, throughLevel: 2, passengers: 3 },
    autoOpenImmediateOffers: true,
    showOffersWithoutQuote: true,
    fixedClosingOffers: true,
  };
  const base = { ...raw, id: 'another-event' };
  const authored = { ...base, requiresCatalog: 18, evacuation: { ...base.evacuation, policy } };
  const tuning = evacuationTuning(authored);
  assert.deepEqual(tuning.policy, policy);
  assert.throws(() => evacuationTuning({ ...authored, requiresCatalog: 17 }), /catalog 18/);
  assert.equal(evacuationTuning(base).policy, undefined);
  assert.equal(eventLoad(1, 2, 100, 15, 5, 10, tuning.walkers, tuning.policy?.openingLoad), 3);
  assert.equal(eventLoad(1, 3, 100, 15, 5, 10, tuning.walkers, tuning.policy?.openingLoad),
    eventLoad(1, 3, 100, 15, 5, 10, tuning.walkers));

  const end = 72 * 3_600_000;
  let now = 1;
  const offers = new EventOffers(new LteRuntime(loadLteBalance(authored)), () => now, () => end);
  const ordinary = new EventOffers(new LteRuntime(loadLteBalance(base)), () => now, () => end);
  assert.deepEqual(offers.list().map(o => [o.autoOpen, o.showWithoutQuote]), [[true, true]]);
  assert.deepEqual(ordinary.list().map(o => [o.autoOpen, o.showWithoutQuote]), [[false, undefined]]);
  now = end - 3_600_000;
  assert.equal(offers.closingOfferColumns().length, 3);
  assert.equal(ordinary.closingOffersEnd(), null);
  assert.equal(ordinary.closingOfferColumns().length, 0);
});
