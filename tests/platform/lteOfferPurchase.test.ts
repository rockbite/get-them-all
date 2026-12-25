import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { PurchaseAnalytics, type LteOfferRef } from '../../src/analytics/PurchaseAnalytics';
import { RockbiteAnalytics, type AnalyticsParams, type RecordedAnalyticsEvent } from '../../src/analytics/RockbiteAnalytics';
import type { EventEconomy } from '../../src/lte/economy/EventEconomy';
import { noopAttribution } from '../../src/platform/attribution/AttributionPort';
import { eventProductId } from '../../src/platform/billing/EventOfferProducts';
import { EventOfferStore } from '../../src/platform/billing/EventOfferStore';
import { PlayBillingStore, type PlayPurchase } from '../../src/platform/billing/PlayBillingStore';
import type { StoreAdapter } from '../../src/platform/billing/StoreAdapter';
import { StoreBilling } from '../../src/platform/billing/StoreBilling';
import { StoreKitStore, type StoreKitTransaction } from '../../src/platform/billing/StoreKitStore';
import { readAnalyticsConfig } from '../../src/platform/runtimeConfig';

const user = 'offer-player', sku = eventProductId(499);
const quote = { productId: sku, supportsPurchaseContext: true, priceLabel: '$4.99', currency: 'USD', price: 4.99 };
const flood = { game_context: 'lte', lte_id: 'occ-12', lte_name: 'the-great-flood' };
const freeze = { game_context: 'lte', lte_id: 'occ-13', lte_name: 'flash-freeze' };
const first = { offer_id: 'promo1', offer_instance_id: 'occ-12-promo1' };
const second = { offer_id: 'promo2', offer_instance_id: 'occ-13-promo2' };
const common = { async getProducts() { return { products: [] }; }, async addListener() { return { async remove() {} }; } };
const finish = async () => ({ alreadyFinished: false });

function fixture(t: TestContext, store: StoreAdapter) {
  const saved = new Map<string, string>();
  const storage = { getItem: (key: string) => saved.get(key) ?? null, setItem: (key: string, value: string) => saved.set(key, value) };
  const rows: RecordedAnalyticsEvent[] = [], verified: AnalyticsParams[] = [];
  const config = readAnalyticsConfig({ VITE_ANALYTICS_ENABLED: 'true', VITE_ANALYTICS_BASE_URL: 'https://fixture.test',
    VITE_ANALYTICS_CLIENT_SECRET: 'fixture', VITE_ANALYTICS_ENV: 'test' });
  let now = 1000, id = 0;
  const events = new RockbiteAnalytics(config, { storage, logger: console, baseParams: { platform: store.platform },
    createId: () => 'id-' + ++id, now: () => now,
    fetch: async (url, request) => {
      if (url.endsWith('/token')) return Response.json({ token: 'fixture' });
      rows.push(...JSON.parse(String(request.body)).events);
      return Response.json({ failedEvents: [] });
    },
  });
  t.after(() => events.dispose());
  events.identify(user);
  const state = { blocked: false };
  function boot() {
    const analytics = new PurchaseAnalytics(events, storage, user);
    const offers: EventOfferStore = new EventOfferStore(() => billing, store.platform);
    offers.owner = {
      reserveOffer: (_economy, id, _quote, open) => open ?? 'order-' + id,
      offerContextOwner: () => user, pendingOffer() {}, cancelOffer() {},
      async fulfillOffer() {
        if (state.blocked) throw Error('Grant interrupted');
        return { boxId: 'box', boxKind: 'event', rewards: [] };
      },
    };
    const billing = new StoreBilling(store, { async validate(purchase, origin) {
      verified.push(origin!);
      return { transactionId: purchase.proof, test: purchase.contextId === 'order-promo2' };
    } }, user, noopAttribution, offers.products, analytics);
    return { analytics, billing, buy: (offer: LteOfferRef) => offers.buy({} as EventEconomy, offer.offer_id, quote, offer) };
  }
  return { boot, state, verified, rows,
    enter(time: number, context: AnalyticsParams) { now = time; events.setContextProvider(() => context); },
    async offers() { await events.flush(); return rows.filter(row => row.name === 'offer'); },
  };
}

test('StoreKit orders at the same price retain their own LTE and tap when approved out of order after relaunch', async t => {
  const pending: StoreKitTransaction[] = [], approved: StoreKitTransaction[] = [];
  const f = fixture(t, new StoreKitStore({ ...common, finishTransaction: finish,
    async purchaseProduct({ productId, appAccountToken }) {
      pending.push({ productId, appAccountToken, transactionId: 'receipt-' + appAccountToken, signedTransactionInfo: 'fixture' });
      throw Object.assign(Error('Waiting for approval'), { code: 'PENDING' });
    },
    async queryUnfinishedTransactions() { return { purchases: approved }; },
  }));
  const shop = f.boot();
  f.enter(1000, flood);
  const selection = { ...first };
  const attempt = shop.buy(selection);
  Object.assign(selection, second);
  f.enter(2000, freeze);
  assert.equal(await attempt, 'Waiting for purchase confirmation.');
  assert.equal(await shop.buy(second), 'Waiting for purchase confirmation.');
  assert.deepEqual((await f.offers()).map(row => row.params.action), ['purchase_tap', 'purchase_tap']);
  f.enter(9000, { game_context: 'main' });
  approved.push(...pending.reverse());
  await f.boot().billing.recover();
  await f.boot().billing.recover();
  assert.deepEqual(f.verified.map(origin => origin.lte_id), ['occ-13', 'occ-12', 'occ-13', 'occ-12']);
  const rows = await f.offers();
  assert.deepEqual(rows.map(({ time, params: p }) => [time, p.action, p.sku, p.offer_id, p.offer_instance_id,
    p.game_context, p.lte_id, p.lte_name, p.test]), [
    [1000, 'purchase_tap', sku, 'promo1', 'occ-12-promo1', 'lte', 'occ-12', 'the-great-flood', undefined],
    [2000, 'purchase_tap', sku, 'promo2', 'occ-13-promo2', 'lte', 'occ-13', 'flash-freeze', undefined],
    [9000, 'purchase', sku, 'promo2', 'occ-13-promo2', 'lte', 'occ-13', 'flash-freeze', true],
    [9001, 'purchase', sku, 'promo1', 'occ-12-promo1', 'lte', 'occ-12', 'the-great-flood', false],
  ]);
  assert.deepEqual(f.rows.filter(row => row.name === 'reward_claim').map(row => row.params.lte_id), ['occ-13', 'occ-12']);
});

test('Play billing resumes the original order and emits its purchase only after the grant succeeds', async t => {
  let receipt: PlayPurchase | undefined;
  const f = fixture(t, new PlayBillingStore({ ...common, acknowledgePurchase: finish, consumePurchase: finish,
    async purchaseProduct({ productId, obfuscatedAccountId, obfuscatedProfileId }) {
      receipt = { productId, productIds: [productId], obfuscatedAccountId, obfuscatedProfileId, purchaseToken: 'proof',
        purchaseState: 'pending', acknowledged: false, quantity: 1 };
      return { purchase: receipt };
    },
    async queryPurchases() { return { purchases: receipt ? [receipt] : [] }; },
  }));
  f.enter(1000, flood);
  assert.equal(await f.boot().buy(first), 'Waiting for purchase confirmation.');
  assert.ok(receipt);
  receipt = { ...receipt, purchaseState: 'purchased' };
  f.enter(2000, freeze);
  f.state.blocked = true;
  assert.equal(await f.boot().buy(first), 'Purchase unconfirmed. Try again later.');
  assert.deepEqual((await f.offers()).map(row => row.params.action), ['purchase_tap']);
  f.state.blocked = false;
  await f.boot().billing.recover();
  assert.deepEqual((await f.offers()).map(({ params: p }) => [p.action, p.offer_instance_id, p.lte_id]), [
    ['purchase_tap', first.offer_instance_id, flood.lte_id], ['purchase', first.offer_instance_id, flood.lte_id],
  ]);
});

test('a legacy SKU-only order keeps its old context without borrowing a new offer when resumed', async t => {
  const f = fixture(t, new StoreKitStore({ ...common, finishTransaction: finish,
    async purchaseProduct() { throw Error('Must resume existing payment'); },
    async queryUnfinishedTransactions() {
      return { purchases: [{ productId: sku, appAccountToken: 'old-order', transactionId: 'old', signedTransactionInfo: 'fixture' }] };
    },
  }));
  f.enter(1000, flood);
  f.boot().analytics.begin(sku, true);
  f.enter(2000, freeze);
  await f.boot().buy(second);
  assert.deepEqual(await f.offers(), []);
  assert.deepEqual(f.verified.map(origin => origin.lte_id), [flood.lte_id]);
  assert.deepEqual(f.rows.map(row => [row.name, row.params.lte_id]), [['reward_claim', flood.lte_id]]);
});
