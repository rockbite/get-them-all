import assert from 'node:assert/strict';
import test from 'node:test';
import { ConsentCheatCommand, consumeEuConsentTest } from '../../src/debug/ConsentCheatCommand';
import { WEB_PRIVACY_STATE } from '../../src/platform/privacy/PrivacyGate';

test('only consent reset clears consent and never invokes the player save reset', async () => {
  let resets = 0;
  const lines: string[] = [];
  const context = {
    print: (message: string) => lines.push(message),
    resetSave: () => assert.fail('unexpected save reset'),
    toggleFpsOverlay: () => false,
  };
  const command = new ConsentCheatCommand(async () => {
    if (++resets === 2) throw new Error('Consent dialog busy');
    return WEB_PRIVACY_STATE;
  }, { setItem: () => assert.fail('unexpected EU request') });
  for (const args of [[], ['eu', 'now'], ['reset', 'all']]) await command.execute(args, context);
  assert.equal(resets, 0);
  await command.execute(['reset'], context);
  assert.equal(resets, 1);
  assert.match(lines.at(-1)!, /No banner required/);
  await command.execute(['reset'], context);
  assert.equal(lines.at(-1), 'Consent dialog busy');
});

test('consent eu schedules the published EU settings for one launch without clearing consent or progress', async () => {
  const values = new Map([['save', 'unchanged']]);
  const storage = {
    setItem: (key: string, value: string) => values.set(key, value),
    getItem: (key: string) => values.get(key) ?? null,
    removeItem: (key: string) => values.delete(key),
  };
  const lines: string[] = [];
  const command = new ConsentCheatCommand(async () => assert.fail('unexpected reset'), storage);
  const context = {
    print: (message: string) => lines.push(message),
    resetSave: () => assert.fail('unexpected save reset'),
    toggleFpsOverlay: () => false,
  };
  assert.equal(consumeEuConsentTest(storage), undefined);
  await command.execute(['eu'], context);
  await command.execute(['eu'], context);
  assert.match(lines[0], /fully close and reopen/i);
  assert.deepEqual(consumeEuConsentTest(storage), { settingsId: 'K7b94p4HCBN6s0', debug: true });
  assert.equal(consumeEuConsentTest(storage), undefined);
  assert.deepEqual([...values], [['save', 'unchanged']]);
});

function statusHarness() {
  const lines: string[] = [];
  const readers = {
    privacy: async () => ({
      ready: true, settingsId: 'actual', status: 'obtained', analyticsService: true, advertisingService: false,
      appLovinService: null, tcfPresent: true, gdprApplies: true, purposes: '1011', tracking: 'denied',
      collectionRequested: true, firebaseDenialRequested: false, tcstring: 'NEVER_PRINT_RAW_TCF',
    }),
    max: async () => ({ initialized: true, hasUserConsent: false, requested: true }),
    started: async () => ({ isStarted: true }),
    app: () => ({ config: { settingsId: 'requested', debug: true }, state: { ...WEB_PRIVACY_STATE, personalizedAdsAllowed: true },
      attribution: { phase: 'running', tcf: true, manualDenial: false, pending: false } }),
  };
  const command = new ConsentCheatCommand(async () => assert.fail('unexpected reset'),
    { setItem: () => assert.fail('unexpected write') }, readers);
  const context = { print: (line: string) => lines.push(line), resetSave: () => assert.fail(), toggleFpsOverlay: () => false };
  return { readers, lines, run: async () => {
    lines.length = 0;
    await command.execute(['status'], context);
    return lines.join('\n');
  } };
}

test('consent status separates native readings, on-device storage and app requests without writing', async () => {
  const h = statusHarness();
  const text = await h.run();
  assert.match(text, /SDK.*MAX hasUserConsent = false/);
  assert.match(text, /App.*MAX requested = true/);
  assert.match(text, /MISMATCH/);
  assert.match(text, /SDK.*Settings ID = actual/);
  assert.match(text, /App.*Settings ID = requested/);
  assert.match(text, /Storage.*TCF present = true/);
  assert.match(text, /OS.*ATT = denied/);
  assert.match(text, /Plugin.*AppsFlyer started = true/);
  assert.match(text, /App.*TCF collection requested = true/);
  assert.match(text, /App.*Firebase collection requested = true/);
  assert.match(text, /Firebase.*SDK readback unavailable/);
  assert.doesNotMatch(text, /NEVER_PRINT_RAW_TCF/);
  h.readers.max = async () => ({ initialized: true, hasUserConsent: true, requested: true });
  assert.doesNotMatch(await h.run(), /MISMATCH/);
});

test('consent status keeps partial results, missing is distinct from false and temporary denial is explicit', async () => {
  const h = statusHarness();
  h.readers.max = async () => { throw Error('private SDK error'); };
  h.readers.started = async () => ({ isStarted: false });
  const app = h.readers.app();
  h.readers.app = () => ({ ...app, state: { ...app.state, temporaryDenial: true } });
  const privacy = await h.readers.privacy();
  h.readers.privacy = async () => ({ ...privacy, firebaseDenialRequested: true, collectionRequested: false });
  const text = await h.run();
  assert.match(text, /MAX.*unavailable/);
  assert.match(text, /AppsFlyer started = false/);
  assert.match(text, /temporary denial/i);
  assert.match(text, /App.*all four denied/);
  assert.match(text, /AppLovin service = unknown/);
  assert.doesNotMatch(text, /private SDK error|MISMATCH/);
});
