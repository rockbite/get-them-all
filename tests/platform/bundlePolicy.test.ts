import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compareVersions, evaluateBundle, isStaleAfterStoreUpdate, type InstalledApp } from '../../src/platform/live-update/bundlePolicy';
import { readLiveUpdateConfig } from '../../src/platform/live-update/liveUpdateConfig';
import { nativeCompatibilityBand } from '../../src/shared/constants';

const app: InstalledApp = {
  platform: 'android',
  clientVersion: '1.2.3',
  nativeBand: nativeCompatibilityBand('1.2.3'),
  nativeVersionName: '1.2.3',
  nativeBuild: '40',
};
const properties = { clientVersion: '1.2.4', mandatory: 'false', androidMin: '30', androidMax: '49', iosMin: '1', iosMax: '9' };
const verdict = (custom: Record<string, string> | undefined, overrides: Partial<InstalledApp> = {}, current: string | null = null) =>
  evaluateBundle({ bundleId: 'b2', customProperties: custom }, current, { ...app, ...overrides });

test('compares numeric versions and rejects anything else', () => {
  assert.ok(compareVersions('1.10.0', '1.9.9') > 0);
  assert.equal(compareVersions('2.0.0', '2.0.0'), 0);
  assert.throws(() => compareVersions('1.2', '1.2.0'), /Cannot compare/);
});

test('no bundle or the running bundle is not an update', () => {
  assert.deepEqual(evaluateBundle({ bundleId: null }, null, app), { kind: 'none' });
  assert.deepEqual(verdict(properties, {}, 'b2'), { kind: 'none' });
});

test('a compatible newer bundle applies, and only explicit "false" is optional', () => {
  assert.deepEqual(verdict(properties), { kind: 'apply', bundleId: 'b2', clientVersion: '1.2.4', mandatory: false });
  for (const mandatory of [undefined, 'true', 'False', ''])
    assert.equal((verdict({ ...properties, mandatory: mandatory as string }) as { mandatory: boolean }).mandatory, true);
});

test('skips bundles without a usable clientVersion', () => {
  for (const clientVersion of [undefined, '', '1.2', 'latest'])
    assert.equal((verdict({ ...properties, clientVersion: clientVersion as string }) as { reason: string }).reason, 'missing-client-version');
  assert.equal((verdict(undefined) as { reason: string }).reason, 'missing-client-version');
});

test('skips bundles not newer than the binary or older than the running bundle', () => {
  assert.equal((verdict({ ...properties, clientVersion: '1.2.3' }) as { reason: string }).reason, 'not-newer-than-binary');
  assert.equal((verdict({ ...properties, clientVersion: '1.2.0' }) as { reason: string }).reason, 'not-newer-than-binary');
  const runningBundle = { clientVersion: '1.2.6', nativeBand: nativeCompatibilityBand('1.2.6') };
  assert.equal((verdict({ ...properties, clientVersion: '1.2.5' }, runningBundle) as { reason: string }).reason, 'older-than-running');
  // Re-uploads of the running version (a different bundle id) still apply.
  assert.equal(verdict({ ...properties, clientVersion: '1.2.6' }, runningBundle).kind, 'apply');
});

test('skips bundles outside the native compatibility band', () => {
  assert.equal((verdict({ ...properties, clientVersion: '1.3.0' }) as { reason: string }).reason, 'outside-native-band');
  assert.equal((verdict({ ...properties, clientVersion: '2.2.4' }) as { reason: string }).reason, 'outside-native-band');
});

test('skips bundles whose build range for this platform is missing or excludes this binary', () => {
  assert.equal((verdict({ ...properties, androidMax: '39' }) as { reason: string }).reason, 'outside-build-range');
  assert.equal((verdict({ ...properties, androidMin: '41' }) as { reason: string }).reason, 'outside-build-range');
  const { androidMin: _unused, ...withoutMin } = properties;
  assert.equal((verdict(withoutMin) as { reason: string }).reason, 'outside-build-range');
  assert.equal((verdict(properties, { platform: 'ios', nativeBuild: '12' }) as { reason: string }).reason, 'outside-build-range');
  assert.equal(verdict(properties, { platform: 'ios', nativeBuild: '9' }).kind, 'apply');
});

test('an active bundle is stale once the store binary is at least as new', () => {
  assert.equal(isStaleAfterStoreUpdate({ ...app, clientVersion: '1.2.4', nativeVersionName: '1.2.3' }), false);
  assert.equal(isStaleAfterStoreUpdate({ ...app, clientVersion: '1.2.4', nativeVersionName: '1.2.4' }), true);
  assert.equal(isStaleAfterStoreUpdate({ ...app, clientVersion: '1.2.4', nativeVersionName: '1.3.0' }), true);
});

test('live updates are on unless a build opts out, and odd flags fail loudly', () => {
  assert.equal(readLiveUpdateConfig({}).enabled, true);
  assert.equal(readLiveUpdateConfig({ VITE_LIVE_UPDATE_ENABLED: 'true' }).enabled, true);
  assert.deepEqual(
    [readLiveUpdateConfig({ VITE_LIVE_UPDATE_ENABLED: 'false' }).enabled, readLiveUpdateConfig({ VITE_LIVE_UPDATE_ENABLED: 'false' }).disabledReason],
    [false, 'VITE_LIVE_UPDATE_ENABLED is "false"'],
  );
  assert.throws(() => readLiveUpdateConfig({ VITE_LIVE_UPDATE_ENABLED: 'yes' }), /VITE_LIVE_UPDATE_ENABLED/);
});
