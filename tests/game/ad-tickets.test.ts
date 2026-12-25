import { campaignAwayCardSource } from '../../src/ui/campaign/campaignAwayCardSource';
import assert from 'node:assert/strict';
import test from 'node:test';
import { AdBreakPolicy } from '../../src/platform/ads/AdBreakPolicy';
import { parseInterstitialConfig } from '../../src/platform/ads/InterstitialConfig';
import { hasAdTicket } from '../../src/app/RewardedAds';
import { ticketedRewardedAds } from '../../src/app/TicketedRewardedAds';
import { inlineTicketPack, shopTicketPacks } from '../../src/game/boxes/TicketPacks';
import { TicketPackStore, ticketProducts } from '../../src/platform/billing/TicketPackStore';
import { debugCheckout } from '../../src/platform/billing/debugCheckout';
import { analyticsFixture, amount } from './analyticsFixture';

test('old saves start at zero and a validated ticket pack credits the balance once across relaunch', async () => {
  const f = analyticsFixture(undefined, false);
  const product = ticketProducts(f.game)[0];
  const store = new TicketPackStore({
    async buy(id) { assert.equal(id, product.productId); await product.grant('tx1', false); return true; },
    async prices() { return []; },
  });
  assert.equal(f.game.data.adTickets.toSaveString(), '0');
  f.controls.failingSave = true;
  await assert.rejects(product.grant('tx1', false), /quota/);
  assert.equal(f.game.data.adBreaks.purchaseProtectedUntil, undefined);
  assert.equal(f.game.data.adTickets.toSaveString(), '0');
  assert.deepEqual(f.game.data.gemPurchaseReceipts, []);
  f.controls.failingSave = false;
  assert.equal(await store.buy(shopTicketPacks[0]), '25 ad tickets added.');
  const protectedUntil = f.persisted().adBreaks.purchaseProtectedUntil;
  assert.ok(protectedUntil > Date.now());
  assert.equal(f.persisted().adTickets, '2.5e1');
  const reloaded = f.reload(false);
  await ticketProducts(reloaded)[0].grant('tx1', false);
  assert.equal(reloaded.data.adTickets.toIntegerString(), '25');
  assert.equal(reloaded.data.adBreaks.purchaseProtectedUntil, protectedUntil);
  reloaded.destroy();
});

test('the inline-only pack quotes $5.70 and credits 55 tickets', async () => {
  const f = analyticsFixture(undefined, false);
  const store = new TicketPackStore(debugCheckout(ticketProducts(f.game)));
  assert.equal(inlineTicketPack.productId, 'com.rockbite.getthemout.ad_tickets_55');
  assert.equal(shopTicketPacks.some(pack => pack.productId === inlineTicketPack.productId), false);
  assert.equal((await store.prices()).get(inlineTicketPack.productId), '$5.70');
  assert.equal(await store.buy(inlineTicketPack), '55 ad tickets added.');
  assert.equal(f.persisted().adTickets, '5.5e1');
  f.game.destroy();
});

test('a ticket gives one reward without the SDK and leaves a pending watched-ad receipt replay-safe', async () => {
  const f = analyticsFixture({adTickets:'1e0'});
  assert.ok(f.game.grantIncomeBoostAd('sdk-receipt'));
  const original = f.game.data.incomeBoostUntil;
  let videos = 0, ready = false;
  const ads = ticketedRewardedAds(f.game, () => ({
    isReady: () => ready,
    async show() { videos++; return 'dismissed'; },
  }));
  assert.equal(ads.isReady('income-boost'), true);
  f.controls.failingSave = true;
  await assert.rejects(ads.show('income-boost'), /quota/);
  assert.ok(hasAdTicket(ads));
  assert.equal(f.game.data.incomeBoostUntil, original);
  f.controls.failingSave = false;
  const claim = ads.show('income-boost');
  assert.equal(await ads.show('income-boost'), 'unavailable');
  assert.equal(await claim, 'granted');
  assert.equal(videos, 0);
  assert.equal(hasAdTicket(ads), false);
  assert.equal(ads.isReady('income-boost'), false);
  assert.deepEqual(f.events('reward_claim').map(e => e.params.source), ['rewarded_ad', 'ad_ticket']);
  const reloaded = f.reload();
  const boosted = reloaded.data.incomeBoostUntil;
  assert.ok(boosted > original);
  assert.ok(reloaded.grantIncomeBoostAd('sdk-receipt'));
  assert.equal(reloaded.data.incomeBoostUntil, boosted);
  assert.equal(reloaded.data.adTickets.toSaveString(), '0');
  ready = true;
  assert.equal(await ads.show('income-boost'), 'dismissed');
  assert.equal(videos, 1);
  reloaded.destroy();
});

test('only the current balloon and an unclaimed away report can spend a ticket', async () => {
  const f = analyticsFixture({adTickets:'2e0'}, false);
  const game = f.game;
  const ads = ticketedRewardedAds(game, () => undefined);
  assert.equal(await ads.show('away-earnings'), 'unavailable');
  game.previewBalloonOffer(25);
  assert.equal(await ads.show('balloon-offer', amount(25)), 'unavailable');
  assert.equal(game.data.adTickets.toIntegerString(), '2');
  const rings = game.balloonOfferRings!;
  assert.equal(await ads.show('balloon-offer', rings), 'granted');
  assert.equal(await ads.show('balloon-offer', rings), 'unavailable');
  const before = game.wallet.rings.toIntegerString();
  assert.equal(before, '25');
  const report = { id: 'away', seconds: 100, capSeconds: 180, rings: amount(10), people: 0, bought: 0 };
  game.data.offlineOffer = report;
  game.away.report = report;
  const card = campaignAwayCardSource(game, () => ads);
  assert.equal(card.multiplier, 3);
  assert.equal(card.report(), report);
  assert.equal(await card.reward(ads, report), 'granted');
  card.collect(report, 'granted');
  assert.equal(game.data.adTickets.toSaveString(), '0');
  assert.equal(game.wallet.rings.toIntegerString(), '55');
  assert.equal(f.persisted().offlineOffer, undefined);
  game.destroy();
});

test('analytics delivery can retry after a durable ticket spend without rolling the reward back', async t => {
  const f = analyticsFixture({adTickets: '1e0'}, false);
  t.mock.method(console, 'warn', () => {});
  f.game.bindAnalytics({
    capture(name, params = {}, eventClientId = 'capture', time = 123) { return {name, params, eventClientId, time}; },
    deliver() { throw Error('analytics storage full'); },
  });
  const ads = ticketedRewardedAds(f.game, () => undefined);
  assert.equal(await ads.show('income-boost'), 'granted');
  assert.equal(f.game.data.adTickets.toSaveString(), '0');
  const until = f.game.data.incomeBoostUntil;
  assert.ok(until > Date.now());
  const reloaded = f.reload();
  assert.equal(reloaded.data.incomeBoostUntil, until);
  assert.equal(reloaded.data.adTickets.toSaveString(), '0');
  assert.equal(f.events('reward_claim').length, 1);
  reloaded.destroy();
});

test('only a plain offline claim can trigger an interstitial, even with zero rewarded cooldown', () => {
  const { game } = analyticsFixture(undefined, false);
  const config = parseInterstitialConfig('{"triggers":{"offlineEarningsCollected":true},"cooldowns":{"afterRewardedAdSeconds":0},"sessionGrace":{"activeSeconds":0}}');
  game.data.adBreaks.choiceShown = true;
  const policy = new AdBreakPolicy(game.data.adBreaks, () => {}, () => true, config);
  policy.resetSpacing('rewarded');
  const now = Date.now();
  assert.equal(policy.trigger('offlineEarningsCollected', now), 'ad');
  const report = { id: 'offline', seconds: 100, capSeconds: 180, rings: amount(10), people: 0, bought: 0 };
  game.away.report = game.data.offlineOffer = { ...report };
  assert.equal(game.finishAwayReport(game.away.report, true), undefined);
  game.away.report = game.data.offlineOffer = { ...report };
  game.away.adInFlight = true;
  assert(game.grantAwayAd('native-reward', amount(20), report));
  assert.equal(game.finishAwayReport(game.away.report, false, true), undefined);
  game.away.report = game.data.offlineOffer = report;
  assert.equal(game.finishAwayReport(report, false), 'plain-offline');
  assert.equal(game.finishAwayReport(report, false), undefined);
  game.destroy();
});
