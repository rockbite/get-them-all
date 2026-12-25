import assert from 'node:assert/strict';
import test from 'node:test';
import { PurchaseAnalytics } from '../../src/analytics/PurchaseAnalytics';
import { AdWatchAnalytics } from '../../src/analytics/AdWatchAnalytics';
import { StoreBilling } from '../../src/platform/billing/StoreBilling';
import { StoreError, type StoreAdapter, type StorePurchase } from '../../src/platform/billing/StoreAdapter';
import { noopAttribution } from '../../src/platform/attribution/AttributionPort';
import type { AnalyticsEvents } from '../../src/analytics/AnalyticsEvents';
import type { AnalyticsParams, RecordedAnalyticsEvent } from '../../src/analytics/RockbiteAnalytics';
import { STORAGE_PREFIX } from '../../src/shared/constants';

const sku = 'com.rockbite.getthemout.no_ads';
const receipt = (proof = 'proof'): StorePurchase => ({ productId: sku, proof, platform: 'android',
  receipt: 'native-receipt', orderId: 'order', pending: false, accountToken: 'user' });
function harness() {
  const values = new Map<string, string>();
  let failWrite = false;
  const storage = { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => {
    if (failWrite) { failWrite = false; throw Error('quota'); }
    values.set(key, value);
  } };
  let id = 0, now = 1000, accept = true;
  let context: AnalyticsParams = { game_context: 'main', session_id: 'first', session_number: 1, level: 2, rings: 60,
    balance: '{"rings":"60"}', gameplay_time: 1, build_id: 'build1', is_payer: 0 };
  const records = new Map<string, RecordedAnalyticsEvent>();
  const events: AnalyticsEvents = {
    capture(name, params = {}, eventClientId = 'e' + ++id, time = now) {
      return { name, eventClientId, time, env: 'test', params: { ...context, ...params } };
    },
    deliver(event) { if (!accept) return false; if (!records.has(event.eventClientId)) records.set(event.eventClientId, structuredClone(event)); return true; },
  };
  return { storage, events, records, create: () => new PurchaseAnalytics(events, storage, 'user'),
    advance() { now = 9000; context = { ...context, game_context: 'lte', lte_id: 'occ-2', lte_name: 'flood',
      level: 8, session_id: 'later', rings: 15, balance: '{"rings":"15"}' }; },
    accept(value: boolean) { accept = value; }, failNextWrite() { failWrite = true; },
    stored() { return [...values.values()].join('\n'); } };
}

test('standalone offer exposure is once per period; cancelled Buy and a fresh Buy are separate attempts', () => {
  const h = harness(), analytics = h.create();
  analytics.available(sku); analytics.available(sku);
  analytics.shown(sku); analytics.shown(sku);
  const first = analytics.begin(sku, true);
  analytics.cancelled(sku, first);
  analytics.begin(sku, true);
  analytics.bind(receipt()); analytics.prepare(receipt(), false); analytics.fulfilled(receipt(), 'verified', false);
  analytics.fulfilled(receipt(), 'verified', false);
  const rows = [...h.records.values()];
  assert.deepEqual(rows.filter(e => e.name === 'offer').map(e => e.params.action), ['available', 'shown', 'purchase_tap', 'purchase_tap', 'purchase']);
  assert.equal(new Set(rows.filter(e => e.name === 'offer').map(e => e.params.offer_instance_id)).size, 1);
  assert.equal(rows.filter(e => e.name === 'reward_claim').length, 1);
  assert.equal(rows.find(e => e.name === 'reward_claim')?.params.is_payer, 1);
  assert.equal(analytics.isPayer, true);
});

test('a shop purchase and its recovery emit no offer actions despite an earlier standalone period', () => {
  const h = harness();
  let analytics = h.create();
  analytics.available(sku); analytics.shown(sku);
  h.records.clear();
  analytics.begin(sku, false); analytics.bind(receipt()); analytics.prepare(receipt(), false);
  analytics = h.create(); analytics.fulfilled(receipt(), 'verified', true);
  analytics = h.create(); analytics.fulfilled(receipt(), 'verified', true);
  assert.deepEqual([...h.records.values()].map(e => e.name), ['reward_claim']);
  assert.equal([...h.records.values()][0].params.test, true);
  assert.equal(analytics.isPayer, false);
});

test('unfinished purchase retains original checkout context, omits pre-grant wallet, and grants once after queue recovery', () => {
  const h = harness();
  let analytics = h.create();
  analytics.available(sku); analytics.shown(sku); analytics.begin(sku, true); analytics.bind(receipt());
  h.accept(false); h.advance();
  analytics = h.create();
  const validation = analytics.validationContext(receipt());
  assert.equal(validation.session_id, 'first'); assert.equal(validation.level, 2);
  assert.equal(validation.build_id, 'build1'); assert.equal(validation.balance, undefined); assert.equal(validation.rings, undefined);
  analytics.prepare(receipt(), false); // persisted before a hypothetical crash immediately after entitlement grant
  analytics = h.create(); analytics.prepare(receipt(), true); analytics.fulfilled(receipt(), 'verified', false);
  h.accept(true); analytics = h.create(); analytics.fulfilled(receipt(), 'verified', false);
  const grant = [...h.records.values()].find(e => e.name === 'reward_claim')!;
  assert.equal(grant.params.session_id, 'first'); assert.equal(grant.params.level, 2);
  assert.equal(grant.params.rings, 15); assert.equal(grant.params.balance, '{"rings":"15"}');
  assert.equal(grant.time, 9000);
  const offer = [...h.records.values()].filter(row => row.name === 'offer');
  assert.deepEqual(offer.map(row => row.params.action), ['available', 'shown', 'purchase_tap', 'purchase']);
  assert.ok(offer.every(({ params }) => params.game_context === 'main' && !('lte_id' in params) && !('lte_name' in params)));
  assert.equal([...h.records.values()].filter(e => e.name === 'reward_claim').length, 1);
});

test('old already-owned entitlement recovery does not invent a reward or offer', () => {
  const h = harness(), analytics = h.create();
  analytics.bind(receipt()); analytics.prepare(receipt(), true); analytics.fulfilled(receipt(), 'verified', false);
  assert.equal(h.records.size, 0); assert.equal(analytics.isPayer, true);
  assert.deepEqual(analytics.validationContext(receipt()), { is_payer: 1 });
});

test('a failed journal write cannot consume an exposure or grant marker in memory', () => {
  const h = harness();
  const analytics = h.create();
  analytics.available(sku);
  h.failNextWrite(); assert.throws(() => analytics.shown(sku));
  assert.equal([...h.records.values()].filter(e => e.params.action === 'shown').length, 0);
  analytics.shown(sku);
  analytics.begin(sku, true); analytics.bind(receipt());
  h.failNextWrite(); assert.throws(() => analytics.prepare(receipt(), false));
  analytics.prepare(receipt(), false);
  h.failNextWrite(); assert.throws(() => analytics.fulfilled(receipt(), 'verified', false));
  assert.equal(analytics.isPayer, false);
  assert.equal([...h.records.values()].filter(e => e.name === 'reward_claim').length, 0);
  // Grant already saved in the game: recovering preparation must still report that accepted grant.
  const recovered = h.create(); recovered.prepare(receipt(), true); recovered.fulfilled(receipt(), 'verified', false);
  const rows = [...h.records.values()];
  assert.equal(rows.filter(e => e.params.action === 'shown').length, 1);
  assert.equal(rows.filter(e => e.name === 'reward_claim').length, 1);
  assert.equal(rows.filter(e => e.params.action === 'purchase').length, 1);
});

test('purchase recovery journal keeps a hash instead of the raw payment proof or receipt', () => {
  const h = harness(), analytics = h.create(), purchase = receipt('sensitive-store-proof-12345');
  analytics.begin(sku, false); analytics.bind(purchase); analytics.prepare(purchase, false);
  assert.ok(!h.stored().includes(purchase.proof));
  assert.ok(!h.stored().includes(purchase.receipt));
  h.create().fulfilled(purchase, 'verified-transaction', false);
  assert.equal([...h.records.values()].filter(e => e.name === 'reward_claim').length, 1);
});

test('a failed write cannot erase the known real-payer cutover baseline', () => {
  const h = harness();
  h.storage.setItem(STORAGE_PREFIX + ':purchase-analytics:user', JSON.stringify({ version: 1, payer: true,
    periods: {}, checkouts: {}, transactions: {}, pending: [] }));
  const analytics = h.create();
  h.failNextWrite(); assert.throws(() => analytics.begin(sku, false));
  analytics.begin(sku, false); analytics.bind(receipt()); analytics.prepare(receipt(), true);
  analytics.fulfilled(receipt(), 'verified', false, { priceUsd: 2.99, skuGroup: 'no_ads' });
  assert.equal(analytics.firstPurchase(receipt()), undefined);
  assert.equal(analytics.isPayer, true);
});

test('ad watches preserve originating time, wallet, and session across failed delivery and restart', () => {
  const h = harness();
  const ads = new AdWatchAnalytics(h.events, h.storage, 'ads');
  const attempt = ads.attempt('ad1', 'income_boost');
  h.advance(); h.accept(false);
  assert.equal(ads.watched('rewarded', { ...attempt, revenue: .03 }), true);
  h.accept(true); new AdWatchAnalytics(h.events, h.storage, 'ads').retry();
  ads.watched('rewarded', attempt);
  assert.equal(h.records.size, 1);
  const event = [...h.records.values()][0];
  assert.equal(event.time, 1000); assert.equal(event.params.session_id, 'first'); assert.equal(event.params.rings, 60);
  assert.equal(event.params.ad_revenue, .03); assert.equal(event.params.goal, 'income_boost');
  ads.watched('interstitial', ads.attempt('ad2', 'upgrade_visit_finished'));
  const interstitial = [...h.records.values()][1];
  assert.equal(interstitial.params.goal, 'interstitial'); assert.equal(interstitial.params.placement, 'upgrade_visit_finished');
});

test('interstitial stages retain their own callback time, placement and context across transport retries', () => {
  const h = harness();
  const ads = new AdWatchAnalytics(h.events, h.storage, 'ads');
  const display = ads.attempt('ad2', 'level_finished');
  const fields = { placement_type: 'level_finished', placement: 'level_finished' };
  h.accept(false);
  ads.interstitial('it_start', display, fields);
  h.advance();
  const close = ads.attempt('ad2', 'level_finished');
  ads.interstitial('it_start', display, fields);
  ads.interstitial('it_finish', close, fields);
  assert.equal(h.records.size, 0);

  h.accept(true);
  new AdWatchAnalytics(h.events, h.storage, 'ads').retry();
  ads.interstitial('it_finish', close, fields);
  assert.deepEqual([...h.records.values()].map(row => [
    row.eventClientId, row.name, row.time, row.params.session_id, row.params.placement_type, row.params.placement,
  ]), [
    ['it_start:ad2', 'it_start', 1000, 'first', 'level_finished', 'level_finished'],
    ['it_finish:ad2', 'it_finish', 9000, 'later', 'level_finished', 'level_finished'],
  ]);
});

test('a disabled internal destination does not retain interstitial lifecycle events', () => {
  const h = harness();
  const ads = new AdWatchAnalytics({ ...h.events, enabled: false }, h.storage, 'ads');
  const attempt = ads.attempt('ad2', 'level_finished');
  const fields = { placement_type: 'level_finished', placement: 'level_finished' };
  assert.equal(ads.interstitial('it_start', attempt, fields), true);
  assert.equal(ads.interstitial('it_finish', attempt, fields), true);
  assert.equal(h.records.size, 0);
  assert.equal(h.storage.getItem('ads'), null);
});

test('billing forwards accepted checkout origin; failed and blocked taps do not become paid outcomes', async () => {
  const h = harness(), analytics = h.create();
  analytics.available(sku); analytics.shown(sku);
  let cancel = true, owned = false;
  let validation: AnalyticsParams | undefined;
  const store = { products: async () => [{ productId: sku, price: 2.99, currency: 'USD' }],
    purchase: async () => { if (cancel) throw new StoreError('cancelled', 'cancelled'); h.advance(); return receipt(); },
    finish: async () => {}, unfinished: async () => [receipt()] } as unknown as StoreAdapter;
  const billing = new StoreBilling(store, { async validate(_purchase, context) { validation = context; return { transactionId: 'verified', test: true }; } },
    'user', noopAttribution, [{ productId: sku, consumable: false, listPriceUsd: 2.99, owned: () => owned,
      async grant() { owned = true; return { firstPayment: true }; } }], analytics);
  assert.equal(billing.interruptionVersion, 0);
  const cancelled = billing.buy(sku, true);
  assert.equal(billing.busy, true); assert.equal(billing.interruptionVersion, 1);
  await assert.rejects(cancelled);
  assert.equal(billing.busy, false); assert.equal(billing.interruptionVersion, 2);
  cancel = false;
  const completed = billing.buy(sku, true);
  assert.equal(billing.interruptionVersion, 3);
  await assert.rejects(billing.buy(sku, true));
  assert.equal(billing.interruptionVersion, 3); // A blocked duplicate cannot create another interruption.
  await completed;
  assert.equal(billing.busy, false); assert.equal(billing.interruptionVersion, 4);
  await billing.recover(); assert.equal(billing.interruptionVersion, 4);
  assert.equal(validation?.level, 2); assert.equal(validation?.balance, undefined);
  const offers = [...h.records.values()].filter(e => e.name === 'offer');
  assert.deepEqual(offers.map(e => e.params.action), ['available', 'shown', 'purchase_tap', 'purchase_tap', 'purchase']);
  assert.equal([...h.records.values()].filter(e => e.name === 'reward_claim').length, 1);
});
