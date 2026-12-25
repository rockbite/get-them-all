import assert from 'node:assert/strict';
import test from 'node:test';
import { collectNativeAnalyticsMetadata, nativeDeviceParams, normalizeCountry, type NativeMetadataPorts } from '../../src/analytics/AnalyticsMetadata';
import type { AnalyticsParams } from '../../src/analytics/RockbiteAnalytics';

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}

const unavailable: NativeMetadataPorts = {
  app: async () => { throw Error('unavailable'); },
  bundle: async () => { throw Error('unavailable'); },
  device: async () => { throw Error('unavailable'); },
  country: async () => { throw Error('unavailable'); },
};

test('country metadata accepts a provider country and never interprets locales as geo', () => {
  assert.equal(normalizeCountry(' am '), 'AM');
  for (const value of [undefined, null, '', 'zz', 'en-US', 'USA', 42]) assert.equal(normalizeCountry(value), undefined);
  assert.deepEqual(nativeDeviceParams({ deviceModel: ' Pixel 9 ', osVersion: '' }), { device_model: 'Pixel 9' });
  assert.deepEqual(nativeDeviceParams({ deviceModel: null, osVersion: 'Android 16' }), { os_version: 'Android 16' });
});

test('missing country and live-update APIs do not discard native device/build information', async () => {
  let globals: AnalyticsParams = { build_id: 'revision' };
  await collectNativeAnalyticsMetadata({ ...unavailable,
    app: async () => ({ build: '1001' }), device: async () => ({ device_model: 'iPhone17,1', os_version: 'iOS 26' }),
  }, 'revision', params => { globals = { ...globals, ...params }; });
  assert.deepEqual(globals, { build_id: '1001', native_build_id: '1001', device_model: 'iPhone17,1', os_version: 'iOS 26' });
});

test('the active live bundle remains build_id even if native app metadata finishes later', async () => {
  const native = deferred<{ build: string }>();
  let globals: AnalyticsParams = { build_id: 'revision' };
  const ready = collectNativeAnalyticsMetadata({ ...unavailable,
    app: () => native.promise, bundle: async () => ({ bundleId: 'bundle-new' }), country: async () => ({ geo: 'DE' }),
  }, 'revision', params => { globals = { ...globals, ...params }; });
  await new Promise(resolve => setImmediate(resolve));
  native.resolve({ build: '1001' });
  await ready;
  assert.deepEqual(globals, { build_id: 'bundle-new', native_build_id: '1001', live_update_bundle_id: 'bundle-new', geo: 'DE' });
});

test('a stalled native API cannot hold startup; late results enrich only subsequent snapshots', async () => {
  const country = deferred<AnalyticsParams>();
  let globals: AnalyticsParams = { build_id: 'revision' };
  await collectNativeAnalyticsMetadata({ ...unavailable,
    country: () => country.promise, device: async () => ({ os_version: 'Android 16' }),
  }, 'revision', params => { globals = { ...globals, ...params }; }, 5);
  const earlyEvent = { ...globals };
  country.resolve({ geo: 'AM' });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(globals.geo, 'AM');
  assert.equal(earlyEvent.geo, undefined);
  assert.equal(earlyEvent.os_version, 'Android 16');
});
