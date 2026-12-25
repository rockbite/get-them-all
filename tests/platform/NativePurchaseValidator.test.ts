import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { HttpOptions } from '@capacitor/core';
import { createNativePurchaseValidator } from '../../src/platform/billing/NativePurchaseValidator';
import { ValidationError } from '../../src/platform/billing/PurchaseValidator';
import type { StorePurchase } from '../../src/platform/billing/StoreAdapter';

const config = { validationBaseUrl: 'https://iap.example.com', gameClientId: 'com.rockbite.getthemout', packageName: 'com.rockbite.getthemout' };
const purchase: StorePurchase = { platform: 'android', productId: 'coins_s', proof: 'token', orderId: 'GPA.1', receipt: 'token', pending: false };

test('native validation sends JSON and routing headers through Capacitor, accepting its decoded response', async () => {
  let request: HttpOptions | undefined;
  const validator = createNativePurchaseValidator(config, { async request(options) {
    request = options;
    return { status: 200, data: { success: true, transactionId: 'GPA.1' }, headers: {}, url: options.url };
  } });
  assert.deepEqual(await validator.validate(purchase), { transactionId: 'GPA.1' });
  assert.equal(request?.url, 'https://iap.example.com/api/v1/verify');
  assert.equal(request?.headers?.['x-game-client-id'], config.gameClientId);
  assert.equal(request?.headers?.['content-type'], 'application/json');
  assert.deepEqual(request?.data, { platform: 'GOOGLE', productId: 'coins_s', packageName: config.packageName, purchaseToken: 'token' });
  assert.equal(request?.disableRedirects, true);
  assert.equal(request?.connectTimeout, 15_000);
  assert.equal(request?.readTimeout, 15_000);
});

test('purchase userParams omit retired globals from retained checkout context', async () => {
  let request: HttpOptions | undefined;
  const validator = createNativePurchaseValidator({ ...config,
    analytics: { appId: config.packageName, env: 'test', userId: () => 'current-player' },
  }, { async request(options) {
    request = options;
    return { status: 200, data: { success: true, transactionId: 'GPA.1' }, headers: {}, url: options.url };
  } });
  await validator.validate(purchase, { user_id: 'checkout-player', analytics_schema_version: 2, asset_build_id: 'old-assets',
    build_id: 'checkout-build', rings: 0, local_time: 1000 });
  assert.equal(request?.data.user_id, 'checkout-player');
  assert.deepEqual(request?.data.userParams, { user_id: 'checkout-player', app_id: config.packageName, transaction_id: 'token',
    build_id: 'checkout-build', rings: 0, local_time: '1970-01-01 00:00:01' });
});

test('native HTTP preserves purchase rejection versus retryable service failures', async () => {
  for (const [status, error, rejected] of [[401, 'Invalid Purchase', true], [401, 'Unauthorized', false], [500, 'Internal Validation Error', false]] as const) {
    const validator = createNativePurchaseValidator(config, { async request(options) {
      return { status, data: JSON.stringify({ success: false, error }), headers: {}, url: options.url };
    } });
    await assert.rejects(validator.validate(purchase), failure => failure instanceof ValidationError && failure.rejected === rejected && failure.status === status);
  }
});

test('a hung native bridge is bounded by the validator deadline', async () => {
  const validator = createNativePurchaseValidator(config, { request: () => new Promise(() => {}) }, 5);
  await assert.rejects(validator.validate(purchase), failure => failure instanceof ValidationError && !failure.rejected && failure.status === 0);
});
