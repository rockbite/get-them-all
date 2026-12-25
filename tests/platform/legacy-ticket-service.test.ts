import test from 'node:test';
import assert from 'node:assert/strict';
import { LegacyTicketService } from '../../src/platform/billing/LegacyTicketService';
import { AccountAdProtection } from '../../src/platform/billing/AccountAdProtection';
import { accountEpochKey } from '../../src/storage/accountEpoch';
import { credentialKey } from '../../src/lte/net/PlayerCredential';
import { finishDeletion, stageDeletion } from '../../src/accounts/AccountActions';
import { LEGACY_NO_ADS_ID, NO_ADS_ID, noAdsProduct } from '../../src/platform/billing/NoAdsProduct';
import type { StorePurchase } from '../../src/platform/billing/StoreAdapter';

const receiptId = 'a'.repeat(64);
const play: StorePurchase = { platform: 'android', productId: LEGACY_NO_ADS_ID, proof: 'play-token', orderId: 'GPA.123',
  receipt: 'play-token', pending: false, restored: true };
const apple: StorePurchase = { ...play, platform: 'ios', orderId: '123', proof: '123', receipt: 'storekit-signed-jws' };

test('legacy claims submit store ownership proof and normalize the server balance', async () => {
  const calls: unknown[] = [];
  const service = new LegacyTicketService({ async request<T>(method: string, path: string, body?: unknown) {
    calls.push([method, path, body]);
    return { receiptId, remaining: '1000', revision: 0 } as T;
  } });
  assert.equal((await service.claim(play)).remaining, '1e3');
  await service.claim(apple);
  await assert.rejects(service.claim({ ...play, productId: NO_ADS_ID }));
  await assert.rejects(service.claim({ ...play, pending: true }));
  assert.deepEqual(calls, [
    ['POST', '/v1/legacy-ad-tickets/claim', { purchaseToken: 'play-token' }],
    ['POST', '/v1/legacy-ad-tickets/claim', { signedTransactionInfo: 'storekit-signed-jws' }],
  ]);
});

test('legacy reservations reject mismatched receipts and invalid amounts', async () => {
  let result = { receiptId, remaining: '999', revision: 2, status: 'reserved' };
  const api = new LegacyTicketService({ async request<T>() { return result as T; } });
  assert.equal((await api.reserve(receiptId, 'op')).remaining, '9.99e2');
  await assert.rejects(api.reserve('b'.repeat(64), 'op'));
  result = { ...result, remaining: '-1' };
  await assert.rejects(api.read());
});

test('an exhausted linked wallet protects only its account offline and through account deletion', async () => {
  const entries = new Map<string, string>();
  const storage: Storage = { get length() { return entries.size; }, key: i => [...entries.keys()][i] ?? null,
    getItem: k => entries.get(k) ?? null, setItem: (k, v) => { entries.set(k, v); },
    removeItem: k => { entries.delete(k); }, clear: () => entries.clear() };
  let player = 'p-alice';
  function open() {
    const protection = new AccountAdProtection(storage, () => player);
    const ads = noAdsProduct(storage, 'install', () => {}, undefined, protection.owned);
    return { ads, protection };
  }
  storage.setItem('get-them-out:no-ads:install', 'ledger:' + receiptId);
  const alice = open();
  assert.equal(alice.ads.owned(), false);
  const service = new LegacyTicketService({ async request<T>() {
    return { receiptId, remaining: '0', revision: 1000 } as T;
  } }, receipt => alice.protection.reconcile(receipt));
  await service.read();
  assert.equal(alice.ads.bannersRemoved(), true);
  assert.equal(open().ads.owned(), true);

  storage.setItem(accountEpochKey, 'switched');
  player = 'p-bob';
  assert.equal(alice.ads.owned(), false);
  assert.throws(() => alice.protection.reconcile(receiptId));
  assert.equal(open().ads.owned(), false);

  player = 'p-alice';
  storage.setItem(credentialKey, JSON.stringify({ playerId: player }));
  assert.equal(open().ads.bannersRemoved(), true);
  assert.equal(stageDeletion(storage, player), true);
  finishDeletion(storage);
  assert.equal(open().ads.owned(), false);
  const restored = open();
  await restored.ads.legacyProduct.grant('GPA.123', false);
  player = 'p-bob';
  assert.equal(open().ads.bannersRemoved(), true);
});
