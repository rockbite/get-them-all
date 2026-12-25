import assert from 'node:assert/strict';
import test from 'node:test';
import b2 from '../../backend/lte/balances/tpb-b2/2/balance.json';
import { loadLteBalance, LteRuntime } from '../../vendor/lte-runner/src/runtime';
import { BigNumber } from '../../src/game-data/BigNumber';
import { EventEconomy } from '../../src/lte/economy/EventEconomy';
import type { EventContent } from '../../src/lte/content/types';
import { ModeController, type ModeDependencies } from '../../src/lte/ModeController';
import { EventSaveStore } from '../../src/lte/save/EventSaveStore';
import { EventPersistence } from '../../src/lte/save/EventPersistence';
import type { EventSave } from '../../src/lte/save/EventSave';
import { GemJournal } from '../../src/game/session/GemJournal';
import type { PlayerData } from '../../src/storage/PlayerSave';
import { PlayBillingStore, type PlayBillingPlugin, type PlayPurchase } from '../../src/platform/billing/PlayBillingStore';
import { debugCheckout } from '../../src/platform/billing/debugCheckout';
import { EventOfferStore } from '../../src/platform/billing/EventOfferStore';
import { StoreBilling } from '../../src/platform/billing/StoreBilling';
import { StoreKitStore, type StoreKitPlugin, type StoreKitTransaction } from '../../src/platform/billing/StoreKitStore';
import type { AttributionPort } from '../../src/platform/attribution/AttributionPort';
import { eventOfferStoreQuote, eventOfferTiers, eventProductId } from '../../src/platform/billing/EventOfferProducts';
import { EventOffers } from '../../src/lte/economy/EventOffers';

test('GenericParty quotes use the recovered Android products and cannot leak to other event balances', () => {
  const products = eventOfferTiers.map(cents => ({
    productId: eventProductId(cents), price: cents / 100, priceLabel: '$' + (cents / 100).toFixed(2), currency: 'USD',
  }));
  const references = ['GenericPartyGlobalPromoData1', 'Event12Promo1', 'Event12Promo2', 'Event12Promo3', 'Event12Promo4', 'Event12Promo5'];
  const tiers = [499, 499, 499, 999, 1999, 1999];
  for (const [i, reference] of references.entries()) {
    const quote = eventOfferStoreQuote('tpb-genericparty', reference, 'android', products);
    assert.equal(quote?.productId, eventProductId(tiers[i]));
    assert.equal(eventOfferStoreQuote('tpb-b2', reference, 'android', products), null);
    assert.equal(eventOfferStoreQuote('tpb-genericparty', reference, 'ios', products)?.productId, quote?.productId);
  }
  assert.equal(eventOfferStoreQuote('tpb-b3', 'Wrestling01Promo1data', 'android', products), null);
});

function fixture(platform: 'android' | 'ios' = 'android') {
  const data = new Map<string, string>();
  let writable = true;
  const storage = { get length() { return data.size; }, key: (i: number) => Array.from(data.keys())[i],
    getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => {
      if (!writable) throw Error('disk unavailable');
      data.set(k, v);
    }, removeItem: (k: string) => data.delete(k) } as Storage;
  const balance = loadLteBalance(b2);
  const ref = { id: balance.id, version: 2, sha256: 'a'.repeat(64), bytes: 1 };
  const refs = { skin: { ...ref, id: 'flash-freeze' }, balance: ref, rewardPack: ref };
  const stations = balance.businesses.filter(b => balance.season.activeBusinessIds.includes(b.active.id))
    .sort((a,b) => a.visualSlot - b.visualSlot).map(b => ({ businessId: b.id }));
  const content = { refs, skin: refs.skin, balance, venue: { layoutId: 'ferry-terminal', stations },
    managers: new Map(), stages: [] } as unknown as EventContent;
  const gems = new GemJournal({ gems: new BigNumber('100') } as PlayerData, () => {});
  const store = new EventSaveStore(storage);
  let now = 100, player = 'buyer';
  const owner = () => new ModeController({ store: new EventSaveStore(storage), playerId: () => player,
    game: { gemJournal: gems }, calendar: { onChange: () => () => {}, serverNow: () => now },
    loadContent: async pin => { assert.deepEqual(pin, refs); return content; },
  } as ModeDependencies);
  const seed = (occurrenceId: string) => {
    const e = new EventEconomy({ content, gems, commit() {} });
    const initial = e.save(now);
    e.dispose();
    initial.offers = { activations: Object.fromEntries(balance.monetization.promos.map(p => [p.id, { at: now }])) };
    store.write({ version: 1, playerId: player, occurrenceId, lifecycle: 'joined', content: refs,
      endsAtMs: 5000, paidThroughMs: now, economy: initial, score: {accepted:'0', acceptedAtMs:0} });
  };
  const read = (id: string) => store.load('buyer', id) as EventSave;
  const mount = (modes: ModeController, id: string) => {
    const record = read(id);
    const economy = new EventEconomy({ content, gems, saved: record.economy, endsAtMs: () => record.endsAtMs,
      nowMs: () => now, commit: (...args) => persistence.commit(...args) });
    const persistence = new EventPersistence(record, economy, store, gems);
    modes.mode = { kind: 'event', occurrenceId: id, visit: { economy, persistence, timekeeper: {simulationPaused:false} } } as typeof modes.mode;
    return economy;
  };
  let receipt: PlayPurchase | undefined, consumeFails = false, confirmed = false, rejectValidation = false;
  let apple: StoreKitTransaction | undefined, pendingApple: StoreKitTransaction | undefined;
  let cancel = false, supportsContext = true;
  const plugin = {
    async getProducts({ productIds }) { return { products: productIds.map(productId => ({ productId,
      priceFormatted: '€4,49', priceAmountMicros: 4490000, currencyCode: 'EUR', supportsPurchaseContext: supportsContext })) }; },
    async purchaseProduct({ productId, obfuscatedAccountId, obfuscatedProfileId }) {
      if (cancel) throw Object.assign(Error('cancelled'), { code: 'USER_CANCELED' });
      receipt = { productIds: [productId], productId, purchaseToken: 'token/' + obfuscatedProfileId,
        obfuscatedAccountId, obfuscatedProfileId, purchaseState: confirmed ? 'purchased' : 'pending', acknowledged: false, quantity: 1 };
      return { purchase: receipt };
    },
    async queryPurchases() { return { purchases: receipt ? [receipt] : [] }; },
    async consumePurchase({purchaseToken}) {
      assert.equal(purchaseToken, receipt?.purchaseToken);
      if (consumeFails) throw Error('consume interrupted');
      receipt = undefined;
      return { alreadyFinished: false };
    },
  } as PlayBillingPlugin;
  const applePlugin: StoreKitPlugin = {
    async getProducts({ productIds }) { return { products: productIds.map(productId => ({
      productId, priceFormatted: '€4,49', priceAmountMicros: 4490000, currencyCode: 'EUR',
    })) }; },
    async purchaseProduct({ productId, appAccountToken }) {
      if (cancel) throw Object.assign(Error('cancelled'), { code: 'USER_CANCELED' });
      const transaction = { productId, appAccountToken, transactionId: 'apple/' + appAccountToken,
        signedTransactionInfo: 'signed-fixture' };
      if (!confirmed) {
        pendingApple = transaction;
        throw Object.assign(Error('Ask to Buy pending'), { code: 'PENDING' });
      }
      apple = transaction;
      return { purchase: apple };
    },
    async queryUnfinishedTransactions() { return { purchases: apple ? [apple] : [] }; },
    async finishTransaction({ transactionId }) {
      assert.equal(transactionId, apple?.transactionId);
      if (consumeFails) throw Error('finish interrupted');
      apple = undefined;
      return { alreadyFinished: false };
    },
    async addListener() { return { async remove() {} }; },
  };
  const boot = () => {
    const modes = owner();
    const offers: EventOfferStore = new EventOfferStore(() => billing, platform);
    offers.owner = modes;
    const billing = new StoreBilling(platform === 'ios' ? new StoreKitStore(applePlugin) : new PlayBillingStore(plugin), { async validate(p) {
      if (rejectValidation) throw Error('validation unavailable');
      return { transactionId: 'order/' + p.proof };
    } }, 'installation', {} as AttributionPort, offers.products);
    return { modes, offers, billing };
  };
  return { seed, read, mount, boot, balance, setTime(value: number) { now = value; }, setPlayer(id: string) { player = id; },
    get apple() { return apple; }, get pendingApple() { return pendingApple; },
    get receipt() { return receipt; }, failConsume(fail: boolean) { consumeFails = fail; },
    failValidation(fail: boolean) { rejectValidation = fail; }, failSave(fail: boolean) { writable = !fail; },
    cancel(value: boolean) { cancel = value; }, capability(value: boolean) { supportsContext = value; },
    confirm() {
      confirmed = true;
      if (receipt) receipt = { ...receipt, purchaseState: 'purchased' };
      if (pendingApple) { apple = pendingApple; pendingApple = undefined; }
    } };
}

test('iOS event prices bind Ask to Buy approvals to the original saved offer across restart and expiry', async () => {
  for (let index = 0; index < 11; index++) {
    const f = fixture('ios'); f.seed('original'); f.seed('next');
    const first = f.boot(), economy = f.mount(first.modes, 'original');
    const promo = f.balance.monetization.promos[index];
    await first.offers.refreshPrices(0);
    const quote = first.offers.quote(economy, promo.id);
    assert.ok(quote, 'StoreKit quotes must enable the offer');
    assert.equal(quote.priceLabel, '€4,49');
    const before = f.read('original').economy.runner;
    const expected = new LteRuntime(f.balance);
    expected.restore(before, before.savedAtMs);
    expected.grantCrate(promo.crateId!);
    assert.equal(await first.offers.buy(economy, promo.id, quote), 'Waiting for purchase confirmation.');
    const checkout = f.read('original').economy.offers!.activations[promo.id].checkout!;
    assert.equal(checkout.owner, 'installation');
    assert.equal(checkout.contextId, f.pendingApple?.appAccountToken);
    assert.equal(checkout.pendingApproval, true);
    f.cancel(true);
    assert.equal(await first.offers.buy(economy, promo.id, quote), 'Waiting for purchase confirmation.');
    assert.deepEqual(f.read('original').economy.offers!.activations[promo.id].checkout, checkout);
    f.cancel(false);
    assert.deepEqual(f.read('original').economy.runner, before);
    economy.dispose();

    f.setTime(6000); f.confirm(); f.failConsume(true);
    const restarted = f.boot(), next = f.mount(restarted.modes, 'next');
    const untouched = f.read('next');
    await assert.rejects(restarted.billing.recover(), /finish interrupted/);
    const granted = f.read('original').economy;
    assert.ok(granted.offers!.activations[promo.id].bought);
    assert.equal(granted.runner.softCurrency, expected.softCurrency.toFixed());
    assert.equal(granted.runner.cash, expected.cash.toFixed());
    assert.deepEqual(granted.runner.cardInventory, expected.snapshot(0).cardInventory);
    assert.deepEqual(f.read('next'), untouched);
    f.failConsume(false);
    await f.boot().billing.recover();
    assert.equal(f.apple, undefined);
    assert.deepEqual(f.read('original').economy, granted);
    next.dispose();
  }
});

test('iOS never recharges an older Android offer reservation without a StoreKit owner', () => {
  const balance = loadLteBalance(b2), promo = balance.monetization.promos[0];
  const offers = new EventOffers(new LteRuntime(balance), () => 100, () => 5000, {
    activations: { [promo.id]: { at: 100, checkout: { contextId: 'old-android', productId: eventProductId(199), crateId: promo.crateId! } } },
  });
  const quote = { productId: eventProductId(199), price: 1.99, priceLabel: '$1.99', currency: 'USD', supportsPurchaseContext: true };
  assert.equal(offers.reserveQuoted(promo.id, quote, 'new-ios', 'ios', 'new-owner'), null);
  assert.equal(offers.state.activations[promo.id].checkout!.contextId, 'old-android');
});

test('iOS event cancellation, foreign accounts, mismatched products and persistence failures never grant or finish', async () => {
  const f = fixture('ios'); f.seed('original');
  const live = f.boot(), economy = f.mount(live.modes, 'original');
  const promo = f.balance.monetization.promos[3];
  await live.offers.refreshPrices(0);
  const quote = live.offers.quote(economy, promo.id)!;
  f.cancel(true);
  assert.equal(await live.offers.buy(economy, promo.id, quote), 'Purchase cancelled.');
  assert.equal(f.read('original').economy.offers!.activations[promo.id].checkout, undefined);
  f.cancel(false);
  await live.offers.buy(economy, promo.id, quote); f.confirm();
  const before = f.read('original'), transaction = f.apple!;
  const restarted = f.boot();
  f.setPlayer('another player');
  await restarted.billing.recover();
  assert.deepEqual(f.read('original'), before);
  assert.equal(f.apple, transaction);
  f.setPlayer('buyer');
  Object.assign(transaction, { productId: eventProductId(4999) });
  await restarted.billing.recover();
  assert.equal(f.apple, transaction);
  assert.deepEqual(f.read('original'), before);
  Object.assign(transaction, { productId: quote.productId });
  f.failValidation(true);
  await assert.rejects(restarted.billing.recover(), /validation unavailable/);
  f.failValidation(false); f.failSave(true);
  await assert.rejects(restarted.billing.recover(), /disk unavailable/);
  assert.deepEqual(f.read('original'), before);
  assert.equal(f.apple, transaction);
  f.failSave(false);
  await restarted.billing.recover();
  assert.equal(f.apple, undefined);
  assert.ok(f.read('original').economy.offers!.activations[promo.id].bought);
  economy.dispose();
});

test('an unfinished iOS transaction cannot be reassigned to another event offer with the same SKU', async () => {
  const f = fixture('ios'); f.seed('original');
  const live = f.boot(), economy = f.mount(live.modes, 'original');
  const a = f.balance.monetization.promos[8], b = f.balance.monetization.promos[9];
  await live.offers.refreshPrices(0);
  const quote = live.offers.quote(economy, a.id)!;
  assert.deepEqual(quote, live.offers.quote(economy, b.id));
  await live.offers.buy(economy, a.id, quote); f.confirm();
  const transaction = f.apple!;
  await live.offers.buy(economy, b.id, quote);
  assert.equal(f.apple, transaction);
  assert.equal(f.read('original').economy.offers!.activations[b.id].checkout, undefined);
  await live.billing.recover();
  const result = await live.offers.buy(economy, b.id, quote);
  assert.equal(typeof result === 'object' && result.boxId, 'mi-SW_Promo10Crate');
  const saved = f.read('original').economy.offers!.activations;
  assert.ok(saved[a.id].bought && saved[b.id].bought);
  assert.notEqual(saved[a.id].checkout?.transactionId, saved[b.id].checkout?.transactionId);
  assert.equal(f.apple, undefined);
  economy.dispose();
});

test('web checkout grants the quoted crate to the active offer and records a test receipt', async () => {
  const f = fixture();
  f.seed('web');
  const { modes } = f.boot();
  const economy = f.mount(modes, 'web');
  const offers: EventOfferStore = new EventOfferStore(() => checkout);
  offers.owner = modes;
  const checkout = debugCheckout(offers.products);
  const promo = f.balance.monetization.promos[0];
  try {
    await offers.refreshPrices(100);
    const quote = offers.quote(economy, promo.id);
    assert.ok(quote);
    assert.equal(quote.priceLabel, '$1.99');
    const box = await offers.buy(economy, promo.id, quote);
    assert.equal(typeof box, 'object');
    const activation = f.read('web').economy.offers!.activations[promo.id];
    assert.equal(activation.bought, true);
    assert.match(activation.checkout!.transactionId!, /^debug:/);
  } finally { economy.dispose(); }
});

test('all 11 scheduled Flash Freeze purchases recover their pinned crates exactly once after checkout and consumption interruptions', async () => {
  const tiers = [199, 999, 299, 499, 699, 1499, 499, 999, 1999, 1999, 999];
  for (const [i, cents] of tiers.entries()) {
    const f = fixture(), promo = f.balance.monetization.promos[i];
    f.seed('original'); f.seed('next');
    const first = f.boot(), economy = f.mount(first.modes, 'original');
    await first.offers.refreshPrices(100);
    const quote = first.offers.quote(economy, promo.id);
    assert.ok(quote);
    assert.equal(quote.productId, eventProductId(cents));
    assert.equal(quote.priceLabel, '€4,49');
    const before = f.read('original').economy.runner;
    const expected = new LteRuntime(f.balance);
    expected.restore(before, before.savedAtMs);
    expected.grantCrate('mi-SW_Promo' + (i + 1) + 'Crate');
    assert.equal(await first.offers.buy(economy, promo.id, quote), 'Waiting for purchase confirmation.');
    assert.deepEqual(f.read('original').economy.runner, before);
    assert.equal(f.read('original').economy.offers!.activations[promo.id].checkout?.contextId, f.receipt?.obfuscatedProfileId);
    economy.dispose();

    f.setTime(6000); f.confirm(); f.failConsume(true);
    const restarted = f.boot(), other = f.mount(restarted.modes, 'next');
    const untouched = f.read('next');
    await assert.rejects(restarted.billing.recover(), /consume interrupted/);
    const granted = f.read('original').economy;
    assert.equal(granted.offers!.activations[promo.id].bought, true);
    assert.equal(granted.runner.softCurrency, expected.softCurrency.toFixed());
    assert.equal(granted.runner.cash, expected.cash.toFixed());
    assert.deepEqual(granted.runner.cardInventory, expected.snapshot(0).cardInventory);
    assert.deepEqual(f.read('next'), untouched);
    other.dispose();
    f.failConsume(false);
    await f.boot().billing.recover();
    assert.equal(f.receipt, undefined);
    assert.deepEqual(f.read('original').economy, granted);
  }
});

test('missing capability, cancellation, unmatched receipts, validation and save failures cannot grant or consume a bundle', async () => {
  const f = fixture(); f.seed('occ');
  const live = f.boot(), economy = f.mount(live.modes, 'occ');
  const promo = f.balance.monetization.promos[3];
  f.capability(false);
  await live.offers.refreshPrices(0);
  assert.equal(live.offers.quote(economy, promo.id), null);
  f.capability(true);
  await live.offers.refreshPrices(60_000);
  const quote = live.offers.quote(economy, promo.id)!;
  f.cancel(true);
  assert.equal(await live.offers.buy(economy, promo.id, quote), 'Purchase cancelled.');
  assert.equal(f.read('occ').economy.offers!.activations[promo.id].checkout, undefined);
  f.cancel(false);
  await live.offers.buy(economy, promo.id, quote);
  f.confirm();
  const before = f.read('occ'), receipt = f.receipt!;
  const restart = f.boot();
  f.setPlayer('another player');
  await assert.rejects(restart.billing.recover(), /No matching event checkout/);
  f.setPlayer('buyer');
  const originalContext = receipt.obfuscatedProfileId;
  Object.assign(receipt, { obfuscatedProfileId: 'other-checkout' });
  await assert.rejects(restart.billing.recover(), /No matching event checkout/);
  Object.assign(receipt, { obfuscatedProfileId: originalContext });
  f.failValidation(true);
  await assert.rejects(restart.billing.recover(), /validation unavailable/);
  f.failValidation(false); f.failSave(true);
  await assert.rejects(restart.billing.recover(), /disk unavailable/);
  assert.deepEqual(f.read('occ'), before);
  assert.equal(f.receipt, receipt);
  f.failSave(false);
  await restart.billing.recover();
  assert.equal(f.receipt, undefined);
  assert.ok(f.read('occ').economy.offers!.activations[promo.id].bought);
  economy.dispose();
});

test('the same Play product can sell two different offers, and a pending payment keeps its original offer', async () => {
  const f = fixture(); f.seed('original');
  const live = f.boot(), economy = f.mount(live.modes, 'original');
  const a = f.balance.monetization.promos[8], b = f.balance.monetization.promos[9];
  await live.offers.refreshPrices(0);
  const quote = live.offers.quote(economy, a.id)!;
  assert.deepEqual(quote, live.offers.quote(economy, b.id));
  await live.offers.buy(economy, a.id, quote);
  const originalToken = f.receipt!.purchaseToken;
  await live.offers.buy(economy, b.id, quote);
  assert.equal(f.receipt!.purchaseToken, originalToken);
  assert.equal(f.read('original').economy.offers!.activations[b.id].checkout, undefined);
  f.confirm();
  await live.billing.recover();
  const result = await live.offers.buy(economy, b.id, quote);
  assert.equal(typeof result === 'object' && result.boxId, 'mi-SW_Promo10Crate');
  const acts = f.read('original').economy.offers!.activations;
  assert.ok(acts[a.id].bought && acts[b.id].bought);
  assert.notEqual(acts[a.id].checkout?.transactionId, acts[b.id].checkout?.transactionId);
  assert.equal(f.receipt, undefined);
  economy.dispose();
});
