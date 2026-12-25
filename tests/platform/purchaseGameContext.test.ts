import assert from 'node:assert/strict';
import test from 'node:test';
import { analyticsFixture } from '../game/analyticsFixture';
import { gameContext } from '../../src/analytics/GameContext';
import { PurchaseAnalytics } from '../../src/analytics/PurchaseAnalytics';
import { RockbiteAnalytics, type AnalyticsParams, type RecordedAnalyticsEvent } from '../../src/analytics/RockbiteAnalytics';
import { gemPacks } from '../../src/game/boxes/GemPacks';
import { BigNumber } from '../../src/game-data/BigNumber';
import { noopAttribution } from '../../src/platform/attribution/AttributionPort';
import { GemPackStore, gemProducts } from '../../src/platform/billing/GemPackStore';
import { createNativePurchaseValidator } from '../../src/platform/billing/NativePurchaseValidator';
import { PlayBillingStore } from '../../src/platform/billing/PlayBillingStore';
import { StoreBilling } from '../../src/platform/billing/StoreBilling';
import { StoreKitStore } from '../../src/platform/billing/StoreKitStore';
import { readAnalyticsConfig } from '../../src/platform/runtimeConfig';

const pack = gemPacks[0];
const { productId } = pack;
const user = 'purchase-player';
const main = { game_context: 'main' };
const flood = { game_context: 'lte', lte_id: 'occ-12', lte_name: 'the-great-flood' };
const freeze = { game_context: 'lte', lte_id: 'occ-13', lte_name: 'flash-freeze' };

function contextOf(params: AnalyticsParams) {
  return Object.fromEntries(Object.entries(params).filter(([field]) => ['game_context', 'lte_id', 'lte_name'].includes(field)));
}

for (const [platform, origin, recovery] of [
  ['android', flood, main], ['ios', main, freeze], ['android', flood, freeze], ['ios', undefined, freeze],
] as const) {
  test(`${platform} shared gem pack retains ${origin?.game_context ?? 'unknown'} checkout context on recovery in ${recovery.game_context}`, async t => {
    const { game } = analyticsFixture(undefined, false);
    t.after(() => game.destroy());
    const expected = new BigNumber().set(game.data.gems).add(pack.amount).round();
    const config = readAnalyticsConfig({ VITE_ANALYTICS_ENABLED: 'true', VITE_ANALYTICS_BASE_URL: 'https://fixture.test',
      VITE_ANALYTICS_CLIENT_SECRET: 'fixture', VITE_ANALYTICS_ENV: 'test' });
    const sent: RecordedAnalyticsEvent[] = [], verified: AnalyticsParams[] = [];
    let id = 0;
    const events = new RockbiteAnalytics(config, {
      storage: localStorage, logger: console, baseParams: { platform }, createId: () => 'id-' + ++id, now: Date.now,
      fetch: async (url, request) => {
        if (url.endsWith('/token')) return Response.json({ token: 'fixture' });
        sent.push(...JSON.parse(String(request.body)).events);
        return Response.json({ failedEvents: [] });
      },
    });
    t.after(() => events.dispose());
    events.identify(user);
    game.bindAnalytics(events);
    await events.flush();
    sent.length = 0;
    const validator = createNativePurchaseValidator({ validationBaseUrl: 'https://fixture.test', packageName: config.appId,
      gameClientId: config.appId, analytics: { appId: config.appId, env: config.env, userId: () => user } }, {
      async request(options) {
        verified.push(options.data.userParams);
        return { data: { success: true, transactionId: 'order', test: false }, status: 200, headers: {}, url: options.url };
      },
    });
    const play = { productId, productIds: [productId], purchaseToken: 'proof', quantity: 1, acknowledged: false, obfuscatedAccountId: user };
    const common = { async getProducts() { return { products: [] }; }, async addListener() { return { async remove() {} }; } };
    const finish = async () => ({ alreadyFinished: false });
    const store = platform === 'android' ? new PlayBillingStore({ ...common,
      async purchaseProduct() { return { purchase: { ...play, purchaseState: 'pending' } }; },
      async queryPurchases() { return { purchases: [{ ...play, purchaseState: 'purchased' }] }; },
      acknowledgePurchase: finish, consumePurchase: finish,
    }) : new StoreKitStore({ ...common,
      async purchaseProduct() { throw Object.assign(new Error('Awaiting approval'), { code: 'PENDING' }); },
      async queryUnfinishedTransactions() {
        return { purchases: [{ productId, appAccountToken: user, transactionId: 'order', signedTransactionInfo: 'fixture' }] };
      },
      finishTransaction: finish,
    });
    const billing = () => new StoreBilling(store, validator, user, noopAttribution, gemProducts(game),
      new PurchaseAnalytics(events, localStorage, user));
    if (origin) {
      events.setContextProvider(() => ({ ...gameContext(game), ...origin }));
      const checkout = new GemPackStore(billing()).buyMessage(pack);
      // Even the first native call can be queued behind a recovery from the last session.
      events.setContextProvider(() => ({ ...gameContext(game), ...recovery }));
      assert.equal(await checkout, 'Waiting for purchase confirmation.');
      assert.equal(verified.length, 0);
    }
    // Rebuild billing from the journal. A legacy unfinished purchase can have no checkout record.
    events.setContextProvider(() => ({ ...gameContext(game), ...recovery }));
    await billing().recover();
    await billing().recover();
    await events.flush();
    assert.deepEqual(verified.map(contextOf), [origin ?? {}, origin ?? {}]);
    assert.deepEqual(sent.map(row => row.name), ['gems', 'reward_claim']);
    const [{ params: movement }, { params: claim }] = sent;
    assert.deepEqual(contextOf(movement), origin ?? main);
    assert.deepEqual([movement.trans_type, movement.origin_type, movement.origin, movement.transaction_count], ['source', 'iap', productId, 1]);
    assert.equal(String(movement.value), pack.amount.toIntegerString());
    assert.equal(JSON.parse(String(movement.balance)).gems, expected.toIntegerString());
    assert.deepEqual(contextOf(claim), origin ?? {});
    assert.equal(claim.reward_id, productId);
    assert.equal(claim.reward_type, 'gems');
    assert.equal(claim.source, 'iap');
    assert.equal(game.data.gems.compareTo(expected), 0);
  });
}
