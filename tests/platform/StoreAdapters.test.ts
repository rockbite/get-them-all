import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PlayBillingStore, type PlayBillingPlugin, type PlayPurchase } from '../../src/platform/billing/PlayBillingStore';
import { StoreKitStore, type StoreKitPlugin } from '../../src/platform/billing/StoreKitStore';
import { StoreError } from '../../src/platform/billing/StoreAdapter';

const ID = 'com.rockbite.getthemout.coins_s';
const play = (overrides: Partial<PlayPurchase> = {}): PlayPurchase => ({
  productIds: [ID], productId: ID, purchaseToken: 'token', obfuscatedAccountId: 'bound-account', purchaseState: 'purchased', acknowledged: false, quantity: 1, orderId: 'GPA.1', ...overrides,
});
const rejection = (code: string) => Object.assign(new Error(code), { code });

function playPlugin(overrides: Partial<PlayBillingPlugin> = {}) {
  const calls: string[] = [];
  const plugin: PlayBillingPlugin = {
    async getProducts() { return { products: [{ productId: ID, priceFormatted: '€1,99', priceAmountMicros: 1_990_000, currencyCode: 'EUR' }, { productId: 'unpriced' }] }; },
    async purchaseProduct() { return { purchase: play() }; },
    async queryPurchases() { return { purchases: [play(), play({ purchaseToken: 'pending', purchaseState: 'pending' }), play({ purchaseToken: 'two', quantity: 2 }), play({ purchaseToken: 'x', purchaseState: 'unspecified' })] }; },
    async consumePurchase(options) { calls.push(`consume:${options.purchaseToken}`); return { alreadyFinished: false }; },
    async acknowledgePurchase(options) { calls.push(`ack:${options.purchaseToken}`); return { alreadyFinished: false }; },
    async addListener() { return { async remove() {} }; },
    ...overrides,
  };
  return { calls, store: new PlayBillingStore(plugin) };
}

test('Play: prices are store-localized; unpriced products are left out', async () => {
  assert.deepEqual(await playPlugin().store.products([ID, 'unpriced']), [{ productId: ID, priceLabel: '€1,99', price: 1.99, currency: 'EUR' }]);
});

test('Play: open purchases keep pending ones flagged and skip malformed rows', async () => {
  const warn = console.warn; console.warn = () => {};
  try {
    const open = await playPlugin().store.unfinished();
    assert.equal(open[0].accountToken, 'bound-account');
    assert.deepEqual(open.map(purchase => [purchase.proof, purchase.pending]), [['token', false], ['pending', true]]);
  } finally { console.warn = warn; }
});

test('Play: consumables are consumed, anything else acknowledged', async () => {
  const { calls, store } = playPlugin({ async queryPurchases() { return { purchases: [play()] }; } });
  const [purchase] = await store.unfinished();
  await store.finish(purchase, true);
  await store.finish(purchase, false);
  assert.deepEqual(calls, ['consume:token', 'ack:token']);
});

test('Play: plugin error codes map to the states the UI distinguishes', async () => {
  for (const [code, expected] of [['USER_CANCELED', 'cancelled'], ['BILLING_UNAVAILABLE', 'unavailable'], ['ITEM_UNAVAILABLE', 'product-not-found'], ['DEVELOPER_ERROR', 'failed']]) {
    const { store } = playPlugin({ async purchaseProduct() { throw rejection(code); } });
    const error = await store.purchase(ID, 'account').catch(failure => failure);
    assert.ok(error instanceof StoreError && error.code === expected, code);
  }
});

test('StoreKit: the transaction id is the proof, the JWS is the receipt, revoked ones are ignored', async () => {
  const finished: string[] = [];
  const plugin: StoreKitPlugin = {
    async getProducts() { return { products: [] }; },
    async purchaseProduct() { throw rejection('PENDING'); },
    async queryUnfinishedTransactions() {
      return { purchases: [{ productId: ID, transactionId: '2000', appAccountToken: 'BOUND-ACCOUNT', signedTransactionInfo: 'jws' }, { productId: ID, transactionId: '2001', signedTransactionInfo: 'jws2', revoked: true }] };
    },
    async finishTransaction(options) { finished.push(options.transactionId); return { alreadyFinished: false }; },
    async addListener() { return { async remove() {} }; },
  };
  const store = new StoreKitStore(plugin);
  const open = await store.unfinished();
  assert.deepEqual(open, [{ platform: 'ios', accountToken: 'bound-account', productId: ID, proof: '2000', orderId: '2000', pending: false, receipt: 'jws' }]);
  await store.finish(open[0]);
  assert.deepEqual(finished, ['2000']);
  const error = await store.purchase(ID, 'account').catch(failure => failure);
  assert.ok(error instanceof StoreError && error.code === 'pending');
});
