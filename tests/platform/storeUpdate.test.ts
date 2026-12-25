import assert from 'node:assert/strict';
import test from 'node:test';
import { needsStoreUpdate, storeUrl, type StorePlatform } from '../../src/platform/client-status/storeUpdate';

function device() {
  const cache = new Map<string, string>();
  const storage = {
    getItem: (key: string) => cache.get(key) ?? null,
    setItem: (key: string, value: string) => { cache.set(key, value); },
    removeItem: (key: string) => { cache.delete(key); },
  };
  return (platform: StorePlatform, installed: string, response: unknown) =>
    needsStoreUpdate(platform, 'test', storage, async () => response, async () => installed, 10);
}

test('only installed versions strictly below their own store minimum are blocked', async () => {
  const check = device();
  const policy = { android: '0.1.10', ios: '0.1.8' };
  assert.equal(await check('android', '0.1.9', policy), true);
  assert.equal(await check('android', '0.1.10', policy), false);
  assert.equal(await check('ios', '0.1.9', policy), false);
  assert.equal(await check('ios', '0.1.7', policy), true);
  assert.equal(await check('ios', '0.1.7', { ios: null }), false);
  assert.equal(storeUrl.android, 'https://play.google.com/store/apps/details?id=com.rockbite.getthemout');
  assert.equal(storeUrl.ios, '', 'Get Them Out has no App Store listing configured');
});

test('a timeout or malformed response preserves a known minimum until cleared or satisfied', async () => {
  const check = device();
  const offline = new Promise<never>(() => {});
  assert.equal(await check('ios', '0.1.1', offline), false);
  assert.equal(await check('ios', '0.1.1', { ios: '0.1.2' }), true);
  assert.equal(await check('ios', '0.1.1', offline), true);
  assert.equal(await check('ios', '0.1.1', { ios: 'oops' }), true);
  assert.equal(await check('android', '0.1.1', offline), false);
  assert.equal(await check('ios', '0.1.2', offline), false);
  assert.equal(await check('ios', '0.1.1', { ios: null }), false);
  assert.equal(await check('ios', '0.1.1', offline), false);
});
