import assert from 'node:assert/strict';
import test from 'node:test';
import { AppsFlyerAttribution, type AppsFlyerBridge } from '../../src/platform/attribution/AppsFlyerAttribution';
import { AttributionOutbox } from '../../src/platform/attribution/AttributionOutbox';
import { attributionHash } from '../../src/platform/attribution/AttributionProofVault';
import type { PurchaseReport } from '../../src/platform/attribution/AttributionPort';
import { permanentProfitProduct, permanentProfitId } from '../../src/platform/billing/PermanentProfitProduct';
import { analyticsFixture } from '../game/analyticsFixture';
import { StoreBilling, type BillingProduct } from '../../src/platform/billing/StoreBilling';
import { PurchaseValidator } from '../../src/platform/billing/PurchaseValidator';
import { PlayBillingStore, type PlayBillingPlugin, type PlayPurchase } from '../../src/platform/billing/PlayBillingStore';
import { StoreKitStore, type StoreKitPlugin, type StoreKitTransaction } from '../../src/platform/billing/StoreKitStore';
import { LEGACY_NO_ADS_ID, NO_ADS_ID, noAdsProduct } from '../../src/platform/billing/NoAdsProduct';
import { WEB_PRIVACY_STATE } from '../../src/platform/privacy/PrivacyGate';
import { PurchaseAnalytics } from '../../src/analytics/PurchaseAnalytics';
import { RockbiteAnalytics, type AnalyticsParams, type RecordedAnalyticsEvent } from '../../src/analytics/RockbiteAnalytics';
import { readAnalyticsConfig } from '../../src/platform/runtimeConfig';
import { STORAGE_PREFIX } from '../../src/shared/constants';

const settle = () => new Promise(resolve => setTimeout(resolve, 0));
const persisted = () => ({ values: new Map<string, string>(), proofs: new Map<string, PurchaseReport>() });
const fulfillmentTime = new Date(2026, 10, 24, 12).getTime();
const noAdsPriceTier = { eventName: '5_dollars_purchase', eventValue: {} };
const firstPurchaseValues = (platform: 'android' | 'ios', userId = 'player') => ({
  sku: NO_ADS_ID, sku_group: 'no_ads', app_id: 'com.rockbite.getthemout', user_id: userId,
  session_id: 'session-1', session_number: 1, time: fulfillmentTime, local_time: '2026-11-24 12:00:00',
  first_open: 1000, client_version: '1.2.3', install_client_version: '1.0.0', platform, gameplay_time: 4,
  build_id: 'build-1', appsflyer_id: 'af-id', locale: 'en-US', geo: 'AM', device_model: 'fixture', os_version: 'fixture-os',
  level_number: 2, level_name: 'branch_2',
});

function harness(platform: 'android' | 'ios', disk = persisted(), userId = 'player', extra: BillingProduct[] = []) {
  let writable = true;
  const storage = { getItem: (key: string) => disk.values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      if (!writable && key === 'purchases.outbox.v2') throw Error('storage unavailable');
      disk.values.set(key, value);
    } };
  const events: { eventName: string; eventValue: Record<string, unknown> }[] = [];
  const revenue: Parameters<AppsFlyerBridge['validateAndLogInAppPurchaseV2']>[0][] = [];
  const verification: Record<string, unknown>[] = [];
  const finished: string[] = [];
  let classification: boolean | undefined = false, reject = false;
  let validateRevenue = async (_data: Parameters<AppsFlyerBridge['validateAndLogInAppPurchaseV2']>[0]): Promise<unknown> => ({ result: true });
  const bridge: AppsFlyerBridge = {
    async initSDK() {}, async startSDK() {}, enableTCFDataCollection() {}, setCustomerUserId() {}, logAdRevenue() {},
    async logEvent(event) { events.push(JSON.parse(JSON.stringify(event))); },
    async validateAndLogInAppPurchaseV2(data) { revenue.push(JSON.parse(JSON.stringify(data))); return validateRevenue(data); },
  };
  const attribution = new AppsFlyerAttribution({ platform, customerUserId: userId, bridge, storage, storageKey: 'purchases',
    config: { enabled: true, disabledReason: null, debug: false, receiptValidationSandbox: false,
      devKey: 'fixture', iosAppId: '6740000000', attWaitSeconds: 0 },
    privacy: { ready: Promise.resolve({ ...WEB_PRIVACY_STATE, thirdPartySdkStartupAllowed: true }),
      showPrivacyOptions: async () => WEB_PRIVACY_STATE },
    proofVault: { async save(id, report) { disk.proofs.set(id, { ...report }); },
      async load(id) { return disk.proofs.get(id)!; }, async remove(id) { disk.proofs.delete(id); } },
    logger: { info() {}, warn() {} },
  });
  let play: PlayPurchase = { productId: NO_ADS_ID, productIds: [NO_ADS_ID], purchaseToken: 'token-1',
    purchaseState: 'purchased', acknowledged: false, quantity: 1, orderId: 'GPA.1', obfuscatedAccountId: userId };
  let apple: StoreKitTransaction = { productId: NO_ADS_ID, transactionId: 'apple-1', appAccountToken: userId,
    signedTransactionInfo: 'signed-jws' };
  let restoreCalls = 0;
  const products = [{ productId: NO_ADS_ID, priceFormatted: '€3,49', priceAmountMicros: 3_490_000, currencyCode: 'EUR' }];
  const playPlugin: PlayBillingPlugin = {
    async getProducts() { return { products }; }, async purchaseProduct() { return { purchase: play }; },
    async queryPurchases() { return { purchases: [play] }; },
    async acknowledgePurchase({ purchaseToken }) { finished.push(purchaseToken); return { alreadyFinished: false }; },
    async consumePurchase({ purchaseToken }) { finished.push(purchaseToken); return { alreadyFinished: false }; },
    async addListener() { return { async remove() {} }; },
  };
  const applePlugin: StoreKitPlugin = {
    async getProducts() { return { products }; }, async purchaseProduct() { return { purchase: apple }; },
    async queryUnfinishedTransactions() { return { purchases: [apple] }; },
    async restorePurchases() { restoreCalls++; },
    async finishTransaction({ transactionId }) { finished.push(transactionId); return { alreadyFinished: false }; },
    async addListener() { return { async remove() {} }; },
  };
  const validator = new PurchaseValidator({ validationBaseUrl: 'https://fixture.invalid', gameClientId: 'fixture', packageName: 'fixture' },
    async (_url, request) => {
      const body = JSON.parse(String(request.body)); verification.push(body);
      return new Response(JSON.stringify(reject ? { error: 'Invalid Purchase' } : {
        success: true, transactionId: platform === 'android' ? 'GPA.' + body.purchaseToken : body.transactionId,
        ...(classification === undefined ? {} : { test: classification }),
      }), { status: reject ? 401 : 200 });
    });
  const legacyProofs: string[] = [];
  const noAds = noAdsProduct(storage, userId, () => {}, purchase => { legacyProofs.push(purchase.receipt); });
  let now = fulfillmentTime, context: AnalyticsParams = { session_id: 'session-1', session_number: 1, level: 2,
    rings: 75, balance: '{"rings":"75"}', gameplay_time: 4, is_payer: 0, env: 'internal-only', spacetime_user_id: 'internal-player' };
  let capturedId = 0;
  const capture = new RockbiteAnalytics(readAnalyticsConfig({ VITE_ANALYTICS_ENABLED: 'false' }), {
    storage, logger: { warn() {} }, now: () => now, createId: () => 'captured-' + ++capturedId, fetch: async () => { throw Error('unexpected HTTP'); },
    baseParams: { app_id: 'com.rockbite.getthemout', platform, first_open: 1000, client_version: '1.2.3',
      install_client_version: '1.0.0', build_id: 'build-1', appsflyer_id: 'af-id', locale: 'en-US', geo: 'AM',
      device_model: 'fixture', os_version: 'fixture-os' },
  });
  capture.identify(userId); capture.setContextProvider(() => context);
  const internal: RecordedAnalyticsEvent[] = [];
  const analytics = new PurchaseAnalytics({ capture: capture.capture.bind(capture), deliver(event) { internal.push(event); return true; } }, storage, userId);
  let bannerExempt = false;
  const billing = new StoreBilling(platform === 'android' ? new PlayBillingStore(playPlugin) : new StoreKitStore(applePlugin),
    validator, userId, attribution, [noAds.product, noAds.legacyProduct, ...extra], analytics, () => { bannerExempt = true; });
  return { attribution, billing, storage, disk, events, revenue, verification, finished, noAds, analytics, internal, legacyProofs,
    get bannerExempt() { return bannerExempt; },
    context(values: AnalyticsParams, time = now) { context = { ...context, ...values }; now = time; },
    usd(value: number | undefined) { noAds.product.listPriceUsd = value; },
    writable(value: boolean) { writable = value; },
    classify(test: boolean | undefined) { classification = test; }, reject(value: boolean) { reject = value; },
    revenueResult(value: typeof validateRevenue) { validateRevenue = value; },
    purchase(id: string, restored = false, productId = NO_ADS_ID) {
      play = { ...play, productId, productIds: [productId], purchaseToken: id, acknowledged: restored };
      apple = { ...apple, productId, transactionId: id, restored };
    }, pending() { play = { ...play, purchaseState: 'pending' }; },
    originalOwner(value: string) {
      play = { ...play, obfuscatedAccountId: value };
      apple = { ...apple, appAccountToken: value };
    },
    restoreCalls: () => restoreCalls };
}

for (const platform of ['android', 'ios'] as const) {
  test(`${platform}: a new installation restores permanent profit only after validation, without another purchase event`, async () => {
    const { game } = analyticsFixture({ levelIndex: 1 }, false);
    const product = permanentProfitProduct(game.ringShop);
    const h = harness(platform, persisted(), 'new-installation', [product]);
    try {
      h.purchase('original-profit', true, permanentProfitId);
      h.originalOwner('old-installation');
      h.reject(true);
      await assert.rejects(h.billing.restore());
      assert.equal(h.bannerExempt, false);
      assert.equal(game.ringShop.permanentMultiplier, 1);
      assert.equal(h.finished.length, 0);
      h.reject(false);
      await h.billing.restore();
      await h.billing.recover();
      assert.equal(h.bannerExempt, true);
      assert.equal(game.ringShop.permanentMultiplier, 2);
      assert.equal(h.revenue.length, 0);
      assert.equal(h.internal.length, 0);
    } finally { game.destroy(); h.attribution.dispose(); }
  });

  test(`${platform}: confirmed checkout uses V2 once and first-payer once across callbacks, purchases and relaunch`, async () => {
    const h = harness(platform); await h.attribution.started;
    await h.billing.buy(NO_ADS_ID); await h.billing.recover(); await settle();
    assert.equal(h.revenue.length, 1);
    assert.deepEqual(h.revenue[0], {
      purchaseDetails: { purchaseType: 'one_time_purchase', purchaseToken: platform === 'android' ? 'token-1' : 'apple-1', productId: NO_ADS_ID },
      additionalParameters: { transaction_id: platform === 'android' ? 'GPA.token-1' : 'apple-1', price: '3.49', currency: 'EUR' },
    });
    assert.equal(h.bannerExempt, true);
    assert.equal(h.verification[0].price, 3.49); assert.equal(h.verification[0].currency, 'EUR');
    assert.deepEqual(h.events, [{ eventName: 'unique_pu', eventValue: firstPurchaseValues(platform) }, noAdsPriceTier]);
    h.purchase('later'); await h.billing.buy(NO_ADS_ID); await settle();
    assert.equal(h.revenue.length, 2); assert.equal(h.events.length, 3);
    h.attribution.dispose();
    const next = harness(platform, h.disk); next.purchase('later'); await next.attribution.started;
    await next.billing.recover(); await settle();
    assert.equal(next.revenue.length, 0); assert.equal(next.events.length, 0);
    next.attribution.dispose();
    const anotherPlayer = harness(platform, h.disk, 'another-player'); anotherPlayer.purchase('third');
    await anotherPlayer.attribution.started; await anotherPlayer.billing.buy(NO_ADS_ID); await settle();
    assert.equal(anotherPlayer.revenue.length, 1); assert.deepEqual(anotherPlayer.events, [noAdsPriceTier]);
    anotherPlayer.attribution.dispose();
  });

  test(`${platform}: sandbox first reports V2 and one populated milestone without becoming a real-money payer`, async () => {
    const h = harness(platform); await h.attribution.started;
    h.purchase('sandbox'); h.classify(true); await h.billing.buy(NO_ADS_ID);
    await h.billing.recover(); await settle();
    assert.equal(h.revenue.length, 1); assert.equal(h.analytics.isPayer, false);
    assert.deepEqual(h.events, [{ eventName: 'unique_pu', eventValue: firstPurchaseValues(platform) }]);
    assert.equal(h.internal.find(event => event.name === 'reward_claim')?.params.test, true);
    h.purchase('unknown'); h.classify(undefined); await h.billing.buy(NO_ADS_ID); await settle();
    assert.equal(h.revenue.length, 1); assert.equal(h.events.length, 1); assert.equal(h.analytics.isPayer, false);
    h.purchase('new-payment'); h.classify(false); await h.billing.recover(); await settle();
    assert.equal(h.revenue.length, 2); assert.equal(h.events.length, 2); assert.equal(h.analytics.isPayer, true);
    h.attribution.dispose();
    const next = harness(platform, h.disk); next.purchase('sandbox'); next.classify(true); await next.attribution.started;
    await next.billing.recover(); await settle();
    assert.equal(next.revenue.length, 0); assert.equal(next.events.length, 0); assert.equal(next.analytics.isPayer, true);
    next.attribution.dispose();
  });

  test(`${platform}: real first then sandbox shares the same first-purchase history`, async () => {
    const h = harness(platform); await h.attribution.started;
    await h.billing.buy(NO_ADS_ID);
    h.purchase('sandbox-second'); h.classify(true); await h.billing.buy(NO_ADS_ID); await settle();
    assert.equal(h.revenue.length, 2); assert.equal(h.events.length, 2); assert.equal(h.analytics.isPayer, true);
    assert.deepEqual(h.events[0].eventValue, firstPurchaseValues(platform));
    h.attribution.dispose();
  });

  test(`${platform}: restored real ownership baselines known purchase history without replaying a first purchase`, async () => {
    const h = harness(platform); await h.attribution.started;
    h.purchase('historical', true); await h.billing.restore(); await settle();
    assert.ok(h.noAds.owned()); assert.equal(h.revenue.length, 0); assert.equal(h.events.length, 0);
    if (platform === 'ios') assert.equal(h.restoreCalls(), 1);
    h.purchase('fresh'); await h.billing.buy(NO_ADS_ID); await settle();
    assert.equal(h.revenue.length, 1); assert.deepEqual(h.events, [noAdsPriceTier]);
    h.attribution.dispose();
  });
}

test('first payer follows backend confirmation even while AppsFlyer validation is awaiting a response', async () => {
  const h = harness('android'); await h.attribution.started;
  h.classify(true);
  let complete!: (value: unknown) => void;
  h.revenueResult(() => new Promise(resolve => { complete = resolve; }));
  await h.billing.buy(NO_ADS_ID); await settle();
  assert.equal(h.events.length, 1); assert.equal(h.finished.length, 1);
  assert.equal([...h.disk.proofs.values()][0].test, true);
  assert.deepEqual(h.events[0].eventValue, firstPurchaseValues('android'));
  assert.equal(h.analytics.isPayer, false);
  complete({ result: true }); await settle();
  await h.billing.recover(); await settle();
  assert.equal(h.events.length, 1); assert.equal(h.revenue.length, 1);
  h.attribution.dispose();
});

for (const uncertain of [false, true]) {
  test(`verified sandbox fulfillment reports its milestone despite ${uncertain ? 'uncertain' : 'rejected'} AppsFlyer validation`, async () => {
    const h = harness('android'); await h.attribution.started; h.classify(true);
    h.revenueResult(async () => { if (uncertain) throw Error('bridge acknowledgement lost'); return { result: false }; });
    await h.billing.buy(NO_ADS_ID); await settle(); await h.billing.recover(); await settle();
    assert.equal(h.revenue.length, 1); assert.equal(h.analytics.isPayer, false);
    assert.deepEqual(h.events, [{ eventName: 'unique_pu', eventValue: firstPurchaseValues('android') }]);
    h.attribution.dispose();
  });
}

test('rejected and pending purchases never report or grant ownership', async () => {
  const h = harness('android'); await h.attribution.started;
  h.reject(true); await assert.rejects(h.billing.buy(NO_ADS_ID), /Invalid Purchase/);
  h.pending(); await h.billing.recover(); await settle();
  assert.equal(h.noAds.owned(), false); assert.equal(h.finished.length, 0);
  assert.equal(h.events.length, 0); assert.equal(h.revenue.length, 0);
  h.attribution.dispose();
});

for (const nextTest of [true, false]) {
  test(`unknown verifier classification stays excluded without consuming the next fresh ${nextTest ? 'sandbox' : 'real'} milestone`, async () => {
    const h = harness('android'); await h.attribution.started;
    h.purchase('unclassified'); h.classify(undefined); await h.billing.buy(NO_ADS_ID); await settle();
    assert.ok(h.noAds.owned()); assert.equal(h.finished.length, 1);
    assert.equal(h.revenue.length, 0); assert.equal(h.events.length, 0); assert.equal(h.analytics.isPayer, false);
    h.purchase('fresh-classified'); h.classify(nextTest); await h.billing.buy(NO_ADS_ID); await settle();
    assert.equal(h.revenue.length, 1); assert.equal(h.analytics.isPayer, !nextTest);
    assert.deepEqual(h.events, [{ eventName: 'unique_pu', eventValue: firstPurchaseValues('android') }, ...(nextTest ? [] : [noAdsPriceTier])]);
    h.attribution.dispose();
  });
}

test('legacy per-player first-payer receipts suppress new installation-wide repeats', async () => {
  const h = harness('android'); await h.attribution.started;
  const outbox = new AttributionOutbox(h.storage, 'purchases.outbox.v2');
  outbox.enqueue({ id: 'event:unique_pu:old-player', cuid: 'old-player', kind: 'event', payload: {} });
  outbox.settle('event:unique_pu:old-player', 'submitted');
  await h.billing.buy(NO_ADS_ID); await settle();
  assert.equal(h.revenue.length, 1); assert.deepEqual(h.events, [noAdsPriceTier]);
  h.attribution.dispose();
});

test('failed attribution capture retains the unfinished payment and retries the first-payer pair atomically', async () => {
  const h = harness('android'); await h.attribution.started;
  h.writable(false);
  await assert.rejects(h.billing.buy(NO_ADS_ID), /capture pending/);
  assert.ok(h.noAds.owned()); assert.equal(h.finished.length, 0);
  assert.equal(h.revenue.length, 0); assert.equal(h.events.length, 0);
  h.attribution.dispose();
  const next = harness('android', h.disk); await next.attribution.started;
  next.context({ session_id: 'later-session', level: 8, gameplay_time: 100 }, fulfillmentTime + 600000);
  await next.billing.recover(); await settle();
  assert.equal(next.finished.length, 1); assert.equal(next.revenue.length, 1);
  assert.deepEqual(next.events, [{ eventName: 'unique_pu', eventValue: firstPurchaseValues('android') }, noAdsPriceTier]);
  next.attribution.dispose();
});

test('missing authored USD retains the first fulfillment while V2 and later purchases proceed independently', async () => {
  const h = harness('android'); await h.attribution.started;
  h.usd(undefined); h.classify(true);
  await assert.rejects(h.billing.buy(NO_ADS_ID), /USD accounting unavailable/); await settle();
  assert.ok(h.noAds.owned()); assert.equal(h.revenue.length, 1); assert.equal(h.events.length, 0);
  assert.equal(h.analytics.isPayer, false); assert.equal(h.finished.length, 0);
  h.context({ session_id: 'later-session', level: 9, gameplay_time: 20 }, fulfillmentTime + 600000);
  h.purchase('second'); h.usd(5); h.classify(false); await h.billing.buy(NO_ADS_ID); await settle();
  assert.equal(h.revenue.length, 2); assert.equal(h.events.filter(event => event.eventName === 'unique_pu').length, 0);
  assert.equal(h.analytics.isPayer, true);
  h.purchase('token-1'); h.usd(2.99); h.classify(true); await h.billing.recover(); await settle();
  assert.equal(h.revenue.length, 2);
  assert.deepEqual(h.events.filter(event => event.eventName === 'unique_pu'), [{ eventName: 'unique_pu', eventValue: firstPurchaseValues('android') }]);
  const journal = JSON.parse(h.storage.getItem(STORAGE_PREFIX + ':purchase-analytics:player')!);
  assert.equal(journal.firstPurchase.priceUsd, 2.99);
  h.usd(15); await h.billing.recover(); await settle();
  assert.equal(JSON.parse(h.storage.getItem(STORAGE_PREFIX + ':purchase-analytics:player')!).firstPurchase.priceUsd, 2.99);
  assert.equal(h.events.filter(event => event.eventName === 'unique_pu').length, 1);
  h.attribution.dispose();
});

test('first-purchase context is frozen at fulfillment after checkout, not at the earlier tap', async () => {
  const h = harness('android'); await h.attribution.started;
  const originalGrant = h.noAds.product.grant;
  h.noAds.product.grant = async (...args) => {
    const result = await originalGrant(...args);
    h.context({ session_id: 'fulfilled-session', session_number: 3, level: 5, gameplay_time: 12, rings: 999 }, fulfillmentTime + 5000);
    return result;
  };
  await h.billing.buy(NO_ADS_ID); await settle();
  assert.deepEqual(h.events, [{ eventName: 'unique_pu', eventValue: { ...firstPurchaseValues('android'),
    session_id: 'fulfilled-session', session_number: 3, level_number: 5, level_name: 'branch_5', gameplay_time: 12,
    time: fulfillmentTime + 5000, local_time: '2026-11-24 12:00:05' } }, noAdsPriceTier]);
  h.attribution.dispose();
});

for (const priorTest of [true, false]) {
  test(`real-only cutover never replays an old ${priorTest ? 'sandbox' : 'real'} receipt`, async () => {
    const disk = persisted(), proof = 'old-receipt';
    disk.values.set(STORAGE_PREFIX + ':purchase-analytics:player', JSON.stringify({ version: 1, payer: !priorTest,
      periods: {}, checkouts: {}, transactions: { ['android:' + attributionHash(proof)]: {
        checkout: { id: 'old-checkout', sku: NO_ADS_ID, context: {} }, fulfilled: true, grant: true,
      } }, pending: [] }));
    disk.values.set(STORAGE_PREFIX + ':no-ads:player', 'old-payment');
    const h = harness('android', disk); await h.attribution.started;
    h.purchase(proof); h.classify(priorTest); await h.billing.recover(); await settle();
    assert.equal(h.events.length, 0); assert.equal(h.revenue.length, 0);
    h.purchase('fresh'); await h.billing.buy(NO_ADS_ID); await settle();
    assert.equal(h.revenue.length, 1);
    assert.deepEqual(h.events, priorTest ? [{ eventName: 'unique_pu', eventValue: firstPurchaseValues('android') }] : [noAdsPriceTier]);
    assert.equal(h.analytics.isPayer, !priorTest);
    h.attribution.dispose();
  });
}

for (const claim of ['pending', 'submitted', 'uncertain'] as const) {
  test(`cutover preserves an existing ${claim} first-purchase claim`, async () => {
    const disk = persisted();
    const outbox = new AttributionOutbox({ getItem: key => disk.values.get(key) ?? null,
      setItem: (key, value) => { disk.values.set(key, value); } }, 'purchases.outbox.v2');
    const old = { sku: 'old-sku', sku_group: 'old-group' };
    outbox.enqueue({ id: 'event:unique_pu', cuid: 'player', kind: 'event', payload: { eventName: 'unique_pu', eventValue: old } });
    if (claim !== 'pending') outbox.settle('event:unique_pu', claim);
    const h = harness('android', disk); h.classify(true); await h.attribution.started;
    await h.billing.buy(NO_ADS_ID); await settle();
    assert.equal(h.revenue.length, 1);
    assert.deepEqual(h.events, claim === 'pending' ? [{ eventName: 'unique_pu', eventValue: old }] : []);
    assert.equal(outbox.read().receipts['event:unique_pu'], claim === 'uncertain' ? 'uncertain' : 'submitted');
    h.attribution.dispose();
  });
}

for (const platform of ['android', 'ios'] as const) {
  test(`${platform}: retired No Ads is restore-only and an old receipt restores banner and break removal`, async () => {
    const h = harness(platform);
    await h.attribution.started;
    await assert.rejects(h.billing.buy(LEGACY_NO_ADS_ID), /Unknown store product/);
    h.purchase('previous-version', true, LEGACY_NO_ADS_ID);
    await h.billing.restore();
    assert.equal(h.noAds.owned(), true);
    assert.equal(h.noAds.bannersRemoved(), true);
    assert.equal(h.finished.length, 1);
    assert.equal(h.revenue.length, 0);
    h.attribution.dispose();
  });
}

for (const platform of ['android', 'ios'] as const) {
  test(`${platform}: only a verified retired entitlement can restore from an earlier installation`, async () => {
    const h = harness(platform);
    await h.attribution.started;
    h.originalOwner('original-installation');
    h.purchase('new-sku', true);
    await h.billing.restore();
    assert.equal(h.verification.length, 0);
    assert.deepEqual(h.legacyProofs, []);
    h.purchase('retired-sku', true, LEGACY_NO_ADS_ID);
    h.reject(true);
    await assert.rejects(h.billing.restore());
    assert.deepEqual(h.legacyProofs, []);
    assert.equal(h.noAds.owned(), false);
    h.reject(false);
    await h.billing.restore();
    assert.equal(h.noAds.bannersRemoved(), true);
    assert.deepEqual(h.legacyProofs, [platform === 'android' ? 'retired-sku' : 'signed-jws']);
    assert.equal(h.verification.at(-1)?.user_id, undefined);
    assert.equal(h.internal.length, 0);
    assert.equal(h.revenue.length, 0);
    h.attribution.dispose();
  });
}
