import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { LteRuntime, loadLteBalance } from '../../vendor/lte-runner/src/runtime';
import b1 from '../../backend/lte/balances/tpb-b1/1/balance.json';
import b2 from '../../backend/lte/balances/tpb-b2/1/balance.json';
import b3 from '../../backend/lte/balances/tpb-b3/1/balance.json';
import { EventEconomy, type EventEconomySave } from '../../src/lte/economy/EventEconomy';
import { opening } from '../../src/lte/economy/boxOpening';
import { EventOffers } from '../../src/lte/economy/EventOffers';
import { recoverPromoCards } from '../../src/lte/content/recoverPromoCards';
import type { EventContent } from '../../src/lte/content/types';
import { BigNumber } from '../../src/game-data/BigNumber';
import { Decimal } from '../../src/lte/economy/EventAmounts';

test('pinned B1 promo crates grant exactly five cards for each corresponding station', () => {
  const sha256 = createHash('sha256')
    .update(readFileSync(new URL('../../backend/lte/balances/tpb-b1/1/balance.json', import.meta.url)))
    .digest('hex');
  const b = recoverPromoCards({ id: 'tpb-b1', version: 1, sha256 }, loadLteBalance(b1));
  const r = new LteRuntime(b);
  for (const p of b.monetization.promos.slice(0, 4)) {
    const { rewards } = r.grantCrate(p.crateId!);
    assert.equal(rewards.length, 4);
    assert.equal(r.getCardCount(p.businessTriggerId!).toFixed(), '5');
  }
});

test('station-triggered offer survives save, expires at event end, and marks a reminder once', () => {
  const b = loadLteBalance(b2),
    p = b.monetization.promos[0];
  const stations = b.businesses
    .filter((x) => b.season.activeBusinessIds.includes(x.active.id))
    .sort((a, b) => a.visualSlot - b.visualSlot);
  p.goalTriggerId = null;
  p.businessTriggerId = stations[0].id;
  p.reminderAfterSeconds = 1;
  let now = 100,
    end = 5000,
    fail = false,
    saved: EventEconomySave | undefined;
  const content = {
    balance: b,
    managers: new Map(),
    venue: { layoutId: 'ferry-terminal', stations: stations.map((s) => ({ businessId: s.id })) },
    stages: [],
  } as unknown as EventContent;
  const make = () =>
    new EventEconomy({
      content,
      saved,
      nowMs: () => now,
      endsAtMs: () => end,
      commit() {
        if (fail) throw Error('disk');
      },
      gems: { gems: new BigNumber('1000'), onChange: () => () => {} },
    });
  let e = make();
  assert.equal(e.offerDetail(p.id), null);
  e.buyStation(stations[0].id, 1);
  const managerId = b.crates
    .find((c) => c.id === p.crateId)!
    .contents.find((c) => c.kind === 'CardCrateItemData')!.assetId!;
  e.runtime.setCharacter(managerId, true, 1);
  const before = e.save(0);
  assert.equal(e.offerDetail(p.id)?.rewards.length, 2);
  assert.deepEqual(e.save(0), before);
  assert.equal(e.buyContextualOffer(p.id), null);
  assert.equal(e.markOfferSeen(p.id), true);
  saved = e.save(0);
  e.dispose();
  e = make();
  assert.equal(e.contextualOffers().find((v) => v.id === p.id)?.presentation, null);
  now += 1000;
  assert.equal(e.contextualOffers().find((v) => v.id === p.id)?.presentation, 'reminder');
  assert.ok(e.markOfferSeen(p.id));
  assert.equal(e.markOfferSeen(p.id), false);
  // A balance-bound positive gem tender exercises the shared-wallet transaction. Shipped B2 is native-only.
  p.purchaseCurrencyType = 1;
  p.currencyCost = '50';
  fail = true;
  assert.throws(() => e.buyContextualOffer(p.id), /disk/);
  assert.equal(e.runtime.hardCurrency.toFixed(), '1000');
  fail = false;
  const detail = e.offerDetail(p.id)!;
  const result = e.buyContextualOffer(p.id)!;
  assert.deepEqual(
    result.rewards.map((r) => [r.kind, r.amount.toSaveString()]).sort(),
    detail.rewards.map((r) => [r.kind, r.amount.toSaveString()]).sort(),
  );
  assert.equal(e.runtime.hardCurrency.toFixed(), '950');
  const guide = e.offerGuide();
  assert.equal(guide?.id, managerId);
  const effect = detail.cardEffects.find((c) => c.id === managerId)!;
  assert.ok(effect.upgrades.length > 0);
  assert.equal(effect.upgrades[0].blueCash.toSaveString(), guide!.blueCashRequired.toSaveString());
  assert.ok(e.upgradeManager(managerId));
  assert.equal(e.offerGuide(), null);
  assert.equal(e.buyContextualOffer(p.id), null);
  e.dispose();
  e = make();
  now = end;
  assert.equal(e.offerDetail(p.id), null);
});

test('quest and zero-based milestone activation exclude external bindings and missing crates', () => {
  const b = loadLteBalance(b2),
    r = new LteRuntime(b);
  const p = b.monetization.promos[0],
    goal = r.goals.getActiveGoal('easy')!.goal.id;
  b.monetization.promos = [
    { ...p, goalTriggerId: goal },
    { ...p, id: 'stage', goalTriggerId: null, milestoneTriggerIndex: 2 },
    { ...p, id: 'external', goalTriggerId: goal, externalActivation: true },
  ];
  const offers = new EventOffers(
    r,
    () => 10,
    () => 100,
  );
  offers.goals();
  offers.milestones(0, 2);
  assert.deepEqual(
    offers.list().map((o) => o.id),
    [p.id],
  );
  offers.milestones(2, 3);
  assert.deepEqual(
    offers.list().map((o) => o.id),
    [p.id, 'stage'],
  );
  const daycare = new LteRuntime(loadLteBalance(b3)),
    missing = new EventOffers(
      daycare,
      () => 0,
      () => 100,
    );
  for (const p of daycare.balance.monetization.promos)
    if (p.businessTriggerId) missing.station(p.businessTriggerId, 0, 100);
  missing.milestones(0, 100);
  missing.goals();
  assert.deepEqual(missing.list(), []);
});

test('B4 conditional crates list possible rewards until ownership resolves the table', async () => {
  const { default: raw } = await import('../../backend/lte/balances/tpb-b4/1/balance.json');
  const b = loadLteBalance(raw);
  // Start with locked unlock candidates before the runner builds its eligible card shop.
  for (const p of b.monetization.promos.filter((p) => p.businessTriggerId)) {
    const crate = b.crates.find((c) => c.id === p.crateId)!;
    const manager = crate.contents.find((row) => row.kind === 'CharacterCrateItemData')!.assetId!;
    b.characters.find((c) => c.id === manager)!.ownedByDefault = false;
  }
  const r = new LteRuntime(b);
  const offers = new EventOffers(
    r,
    () => 100,
    () => 10000,
  );
  for (const p of b.monetization.promos.filter((p) => p.businessTriggerId)) {
    offers.station(p.businessTriggerId!, 0, 1);
    const crate = b.crates.find((c) => c.id === p.crateId)!;
    const manager = crate.contents.find((c) => c.kind === 'CharacterCrateItemData')!.assetId!;
    r.setCharacter(manager, false, 0);
    const weighted = offers.detail(p.id)!;
    assert.equal(weighted.drawCount, crate.numberOfRewards);
    assert.equal(weighted.possibleRewards.length, weighted.drawCount + 1);
    assert.equal(weighted.rewards.length, 0);
    assert.equal(weighted.cardEffects.length, 0);
    for (const reward of opening(r.previewCrate(crate.id)).rewards)
      assert.ok(
        weighted.possibleRewards.some(
          (row) => row.kind === reward.kind && row.id === reward.id && row.amount.equals(reward.amount),
        ),
      );
    r.setCharacter(manager, true, 1);
    const exact = offers.detail(p.id)!;
    assert.equal(exact.rewards.length, exact.drawCount);
    assert.equal(exact.possibleRewards.length, 0);
  }
  offers.milestones(0, 25);
  assert.equal(offers.detail('Collectier Promo 5 Data'), null);
});

test('a native event price requires one explicit matching binding and a positive store quote', async () => {
  const { eventOfferStoreQuote } = await import('../../src/platform/billing/EventOfferProducts');
  const product = { productId: 'test-bound-product', price: 1, priceLabel: 'test price', currency: 'USD' };
  const binding = { balanceId: 'b', purchaseReferenceName: 'ref', productIds: { ios: product.productId } };
  assert.equal(eventOfferStoreQuote('b', 'ref', 'ios', [product]), null);
  assert.equal(eventOfferStoreQuote('b', 'ref', 'ios', [product], [binding]), product);
  assert.equal(eventOfferStoreQuote('b', 'ref', 'android', [product], [binding]), null);
  assert.equal(eventOfferStoreQuote('b', 'ref', 'ios', [{ ...product, price: 0 }], [binding]), null);
  assert.equal(eventOfferStoreQuote('b', 'ref', 'ios', [product], [binding, binding]), null);
});

test('each possible card projects independently from current inventory and blue cash', async () => {
  const { default: raw } = await import('../../backend/lte/balances/tpb-b4/1/balance.json');
  const balance = loadLteBalance(raw);
  const promo = balance.monetization.promos.find((p) => p.id === 'Collectier Promo 1 Data')!;
  const crate = balance.crates.find((c) => c.id === promo.crateId)!;
  const card = crate.contents.find((i) => i.assetId === 'Collectier-CL1')!;
  // Repeated recipients are separate possible draws, each with its authored quantity.
  crate.contents.push({ ...card, id: 'second candidate', quantityMin: '8', quantityMax: '8' });
  const r = new LteRuntime(balance);
  r.setCharacter(card.assetId!, true, 1);
  r.grantCards(card.assetId!, 3);
  r.softCurrency = new Decimal(0);
  const offers = new EventOffers(
    r,
    () => 100,
    () => 10000,
  );
  offers.station(promo.businessTriggerId!, 0, 1);
  const inventory = r.snapshot(0);
  const detail = offers.detail(promo.id)!;
  const effects = detail.conditionalCardEffects.filter((c) => c.id === card.assetId);
  assert.equal(effects.length, 2);
  for (const effect of effects) {
    const row = detail.possibleRewards[effect.rewardIndex];
    assert.equal(row.id, effect.id);
    assert.equal(effect.cardsBefore.toIntegerString(), '3');
    assert.ok(effect.cardsAfter.equals(new BigNumber('3').add(row.amount)));
    assert.equal(effect.nextLevel, 2);
    assert.equal(effect.nextBonus?.level, 2);
    assert.ok(effect.cardsRequired!.compareToNumber(0) > 0);
    assert.ok(effect.blueCashRequired!.compareToNumber(0) > 0);
    assert.equal(effect.canUpgrade, false);
    assert.equal(effect.blockedBy, 'soft-currency');
    assert.equal(effect.upgrades.length, 0);
  }
  assert.deepEqual(r.snapshot(0), inventory);
  r.collectSoftCurrency('9999');
  const funded = offers.detail(promo.id)!.conditionalCardEffects.filter((c) => c.id === card.assetId);
  assert.ok(funded.every((c) => c.canUpgrade && c.upgrades[0].level === 2));
});

test('isolated test tender grants an authored B1 offer once across clicks and re-entry', async () => {
  const sha256 = createHash('sha256')
    .update(readFileSync(new URL('../../backend/lte/balances/tpb-b1/1/balance.json', import.meta.url)))
    .digest('hex');
  const balance = recoverPromoCards({ id: 'tpb-b1', version: 1, sha256 }, loadLteBalance(b1));
  const promo = balance.monetization.promos[0],
    station = promo.businessTriggerId!;
  const content = {
    balance,
    stages: [],
    managers: new Map(),
    venue: {
      layoutId: 'international-airport',
      stations: balance.businesses
        .filter((b) => balance.season.activeBusinessIds.includes(b.active.id))
        .sort((a, b) => a.visualSlot - b.visualSlot)
        .map((b) => ({ businessId: b.id })),
    },
  } as unknown as EventContent;
  let saved: EventEconomySave | undefined,
    reject = false;
  const make = (testOfferPurchases: boolean) =>
    new EventEconomy({
      content,
      saved,
      testOfferPurchases,
      nowMs: () => 1,
      endsAtMs: () => 100,
      gems: { gems: new BigNumber('100'), onChange: () => () => {} },
      commit() {
        if (reject) throw Error('save failed');
      },
    });
  let e = make(false);
  e.runtime.cash = e.runtime.purchaseCost(station, 1);
  assert.ok(e.buyStation(station, 1));
  assert.equal(e.offerDetail(promo.id)?.purchase, 'unavailable');
  assert.equal(e.buyContextualOffer(promo.id), null);
  saved = e.save(1);
  e.dispose();
  e = make(true);
  assert.equal(e.offerDetail(promo.id)?.purchase, 'test');
  reject = true;
  assert.throws(() => e.buyContextualOffer(promo.id), /save failed/);
  assert.equal(e.runtime.getCardCount(station).toFixed(), '0');
  reject = false;
  const [first, second] = await Promise.all(
    [1, 2].map(() => Promise.resolve().then(() => e.buyContextualOffer(promo.id))),
  );
  assert.equal(first?.rewards.length, 4);
  assert.equal(second, null);
  assert.equal(e.runtime.getCardCount(station).toFixed(), '5');
  assert.equal(e.runtime.hardCurrency.toFixed(), '100');
  saved = e.save(2);
  e.dispose();
  e = make(true);
  assert.equal(e.buyContextualOffer(promo.id), null);
  assert.equal(e.runtime.getCardCount(station).toFixed(), '5');
});
