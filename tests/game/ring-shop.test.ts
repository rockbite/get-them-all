import assert from 'node:assert/strict';
import test from 'node:test';
import { BigNumber } from '../../src/game-data/BigNumber';
import { balance } from '../../src/game/UpgradeCatalog';
import { permanentProfitProduct } from '../../src/platform/billing/PermanentProfitProduct';
import { analyticsFixture } from './analyticsFixture';

test('instant rings charge the displayed gem price and persist the station-scaled reward in the same save', () => {
  const f = analyticsFixture({ levelIndex: 1, gems: '3e1', rings: '0' }, false);
  const shop = f.game.ringShop;
  const quote = shop.instantRings(new BigNumber());
  assert.ok(quote.compareTo(BigNumber.ZERO) > 0);
  assert.equal(shop.buy('instantRings', BigNumber.ZERO), false);
  f.controls.failingSave = true;
  assert.throws(() => shop.buy('instantRings', quote), /quota/);
  assert.equal(f.game.wallet.toSave(), '0');
  assert.equal(f.game.data.gems.toSaveString(), '3e1');
  f.controls.failingSave = false;
  assert.ok(shop.buy('instantRings', quote));
  assert.equal(f.persisted().rings, quote.toSaveString());
  assert.equal(f.persisted().gems, '0');
  assert.equal(shop.buy('instantRings', quote), false);
  assert.ok(f.game.buyStation(0));
  assert.ok(shop.instantRings(new BigNumber()).compareTo(quote) > 0);
  f.game.destroy();
});

test('paid timers extend independently, survive reload, and multiply fares alongside the ad boost until expiry', t => {
  const start = Date.now();
  t.mock.method(Date, 'now', () => start);
  const f = analyticsFixture({ levelIndex: 1, gems: '1e3', incomeBoostUntil: start + 60000 }, false);
  const shop = f.game.ringShop;
  assert.ok(shop.buy('doubleIncome'));
  assert.ok(shop.buy('fivefoldIncome'));
  assert.equal(shop.remaining('doubleIncome'), 1200);
  assert.equal(shop.remaining('fivefoldIncome'), 300);
  assert.equal(f.game.doorIncomeMultiplier, 20);
  assert.equal(f.persisted().gems, '8.85e2');
  f.controls.failingSave = true;
  assert.throws(() => shop.buy('doubleIncome'), /quota/);
  assert.equal(shop.remaining('doubleIncome'), 1200);
  f.controls.failingSave = false;
  assert.ok(shop.buy('doubleIncome'));
  f.game.destroy();
  const restored = f.reload(false);
  assert.equal(restored.ringShop.remaining('doubleIncome'), 2400);
  for (let i = 0; i < 4; i++) assert.ok(restored.ringShop.buy('doubleIncome'));
  const gems = restored.data.gems.toSaveString();
  assert.equal(restored.ringShop.buy('doubleIncome'), false);
  assert.equal(restored.data.gems.toSaveString(), gems);
  assert.equal(restored.ringShop.multiplier(start + 60000), 10);
  assert.equal(restored.ringShop.multiplier(start + 300000), 2);
  assert.equal(restored.ringShop.multiplier(start + 7200000), 1);
  restored.destroy();
});

test('permanent profit is granted once, survives a reload and stacks with every timed boost', () => {
  const f = analyticsFixture({ levelIndex: 1, gems: '1e3', incomeBoostUntil: Date.now() + 60000 }, false);
  const shop = f.game.ringShop;
  f.controls.failingSave = true;
  assert.throws(() => shop.grantPermanentProfit('store-1'), /quota/);
  assert.equal(shop.permanentMultiplier, 1);
  f.controls.failingSave = false;
  shop.grantPermanentProfit('store-1');
  shop.grantPermanentProfit('store-1');
  assert.equal(f.persisted().permanentProfitReceipt, 'store-1');
  assert.ok(shop.buy('doubleIncome'));
  assert.ok(shop.buy('fivefoldIncome'));
  assert.equal(f.game.doorIncomeMultiplier, 40);
  f.game.destroy();
  const restored = f.reload(false);
  assert.equal(restored.ringShop.multiplier(Date.now() + 86400000), 2);
  restored.destroy();
});

test('permanent profit doubles newly accrued offline rings and preserves an existing claim', t => {
  let now = 100_000_000;
  t.mock.method(Date, 'now', () => now);
  const f = analyticsFixture({ savedAt: now - 3600_000 }, false);
  const original = new BigNumber().set(f.game.away.report!.rings);
  f.game.ringShop.grantPermanentProfit('verified');
  f.game.destroy();
  now += 3600_000;
  const next = f.reload(false);
  const control = analyticsFixture({ savedAt: now - 7200_000 }, false);
  const increment = new BigNumber().set(control.game.away.report!.rings).sub(original);
  const expected = increment.mul(new BigNumber('2')).add(original);
  assert.equal(next.away.report!.rings.compareTo(expected), 0);
  assert.equal(next.away.report!.cash!.compareTo(control.game.away.report!.cash!), 0);
  control.game.destroy();
  next.destroy();
});

test('premium profit survives switching off the finish and stacks with the independent 2× product', () => {
  const f = analyticsFixture({ levelIndex: 2 }, false);
  const game = f.game;
  const product = permanentProfitProduct(game.ringShop);
  game.grantStarterPack('premium', true);
  game.data.goldenDoorEnabled = false;
  assert.equal(product.owned?.(), false);
  assert.equal(game.doorIncomeMultiplier, 2);
  const wait = game.secondsToNextPurchase();
  assert.ok(Number.isFinite(wait) && wait > 0);
  game.previewBalloonOffer();
  const seconds = new BigNumber().set(balance.balloonIdleIncomeSeconds * balance.balloonIdleIncomeFraction);
  const expectedBalloon = (factor: string) => game.run.productionPerSecond(new BigNumber()).mul(new BigNumber(factor)).mul(seconds).round();
  assert.ok(game.balloonOfferRings!.equals(expectedBalloon('2')));
  game.ringShop.grantPermanentProfit('double');
  assert.equal(product.owned?.(), true);
  assert.equal(game.doorIncomeMultiplier, 4);
  assert.ok(Math.abs(wait - 2 * game.secondsToNextPurchase()) < 1e-6);
  assert.ok(game.openBalloonOffer(game.balloonOfferUntil)!.equals(expectedBalloon('4')));
  game.destroy();
  const restored = f.reload(false);
  assert.equal(restored.data.goldenDoorEnabled, false);
  assert.equal(restored.ringShop.permanentMultiplier, 4);
  assert.equal(permanentProfitProduct(restored.ringShop).owned?.(), true);
  restored.destroy();
});

test('premium profit doubles new offline rings while preserving banked rings and manager cash', t => {
  const now = 100_000_000;
  t.mock.method(Date, 'now', () => now);
  const banked = new BigNumber('900');
  const save = { savedAt: now - 3600_000, offlineOffer: { id: 'old-offer', seconds: 60, capSeconds: 7200,
    rings: banked.toSaveString(), cash: '1e0' } };
  const control = analyticsFixture(save, false);
  const expected = new BigNumber().set(control.game.away.report!.rings).sub(banked).mul(new BigNumber('2')).add(banked);
  const cash = control.game.away.report!.cash!;
  control.game.destroy();
  const premium = analyticsFixture({ ...save, premiumStarterReceipt: 'premium', goldenDoorEnabled: false }, false);
  assert.ok(premium.game.away.report!.rings.equals(expected));
  assert.ok(premium.game.away.report!.cash!.equals(cash));
  premium.game.destroy();
});
