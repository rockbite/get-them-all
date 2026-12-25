import assert from 'node:assert/strict';
import test from 'node:test';
import { ticketedRewardedAds } from '../../src/app/TicketedRewardedAds';
import { balloonRvOffer } from '../../src/game/offers/CampaignRvOffers';
import { analyticsFixture } from '../game/analyticsFixture';
import { rvFunnelFixture } from './rvFunnelFixture';

for (const enabled of [true, false]) {
  test(`campaign ticket pays once with RV stages ${enabled ? 'enabled' : 'disabled'}`, async t => {
    const { game, controls } = analyticsFixture({ adTickets: '2e0' }, false);
    t.after(() => game.destroy());
    const h = rvFunnelFixture(t);
    const funnel = h.reload(enabled);
    const ads = ticketedRewardedAds(game, () => undefined, undefined, () => funnel);
    game.previewBalloonOffer(25);
    const offer = balloonRvOffer(game.balloonOfferUntil, game.balloonCurrency);
    const quoted = game.balloonRewardAmount!;
    ads.observe!('available', offer);
    ads.observe!('opened', offer);
    controls.failingSave = true;
    await assert.rejects(ads.show('balloon-offer', quoted), /quota/);
    await h.analytics.flush();
    assert.equal(game.data.adTickets.toIntegerString(), '2');
    assert.deepEqual(h.rows.map(r => r.params.action), enabled ? ['available', 'opened'] : []);
    controls.failingSave = false;
    assert.equal(await ads.show('balloon-offer', quoted), 'granted');
    assert.equal(await ads.show('balloon-offer', quoted), 'unavailable');
    await h.analytics.flush();
    assert.equal(game.data.adTickets.toIntegerString(), '1');
    assert.equal(game.wallet.rings.toIntegerString(), '25');
    assert.deepEqual(h.rows.map(r => [r.name, r.params.action, r.params.opportunity_number, r.params.attempt_number]),
      enabled ? ['available', 'opened', 'skipped'].map(action => ['rv_funnel', action, 1, 0]) : []);
  });
}

test('retries and reloads retain the selected offer and allocate a new attempt only for new playback', async t => {
  const h = rvFunnelFixture(t);
  const first = { goal: 'mini_offer', type: 'gems', key: 'quote-a' };
  const second = { ...first, key: 'quote-b' };
  let funnel = h.reload();
  funnel.observe('available', first);
  funnel.observe('opened', first);
  funnel.observe('available', second);
  h.analytics.setContextProvider(() => ({ level: 5, event_id: 'original-event' }));
  const aborted = h.watches.attempt('early', 'mini_offer');
  funnel.start(funnel.opportunity(first), aborted);
  funnel.start(funnel.opportunity(first), aborted);
  await h.analytics.flush();
  funnel = h.reload();
  funnel.observe('available', first);
  funnel.observe('opened', first);
  const accepted = h.watches.attempt('retry', 'mini_offer');
  funnel.start(funnel.opportunity(first), accepted);
  h.advance();
  h.analytics.setContextProvider(() => ({ level: 7, event_id: 'later-event' }));
  assert.ok(funnel.complete(accepted));
  h.watches.watched('rewarded', accepted);
  await h.analytics.flush();
  // A late native receipt can repeat after its original transport batch was acknowledged.
  funnel = h.reload();
  assert.ok(funnel.complete(structuredClone(accepted)));
  h.watches.watched('rewarded', structuredClone(accepted));
  funnel.observe('available', { ...first, key: 'quote-c' });
  await h.analytics.flush();
  assert.deepEqual(h.rows.map(r => [r.params.action ?? r.name, r.params.opportunity_number, r.params.attempt_number]), [
    ['available', 1, 0], ['opened', 1, 0], ['available', 2, 0], ['start', 1, 1],
    ['start', 1, 2], ['complete', 1, 2], ['ad_watch', 1, 2], ['available', 3, 0],
  ]);
  assert.ok(h.rows.every(row => row.params.type === 'gems' && row.params.goal === 'mini_offer'));
  const stages = h.rows.filter(row => row.name === 'rv_funnel');
  assert.equal(new Set(stages.map(row => row.time)).size, stages.length, 'ClickHouse replaces same-name rows at the same device millisecond');
  const complete = stages.find(row => row.params.action === 'complete')!;
  assert.equal(complete.params.level, 5);
  assert.equal(complete.params.event_id, 'original-event');
  assert.equal(complete.params.user_id, 'installation');
});

test('a full transport queue preserves appearance context and order across reload', async t => {
  const h = rvFunnelFixture(t, 1);
  const offer = { goal: 'event_balloon', key: 'occ:30000' };
  h.analytics.setContextProvider(() => ({ event_id: 'first-event' }));
  h.analytics.track('occupy-queue');
  let funnel = h.reload();
  funnel.observe('available', offer);
  h.advance();
  funnel.observe('opened', offer);
  h.analytics.setContextProvider(() => ({ event_id: 'later-event' }));
  funnel = h.reload();
  funnel.observe('available', offer);
  funnel.observe('opened', offer);
  for (let i = 0; i < 3; i++) { await h.analytics.flush(); funnel.retry(); }
  assert.deepEqual(h.rows.slice(1).map(r => [r.params.action, r.params.opportunity_number, r.params.event_id, r.time]),
    [['available', 1, 'first-event', 1000], ['opened', 1, 'first-event', 2000]]);
});

test('disabling funnel stage rows preserves the rewarded watch join fields', async t => {
  const h = rvFunnelFixture(t);
  const funnel = h.reload(false);
  const offer = { goal: 'event_mini_offer', type: 'superDoor', key: 'occ:quote' };
  funnel.observe('available', offer);
  funnel.observe('opened', offer);
  const attempt = h.watches.attempt('reward', offer.goal);
  funnel.start(funnel.opportunity(offer), attempt);
  h.watches.watched('rewarded', attempt);
  funnel.complete(attempt);
  await h.analytics.flush();
  assert.deepEqual(h.rows.map(r => [r.name, r.params.goal, r.params.type, r.params.opportunity_number, r.params.attempt_number]),
    [['ad_watch', 'event_mini_offer', 'superDoor', 1, 1]]);
});
