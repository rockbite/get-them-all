import assert from 'node:assert/strict';
import test from 'node:test';
import raw from '../../backend/lte/balances/tpb-b2/1/balance.json';
import type { GemMovement } from '../../src/analytics/GemAnalytics';
import { BigNumber } from '../../src/game-data/BigNumber';
import type { EventContent } from '../../src/lte/content/types';
import { EventEconomy } from '../../src/lte/economy/EventEconomy';
import { eventProductId } from '../../src/platform/billing/EventOfferProducts';
import { loadLteBalance } from '../../vendor/lte-runner/src/runtime';

// Exercise gem tenders and gem drops with a deterministic copy of the ordinary LTE balance.
function setup() {
  const balance = loadLteBalance(structuredClone(raw));
  for (const crate of balance.crates) {
    crate.numberOfRewards = 1;
    crate.numberOfGuaranteedRarityRewards = 0;
    crate.minimumIdleCurrencyReward = crate.maximumIdleCurrencyReward = null;
    crate.contents = [{ id: 'gems', kind: 'HardCurrencyCrateItemData', quantityMin: '100', quantityMax: '100', weight: '1' }];
  }
  const promo = balance.monetization.promos[0];
  promo.startImmediately = true;
  const trade = balance.trades[0];
  trade.takes = { currencyType: 1, quantity: '7', assetId: null };
  for (const cost of balance.settings.cardShop.costs) {
    cost.currency = 'hard';
    cost.expression = '9';
  }
  const stations = balance.businesses.filter(b => balance.season.activeBusinessIds.includes(b.active.id))
    .sort((a, b) => a.visualSlot - b.visualSlot).map(b => ({ businessId: b.id }));
  const content = { balance, venue: { layoutId: 'ferry-terminal', stations }, stages: [], managers: new Map() } as unknown as EventContent;
  const state = { fail: false, open: true, commits: 0, wallet: new BigNumber('1000') };
  const economy = new EventEconomy({ content, random: () => 0, canAct: () => state.open,
    gems: { gems: state.wallet, onChange: () => () => {} }, commit(change) {
      if (state.fail) throw Error('save failed');
      if (change) state.wallet.set(change.gems);
      state.commits++;
    } });
  const movements: GemMovement[] = [];
  const saves: number[] = [];
  economy.onGemMovement = movement => { saves.push(state.commits); movements.push(movement); };
  const rows = () => movements.map(m => [m.trans_type, m.origin_type, m.origin, m.amount.toIntegerString()]);
  return { state, economy, runtime: economy.runtime, saves, rows, balance, promo, trade };
}

test('a box charge and grant stay distinct even at net zero and only follow successful persistence', () => {
  const { economy, balance, state, rows, saves } = setup();
  const id = balance.storeCrates[0].id;
  state.open = false;
  assert.equal(economy.buyStoreBox(id), null);
  state.open = true;
  state.fail = true;
  assert.throws(() => economy.buyStoreBox(id), /save failed/);
  assert.deepEqual(rows(), []);
  state.fail = false;
  assert.ok(economy.buyStoreBox(id));
  assert.equal(state.wallet.toIntegerString(), '1000');
  assert.deepEqual(saves, [1, 1]);
  assert.deepEqual(rows(), [['sink', 'shop', 'box:' + id, '100'], ['source', 'shop', 'box:' + id, '100']]);
});

test('a gem-priced contextual offer reports the full tender and grant exactly once', () => {
  const { economy, promo, rows, state } = setup();
  promo.purchaseCurrencyType = 1;
  promo.currencyCost = '50';
  assert.ok(economy.buyContextualOffer(promo.id));
  assert.equal(economy.buyContextualOffer(promo.id), null);
  assert.equal(state.wallet.toIntegerString(), '1050');
  assert.deepEqual(rows(), [['sink', 'shop', 'offer:' + promo.id, '50'], ['source', 'shop', 'offer:' + promo.id, '100']]);
});

test('only successful native offer fulfillment grants gems, using the product SKU even after expiry', () => {
  const { economy, promo, rows, state } = setup();
  const productId = eventProductId(199);
  const product = { productId, priceLabel: '$1.99', currency: 'USD', price: 1.99, supportsPurchaseContext: true };
  assert.equal(economy.reserveOffer(promo.id, product, 'order'), 'order');
  state.open = false;
  const fulfill = () => economy.fulfillOffer(promo.id, productId, 'order', 'receipt');
  state.fail = true;
  assert.throws(fulfill, /save failed/);
  assert.deepEqual(rows(), []);
  state.fail = false;
  assert.ok(fulfill());
  assert.equal(fulfill(), null);
  assert.deepEqual(rows(), [['source', 'iap', productId, '100']]);
});

test('quest, timed box and station rewards use the actual gems credited in each save', () => {
  const { economy, runtime, rows } = setup();
  runtime.creditCollected('10000');
  const quest = economy.claimQuest('easy')!;
  assert.ok(economy.claimTimedBox());
  assert.equal(economy.claimTimedBox(), null);
  runtime.setCash('1e10');
  const station = economy.stationIds[1];
  assert.equal(economy.buyStation(station, 81)?.stars.length, 3);
  assert.deepEqual(rows(), [
    ['source', 'reward', 'quest:' + quest.questId, '100'], ['source', 'reward', 'timed_box', '100'],
    ['source', 'reward', 'station_bonus:' + station, '300'],
  ]);
});

test('a manager upgrade includes the card shelf and direct cost, separate from standalone shop and trade spends', () => {
  const { economy, runtime, rows, trade, balance } = setup();
  const id = balance.characters[0].id;
  runtime.setCharacter(id, true, 1);
  runtime.cardShop.restore({ version: 1, secondsRemaining: 90, offers: [{ assetId: id, numberPurchased: 0 }] });
  const quote = economy.model.managers.find(m => m.id === id)!.gemOffer!;
  assert.equal(quote.stockCopies, 5);
  assert.equal(economy.buyManagerUpgrade(quote), true);
  assert.equal(economy.buyManagerUpgrade(quote), false);
  assert.equal(economy.buyShopCard(id), true);
  runtime.trades.restore({ version: 1, currentTradeId: trade.id, secondsUntilNextOffer: 0, completedTradeIds: [] });
  assert.equal(economy.completeTrade(), true);
  assert.deepEqual(rows(), [
    ['sink', 'upgrade', 'manager:' + id, '95'], ['sink', 'shop', 'card:' + id, '9'], ['sink', 'shop', 'trade:' + trade.id, '7'],
  ]);
});

test('time credit, blue cash and package actions track gem spends, while ad payments and refused purchases do not', () => {
  const { economy, runtime, balance, rows } = setup();
  const skip = balance.timeSkips[0].id, cash = balance.softCurrencyPacks[0].id;
  assert.equal(economy.buyTimeForward(skip), null);
  runtime.setBusinessLevel(economy.stationIds[0], 1);
  runtime.setHostAutomation(economy.stationIds[0], true);
  assert.ok(economy.buyTimeForward(skip));
  assert.ok(economy.buyBlueCashPack(cash));
  Object.assign(economy.packageProgress, { price: '5', quotedRings: '1000' });
  assert.ok(economy.grantPackageAction());
  economy.finishPackageIncome();
  Object.assign(economy.packageProgress, { price: '10', granted: false });
  assert.ok(economy.grantPackageAction('ad'));
  assert.deepEqual(rows(), [
    ['sink', 'shop', 'time_forward:' + skip, '19'], ['sink', 'shop', 'blue_cash:' + cash, '50'],
    ['sink', 'gameplay', 'hourly_income', '5'],
  ]);
});

test('a failed gem observer cannot reverse committed purchases or grants', t => {
  t.mock.method(console, 'warn', () => {});
  const { economy, balance, state } = setup();
  economy.onGemMovement = () => { throw Error('unavailable'); };
  assert.ok(economy.buyBlueCashPack(balance.softCurrencyPacks[0].id));
  assert.equal(state.wallet.toIntegerString(), '950');
  assert.ok(economy.claimTimedBox());
  assert.equal(state.wallet.toIntegerString(), '1050');
});
