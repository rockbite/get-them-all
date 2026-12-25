import assert from 'node:assert/strict';
import test from 'node:test';
import balance from '../../backend/lte/balances/idle-outpost-b3/2/balance.json';
import { EventOffers } from '../../src/lte/economy/EventOffers';
import { LteRuntime } from '../../vendor/lte-runner/src/runtime';

test('the closing sale keeps all three authored columns through independent purchases and restore', () => {
  const day = 86_400_000;
  let end = 3 * day, now = end - day - 1;
  const clock = () => now, endsAt = () => end;
  const runtime = new LteRuntime(balance);
  let offers = new EventOffers(runtime, clock, endsAt);
  assert.equal(offers.closingOffersEnd(), null);
  assert.deepEqual(offers.closingOfferColumns(), []);

  now++;
  const original = offers.closingOfferColumns();
  assert.equal(offers.closingOffersEnd(), end);
  assert.deepEqual(original.map(({offer, claimed}) => [offer.id, offer.closing, claimed]), [
    ['closing-1', true, false], ['closing-2', true, false], ['closing-3', true, false],
  ]);
  assert.deepEqual(original.map(column => column.rewards.map(r => [r.id ?? r.kind, r.amount.toIntegerString()])), [
    [['blue-cash', '1000'], ['u5', '30']],
    [['blue-cash', '2000'], ['u4', '75'], ['u5', '75']],
    [['blue-cash', '7500'], ['global1', '100'], ['u5', '120']],
  ]);

  for (const id of ['closing-2', 'closing-3', 'closing-1']) {
    assert.equal(offers.reserve(id, 'product', id), id);
    assert.ok(offers.fulfill(id, 'product', id, 'receipt-' + id));
    offers = new EventOffers(runtime, clock, endsAt, offers.state);
    assert.equal(offers.reserve(id, 'product', id), null);
    assert.equal(offers.fulfill(id, 'product', id, 'receipt-' + id), null);
    const columns = offers.closingOfferColumns();
    assert.deepEqual(columns.map(col => col.rewards), original.map(col => col.rewards));
    assert.deepEqual(columns.filter(col => !col.claimed).map(col => col.offer.id),
      offers.list().filter(offer => offer.closing).map(offer => offer.id));
  }
  assert.equal(offers.closingOffersEnd(), end);
  assert.deepEqual(offers.closingOfferColumns().map(column => column.claimed), [true, true, true]);
  now = end;
  assert.equal(offers.closingOffersEnd(), null);
  assert.deepEqual(offers.closingOfferColumns(), []);

  // A calendar adjustment keeps the same occurrence and purchased columns.
  end += day;
  assert.equal(offers.closingOffersEnd(), end);
  assert.deepEqual(offers.closingOfferColumns().map(column => column.claimed), [true, true, true]);
});
