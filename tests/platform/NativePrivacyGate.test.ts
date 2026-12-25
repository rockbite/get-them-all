import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ConsentNativePort, NativeConsentState } from '../../src/platform/privacy/ConsentNativePort';
import { NativePrivacyGate } from '../../src/platform/privacy/NativePrivacyGate';
import { readPrivacyConfig } from '../../src/platform/privacy/privacyConfig';

const silent = { warn() {}, error() {} };
const config = readPrivacyConfig('production');
const consent = (patch: Partial<NativeConsentState> = {}): NativeConsentState => ({
  canRequestAds: true, privacyOptionsRequired: true, consentStatus: 'obtained', gdprApplies: true,
  purposeConsents: '1011', personalizedAdsAllowed: true, tracking: 'not-determined', ...patch,
});
function harness(patch: Partial<ConsentNativePort> = {}, legal = async () => true, platform: 'ios' | 'android' = 'ios') {
  const calls: string[] = [];
  const port: ConsentNativePort = {
    requestConsentInfo: async options => {
      assert.deepEqual(options, { rulesetId: 'JZU4cW_IxJgAzW', debug: false });
      calls.push('init'); return consent({ consentStatus: 'required', canRequestAds: false });
    },
    showConsentFormIfRequired: async () => { calls.push('form'); return consent(); },
    showPrivacyOptions: async () => { calls.push('settings'); return consent({ personalizedAdsAllowed: false }); },
    getConsentState: async () => { throw Error('never read a failed singleton'); },
    requestTracking: async () => { calls.push('att'); return { tracking: 'authorized' }; },
    applyTemporaryDenial: async () => { calls.push('deny'); },
    applyResolvedConsent: async () => { calls.push('apply'); },
    resetConsent: async () => {},
    ...patch,
  };
  const gate = new NativePrivacyGate(port, config, platform, silent, async () => { calls.push('legal'); return legal(); });
  return { gate, calls, port };
}

test('legal, Usercentrics and ATT finish before startup, including concurrent calls', async () => {
  const form = Promise.withResolvers<NativeConsentState>();
  const att = Promise.withResolvers<{ tracking: 'authorized' }>();
  const { gate, calls } = harness({ showConsentFormIfRequired: () => form.promise, requestTracking: () => att.promise });
  const first = gate.start();
  const second = gate.start();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(calls, ['legal', 'init']);
  assert.equal(gate.state, null);
  form.resolve(consent());
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(gate.state, null);
  att.resolve({ tracking: 'authorized' });
  await Promise.all([first, second]);
  assert.equal((await gate.ready).tracking, 'authorized');
  assert.deepEqual(calls, ['legal', 'init', 'apply']);
});

test('a refusal starts SDKs with consent false and no ATT, a dismissal never authorizes startup', async () => {
  const { gate, calls } = harness({ showConsentFormIfRequired: async () => consent({ personalizedAdsAllowed: false }) });
  await gate.start();
  assert.equal(gate.state?.thirdPartySdkStartupAllowed, true);
  assert.equal(gate.state?.personalizedAdsAllowed, false);
  assert.deepEqual(calls, ['legal', 'init', 'apply']);
  const dismissed = harness({ showConsentFormIfRequired: async () => consent({ consentStatus: 'unknown' }) });
  await assert.rejects(dismissed.gate.start());
  assert.equal(dismissed.gate.state, null);
});

test('saved choices and confirmed regional exemptions apply without a new prompt', async () => {
  for (const consentStatus of ['obtained', 'not-required'] as const) {
    const { gate, calls } = harness({ requestConsentInfo: async () => consent({ consentStatus, tracking: 'denied' }) });
    await gate.start();
    assert.deepEqual(calls, ['legal', 'apply']);
    assert.equal(gate.state?.thirdPartySdkStartupAllowed, true);
  }
});

test('offline denial retries once on reconnect, survives failure and publishes the real choice', async () => {
  let attempts = 0;
  const { gate, calls } = harness({ requestConsentInfo: async () => {
    if (++attempts < 3) throw Object.assign(Error('network'), { code: 'OFFLINE' });
    return consent({ consentStatus: 'required' });
  } });
  const seen: boolean[] = [];
  gate.onChange(state => seen.push(state.personalizedAdsAllowed));
  await gate.start();
  assert.equal(gate.state?.temporaryDenial, true);
  assert.equal(gate.state?.thirdPartySdkStartupAllowed, true);
  assert.deepEqual(calls, ['legal', 'deny']);
  await Promise.all([gate.retry(), gate.retry()]);
  assert.equal(attempts, 2);
  assert.equal(gate.state?.temporaryDenial, true);
  await gate.retry();
  await gate.retry();
  assert.equal(attempts, 3);
  assert.equal((await gate.ready).personalizedAdsAllowed, true);
  assert.deepEqual(seen, [true]);
  await Promise.all([gate.showPrivacyOptions(), gate.showPrivacyOptions()]);
  assert.deepEqual(seen, [true, false]);
  assert.equal(calls.filter(call => call === 'settings').length, 1);
});

for (const [platform, code] of [['android', 'CONSENT_INIT_FAILED'], ['ios', 'CONSENT_UPDATE_FAILED']] as const) {
  test(platform + ' starts with temporary denial when Usercentrics fails online and recovers in place', async () => {
    const denial = Promise.withResolvers<void>();
    const { gate, calls, port } = harness({
      requestConsentInfo: async () => { throw Object.assign(Error('timeout'), { code }); },
      applyTemporaryDenial: () => denial.promise,
    }, undefined, platform);
    const start = gate.start();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(gate.state, null);
    denial.resolve();
    const initial = await start;
    assert.equal(initial.temporaryDenial, true);
    assert.equal(initial.personalizedAdsAllowed, false);
    assert.equal(initial.privacyOptionsRequired, true);
    assert.deepEqual(calls, ['legal']);
    assert.equal(await gate.retry(), initial);
    port.requestConsentInfo = async () => consent({ consentStatus: 'required', canRequestAds: false });
    port.showConsentFormIfRequired = async () => { calls.push('form'); return consent({ personalizedAdsAllowed: false }); };
    const resolved = await gate.retry();
    assert.equal(resolved.temporaryDenial, undefined);
    assert.equal(resolved.personalizedAdsAllowed, false);
    assert.deepEqual(calls, ['legal', 'legal', 'legal', 'form', 'apply']);
  });
}

test('deferred legal agreement is retried before asking for consent', async () => {
  let online = false;
  const { gate, calls } = harness({}, async () => online);
  await gate.start();
  assert.deepEqual(calls, ['legal', 'deny']);
  online = true;
  await gate.retry();
  assert.deepEqual(calls, ['legal', 'deny', 'legal', 'init', 'form', 'att', 'apply']);
});

test('configuration errors and failed denial writes do not allow SDK startup', async () => {
  for (const code of ['INVALID_CONFIG', 'RULESET_MISSING']) {
    const { gate, calls } = harness({ requestConsentInfo: async () => { throw Object.assign(Error(code), { code }); } });
    await assert.rejects(gate.start(), { message: code });
    assert.deepEqual(calls, ['legal']);
    assert.equal(gate.state, null);
  }
  for (const code of ['OFFLINE', 'CONSENT_INIT_FAILED', 'CONSENT_UPDATE_FAILED']) {
    const { gate } = harness({ requestConsentInfo: async () => { throw Object.assign(Error(code), { code }); },
      applyTemporaryDenial: async () => { throw Error('cannot apply'); } });
    await assert.rejects(gate.start(), /cannot apply/);
    assert.equal(gate.state, null);
  }
});

test('Android never asks for ATT and closing privacy settings retains the applied decision', async () => {
  const { gate, calls } = harness({ showPrivacyOptions: async () => { throw Error('dismissed'); } }, undefined, 'android');
  const initial = await gate.start();
  assert.equal(initial.tracking, 'unavailable');
  assert.equal(await gate.showPrivacyOptions(), initial);
  assert.deepEqual(calls, ['legal', 'init', 'form', 'apply']);
});

for (const platform of ['android', 'ios'] as const) {
  test(platform + ' consent reset retires the old grant and uses the refreshed native session', async () => {
    const { gate, port, calls } = harness({ requestConsentInfo: async () => consent({ tracking: 'authorized' }) }, undefined, platform);
    await gate.start();
    const decisions: boolean[] = [];
    gate.onChange(state => decisions.push(state.personalizedAdsAllowed));
    port.resetConsent = async () => { calls.push('reset'); };
    port.getConsentState = async () => consent({ consentStatus: 'required', canRequestAds: false });
    port.showConsentFormIfRequired = async () => { calls.push('form'); return consent({ personalizedAdsAllowed: false }); };
    const pending = gate.resetConsent();
    await assert.rejects(gate.resetConsent(), /busy/);
    await pending;
    assert.deepEqual(calls, ['legal', 'apply', 'reset', 'deny', 'form', 'apply']);
    assert.deepEqual(decisions, [false, false]);
    assert.equal(gate.state?.temporaryDenial, undefined);
    assert.equal(gate.state?.personalizedAdsAllowed, false);
  });
}

test('reset respects regional exemptions and reports native failures without losing the current choice', async () => {
  const { gate, port, calls } = harness({ requestConsentInfo: async () => consent({ tracking: 'authorized' }) });
  const initial = await gate.start();
  port.resetConsent = async () => { throw Error('native failure'); };
  await assert.rejects(gate.resetConsent(), /native failure/);
  assert.equal(gate.state, initial);
  port.resetConsent = async () => {};
  port.getConsentState = async () => consent({ consentStatus: 'not-required', privacyOptionsRequired: false, tracking: 'authorized' });
  await gate.resetConsent();
  assert.equal(gate.state?.privacyOptionsRequired, false);
  assert.ok(!calls.includes('form'));
});

for (const platform of ['android', 'ios'] as const) {
  test(platform + ' EU launch passes only the direct settings ID and completes the first layer before startup', async () => {
    const { port, calls } = harness();
    const config = { settingsId: 'K7b94p4HCBN6s0', debug: true } as const;
    port.requestConsentInfo = async options => {
      assert.deepEqual(options, config);
      calls.push('eu');
      return consent({ consentStatus: 'required', canRequestAds: false });
    };
    const gate = new NativePrivacyGate(port, config, platform, silent, async () => { calls.push('legal'); return true; });
    await gate.start();
    assert.deepEqual(calls, ['legal', 'eu', 'form', ...(platform === 'ios' ? ['att'] : []), 'apply']);
  });
}

test('an interrupted ATT request gets one bounded retry and can recover on foreground', async () => {
  let requests = 0;
  const { gate } = harness({
    getConsentState: async () => consent(),
    requestTracking: async () => ({ tracking: ++requests === 3 ? 'authorized' : 'not-determined' }),
  });
  await gate.start();
  assert.equal(gate.state?.tracking, 'not-determined');
  assert.equal(requests, 2);
  const changed = new Promise<void>(resolve => gate.onChange(() => resolve()));
  gate.foreground();
  gate.foreground();
  await changed;
  assert.equal(requests, 3);
  assert.equal(gate.state?.tracking, 'authorized');
});

test('a consent withdrawal during an interrupted ATT request cancels the retry', async () => {
  let requests = 0;
  const { gate } = harness({
    getConsentState: async () => consent({ personalizedAdsAllowed: false }),
    requestTracking: async () => { requests++; return { tracking: 'not-determined' }; },
  });
  await gate.start();
  assert.equal(requests, 1);
  assert.equal(gate.state?.thirdPartySdkStartupAllowed, true);
  gate.foreground();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(requests, 1);
});

test('iOS respects a decided or restricted tracking status across foreground events', async () => {
  for (const tracking of ['authorized', 'denied', 'restricted'] as const) {
    const { gate, calls } = harness({ showConsentFormIfRequired: async () => { calls.push('form'); return consent({ tracking }); } });
    await gate.start();
    assert.equal(gate.state?.tracking, tracking);
    gate.foreground();
    await new Promise(resolve => setImmediate(resolve));
    assert.ok(!calls.includes('att'));
  }
});

test('foreground never asks for tracking on Android or during an offline denial', async () => {
  const android = harness({}, async () => true, 'android');
  await android.gate.start();
  android.gate.foreground();
  const offline = harness({ requestConsentInfo: async () => { throw Object.assign(Error('network'), { code: 'OFFLINE' }); } });
  await offline.gate.start();
  offline.gate.foreground();
  await new Promise(resolve => setImmediate(resolve));
  assert.ok(!android.calls.includes('att') && !offline.calls.includes('att'));
});
