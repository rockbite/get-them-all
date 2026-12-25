import assert from 'node:assert/strict';
import { register } from 'node:module';
import test, { type TestContext } from 'node:test';
import { Container, EventBoundary, FederatedPointerEvent, FillGradient, Sprite, Texture, updateRenderGroupTransforms } from 'pixi.js';
import 'pixi.js/events';
import balance from '../../backend/lte/balances/idle-outpost-b3/2/balance.json';
import type { LteOfferAnalytics } from '../../src/analytics/LteAnalytics';
import type { LteOfferRef } from '../../src/analytics/PurchaseAnalytics';
import { BigNumber } from '../../src/game-data/BigNumber';
import type { EventEconomy } from '../../src/lte/economy/EventEconomy';
import { EventOffers, type OfferSummary } from '../../src/lte/economy/EventOffers';
import type { BoxOpening } from '../../src/lte/economy/EventReadModel';
import type { EventOfferStore } from '../../src/platform/billing/EventOfferStore';
import type { StoreProduct } from '../../src/platform/billing/StoreAdapter';
import type { HudKit } from '../../src/ui/HudKit';
import { EventOfferHud } from '../../src/ui/lte/EventOfferHud';
import { LteRuntime } from '../../vendor/lte-runner/src/runtime';

async function setup(t: TestContext) {
  // Vite's portrait import is just a URL. The test uses real Pixi input without loading the image.
  register('data:text/javascript,' + encodeURIComponent(`
    export function load(url, context, nextLoad) {
      return url.endsWith('.webp?url')
        ? { format: 'module', shortCircuit: true, source: 'export default import.meta.url' }
        : nextLoad(url, context);
    }
  `), import.meta.url);
  const { EventOfferPage } = await import('../../src/ui/lte/EventOfferPage');
  Object.assign(globalThis, { window: new EventTarget(), document: new EventTarget(), matchMedia: () => ({ matches: true }) });
  t.mock.method(FillGradient.prototype, 'buildGradient', function (this: FillGradient) { this.texture = Texture.WHITE; });
  const sprite = (parent: Container) => parent.addChild(new Sprite(Texture.WHITE));
  const kit = {
    panel: sprite, icon: sprite, rule: sprite, art: sprite, decal: sprite, aspect: () => 1, setIcon() {}, texture: () => Texture.WHITE,
    label(parent: Container, text: string) { return Object.assign(sprite(parent), { text, label: text, style: {} }); },
    dialogButton(parent: Container) { return { face: parent.addChild(new Container()), color: 0xffffff, press() {} }; },
  } as unknown as HudKit;
  const stage = new Container({ isRenderGroup: true, eventMode: 'passive' });
  const boundary = new EventBoundary(stage);
  function tap(button: Container) {
    updateRenderGroupTransforms(stage.renderGroup!);
    const center = button.toGlobal({ x: 30, y: 20 });
    assert.equal(boundary.hitTest(center.x, center.y), button);
    for (const type of ['pointerdown', 'pointerup']) {
      const event = new FederatedPointerEvent(boundary);
      Object.assign(event, { type, button: 0, pointerId: 1, isPrimary: true, pointerType: 'touch' });
      event.global.copyFrom(center);
      boundary.mapEvent(event);
    }
  }
  const available: [string, string?][] = [], shown: [string, string?][] = [], payments: string[] = [];
  const analytics: LteOfferAnalytics = {
    offerAvailable: (offer, sku) => available.push([offer.id, sku]),
    offerShown: (offer, sku) => shown.push([offer.id, sku]),
    offerRef: id => ({ offer_id: id, offer_instance_id: 'period-' + id }),
    gemOfferTap: offer => payments.push('tap-' + offer.id),
    gemOfferPurchased: offer => payments.push('purchase-' + offer.id),
  };
  return { EventOfferPage, kit, stage, tap, analytics, available, shown, payments };
}

test('a tap checks out the displayed closing tier, shows its rewards and leaves its claimed card on reopening', async t => {
  const { EventOfferPage, kit, stage, tap, analytics, available, shown } = await setup(t);
  const end = 86_400_000;
  let now = end - 600_000;
  const clock = () => now;
  const offers = new EventOffers(new LteRuntime(balance), clock, () => end);
  const economy = {
    closingOfferColumns: () => offers.closingOfferColumns(),
    contextualOffers: () => offers.list().filter(offer => offer.closing), closingOffersEnd: () => offers.closingOffersEnd(),
    content: { managers: new Map(), balance, venue: { stations: [] } },
  } as unknown as EventEconomy;
  const prices = new Map(['4.99', '9.99', '27.99'].map((price, index) => [
    'closing-' + (index + 1), { productId: 'tier-' + price, priceLabel: '€' + price, currency: 'EUR', price: Number(price) },
  ]));
  const purchases: [string, StoreProduct][] = [];
  const store = {
    refreshPrices() {},
    quote(_economy: EventEconomy, offer: OfferSummary) { return prices.get(offer.id); },
    async buy(_economy: EventEconomy, id: string, quote: StoreProduct, ref?: LteOfferRef) {
      assert.deepEqual(ref, analytics.offerRef(id));
      purchases.push([id, quote]);
      assert.ok(offers.reserve(id, quote.productId, 'context'));
      return offers.fulfill(id, quote.productId, 'context', 'transaction');
    },
  } as unknown as EventOfferStore;
  const revealed: BoxOpening[] = [];
  const page = new EventOfferPage(kit, economy, clock, () => assert.fail('opened the shop'), box => {
    assert.equal(page.open, false, 'the sale closes before revealing the purchase');
    revealed.push(box);
  }, store, analytics);
  const hud = new EventOfferHud(kit, economy, page, clock, false, store, analytics);
  stage.addChild(hud.root, page.root);
  t.after(() => { hud.destroy(); page.destroy(); stage.destroy(); });
  const update = () => page.update(520, 0, 0);
  const button = (id: string) => page.root.getChildByLabel('purchase-' + id, true)!;
  const third = prices.get('closing-3')!;
  prices.delete('closing-3');
  let blocked = true;
  analytics.canObserveOffers = () => !blocked;
  hud.refresh(true);
  assert.deepEqual(available, []);
  blocked = false;
  now += 250;
  hud.refresh(true);
  assert.deepEqual(available, [['closing-1', 'tier-4.99'], ['closing-2', 'tier-9.99']]);
  assert.deepEqual(shown, [], 'a shared sale tile is not an impression of the price panels');
  page.showClosing();
  stage.renderable = false;
  update();
  assert.deepEqual(shown, []);
  stage.renderable = true;
  blocked = true;
  update();
  assert.deepEqual(shown, []);
  blocked = false;
  update();
  assert.deepEqual(shown, available);
  update();
  assert.deepEqual(shown, available, 'clearing the blocker consumes each pending impression once');
  prices.set('closing-3', third);
  now += 500;
  update();
  assert.deepEqual(shown.at(-1), ['closing-3', third.productId]);
  for (const [id, quote] of prices) {
    assert.ok(button(id).visible);
    assert.ok(button(id).accessibleTitle?.includes(quote.priceLabel));
  }

  const middle = button('closing-2');
  // A background price refresh must not replace the quote already shown on this button.
  const displayedQuote = prices.get('closing-2')!;
  prices.set('closing-2', { ...displayedQuote, priceLabel: '€10.99', price: 10.99 });
  tap(middle);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(purchases, [['closing-2', displayedQuote]]);
  assert.deepEqual(revealed.map(box => box.boxId), ['pack-closing-2']);

  shown.length = 0;
  page.showClosing();
  update();
  assert.deepEqual(shown, [['closing-1', 'tier-4.99'], ['closing-3', third.productId]]);
  assert.ok(page.root.getChildByLabel('closing-2', true)?.getChildByLabel('Claimed', true));
  assert.equal(button('closing-2').visible, false);
  assert.ok(button('closing-1').visible && button('closing-3').visible);
  now = end;
  update();
  assert.equal(page.open, false);
  page.showClosing();
  assert.equal(page.open, false);
});

test('a contextual gem pack records priced exposure and affordable taps, then only a committed receipt', async t => {
  const { EventOfferPage, kit, stage, tap, analytics, available, shown, payments } = await setup(t);
  const raw = structuredClone(balance), promo = raw.monetization.promos[0];
  promo.purchaseCurrencyType = 1;
  promo.currencyCost = '50';
  const clock = () => 1000;
  const offers = new EventOffers(new LteRuntime(raw), clock, () => 72 * 3600000);
  const gems = new BigNumber('10');
  let redirects = 0, accepted = false;
  const economy = {
    contextualOffers: () => offers.list(), closingOffersEnd: () => offers.closingOffersEnd(),
    offerDetail: (id: string) => offers.detail(id), markOfferSeen: (id: string) => offers.seen(id),
    buyContextualOffer: (id: string) => offers.buy(id, () => accepted),
    content: { managers: new Map(), balance: raw, venue: { stations: [] }, skin: { name: 'Test' } },
    model: { wallets: { gems, blueCash: new BigNumber() }, managers: [], stations: [] },
  } as unknown as EventEconomy;
  const page = new EventOfferPage(kit, economy, clock, () => redirects++, () => {}, undefined, analytics);
  const hud = new EventOfferHud(kit, economy, page, clock, false, undefined, analytics);
  stage.addChild(hud.root, page.root);
  t.after(() => { hud.destroy(); page.destroy(); stage.destroy(); });
  const update = () => page.update(740, 0, 0);
  const buy = () => tap(page.root.getChildByLabel('purchase', true)!);
  hud.refresh(true);
  assert.deepEqual(available, [[promo.id, undefined]]);
  assert.equal(page.open, true);
  assert.deepEqual(shown, []);
  update();
  assert.deepEqual(shown, available);
  buy();
  assert.equal(redirects, 1);
  assert.deepEqual(payments, []);
  gems.setString('50');
  page.show(promo.id);
  update();
  buy();
  assert.deepEqual(payments, ['tap-' + promo.id]);
  accepted = true;
  buy();
  assert.deepEqual(payments, ['tap-' + promo.id, 'tap-' + promo.id, 'purchase-' + promo.id]);
  assert.equal(page.open, false);
});
