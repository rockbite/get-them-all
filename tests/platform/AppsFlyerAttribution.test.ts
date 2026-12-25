import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { RuntimeEnv } from '../../src/platform/runtimeConfig';
import { readAttributionConfig } from '../../src/platform/attribution/attributionConfig';
import { WEB_PRIVACY_STATE, type PrivacyGate, type PrivacyState } from '../../src/platform/privacy/PrivacyGate';
import { AppsFlyerAttribution, validationVerdict, type AppsFlyerBridge } from '../../src/platform/attribution/AppsFlyerAttribution';

import type { PurchaseReport } from '../../src/platform/attribution/AttributionPort';
const proofs = new Map<string, PurchaseReport>();

const KEYS = { VITE_CLIENT_VERSION: '1.0.0', VITE_DEPLOY_ENV: 'production', VITE_APPSFLYER_DEV_KEY: 'realDevKey123', VITE_APPSFLYER_IOS_APP_ID: '6740000000' };
const ALLOWED: PrivacyState = { ...WEB_PRIVACY_STATE, thirdPartySdkStartupAllowed: true, tracking: 'authorized' };

function gate(state: PrivacyState): PrivacyGate & { open(): void; change(next: PrivacyState): void } {
  let listener: ((state: PrivacyState) => void) | undefined;
  let open!: () => void;
  const ready = new Promise<PrivacyState>(resolve => { open = () => resolve(state); });
  return { ready, showPrivacyOptions: async () => state, open,
    onChange(callback) { listener = callback; return () => { listener = undefined; }; },
    change(next) { listener?.(next); } };
}

function harness(options: { env?: RuntimeEnv; platform?: 'android' | 'ios' | 'web'; state?: PrivacyState; failInit?: boolean;
  failStart?: boolean; uid?: () => Promise<{ uid: string }>; store?: Map<string, string>; customerUserId?: string } = {}) {
  const calls: [string, unknown][] = [], warnings: string[] = [], infos: string[] = [];
  const record = (name: string) => async (value?: unknown) => {
    calls.push([name, value]);
    if (name === 'initSDK' && options.failInit) throw new Error('no plugin');
    if (name === 'startSDK' && options.failStart) throw new Error('Status code failure 404');
    if (name === 'validateAndLogInAppPurchaseV2') return { 'tok-1': '{result=true, product_purchase={result=false}}' };
    return undefined;
  };
  const bridge = Object.fromEntries(['initSDK', 'startSDK', 'enableTCFDataCollection', 'setConsentDataV2', 'setCustomerUserId', 'logEvent', 'logAdRevenue', 'validateAndLogInAppPurchaseV2']
    .map(name => [name, record(name)])) as unknown as AppsFlyerBridge;
  if (options.uid) bridge.getAppsFlyerUID = options.uid;
  const store = options.store ?? new Map<string, string>();
  const privacy = gate(options.state ?? ALLOWED);
  const service = new AppsFlyerAttribution({
    config: readAttributionConfig(options.env ?? KEYS, (options.env ?? KEYS).VITE_DEPLOY_ENV === 'production' ? 'production' : 'local'),
    platform: options.platform ?? 'android',
    privacy,
    customerUserId: options.customerUserId ?? 'install-1',
    bridge: options.platform === 'web' ? null : bridge,
    storage: { getItem: key => store.get(key) ?? null, setItem: (key, value) => { store.set(key, value); } },
    storageKey: 'purchases',
    proofVault: { save: async (id, report) => { proofs.set(id, report); }, load: async id => proofs.get(id)!, remove: async id => { proofs.delete(id); } },
    logger: { warn: (message: string) => { warnings.push(message); }, info: (message: string) => { infos.push(message); } },
  });
  const settle = () => new Promise(resolve => setTimeout(resolve, 0));
  return { service, calls, warnings, infos, privacy, store, settle, bridge, names: () => calls.map(([name]) => name) };
}

test('offline startup denies all manual consent before launch, then waits for CMP handover before sending', async () => {
  const h = harness({ state: { ...ALLOWED, temporaryDenial: true, tracking: 'unavailable' } });
  h.privacy.open();
  assert.equal(await h.service.started, true);
  assert.deepEqual(h.service.consentDiagnostics(), { phase: 'running', tcf: false, manualDenial: true, pending: false });
  assert.deepEqual(h.calls.slice(0, 2), [
    ['enableTCFDataCollection', { shouldEnableTCFDataCollection: false }],
    ['setConsentDataV2', { isUserSubjectToGDPR: true, hasConsentForDataUsage: false,
      hasConsentForAdsPersonalization: false, hasConsentForAdStorage: false }],
  ]);
  let resolve!: () => void;
  const reset = new Promise<void>(done => { resolve = done; });
  h.bridge.setConsentDataV2 = options => { h.calls.push(['setConsentDataV2', options]); return reset; };
  h.privacy.change(ALLOWED);
  h.service.logEvent('during_reconnect');
  await h.settle();
  assert.equal(h.service.consentDiagnostics().pending, true);
  assert.deepEqual(h.calls.at(-1), ['setConsentDataV2', {}]);
  assert.equal(h.names().includes('logEvent'), false);
  resolve();
  await h.settle();
  assert.deepEqual(h.service.consentDiagnostics(), { phase: 'running', tcf: true, manualDenial: false, pending: false });
  assert.deepEqual(h.calls.at(-2), ['enableTCFDataCollection', { shouldEnableTCFDataCollection: true }]);
  assert.equal(h.names().at(-1), 'logEvent');
  assert.equal(h.names().filter(name => name === 'startSDK').length, 1);
  h.service.dispose();
});

test('a completed rejection uses CMP data and starts once, even after a settings change', async () => {
  const h = harness({ state: { ...ALLOWED, tracking: 'denied', personalizedAdsAllowed: false } });
  h.privacy.open();
  assert.equal(await h.service.started, true);
  h.privacy.change({ ...ALLOWED, personalizedAdsAllowed: true });
  await h.settle();
  assert.deepEqual(h.calls[0], ['enableTCFDataCollection', { shouldEnableTCFDataCollection: true }]);
  assert.equal(h.names().includes('setConsentDataV2'), false);
  assert.equal(h.names().filter(name => name === 'startSDK').length, 1);
  h.service.dispose();
});

test('AppsFlyer waits for the saved player, then binds only this launch’s previously unbound intents', async () => {
  const h = harness({ customerUserId: '' }); h.privacy.open();
  h.service.logEvent('session_start');
  assert.equal(await h.service.started, false); await h.settle();
  assert.equal(h.calls.length, 0);
  h.service.setCustomerUserId('saved-workshop'); await h.settle(); await h.settle();
  assert.deepEqual(h.calls.find(([name]) => name === 'setCustomerUserId')?.[1], { cuid: 'saved-workshop' });
  assert.ok(h.names().indexOf('setCustomerUserId') < h.names().indexOf('startSDK'));
  assert.equal(h.calls.filter(([name]) => name === 'logEvent').length, 1);
  h.service.dispose();
  const old = harness({ customerUserId: '' }); old.service.logEvent('old-launch'); old.service.dispose();
  const next = harness({ customerUserId: 'different-workshop', store: old.store });
  next.privacy.open(); await next.service.started; await next.settle();
  assert.equal(next.calls.filter(([name]) => name === 'logEvent').length, 0);
  assert.equal(next.service.diagnostics().pending.length, 1); next.service.dispose();
});

// A missing dev key is covered in attributionConfig.test.ts: credentials are supplied through the environment.
test('web and a missing iOS app id keep AppsFlyer off with one warning', async () => {
  for (const [env, platform, reason] of [
    [KEYS, 'web', /native store app/],
    [{ ...KEYS, VITE_APPSFLYER_IOS_APP_ID: 'REPLACE_ME' }, 'ios', /VITE_APPSFLYER_IOS_APP_ID/],
  ] as const) {
    const h = harness({ env, platform });
    h.service.logEvent('piece_fired');
    h.privacy.open();
    assert.equal(await h.service.started, false);
    assert.deepEqual(h.calls, []);
    assert.equal(h.warnings.length, 1);
    assert.match(h.warnings[0], reason);
  }
});

test('the local AppsFlyer ID is published after consent/init even when the launch request fails', async () => {
  let reads = 0;
  const h = harness({ failStart: true, uid: async () => { reads++; return { uid: 'native-install' }; } });
  const ids: string[] = [];
  h.service.onAttributionId(id => ids.push(id));
  await h.settle(); assert.equal(reads, 0);
  h.privacy.open(); assert.equal(await h.service.started, false); await h.settle();
  assert.equal(reads, 1); assert.deepEqual(ids, ['native-install']);
  assert.equal(h.names().includes('logEvent'), false, 'a known ID is not proof of SDK delivery');
  const late: string[] = []; h.service.onAttributionId(id => late.push(id));
  assert.deepEqual(late, ['native-install']); h.service.dispose();
});

test('a blocked consent gate never reads an AppsFlyer ID', async () => {
  let reads = 0;
  const h = harness({ state: WEB_PRIVACY_STATE, uid: async () => { reads++; return { uid: 'forbidden' }; } });
  h.privacy.open(); await h.service.started; assert.equal(reads, 0); h.service.dispose();
});

test('an ID response after disposal does not publish stale attribution context', async () => {
  let finish!: (value: { uid: string }) => void;
  const h = harness({ uid: () => new Promise(resolve => { finish = resolve; }) });
  const ids: string[] = []; h.service.onAttributionId(id => ids.push(id));
  h.privacy.open(); await h.service.started; h.service.dispose(); finish({ uid: 'late' }); await h.settle();
  assert.deepEqual(ids, []);
});

test('nothing starts until the privacy gate allows third-party SDKs', async () => {
  const h = harness({ state: { ...WEB_PRIVACY_STATE, flowCompleted: true } });
  h.service.logEvent('piece_fired');
  await h.settle();
  assert.deepEqual(h.calls, []);
  h.privacy.open();
  assert.equal(await h.service.started, false);
  h.service.logEvent('later');
  await h.settle();
  assert.deepEqual(h.calls, []);
  assert.match(h.infos[0], /privacy gate/);
});

test('start order sets the customer user id before start, then sends queued events', async () => {
  const h = harness({ platform: 'ios' });
  h.service.logEvent('af_tutorial_completion', { af_success: true });
  h.privacy.open();
  assert.equal(await h.service.started, true);
  await h.settle();
  assert.deepEqual(h.names(), ['enableTCFDataCollection', 'initSDK', 'setCustomerUserId', 'startSDK', 'logEvent']);
  assert.deepEqual(h.calls[1][1], {
    devKey: 'realDevKey123', appID: '6740000000', isDebug: false, manualStart: true, waitForATTUserAuthorization: 10,
    useReceiptValidationSandbox: false, registerConversionListener: true, registerOnAppOpenAttribution: false, registerOnDeepLink: false,
  });
  assert.deepEqual(h.calls[2][1], { cuid: 'install-1' });
  assert.deepEqual(h.calls[4][1], { eventName: 'af_tutorial_completion', eventValue: { af_success: true } });
});

test('Android passes no iOS app id or ATT wait; a failed init retains pending attribution', async () => {
  const h = harness({ platform: 'android', failInit: true, env: { ...KEYS, VITE_DEPLOY_ENV: 'staging' } });
  h.privacy.open();
  assert.equal(await h.service.started, false);
  const init = h.calls.find(([name]) => name === 'initSDK')![1] as Record<string, unknown>;
  assert.equal(init.appID, '');
  assert.equal(init.isDebug, true);
  assert.equal('waitForATTUserAuthorization' in init, false);
  h.service.logEvent('ignored');
  await h.settle();
  assert.equal(h.names().includes('logEvent'), false);
  assert.match(h.warnings[0], /failed to start/);
});

test('an iOS production build can enable receipt sandbox independently of debug logging', async () => {
  const h = harness({ platform: 'ios', env: { ...KEYS, VITE_APPSFLYER_RECEIPT_SANDBOX: 'true' } });
  h.privacy.open(); assert.equal(await h.service.started, true);
  const init = h.calls.find(([name]) => name === 'initSDK')![1] as Record<string, unknown>;
  assert.equal(init.useReceiptValidationSandbox, true); assert.equal(init.isDebug, false);
  h.service.dispose();
});

test('ad revenue maps to the MAX mediation fields and skips zero revenue', async () => {
  const h = harness();
  h.privacy.open(); await h.service.started;
  h.service.logAdRevenue({ network: 'AppLovin', adUnitId: 'unit', format: 'rewarded', placement: 'double_coins', revenueUsd: 0 });
  h.service.logAdRevenue({ network: 'AppLovin', adUnitId: 'unit', format: 'rewarded', placement: 'double_coins', revenueUsd: 0.012, country: 'DE' });
  await h.settle();
  const revenue = h.calls.filter(([name]) => name === 'logAdRevenue');
  assert.equal(revenue.length, 1);
  assert.deepEqual(revenue[0][1], {
    monetizationNetwork: 'AppLovin', mediationNetwork: 'applovin_max', currencyIso4217Code: 'USD', revenue: 0.012,
    additionalParameters: { ad_unit: 'unit', ad_type: 'rewarded', placement: 'double_coins', country: 'DE' },
  });
});

test('purchases validate once per transaction, across relaunches', async () => {
  const store = new Map<string, string>();
  const purchase = { productId: 'coins_small', price: 1.99, currency: 'EUR', transactionId: 'GPA.1', platform: 'android' as const, receipt: 'tok-1' };
  for (let launch = 0; launch < 2; launch++) {
    const h = harness({ store });
    h.privacy.open(); await h.service.started;
    h.service.logPurchase(purchase);
    h.service.logPurchase(purchase);
    await h.settle();
    const sent = h.calls.filter(([name]) => name === 'validateAndLogInAppPurchaseV2');
    assert.equal(sent.length, launch === 0 ? 1 : 0);
    if (launch === 0) {
      assert.deepEqual((sent[0][1] as { purchaseDetails: unknown }).purchaseDetails, { purchaseType: 'one_time_purchase', purchaseToken: 'tok-1', productId: 'coins_small' });
      assert.match(h.infos.at(-1)!, /validated/);
    }
  }
  const h = harness();
  h.privacy.open(); await h.service.started;
  h.service.logPurchase({ ...purchase, receipt: undefined });
  await h.settle();
  assert.equal(h.names().includes('validateAndLogInAppPurchaseV2'), false);
  assert.match(h.warnings[0], /store identity/);
});

test('validation verdicts read object, keyed and Android string shapes', () => {
  assert.equal(validationVerdict({ result: false }, 't'), 'rejected');
  assert.equal(validationVerdict({ t: { result: true } }, 't'), 'validated');
  assert.equal(validationVerdict({ t: '{result=false, product_purchase={result=true}}' }, 't'), 'rejected');
  assert.equal(validationVerdict({ t: 'nonsense' }, 't'), null);
  assert.equal(validationVerdict(undefined, 't'), null);
});

test('an offline iOS launch request failure does not register extra foreground observers', async () => {
  const h = harness({ platform: 'ios', failStart: true, state: { ...ALLOWED, temporaryDenial: true } });
  h.privacy.open();
  await h.service.started;
  h.service.flush();
  h.privacy.change(ALLOWED);
  await h.settle();
  h.service.flush();
  await h.settle();
  assert.equal(h.names().filter(name => name === 'startSDK').length, 1);
  h.service.dispose();
});
