import assert from 'node:assert/strict';
import test from 'node:test';
import { premiumStarterPack, starterPack } from '../../src/game/boxes/StarterPack';
import { starterPackProduct, StarterPackStore } from '../../src/platform/billing/StarterPackStore';
import { remoteConfig } from '../../src/remote-config/RemoteConfig';
import { analyticsFixture, maxedRun } from './analyticsFixture';

function config(enabled: boolean, countries = ['AE', 'QA']) {
  remoteConfig.activate({ entries: [{
    key: 'premium_starter_pack', kind: 'object', value: { enabled, countries }, groups: [], test: 0,
  }] }, 'player');
}
function starterFixture() {
  return analyticsFixture({ levelIndex: 2, run: maxedRun(2), managers: { 'rail-conductor': { level: 1, cards: 0 } },
    managerGiftBoxes: [], gems: '4.2e1', adTickets: '2e0' }, false);
}

test('country and flag gate saved premium choices and checkout, and choosing never starts a charge', async () => {
  const f = starterFixture();
  let country: string | undefined = 'AE';
  const purchases: string[] = [];
  const checkout = { async prices() { return []; }, async buy(id: string) { purchases.push(id); return false; } };
  const store = new StarterPackStore(checkout, f.game, () => country);
  try {
    config(true);
    store.price = '$1.99';
    assert.equal(store.canOfferChoice, false);
    store.premiumPrice = 'AED 729.99';
    assert.ok(store.canOfferChoice);
    assert.ok(f.game.inventory.introduceStarterPack(Date.now(), store.canOfferChoice));
    assert.equal(store.variant, 'undecided');
    await store.buy('premium');
    country = undefined;
    assert.equal(store.canOfferChoice, false);
    assert.equal(store.choose('premium'), false);
    country = 'AE';
    assert.ok(store.choose('premium'));
    assert.equal(store.choose('classic'), false);
    assert.deepEqual(purchases, []);
    const originalCutoff = store.endsAt;

    country = 'US';
    const next = new StarterPackStore(checkout, f.reload(false), () => country);
    next.price = '$1.99';
    next.premiumPrice = '$197.00';
    assert.equal(next.variant, 'classic');
    await next.buy('premium');
    assert.deepEqual(purchases, []);
    country = 'AE';
    assert.equal(next.variant, 'premium');
    assert.equal(next.endsAt, originalCutoff);
    await next.buy('premium');
    assert.deepEqual(purchases, [premiumStarterPack.productId]);
    config(true, ['QA']);
    assert.equal(next.variant, 'classic');
    await next.buy('premium');
    config(false);
    assert.equal(next.variant, 'classic');
    assert.equal(next.canOfferChoice, false);
    await next.buy('premium');
    await next.buy('classic');
    assert.deepEqual(purchases, [premiumStarterPack.productId, starterPack.productId]);
  } finally { remoteConfig.activate({ entries: [] }, ''); }
});

test('premium and unopened choices expire at 24 hours, then both expose the original seven-day fallback across offline time', async t => {
  const start = Date.now(), cutoff = start + 24 * 60 * 60_000, end = cutoff + 7 * 24 * 60 * 60_000;
  let now = start;
  t.mock.method(Date, 'now', () => now);
  config(true);
  try {
    for (const choosePremium of [false, true]) {
      now = start;
      const f = starterFixture();
      const bought: string[] = [];
      const checkout = { async prices() { return []; }, async buy(id: string) { bought.push(id); return false; } };
      const store = new StarterPackStore(checkout, f.game, () => 'AE');
      store.price = '$1.99';
      store.premiumPrice = '$197';
      assert.ok(f.game.inventory.introduceStarterPack(now, true));
      now = cutoff - 1;
      if (choosePremium) assert.ok(store.choose('premium'));
      assert.equal(store.endsAt, cutoff);
      assert.equal(store.variant, choosePremium ? 'premium' : 'undecided');
      now = cutoff;
      assert.equal(store.variant, 'classic');
      assert.equal(store.endsAt, end);
      assert.equal(store.choose('premium'), false);
      await store.buy('premium'); // A tap on a stale premium button must never charge the classic SKU.
      assert.deepEqual(bought, []);
      now = end - 1;
      const next = new StarterPackStore(checkout, f.reload(false), () => 'AE');
      next.price = '$1.99';
      assert.equal(next.variant, 'classic');
      assert.equal(next.endsAt, end);
      await next.buy('classic');
      now = end;
      await next.buy('classic');
      assert.deepEqual(bought, [starterPack.productId]);
      assert.equal(f.game.inventory.canIntroduceStarterPack, false);
    }
  } finally { remoteConfig.activate({ entries: [] }, ''); }
});

test('choosing classic starts its seven days at the choice, and older ordinary saves retain their exact deadline', t => {
  const start = Date.now(), week = 7 * 24 * 60 * 60_000;
  let now = start;
  t.mock.method(Date, 'now', () => now);
  const f = starterFixture();
  assert.ok(f.game.inventory.introduceStarterPack(now, true));
  now += 60 * 60_000;
  assert.ok(f.game.inventory.chooseStarterPack('classic', now));
  assert.equal(f.reload(false).data.starterPackEndsAt, now + week);
  const old = analyticsFixture({ starterPackEndsAt: start + week }, false);
  assert.equal(old.game.data.starterPackEndsAt, start + week);
  assert.equal(old.game.data.premiumStarterEndsAt, undefined);
  for (const starterPackChoice of ['undecided', 'premium']) {
    const oldChoice = analyticsFixture({ starterPackChoice, starterPackEndsAt: start + week }, false);
    const cutoff = start + 24 * 60 * 60_000;
    assert.equal(oldChoice.game.data.premiumStarterEndsAt, cutoff);
    assert.equal(oldChoice.reload(false).data.starterPackEndsAt, cutoff + week);
  }
});

test('a pending premium payment delivers its original SKU after fallback and flag shutdown', async t => {
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  const f = starterFixture();
  const purchases: string[] = [];
  const checkout = { async prices() { return []; }, async buy(id: string) { purchases.push(id); return false; } };
  const store = new StarterPackStore(checkout, f.game, () => 'QA');
  store.price = '$1.99';
  store.premiumPrice = '$197';
  config(true);
  try {
    assert.ok(f.game.inventory.introduceStarterPack(now, true));
    assert.ok(store.choose('premium'));
    assert.equal(await store.buy('premium'), 'Waiting for purchase confirmation.');
    now = store.endsAt;
    config(false);
    assert.equal(store.variant, 'classic');
    assert.equal(await store.buy('classic'), 'Waiting for purchase confirmation.');
    assert.deepEqual(purchases, [premiumStarterPack.productId, starterPack.productId]);
    const game = f.reload(false);
    await starterPackProduct(game).grant('tx-classic', true);
    await starterPackProduct(game, true).grant('tx-premium', true);
    await starterPackProduct(game, true).grant('tx-premium', true);
    assert.deepEqual(game.data.gemPurchaseReceipts, ['tx-classic', 'tx-premium']);
    assert.ok(game.data.managers[starterPack.manager]);
    assert.ok(game.data.managers[premiumStarterPack.manager]);
    assert.equal(game.data.goldenDoorEnabled, true);
    assert.equal(game.data.gems.toIntegerString(), '22142');
  } finally { remoteConfig.activate({ entries: [] }, ''); }
});

test('verified premium checkout restores once, rolls back completely and keeps the owner’s finish preference', async () => {
  const f = starterFixture();
  const { game } = f;
  const product = starterPackProduct(game, true);
  assert.equal(product.consumable, false);
  assert.equal(product.listPriceUsd, 197);
  assert.equal(product.owned?.(), false);
  game.data.starterPackEndsAt = 1;
  f.controls.failingSave = true;
  await assert.rejects(product.grant('tx-premium', true), /quota/);
  assert.equal(product.owned?.(), false);
  assert.equal(game.data.gems.toIntegerString(), '42');
  assert.equal(game.data.adTickets.toIntegerString(), '2');
  assert.equal(game.data.managers.nasser, undefined);
  assert.equal(game.data.goldenDoorEnabled, undefined);
  assert.equal(game.pendingPremiumStarterReveal, undefined);
  assert.deepEqual(game.data.managerGiftBoxes, []);
  assert.deepEqual(game.data.gemPurchaseReceipts, []);
  f.controls.failingSave = false;
  await product.grant('tx-premium', true);
  assert.equal(product.owned?.(), true);
  assert.equal(game.pendingPremiumStarterReveal, 'tx-premium');
  assert.equal(game.data.goldenDoorEnabled, true);
  game.data.goldenDoorEnabled = false;
  game.savePlayerData();
  const restored = f.reload(false);
  await starterPackProduct(restored, true).grant('tx-premium', true);
  await starterPackProduct(restored, true).grant('restored-premium', true);
  assert.equal(restored.pendingPremiumStarterReveal, undefined);
  assert.equal(restored.data.gems.toSaveString(), '2.2042e4');
  assert.equal(restored.data.adTickets.toIntegerString(), '842');
  assert.equal(restored.data.goldenDoorEnabled, false);
  assert.deepEqual(restored.data.managers.nasser, { level: 1, cards: 0 });
  assert.equal(restored.data.managerGiftBoxes.length, 12);
  assert.ok(restored.data.managerGiftBoxes.every(box => Array.isArray(box) && box.length === 6 && !box.includes('nasser')));
  assert.deepEqual(restored.data.gemPurchaseReceipts, ['tx-premium']);
  assert.equal(restored.inventory.canIntroduceStarterPack, false);
});
