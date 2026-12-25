import assert from 'node:assert/strict';
import test from 'node:test';
import { dailyCashDay, nextDailyCashDay } from '../../src/game/session/CampaignDailyCash';
import { analyticsFixture } from './analyticsFixture';

const cash = (game: { data: { cash: { toIntegerString(): string } } }) => game.data.cash.toIntegerString();

test('the shop pays daily cash once for free, then once for an ad, and saves both with their claims', () => {
  const f = analyticsFixture({ levelIndex: 1, cash: '0' });
  const daily = f.game.inventory.dailyCash, day = dailyCashDay(Date.now());
  assert.equal(daily.step(), 'free');
  assert.equal(daily.grantAd('early-video', day), false, 'the ad claim waits for the free claim');
  assert.equal(daily.claimFree(), true);
  assert.equal(daily.claimFree(), false);
  assert.equal(cash(f.game), '50');
  assert.equal(daily.step(), 'ad');
  assert.equal(daily.grantAd('video-1', day), true);
  assert.equal(daily.grantAd('video-1', day), true, 'a replayed receipt is accepted without paying again');
  assert.equal(daily.grantAd('video-2', day), false);
  assert.equal(cash(f.game), '100');
  assert.equal(daily.step(), 'done');
  assert.deepEqual(f.events('reward_claim').map(row => [row.params.reward_id, row.params.source, row.params.value]),
    [['daily_free_cash', 'free', 50], ['daily_free_cash', 'rewarded_ad', 50]]);
  assert.deepEqual(f.persisted().dailyCash, { day, claims: 2 });
  assert.equal(f.reload().inventory.dailyCash.step(), 'done');
  assert.equal(cash(f.game), '100');
  f.game.destroy();
});

test('missed days do not stack and a clock turned back keeps today’s claims', () => {
  const day = dailyCashDay(Date.now()), tomorrow = nextDailyCashDay(Date.now());
  const yesterday = analyticsFixture({ levelIndex: 1, dailyCash: { day: day - 3 * 86_400_000, claims: 2 } });
  assert.equal(yesterday.game.inventory.dailyCash.step(), 'free');
  assert.equal(yesterday.game.inventory.dailyCash.claimFree(), true);
  assert.equal(cash(yesterday.game), '50');
  yesterday.game.destroy();
  const ahead = analyticsFixture({ levelIndex: 1, dailyCash: { day: tomorrow, claims: 1 } });
  assert.equal(ahead.game.inventory.dailyCash.step(), 'done');
  assert.equal(ahead.game.inventory.dailyCash.claimFree(), false);
  ahead.game.destroy();
});

test('a video that ends after the reset pays the day it started for', () => {
  const day = dailyCashDay(Date.now()), previous = day - 86_400_000;
  const f = analyticsFixture({ levelIndex: 1, cash: '0', dailyCash: { day: previous, claims: 1 } });
  const daily = f.game.inventory.dailyCash;
  assert.equal(daily.step(), 'free');
  assert.equal(daily.grantAd('late-video', previous), true);
  assert.equal(cash(f.game), '50');
  assert.equal(daily.step(), 'free', 'today keeps its own free claim');
  f.game.destroy();
});

test('an ad ticket pays the extra claim and is spent in the same save', () => {
  const f = analyticsFixture({ levelIndex: 1, cash: '0', adTickets: '1e0' });
  const { game } = f, day = dailyCashDay(Date.now());
  assert.equal(game.redeemAdTicket('ticket-early', 'daily-cash', day), false);
  assert.equal(game.data.adTickets.toIntegerString(), '1');
  assert.equal(game.inventory.dailyCash.claimFree(), true);
  assert.equal(game.redeemAdTicket('ticket-1', 'daily-cash', day), true);
  assert.equal(game.data.adTickets.toIntegerString(), '0');
  assert.equal(cash(game), '100');
  assert.equal(f.persisted().adTickets, '0');
  assert.equal(f.events('reward_claim').at(-1)?.params.source, 'ad_ticket');
  game.destroy();
});

test('a failed save leaves the cash, the claim and the analytics queue unchanged', () => {
  const f = analyticsFixture({ levelIndex: 1, cash: '0' });
  const { game } = f, pending = game.data.analytics.pending.length;
  f.controls.failingSave = true;
  assert.throws(() => game.inventory.dailyCash.claimFree());
  assert.equal(cash(game), '0');
  assert.equal(game.data.dailyCash, undefined);
  assert.equal(game.data.analytics.pending.length, pending);
  assert.equal(game.inventory.dailyCash.step(), 'free');
  f.controls.failingSave = false;
  game.destroy();
});

test('the shop row impression is recorded once per claim day', () => {
  const f = analyticsFixture({ levelIndex: 1 });
  const daily = f.game.inventory.dailyCash;
  daily.recordShown();
  daily.recordShown();
  const shown = f.events('offer');
  assert.equal(shown.length, 1);
  assert.deepEqual([shown[0].params.action, shown[0].params.offer_id, shown[0].params.claim_step], ['shown', 'daily_free_cash', 'free']);
  assert.equal(f.persisted().dailyCash.shownDay, dailyCashDay(Date.now()));
  f.game.destroy();
});

test('the shop badge shows only while the free claim waits and rechecks at the next reset', async () => {
  const { shopMarkerProviders } = await import('../../src/game-markers/shopMarkers');
  const f = analyticsFixture({ levelIndex: 2 });
  const [badge] = shopMarkerProviders(f.game), now = Date.now();
  const context = { nowMs: now, flags: new Set<string>() };
  assert.deepEqual(badge.evaluate(context), { count: 1, nextRecheckAtMs: nextDailyCashDay(now) });
  f.game.inventory.dailyCash.claimFree();
  assert.equal(badge.evaluate(context).count, 0, 'the ad claim raises no badge');
  f.game.destroy();
  for (const levelIndex of [0, 1]) {
    const locked = analyticsFixture({ levelIndex });
    assert.equal(shopMarkerProviders(locked.game)[0].evaluate(context).count, 0, 'no badge before daily cash unlocks');
    locked.game.destroy();
  }
});
