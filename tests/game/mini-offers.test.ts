import assert from 'node:assert/strict';
import test from 'node:test';
import { BigNumber } from '../../src/game-data/BigNumber';
import { initialMiniOffers, miniRules, readMiniOffers, type MiniQuote } from '../../src/game/offers/MiniOfferPolicy';
import { fulfillMiniOfferReward } from '../../src/platform/GameAds';
import { webVideoProvider } from '../../src/app/RewardedAds';
import { analyticsFixture } from './analyticsFixture';

test('mini offers start counting on campaign level 3 and stay unlocked in the next city', () => {
  const { game } = analyticsFixture({ levelIndex: 0 }, false);
  const offers = game.inventory.miniOffers;
  for (const levelIndex of [0, 1]) {
    if (levelIndex) game.jumpToLevel(levelIndex);
    offers.noteGemShortage(new BigNumber('45'));
    offers.tick(miniRules.firstWait, true, true);
    assert.deepEqual(offers.state, initialMiniOffers());
  }
  game.jumpToLevel(2);
  offers.tick(miniRules.firstWait - 1, true, true);
  assert.equal(offers.active, undefined);
  offers.tick(1, true, true);
  assert.ok(offers.active);
  game.destroy();

  const nextCity = analyticsFixture({ location: 1, levelIndex: 0 }, false).game;
  nextCity.inventory.miniOffers.tick(miniRules.firstWait, true, true);
  assert.ok(nextCity.inventory.miniOffers.active);
  nextCity.destroy();
});

test('an offer from an older save stays hidden below level 3', () => {
  const miniOffers = { ...initialMiniOffers(), active: {
    quote: { kind: 'gems', id: 'old-offer', amount: '5' }, remaining: 20,
  } };
  const { game } = analyticsFixture({ levelIndex: 1, miniOffers }, false);
  const offers = game.inventory.miniOffers;
  assert.equal(offers.active, undefined);
  offers.tick(60, true, true);
  assert.deepEqual(offers.state, miniOffers);
  game.destroy();
});

test('foreground play drives the first offer, expiry, rotation and quiet time after payout', t => {
  const now = Date.now();
  t.mock.method(Date, 'now', () => now);
  const f = analyticsFixture({ levelIndex: 2 }, false);
  const { game } = f, offers = game.inventory.miniOffers;
  offers.tick(100, false, true);
  assert.equal(offers.state.play, 0);
  Object.assign(document, { hidden: true });
  offers.tick(100, true, true);
  assert.equal(offers.state.play, 0);
  Object.assign(document, { hidden: false });
  offers.tick(miniRules.firstWait, true, false);
  assert.equal(offers.active, undefined);
  offers.tick(.1, true, true);
  const first = offers.active!.quote;
  assert.equal(first.kind, 'doubleIncome');
  offers.tick(120, false, true);
  assert.equal(offers.active!.remaining, miniRules.visibleSeconds);
  offers.tick(miniRules.visibleSeconds, true, true);
  offers.tick(miniRules.ignoredWait - 1, true, true);
  assert.equal(offers.active, undefined);
  offers.tick(1, true, true);
  const second = offers.active!.quote;
  assert.notEqual(second.kind, first.kind);
  assert.ok(offers.claim(second, 'video', 'rewarded_ad'));
  offers.tick(miniRules.claimedWait - 1, true, true);
  assert.equal(offers.active, undefined);
  offers.tick(1, true, true);
  assert.ok(offers.active);
  game.destroy();
});

test('a sustained unpaid entrance queue ranks first, well-paid traffic favors the gem shortfall', () => {
  for (const paid of [false, true]) {
    const f = analyticsFixture({ levelIndex: 2 }, false), offers = f.game.inventory.miniOffers;
    Object.assign(f.world, { waitingAtDoor: 12 });
    offers.noteGemShortage(new BigNumber('45'));
    for (let s = 0; s < miniRules.firstWait; ++s) {
      if (paid) offers.credit(new BigNumber('1M'));
      offers.tick(1, true, true);
    }
    assert.equal(offers.active?.quote.kind, paid ? 'gems' : 'superDoor');
    assert.ok(offers.claim(offers.active!.quote, 'v', 'rewarded_ad'));
    assert.deepEqual(f.game.data.consumableStock, {});
    if (paid) assert.equal(f.game.data.gems.toSaveString(), '5e0');
    else assert.ok(f.game.inventory.activeSuperDoor);
    f.game.destroy();
  }
});

test('a ticket buys the locked three-minute quote once, rolls back on failure and survives reload', t => {
  const now = Date.now();
  t.mock.method(Date, 'now', () => now);
  const f = analyticsFixture({ levelIndex: 2, adTickets: '2e0' }, false), game = f.game;
  const offers = game.inventory.miniOffers;
  offers.tick(miniRules.firstWait, true, true);
  const quote = offers.active!.quote;
  assert.equal(quote.kind, 'doubleIncome');
  assert.equal(game.redeemAdTicket('stale', 'mini-offer', { ...quote, id: 'old' }), false);
  f.controls.failingSave = true;
  assert.throws(() => game.redeemAdTicket('ticket', 'mini-offer', quote), /quota/);
  assert.equal(game.data.adTickets.toSaveString(), '2e0');
  assert.equal(offers.active?.quote.id, quote.id);
  assert.deepEqual(game.data.consumableUntil, {});
  f.controls.failingSave = false;
  assert.ok(game.redeemAdTicket('ticket', 'mini-offer', quote));
  assert.ok(game.redeemAdTicket('ticket', 'mini-offer', quote));
  assert.equal(game.data.adTickets.toSaveString(), '1e0');
  assert.equal(game.data.consumableUntil.doubleIncome, now + 180000);
  game.destroy();
  const restored = f.reload(false);
  assert.ok(restored.inventory.miniOffers.claim(quote, 'replayed', 'rewarded_ad'));
  assert.equal(restored.data.consumableUntil.doubleIncome, now + 180000);
  assert.equal(restored.doorIncomeMultiplier, 2);
  assert.deepEqual(restored.data.consumableStock, {});
  restored.destroy();
});

test('persisted offers keep their payout and time, and a late native grant preserves a newer tile', t => {
  const now = Date.now();
  t.mock.method(Date, 'now', () => now);
  const f = analyticsFixture({ levelIndex: 2 }, false);
  const initial = f.game.inventory.miniOffers;
  initial.tick(miniRules.firstWait, true, true);
  initial.tick(6, true, true);
  const first = initial.active!.quote;
  f.game.destroy();
  const restored = f.reload(false), offers = restored.inventory.miniOffers;
  assert.deepEqual(offers.active, { quote: first, remaining: miniRules.visibleSeconds - 6 });
  offers.pass(first.id);
  offers.tick(miniRules.ignoredWait, true, true);
  const replacement = offers.active!.quote;
  const receipt = JSON.stringify({ createdAt: restored.data.createdAt, quote: first });
  assert.equal(fulfillMiniOfferReward(restored, 'native', JSON.stringify({ createdAt: -1, quote: first })), false);
  assert.equal(fulfillMiniOfferReward(restored, 'native', JSON.stringify({ createdAt: restored.data.createdAt, quote: { ...first, seconds: 0 } })), false);
  assert.ok(fulfillMiniOfferReward(restored, 'native', receipt));
  assert.ok(fulfillMiniOfferReward(restored, 'native', receipt));
  assert.equal(restored.data.consumableUntil.doubleIncome, now + 180000);
  assert.equal(offers.active?.quote.id, replacement.id);
  offers.pass(replacement.id);
  assert.equal(offers.state.due - offers.state.play, miniRules.claimedWait);
  const door: MiniQuote = { id: 'door-quote', kind: 'superDoor', seconds: 300 };
  offers.claim(door, 'native-door', 'rewarded_ad');
  assert.equal(restored.data.consumableUntil.superDoor, now + 300000);
  assert.equal(webVideoProvider('mini-offer', false), undefined);
  assert.ok(webVideoProvider('mini-offer', true)?.isReady('mini-offer'));
  assert.deepEqual(readMiniOffers(null), initialMiniOffers());
  restored.destroy();
});
