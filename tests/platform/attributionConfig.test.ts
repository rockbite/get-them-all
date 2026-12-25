import assert from 'node:assert/strict';
import test from 'node:test';
import { readAttributionConfig } from '../../src/platform/attribution/attributionConfig';

test('iOS receipt sandbox can be enabled in release builds independently of SDK debug logging', () => {
  const env = { VITE_APPSFLYER_DEV_KEY: 'fixture-key', VITE_APPSFLYER_IOS_APP_ID: '6740000000' };
  const release = readAttributionConfig(env, 'production');
  assert.equal(release.receiptValidationSandbox, false);
  const testFlight = readAttributionConfig({ ...env, VITE_APPSFLYER_RECEIPT_SANDBOX: 'true' }, 'production');
  assert.equal(testFlight.receiptValidationSandbox, true);
  assert.equal(testFlight.debug, false);
  assert.equal(readAttributionConfig(env, 'staging').receiptValidationSandbox, true);
  const realReceipt = readAttributionConfig({ ...env, VITE_APPSFLYER_RECEIPT_SANDBOX: 'false' }, 'staging');
  assert.equal(realReceipt.receiptValidationSandbox, false);
  assert.equal(realReceipt.debug, true);
  assert.throws(() => readAttributionConfig({ ...env, VITE_APPSFLYER_RECEIPT_SANDBOX: 'yes' }, 'production'), /must be true or false/);
});
