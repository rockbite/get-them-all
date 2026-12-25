import test from 'node:test';
import assert from 'node:assert/strict';
import { analyticsFixture } from './analyticsFixture';
import { currentStep, readSupplyRun, type SupplyTarget } from '../../src/game/offers/SupplyRunData';
import { managerRoster } from '../../src/game/managers/ManagerEconomy';
import { gemProducts, supplyRunProducts } from '../../src/platform/billing/GemPackStore';
import { webRewardedAds, webVideoProvider } from '../../src/app/RewardedAds';
import { ticketedRewardedAds } from '../../src/app/TicketedRewardedAds';
import { StoreBilling } from '../../src/platform/billing/StoreBilling';
import { debugCheckout } from '../../src/platform/billing/debugCheckout';
import { noopAttribution, type AttributionPort } from '../../src/platform/attribution/AttributionPort';
import type { StoreAdapter, StorePurchase } from '../../src/platform/billing/StoreAdapter';

const start = Date.UTC(2026, 9, 30, 18), day = 86_400_000;
const firstSku = 'com.rockbite.getthemout.sandwich_1', secondSku = 'com.rockbite.getthemout.sandwich_2';
const saved = { levelIndex: 4, cash: '0', gems: '0', adTickets: '3e0', managers: { 'rail-conductor': { level: 1, cards: 0 } } };
function fixture() {
  const f = analyticsFixture(saved);
  const offer = () => f.game.inventory.supplyRun;
  offer().refresh(start);
  const current = (): SupplyTarget => {
    const s = offer().state!;
    return { start: s.start, step: s.rules.steps[s.index].id, watched: offer().watched(s) };
  };
  function reachCheckout() {
    assert(offer().claimFree(current(), start));
    assert(offer().watch(current(), 'ad1', start));
    assert(offer().claimFree(current(), start));
  }
  return { f, offer, current, reachCheckout };
}

test('Special Delivery starts at 1-5, including when the first manager box is unopened', () => {
  const early = analyticsFixture({ ...saved, levelIndex: 3 }).game.inventory.supplyRun;
  early.refresh(start);
  assert.equal(early.state, undefined);
  for (const [location, levelIndex] of [[0, 4], [1, 0]]) {
    const run = analyticsFixture({ ...saved, location, levelIndex, managers: {} }).game.inventory.supplyRun;
    run.refresh(start);
    assert.equal(run.availableStep(start)?.id, 'departure');
    assert(run.claimFree({ start, step: 'departure', watched: 0 }, start));
  }
});

test('an offer saved before the unlock change stays inaccessible below 1-5', () => {
  const { offer, current } = fixture();
  const loaded = analyticsFixture({ ...saved, levelIndex: 3, supplyRun: offer().state }).game.inventory.supplyRun;
  loaded.refresh(start);
  assert.equal(loaded.availableStep(start), undefined);
  assert.equal(loaded.opened(start), false);
  assert.equal(loaded.claimFree(current(), start), false);
  assert.equal(loaded.state!.index, 0);
});

test('the two paid steps quote distinct offer-only products at their authored prices', async () => {
  const { f, offer } = fixture();
  const paid = offer().state!.rules.steps.filter(s => s.claim === 'iap').map(s => s.sku);
  const products = supplyRunProducts(f.game), shop = gemProducts(f.game);
  assert.deepEqual(paid, [firstSku, secondSku]);
  assert.deepEqual(products.map(p => p.productId), paid);
  assert(products.every(p => p.consumable && p.requiresContext && p.skuGroup === 'sandwich_offer'));
  assert(shop.every(p => !paid.includes(p.productId)));
  const checkout = debugCheckout([...shop, ...products]);
  const prices = (await checkout.prices()).filter(p => paid.includes(p.productId));
  assert.deepEqual(prices.map(p => [p.productId, p.priceLabel]), [[firstSku, '$1.99'], [secondSku, '$4.99']]);
  await assert.rejects(checkout.buy(firstSku), /Unknown store product/);
});

test('free, earned videos and verified packs advance one row at a time across relaunch and save failure', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: start });
  t.mock.method(Math, 'random', () => 0.25);
  const { f, offer, current } = fixture();
  const free = current();
  assert(!offer().claimFree({ ...free, step: 'first_delivery' }, start));
  offer().seen(); offer().seen();
  assert(offer().opened());
  assert(offer().claimFree(free));
  assert(!offer().claimFree(free));
  const first = current();
  assert(!offer().claimFree(first));
  const ads = ticketedRewardedAds(f.game, () => ({ isReady: () => true, show: async () => 'dismissed' }));
  assert.equal(await ads.show('sandwich-offer', first), 'dismissed');
  assert.equal(f.game.data.adTickets.toIntegerString(), '3');
  assert.equal(current().watched, 0);
  f.controls.failingSave = true;
  assert.throws(() => offer().watch(first, 'a'), /quota/);
  assert.deepEqual(current(), first);
  assert.equal(f.game.data.cash.toIntegerString(), '0');
  f.controls.failingSave = false;
  assert(offer().watch(first, 'a'));
  f.reload();
  assert(offer().watch(first, 'a'));
  assert(!offer().watch(first, 'stale'));
  assert.equal(f.game.data.cash.toIntegerString(), '100');
  assert.equal(current().step, 'packing_bonus');
  assert(offer().claimFree(current()));
  const paid = current(), pack = supplyRunProducts(f.game)[0];
  assert(!offer().claimFree(paid));
  const order = offer().reserve(paid, pack.productId, 'player');
  await assert.rejects(pack.grant('unbound', true), /Missing Special Delivery checkout/);
  await gemProducts(f.game)[0].grant('shop', true);
  assert.equal(f.game.data.gems.toIntegerString(), '110');
  assert.deepEqual(current(), paid);
  await assert.rejects(pack.grant('unbound', true, 'unknown'), /Unknown supply run checkout/);
  f.controls.failingSave = true;
  await assert.rejects(pack.grant('offer', true, order), /quota/);
  f.controls.failingSave = false;
  assert.deepEqual(current(), paid);
  await pack.grant('offer', true, order);
  await supplyRunProducts(f.reload())[0].grant('offer', true, order);
  assert.equal(f.game.data.gems.toIntegerString(), '260');
  assert.deepEqual(offer().state!.notices.at(-1)?.reward, { kind: 'gems', amount: '150' });
  assert.equal(current().step, 'first_delivery');
  assert(offer().claimFree(current()));
  assert(offer().watch(current(), 'c'));
  assert(offer().claimFree(current()));
  assert(offer().watch(current(), 'd'));
  assert.equal(f.game.data.gems.toIntegerString(), '325'); // 260 + 15 free + 50 for the ad.
  assert(offer().claimFree(current()));
  const bigPack = supplyRunProducts(f.game)[1], nextOrder = offer().reserve(current(), bigPack.productId, 'player');
  f.controls.failingSave = true;
  await assert.rejects(bigPack.grant('big-pack', true, nextOrder), /quota/);
  assert.equal(f.game.data.gems.toIntegerString(), '325');
  f.controls.failingSave = false;
  await bigPack.grant('big-pack', true, nextOrder);
  await supplyRunProducts(f.reload())[1].grant('big-pack', true, nextOrder);
  assert.equal(f.game.data.gems.toIntegerString(), '625');
  assert.deepEqual(offer().state!.notices.at(-1)?.reward, { kind: 'gems', amount: '300' });
  assert(offer().claimFree(current()));
  assert.equal(f.game.data.cash.toIntegerString(), '1400');
  assert(offer().claimFree(current()));
  const state = offer().state!;
  assert.equal(currentStep(state, start), undefined);
  assert.equal(state.notices.at(-1)?.cards?.length, 6);
  assert.equal(f.persisted().supplyRun.notices.length, 12);
  for (const n of state.notices) offer().dismiss(n.id);
  assert.equal(f.reload().inventory.supplyRun.state!.notices.length, 0);
  const events = f.events('sandwich_offer');
  for (const [action, count] of [['shown', 1], ['opened', 1], ['ad_watched', 3], ['step_claimed', 12], ['completed', 1]] as const)
    assert.equal(events.filter(e => e.params.action === action).length, count, action);
  const claims = events.filter(e => e.params.action === 'step_claimed');
  assert.deepEqual(claims.map(e => e.params.step_index), [1,2,3,4,5,6,7,8,9,10,11,12]);
  assert.equal(claims[3].params.transaction_id, 'offer');
  assert.deepEqual(claims.filter(e => e.params.claim_type === 'iap').map(e => [e.params.sku, e.params.transaction_id]),
    [[firstSku, 'offer'], [secondSku, 'big-pack']]);
  assert.deepEqual([3, 7, 9, 10].map(i => claims[i].params.reward_amount), ['150', '50', '300', '700']);
  for (const event of events.filter(e => e.params.action === 'ad_watched')) {
    assert.equal(event.params.ads_watched, 1);
    assert.equal(event.params.ads_required, 1);
  }
});

test('a step configured for multiple ads persists partial progress and pays once at its threshold', () => {
  const state = structuredClone(fixture().offer().state!);
  state.index = 1;
  const step = state.rules.steps[state.index];
  assert(step.claim === 'ad');
  step.videos = 2;
  const f = analyticsFixture({ ...saved, supplyRun: state });
  const first = { start, step: step.id, watched: 0 };
  assert(f.game.inventory.supplyRun.watch(first, 'a', start));
  const run = f.reload().inventory.supplyRun;
  assert.equal(run.watched(run.state!), 1);
  assert.equal(f.game.data.cash.toIntegerString(), '0');
  assert(run.watch(first, 'a', start));
  assert(!run.watch(first, 'stale', start));
  const second = { ...first, watched: 1 };
  assert(run.watch(second, 'b', start));
  assert(run.watch(second, 'b', start));
  assert.equal(f.game.data.cash.toIntegerString(), '100');
  assert.equal(run.availableStep(start)?.id, 'packing_bonus');
});

test('absolute deadlines, expired payments and weekly resets survive missed weeks, time zones and offline reload', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: start });
  const { f, offer, current, reachCheckout } = fixture();
  reachCheckout();
  const pack = supplyRunProducts(f.game)[0], target = current(), order = offer().reserve(target, pack.productId, 'player');
  const end = Date.parse('2026-11-04T03:00:00+09:00');
  assert.equal(end, start + 4 * day);
  assert(currentStep(offer().state, end - 1));
  assert(!currentStep(offer().state, end));
  t.mock.timers.setTime(end);
  f.reload();
  offer().refresh(end);
  offer().refresh(end);
  assert(!offer().claimFree(target, end));
  assert(!currentStep(offer().state, start));
  assert.equal(f.events('sandwich_offer').filter(e => e.params.action === 'expired').length, 1);
  offer().refresh(start + 7 * day);
  assert.equal(current().step, 'departure');
  t.mock.timers.setTime(start + 7 * day);
  await supplyRunProducts(f.game)[0].grant('late', true, order);
  await supplyRunProducts(f.game)[0].grant('late', true, order);
  const late = f.events('sandwich_offer').filter(e => e.params.action === 'pack_recovered');
  assert.equal(late.length, 1);
  assert.equal(late[0].params.run_start, start);
  assert.equal(late[0].params.transaction_id, 'late');
  assert.equal(current().step, 'departure');
  assert.equal(f.game.data.gems.toIntegerString(), '160');
  assert.equal(offer().state!.notices.at(-1)?.id, 'late');
  offer().refresh(start + 26 * day); // Fourth weekly window is already over.
  assert(!currentStep(offer().state, start + 26 * day));
  offer().refresh(start + 29 * day);
  assert.equal(offer().state!.start, start + 28 * day);
  assert.equal(offer().state!.endsAt, start + 32 * day);
  assert.throws(() => readSupplyRun({ ...offer().state, index: 99 }), /Invalid saved supply run/);
  assert.equal(analyticsFixture({}, false).game.inventory.supplyRun.state, undefined);
});

for (const platform of ['ios', 'android'] as const) test(platform + ' recovers an interrupted checkout only after validation, independently of shop receipts', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: start });
  const { f, offer, current, reachCheckout } = fixture();
  reachCheckout();
  let online = false, finished = 0, purchases = 0;
  let open: StorePurchase[] = [];
  const adapter: StoreAdapter = {
    platform, async products() { return []; },
    async purchase(productId, accountToken, contextId) {
      purchases++;
      const p = { productId, accountToken, contextId: platform === 'android' ? contextId : undefined,
        platform, proof: 'token', orderId: '123', pending: false, receipt: 'signed' };
      open = [p];
      return p;
    },
    async unfinished() { return open; }, async onUpdate() { return () => {}; },
    async finish() { finished++; },
  };
  let attributed = false;
  const attribution: AttributionPort = { ...noopAttribution, logPurchase(report) {
    assert.equal(report.productId, firstSku);
    assert.equal(report.skuGroup, 'sandwich_offer');
    attributed = true;
  } };
  const billing = () => new StoreBilling(adapter, { async validate(purchase) {
    if (!online) throw Error('offline');
    assert.equal(purchase.productId, firstSku);
    return { transactionId: 'verified', test: true };
  } }, 'player', attribution, [...gemProducts(f.game), ...supplyRunProducts(f.game)]);
  const sku = supplyRunProducts(f.game)[0].productId, target = current();
  await assert.rejects(billing().buy(sku, true, (old, owner) => offer().reserve(target, sku, owner!, old)), /offline/);
  assert.equal(current().step, target.step);
  assert.equal(finished, 0);
  f.reload();
  online = true;
  open[0] = { ...open[0], pending: true };
  await billing().recover();
  assert.equal(finished, 0);
  open[0] = { ...open[0], pending: false };
  await billing().restore();
  await billing().recover();
  assert.equal(purchases, 1);
  assert(attributed);
  assert.equal(finished, 2);
  assert.equal(f.game.data.gems.toIntegerString(), '160');
  assert.equal(current().step, 'first_delivery');
});

test('a checkout saved with a shared shop SKU can still recover its original reward once', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: start });
  const { offer } = fixture();
  const old = structuredClone(offer().state!);
  old.rules.version = 5;
  old.index = 3;
  old.ads = ['one-ad'];
  const sku = 'com.rockbite.getthemout.gems_100';
  old.rules.steps[3] = { id: 'gem_pouch', claim: 'iap', sku, bonusGems: '50' };
  const f = analyticsFixture({ ...saved, supplyRun: old });
  const order = f.game.inventory.supplyRun.reserve({ start, step: 'gem_pouch', watched: 0 }, sku, 'player', undefined, start);
  const shop = gemProducts(f.reload())[0];
  await shop.grant('old-checkout', true, order);
  await shop.grant('old-checkout', true, order);
  assert.equal(f.game.data.gems.toIntegerString(), '150');
  assert.equal(f.game.inventory.supplyRun.availableStep(start)?.id, 'first_delivery');
  assert.equal(shop.contextOwner!(order), 'player');
});


test('an active run keeps the balance it opened with until the next weekly window', t => {
  t.mock.timers.enable({ apis: ['Date'], now: start });
  const { offer, current } = fixture();
  const pinned = structuredClone(offer().state!);
  const step = pinned.rules.steps[0];
  assert(step.claim === 'free');
  step.reward = { kind: 'gems', amount: '17' };
  pinned.rules.version = 1;
  const oldSteps = ['departure', 'crew_pay', 'gem_pouch', 'first_delivery', 'overtime', 'gem_case', 'last_delivery'];
  pinned.rules.steps = pinned.rules.steps.filter(item => oldSteps.includes(item.id));
  const loaded = analyticsFixture({ ...saved, supplyRun: pinned });
  const old = loaded.game.inventory.supplyRun;
  assert(old.claimFree(current(), start));
  assert.equal(loaded.game.data.gems.toIntegerString(), '17');
  assert.equal(old.state!.rules.steps.length, 7);
  old.refresh(start + 7 * day);
  assert.equal(old.state!.rules.steps.length, 12);
  assert.equal(old.state!.rules.version, offer().state!.rules.version);
});

test('the dedicated final pack grants 300 gems through expiry and the shop pack grants its own amount', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: start });
  const { offer } = fixture();
  const state = structuredClone(offer().state!);
  state.index = 9;
  state.ads = ['a', 'c', 'd'];
  const f = analyticsFixture({ ...saved, supplyRun: state });
  const run = f.game.inventory.supplyRun, pack = supplyRunProducts(f.game)[1];
  const order = run.reserve({ start, step: 'gem_case', watched: 0 }, pack.productId, 'player');
  t.mock.timers.setTime(start + 7 * day);
  run.refresh();
  const recoveredPack = supplyRunProducts(f.reload())[1];
  await recoveredPack.grant('late-case', true, order);
  await recoveredPack.grant('late-case', true, order);
  const nextRun = f.game.inventory.supplyRun.state!;
  assert.equal(nextRun.index, 0);
  assert.deepEqual(nextRun.notices.map(n => n.reward), [{ kind: 'gems', amount: '300' }]);
  assert.equal(f.events('sandwich_offer').find(e => e.params.action === 'pack_recovered')?.params.reward_amount, '300');
  assert.equal(f.game.data.gems.toIntegerString(), '300');
  await gemProducts(f.game)[1].grant('ordinary', true);
  assert.equal(f.game.data.gems.toIntegerString(), '555');
  await recoveredPack.grant('second-store-charge', true, order);
  await recoveredPack.grant('second-store-charge', true, order);
  assert.equal(f.game.data.gems.toIntegerString(), '855');
  assert.equal(f.game.inventory.supplyRun.state!.orders[order].receipt, 'late-case');
});

test('an unresolved checkout stays bound across relaunch', t => {
  t.mock.timers.enable({ apis: ['Date'], now: start });
  const { f, offer, current, reachCheckout } = fixture();
  reachCheckout();
  const target = current(), sku = supplyRunProducts(f.game)[0].productId;
  const context = offer().reserve(target, sku, 'player');
  offer().waiting(context);
  f.reload();
  assert.throws(() => offer().reserve(target, sku, 'player'), /Waiting/);
  assert.equal(offer().reserve(target, sku, 'player', context), context);
  assert.throws(() => offer().reserve(target, sku, 'other', context));
});


test('production web requires an ad provider while local playtests use the existing simulated video', () => {
  assert.equal(webVideoProvider('sandwich-offer', false), undefined);
  assert.equal(webVideoProvider('sandwich-offer', true), webRewardedAds);
  const live = { isReady: () => false, show: async () => 'unavailable' as const };
  assert.equal(webVideoProvider('sandwich-offer', false, live), live);
});

test('a capped box saves the actual cash payout for its opening across reload', t => {
  t.mock.timers.enable({ apis: ['Date'], now: start });
  const { f, offer } = fixture();
  const state = offer().state!;
  const managers = Object.fromEntries(managerRoster.filter(m => !m.eventExclusive && !m.premiumExclusive)
    .map(m => [m.id, { level: f.game.managerCard(m.id).maxLevel, cards: 0 }]));
  const rules = { ...state.rules, steps: [state.rules.steps.at(-1)!] };
  const loaded = analyticsFixture({ ...saved, managers, supplyRun: { ...state, rules } });
  const supply = loaded.game.inventory.supplyRun;
  assert(supply.claimFree({ start, step: 'last_delivery', watched: 0 }));
  const amount = loaded.game.data.cash.toIntegerString();
  assert.notEqual(amount, '0');
  const reopened = loaded.reload().inventory.supplyRun;
  const notice = reopened.state!.notices[0];
  assert.deepEqual(notice.cards, []);
  const payout = reopened.boxPayout(notice);
  assert.deepEqual(payout.cards, []);
  assert.equal(payout.cash.toIntegerString(), amount);
  reopened.dismiss(notice.id);
  assert.equal(loaded.game.data.cash.toIntegerString(), amount);
  assert.equal(reopened.state!.notices.length, 0);
  const older = reopened.boxPayout({ id: 'old-box', reward: {kind: 'box', size: 'small'}, cards: ['rail-conductor'] });
  assert.deepEqual(older.cards, []);
  assert(older.cash.compareToNumber(0) > 0);
});
