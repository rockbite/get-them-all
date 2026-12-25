import assert from 'node:assert/strict';
import test from 'node:test';
import { Container, EventBoundary, FederatedPointerEvent, FillGradient, Sprite, Texture } from 'pixi.js';
import 'pixi.js/events';
import type { EventEconomy } from '../../src/lte/economy/EventEconomy';
import type { HudKit } from '../../src/ui/HudKit';
import type { EventOfferPage } from '../../src/ui/lte/EventOfferPage';
import { EventOfferHud } from '../../src/ui/lte/EventOfferHud';
import raw from '../../backend/lte/balances/idle-outpost-b3/2/balance.json';
import { loadLteBalance, LteRuntime } from '../../vendor/lte-runner/src/runtime';
import { EventOffers } from '../../src/lte/economy/EventOffers';
import { eventOfferStoreQuote, eventOfferTiers, eventProductId } from '../../src/platform/billing/EventOfferProducts';

const hour = 3600_000;

test('Outpost tracks advance on station thresholds, timeout and checkout, including a late receipt', () => {
  const b = loadLteBalance(raw), runtime = new LteRuntime(b);
  let now = 0;
  const end = 72 * hour, clock = () => now;
  let offers = new EventOffers(runtime, clock, () => end);
  assert.deepEqual(offers.list().map(p => p.id), ['track-1-1']);
  assert.equal(offers.reserve('track-1-1', 'product', 'receipt-context'), 'receipt-context');
  const preview = offers.detail('track-1-1')!;
  assert.deepEqual(preview.rewards.map(row => [row.kind, row.id, row.amount.toIntegerString()]), [
    ['blue-cash', undefined, '1500'], ['manager-card', 'currency', '25'], ['manager-card', 'global1', '25'],
  ]);
  offers.station('station-1', 1, 70);
  assert.equal(offers.detail('track-1-2'), null);
  offers.station('station-1', 70, 71);
  assert.deepEqual(offers.list().map(p => p.id), ['track-1-2']);
  assert.ok(offers.fulfill('track-1-1', 'product', 'receipt-context', 'order-1'));
  assert.equal(runtime.softCurrency.toFixed(), '1500');
  assert.equal(offers.fulfill('track-1-1', 'product', 'receipt-context', 'order-1'), null);
  assert.deepEqual(offers.list().map(p => p.id), ['track-1-2']);

  now = 49 * hour;
  offers = new EventOffers(runtime, clock, () => end, offers.state, true);
  assert.deepEqual(offers.list().map(p => p.id), ['track-1-3', 'closing-1', 'closing-2', 'closing-3']);
  assert.equal(offers.detail('track-1-3')?.expiresAtMs, 60 * hour);
  now += hour;
  offers.station('station-2', 250, 260);
  assert.equal(offers.detail('track-1-3')?.expiresAtMs, 61 * hour);
  assert.ok(offers.buy('track-1-3', () => false));
  assert.equal(offers.detail('track-1-4')?.expiresAtMs, 61 * hour);
  assert.ok(offers.buy('closing-1', () => false));
  assert.equal(offers.detail('closing-1'), null);
  assert.ok(offers.detail('closing-2'));
  now = end;
  assert.deepEqual(offers.list(), []);
});

test('fresh late arrivals see the opening pack and all three closing options until the event ends', () => {
  const runtime = new LteRuntime(raw), end = 72 * hour;
  const offers = new EventOffers(runtime, () => end - hour / 2, () => end);
  assert.deepEqual(offers.list().map(p => [p.id, p.expiresAtMs]), [
    ['track-1-1', end], ['closing-1', end], ['closing-2', end], ['closing-3', end],
  ]);
});

test('each Outpost offer resolves an existing Android product for its exact purchase reference', () => {
  const b = loadLteBalance(raw);
  const products = eventOfferTiers.map(cents => ({
    productId: eventProductId(cents), priceLabel: String(cents), price: cents / 100, currency: 'USD',
  }));
  const tiers = [1499, 299, 499, 299, 299, 499, 699, 499, 999, 1499, 999, 4999, 999, 1999, 1499, 999, 2799, 499, 999, 2799];
  assert.equal(b.monetization.promos.length, tiers.length);
  for (const [index, promo] of b.monetization.promos.entries()) {
    assert.equal(eventOfferStoreQuote(b.id, promo.purchaseReferenceName, 'android', products)?.productId, eventProductId(tiers[index]));
    assert.equal(eventOfferStoreQuote('tpb-b2', promo.purchaseReferenceName, 'android', products), null);
  }
});


test('Outpost auto-opens only the first pack and groups the last-day sale alongside all three tracks', t => {
  t.mock.method(FillGradient.prototype, 'buildGradient', function (this: FillGradient) { this.texture = Texture.WHITE; });
  Object.assign(globalThis, {window: new EventTarget(), document: new EventTarget()});
  const runtime = new LteRuntime(raw);
  let now = 1;
  const clock = () => now, end = () => 72 * hour;
  let offers = new EventOffers(runtime, clock, end);
  const economy = {
    content: {balance: runtime.balance, venue: {stations: []}, managers: new Map()},
    contextualOffers: () => offers.list(),
    closingOffersEnd: () => offers.closingOffersEnd(),
  } as unknown as EventEconomy;
  const shown: string[] = [];
  const page = {
    show(id: string) { shown.push(id); offers.seen(id); },
    showClosing() { shown.push('sale'); },
  } as EventOfferPage;
  const sprite = (parent: Container) => parent.addChild(new Sprite(Texture.WHITE));
  const kit = { panel: sprite, icon: sprite, label: (parent: Container) => Object.assign(sprite(parent), { text: '', style: {} }), decal: sprite, aspect: () => 1, setIcon() {}, texture: () => Texture.WHITE } as unknown as HudKit;
  const hud = new EventOfferHud(kit, economy, page, clock, false);
  try {
    hud.refresh(false);
    assert.equal(hud.slotCount, 1);
    assert.deepEqual(shown, []);
    assert.equal(offers.list()[0].purchase, 'unavailable');
    assert.equal(offers.buy('track-1-1', () => true), null);
    now += 300;
    hud.refresh(true);
    assert.deepEqual(shown, ['track-1-1']);

    offers = new EventOffers(runtime, clock, end, offers.state);
    now += 300;
    hud.refresh(true);
    now = 71 * hour;
    hud.refresh(true);
    assert.deepEqual(shown, ['track-1-1']);
    assert.deepEqual(offers.list().map(p => p.id),
      ['track-1-2', 'closing-1', 'closing-2', 'closing-3']);
    assert.equal(hud.slotCount, 2);

    offers.station('station-1', 1, 306);
    now += 300;
    hud.refresh(true);
    assert.equal(hud.slotCount, 4);
    const controls = hud.root.getChildByLabel('hud-input')!;
    assert.deepEqual(controls.children.filter(node => node.visible).map(node => node.label).sort(),
      ['promo-event-sale', 'promo-track-1-2', 'promo-track-2-1', 'promo-track-3-1']);
    const sale = controls.getChildByLabel('promo-event-sale')!;
    const tap = new FederatedPointerEvent(new EventBoundary(hud.root));
    Object.assign(tap, { button: 0, isPrimary: true, pointerId: 1, target: sale });
    sale.emit('pointerdown', tap);
    sale.emit('pointerup', tap);
    assert.deepEqual(shown, ['track-1-1', 'sale']);

    offers = new EventOffers(runtime, clock, end, offers.state, true);
    for (const id of ['closing-1', 'closing-2', 'closing-3']) assert.ok(offers.buy(id, () => false));
    now += 300;
    hud.refresh(true);
    assert.equal(sale.visible, true);
    now = end();
    hud.refresh(true);
    assert.equal(sale.visible, false);
    assert.equal(hud.slotCount, 0);
  } finally {
    hud.destroy();
  }
});
