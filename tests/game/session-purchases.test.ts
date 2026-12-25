import assert from 'node:assert/strict';
import test from 'node:test';
import { BigNumber } from '../../src/game-data/BigNumber';
import { levels } from '../../src/game/economy/Balance';
import { managerUpgradeOffer } from '../../src/game/managers/ManagerEconomy';
import { accountEpochKey } from '../../src/storage/accountEpoch';
import { LevelRun } from '../../src/game/economy/LevelRun';
import { gemProducts } from '../../src/platform/billing/GemPackStore';
import { TutorialEvents } from '../../src/tutorial/TutorialEvents';
import { admit, amount, analyticsFixture, maxedRun, plain, ringsText, walker } from './analyticsFixture';

const key = 'get-them-out:player';
const closedDoor = { gear: 0, flywheel: 0, motor: 0, size: 0, blade: 0 };
const level = levels[0], entry = level.upgrades[0], firstStar = level.starLevels[0];

test('the subway shop charges native prices and permits buying available upgrades in any order', () => {
  const { game } = analyticsFixture({ rings: '1e3' }, false);
  const offered = () => game.run.nextUpgrades(5).map(row => row.id);
  assert.deepEqual(offered(), ['bring-a-friend', 'motor-tune-up', 'bring-the-family', 'frequent-trains']);
  assert(game.buyUpgrade('bring-the-family'));
  assert(game.buyUpgrade('motor-tune-up'));
  assert.equal(game.run.door.motor, 0);
  assert.equal(game.wallet.rings.toIntegerString(), '795');
  assert.deepEqual(offered(), ['bring-a-friend', 'frequent-trains']);
  assert(game.buyUpgrade('bring-a-friend'));
  assert(game.buyUpgrade('frequent-trains'));
  assert.equal(game.buyUpgrade('bring-a-friend'), false);
  assert.equal(game.wallet.rings.toIntegerString(), '532');
  assert.deepEqual(offered(), []);
  game.destroy();
});

test('buying a future route’s fare early applies it when the player opens that route and after reload', () => {
  const f = analyticsFixture({ levelIndex: 1, rings: '1.3e1' }, false);
  const { game } = f, run = game.run;
  assert.equal(run.nextUpgrades(1)[0].id, 'commuter-pairs');
  assert(game.buyUpgrade('commuter-pairs'));
  assert.equal(game.wallet.rings.toSaveString(), '0');
  assert.equal(game.buyUpgrade('b-value-1'), false);
  game.wallet.earn(BigNumber.fromSaveString('5e4'));
  assert(game.buyUpgrade('b-value-1'));
  assert.equal(run.stationLevels[1], 0);
  assert(game.buyStation(1));
  const baseline = run.snapshot();
  baseline.upgrades = baseline.upgrades.filter(id => id !== 'b-value-1');
  const before = new LevelRun(run.def, baseline);
  assert.equal(run.referenceIncomeAt(1, 1, new BigNumber()).compareTo(before.referenceIncomeAt(1, 1, new BigNumber()).mul(2)), 0);
  const stored = run.stationValue(1).toSaveString();
  game.destroy();
  const reloaded = f.reload(false);
  assert.equal(reloaded.run.stationValue(1).toSaveString(), stored);
  assert(reloaded.run.has('commuter-pairs'));
  assert(reloaded.run.has('b-value-1'));
  reloaded.destroy();
});

test('the map unlocks at Subway 15 and venue two opens the shop independently of manager ownership', () => {
  const f = analyticsFixture({ run: { stations: [14], upgrades: [], door: closedDoor } }, false);
  assert.equal(f.game.venuePreviewUnlocked, false);
  assert.equal(f.game.shopUnlocked, false);
  f.game.wallet.earn(f.game.run.stationCost(0)!);
  assert.ok(f.game.buyStation(0));
  assert.ok(f.game.venuePreviewUnlocked);
  assert.ok(f.reload(false).venuePreviewUnlocked);
  f.game.jumpToLevel(1);
  assert.ok(f.game.shopUnlocked);
  assert.ok(f.game.venuePreviewUnlocked);
  assert.equal(f.game.managersUnlocked, false);
  assert.equal(f.game.canShopForManagers, false);
  f.game.destroy();
});

test('manager cash, boxes and daily cash unlock at campaign level three and stay unlocked in later cities', () => {
  const f = analyticsFixture({ levelIndex: 1, managers: {}, run: maxedRun(1), rings: '1e12' }, false);
  assert.equal(f.game.shopUnlocked, true);
  assert.equal(f.game.managerShopSectionsUnlocked, false);
  assert.equal(f.game.finishLevel(), true);
  f.game.destroy();
  f.reload(false);
  assert.equal(f.game.levelIndex, 2);
  assert.equal(f.game.managerShopSectionsUnlocked, true);
  assert.equal(f.game.managersUnlocked, false, 'visibility does not require opening a manager box');
  f.game.destroy();
  const laterCity = analyticsFixture({ location: 1, levelIndex: 0 }, false);
  assert.equal(laterCity.game.managerShopSectionsUnlocked, true);
  laterCity.game.destroy();
});

test('the ×2 button unlocks on the purchase of station level 20 and catches up on load', () => {
  const run = { stations: [19], upgrades: [], door: closedDoor };
  const f = analyticsFixture({ run, levelAdmitted: 3 }, false);
  assert.equal(f.game.tutorial.isShowing('income-boost'), false);
  assert.equal(f.game.buyStation(0), false);
  assert.equal(f.game.tutorial.isShowing('income-boost'), false);
  f.game.wallet.earn(f.game.run.stationCost(0)!);
  assert.equal(f.game.buyStation(0), true);
  assert.equal(f.game.tutorial.isShowing('income-boost'), true);
  assert.ok(f.persisted().tutorials.revealed.includes('income-boost'));
  f.game.destroy();

  for (const progress of [{ run: { ...run, stations: [20] } }, { levelIndex: 1 }, { location: 1 }]) {
    const saved = analyticsFixture({ ...progress, levelAdmitted: 3 }, false);
    assert.equal(saved.game.tutorial.isShowing('income-boost'), true);
    assert.equal(saved.game.tutorial.isShowing('balloon-offer'), 'location' in progress);
    saved.game.destroy();
  }
});

test('a station level takes its cost from the wallet, raises the run and saves both', () => {
  const cost = new LevelRun(level).stationCost(0)!;
  const f = analyticsFixture({ rings: cost.toSaveString() }, false);
  const { game, world } = f;
  const revision = game.revision, upgradeRevision = game.upgradeRevision;
  assert.equal(game.buyStation(0), true);
  assert.equal(game.run.stationLevels[0], 2);
  assert.equal(plain(game.wallet.rings), 0);
  assert.equal(world.upgraded, 1);
  assert.ok(game.revision > revision);
  assert.equal(game.upgradeRevision, upgradeRevision + 1);
  assert.deepEqual(f.persisted().run.stations, [2]);
  assert.equal(f.persisted().rings, '0');
  // The next level costs more than nothing.
  assert.equal(game.buyStation(0), false);
  assert.equal(game.buyStation(level.stations.length), false);
  assert.equal(world.upgraded, 1);
  game.destroy();
});

test('the upgrade list and the door are bought the same way, the door in the order it unlocks', () => {
  const f = analyticsFixture({ questsClaimed: ['admit'], levelAdmitted: 3 }, false);
  const { game, world } = f;
  game.wallet.earn(game.run.doorPrice('gear')!);
  assert.equal(game.buyUpgrade(entry.id), false);
  // The motor waits for the first gear.
  assert.equal(game.buyDoor('motor'), false);
  assert.equal(game.buyDoor('gear'), true);
  assert.equal(game.run.door.gear, 1);
  assert.equal(game.run.doorOffered('motor'), true);
  const price = game.run.upgradePrice(entry.id);
  game.wallet.earn(new BigNumber().set(price).mul(.5));
  assert.equal(game.buyUpgrade(entry.id), false);
  game.wallet.earn(new BigNumber().set(price).mul(.5));
  assert.equal(game.buyUpgrade(entry.id), true);
  assert.equal(game.run.has(entry.id), true);
  assert.equal(plain(game.wallet.rings), 0);
  assert.equal(world.upgraded, 2);
  assert.deepEqual(f.persisted().run, { stations: [1], upgrades: [entry.id], door: { ...closedDoor, gear: 1 } });
  // Bought already, and an empty wallet.
  assert.equal(game.buyUpgrade(entry.id), false);
  assert.equal(game.buyDoor('motor'), false);
  assert.throws(() => game.buyUpgrade('no-such-upgrade'), /has no upgrade/);
  game.destroy();

  // Nothing is sold past its cap, whatever the wallet holds.
  const top = { stations: [level.maxStationLevel], upgrades: [entry.id], door: { ...closedDoor, gear: level.door.gear.length } };
  const rich = analyticsFixture({ rings: ringsText(1e12), run: top }, false);
  assert.equal(rich.game.buyStation(0), false);
  assert.equal(rich.game.buyDoor('gear'), false);
  assert.equal(rich.game.buyDoor('motor'), true);
  rich.game.destroy();
});

test('a purchase the save refuses leaves the wallet, the run and analytics as they were', () => {
  const run = { stations: [firstStar - 1], upgrades: [], door: { ...closedDoor, gear: 1 } };
  const f = analyticsFixture({ rings: ringsText(1000), run });
  const { game } = f, before = f.store.get(key);
  f.controls.failingSave = true;
  for (const buy of [() => game.buyStation(0), () => game.buyUpgrade(entry.id), () => game.buyDoor('motor')]) {
    assert.throws(buy, /quota/);
  }
  assert.deepEqual(game.run.snapshot(), run);
  assert.equal(plain(game.wallet.rings), 1000);
  assert.equal(game.wallet.canAfford(amount(1000)), true);
  assert.equal(game.data.gems.toSaveString(), '0');
  assert.equal(game.data.analytics.pending.length, 0);
  assert.equal(f.world.upgraded, 0);
  assert.equal(f.store.get(key), before);

  f.controls.failingSave = false;
  assert.equal(game.buyStation(0), true);
  assert.equal(game.buyUpgrade(entry.id), true);
  assert.equal(game.buyDoor('motor'), true);
  assert.equal(f.events('upgrade').length, 3);
  assert.deepEqual(f.persisted().run, { stations: [firstStar], upgrades: [entry.id], door: { ...closedDoor, gear: 1, motor: 1 } });
  assert.equal(f.persisted().gems, '1e0');
  game.destroy();
});

test('purchases, gift reveals and guided funding reject a stale account before changing inventory or notifying the HUD', () => {
  const id = 'rail-conductor';
  const f = analyticsFixture({ levelIndex: 4, cash: '0', gems: '2e2', managers: { [id]: { level: 1, cards: 0 } },
    managerGiftBoxes: [0], managerIntroPending: true }, false);
  const { game } = f, offer = managerUpgradeOffer(game.data, id)!;
  const revision = game.revision;
  let walletChanges = 0;
  game.gemJournal.onChange(() => walletChanges++);
  f.store.set(accountEpochKey, 'restored-account');
  f.store.set(key, JSON.stringify({ version: 3, gems: '4e2' }));
  const replacement = f.store.get(key);
  for (const purchase of [
    () => game.buyManagerUpgrade(offer), () => game.buyManagerBox('big'), () => game.buyManagerCash('cash-small'),
    () => game.inventory.openManagerGift(), () => game.inventory.beginManagerIntroduction(),
  ]) assert.throws(purchase, /account has changed/);
  assert.equal(game.data.gems.toIntegerString(), '200');
  assert.equal(game.data.cash.toIntegerString(), '0');
  assert.deepEqual(game.data.managers, { [id]: { level: 1, cards: 0 } });
  assert.deepEqual(game.data.managerGiftBoxes, [0]);
  assert.equal(game.data.managerIntroPending, true);
  assert.equal(game.revision, revision);
  assert.equal(f.world.upgraded, 0);
  assert.equal(walletChanges, 0);
  game.destroy();
  assert.equal(f.store.get(key), replacement);
});

test('a permanent inventory grant between venues saves into the same account’s next run', () => {
  const f = analyticsFixture({ levelIndex: 1, rings: '1e12', run: maxedRun(1) }, false);
  const { game } = f;
  assert.ok(game.finishLevel());
  assert.ok(game.levelFinished);
  const nextRun = f.persisted().run;
  game.inventory.commitPermanent(data => { data.gems.add(new BigNumber('20')).round(); });
  assert.equal(f.persisted().gems, '2e1');
  assert.equal(f.persisted().levelIndex, 2);
  assert.deepEqual(f.persisted().run, nextRun);
  game.destroy();
});

test('a completed quest waits through ticks and reload, pays once on claim, and can retry a failed save', () => {
  const f = analyticsFixture({ gems: 2, tutorials: { revealed: ['upgrade-dock'], dismissed: [] } }, false);
  // A save from the old tutorial could have revealed the dock before collecting.
  assert.equal(f.game.tutorial.isShowing('upgrade-dock'), false);
  const quest = f.game.quests.active()[0];
  assert.equal(f.game.claimQuest(quest), false);
  assert(quest.kind !== 'rings');
  for (let i = 0; i < quest.target; i++) admit(f.game, 0, 0, false, walker());
  f.game.tick(1);
  assert.equal(f.game.quests.active()[0], quest);
  f.game.destroy();
  const game = f.reload(false), [ready] = game.quests.active();
  let celebrations = 0;
  game.onQuestCollected = claimed => { assert.equal(claimed, ready); celebrations++; };
  assert.equal(game.tutorial.isShowing('gems'), false);
  assert.equal(game.tutorial.isShowing('upgrade-dock'), false);
  f.controls.failingSave = true;
  assert.throws(() => game.claimQuest(ready), /quota/);
  assert.deepEqual(game.quests.claimed, []);
  assert.equal(game.data.gems.toSaveString(), '2e0');
  assert.equal(celebrations, 0);
  assert.equal(game.tutorial.isShowing('upgrade-dock'), false);
  f.controls.failingSave = false;
  assert.equal(game.claimQuest(ready), true);
  assert.equal(game.claimQuest(ready), false);
  assert.equal(game.tutorial.isShowing('gems'), true);
  assert.equal(game.tutorial.isShowing('upgrade-dock'), true);
  assert.equal(celebrations, 1);
  assert.deepEqual([f.persisted().gems, f.persisted().questsClaimed], ['3e0', ['admit']]);
  game.destroy();
  const resumed = f.reload(false);
  assert.equal(resumed.quests.active()[0].id, 'first-gear');
  assert.equal(resumed.tutorial.isShowing('upgrade-dock'), true);
});

test('the ring quest counts earnings across purchases and reload, and pays only once', () => {
  const run = new LevelRun(level);
  run.upgradeStation(0);
  const goal = BigNumber.fromSaveString('2.1e3');
  const beforeLastFare = new BigNumber().set(goal).sub(run.stationValue(0));
  const f = analyticsFixture({ rings: beforeLastFare.toSaveString(), questsClaimed: ['admit', 'first-gear'] }, false);
  const [rings] = f.game.quests.active();
  assert.equal(rings.id, 'reach-rings');
  assert.equal(f.game.claimQuest(rings), false);
  assert.equal(f.game.buyStation(0), true);
  assert.equal(f.game.claimQuest(rings), false);
  admit(f.game, 0, 0, false, walker());
  f.game.destroy();

  const game = f.reload(false);
  const [ready] = game.quests.active();
  assert.equal(game.wallet.canAfford(goal), false);
  assert.equal(game.claimQuest(ready), true);
  assert.equal(game.claimQuest(ready), false);
  assert.equal(game.data.gems.toSaveString(), '1e0');
  assert.equal(game.quests.active()[0].title, 'Subway to level 25');
  game.destroy();
});

test('a returning Level 1 player gets credit for Subway upgrades bought before the earnings quest', () => {
  const f = analyticsFixture({ rings: '0', questsClaimed: ['admit', 'first-gear'],
    run: { stations: [18], door: { ...closedDoor, gear: 1 }, upgrades: [] } }, false);
  const [quest] = f.game.quests.active();
  assert.equal(quest.title, 'Earn 2.1K rings');
  assert.equal(f.game.claimQuest(quest), true);
  f.game.destroy();
});

test('the session tells the tutorial what happened as it happens', t => {
  const emit = t.mock.method(TutorialEvents.prototype, 'emit');
  const emitted = () => {
    const names = emit.mock.calls.map(call => call.arguments[0]);
    emit.mock.resetCalls();
    return names;
  };
  const f = analyticsFixture({ rings: ringsText(1e6), run: { stations: [firstStar - 1], upgrades: [], door: closedDoor } }, false);
  const { game } = f;
  assert.deepEqual(emitted(), ['level-started']);
  admit(game, 0, 0, false, walker());
  assert.deepEqual(emitted(), ['people-admitted']);
  // A door upgrade or a list entry is nothing the tutorial waits for.
  game.buyDoor('gear');
  game.buyUpgrade(entry.id);
  assert.deepEqual(emitted(), []);
  // The station level that reaches a star pays a gem.
  game.buyStation(0);
  assert.deepEqual(emitted(), ['station-upgraded', 'gem-earned']);
  game.buyStation(0);
  assert.deepEqual(emitted(), ['station-upgraded']);
  // A refused purchase says nothing.
  assert.equal(game.buyDoor('blade'), false);
  assert.equal(game.buyUpgrade(entry.id), false);
  assert.deepEqual(emitted(), []);
  // Station affordability is checked on the session tick.
  game.tick(1 / 60);
  assert.deepEqual(emitted(), ['station-affordable', 'upgrade-affordable']);

  // The wheel counts once it has turned past one radian, and only the first time.
  f.world.gate.manualAngle = 1;
  game.tick(1 / 60);
  assert.equal(emitted().includes('wheel-turned'), false);
  f.world.gate.manualAngle = 1.01;
  game.tick(1 / 60);
  assert.deepEqual(emitted(), ['wheel-turned']);
  assert.equal(f.persisted().crankHintDone, true);
  f.world.gate.manualAngle = 3;
  game.tick(1 / 60);
  assert.deepEqual(emitted(), []);
  game.destroy();
  // A reload in the middle of a level is not a level start: one walker has been admitted in it.
  f.reload(false).destroy();
  assert.deepEqual(emitted(), []);
});

test('a gem pack and its receipt survive reload and retry as one purchase', async () => {
  const f = analyticsFixture({ gems: '7e0' }, false);
  const product = gemProducts(f.game)[1];
  assert.equal(product.consumable, true);
  f.controls.failingSave = true;
  await assert.rejects(product.grant('receipt-a', true), /quota/);
  assert.equal(f.game.data.gems.toIntegerString(), '7');
  assert.deepEqual(f.game.data.gemPurchaseReceipts, []);
  f.controls.failingSave = false;
  await product.grant('receipt-a', true);
  f.game.destroy();
  const restored = gemProducts(f.reload(false))[1];
  await restored.grant('receipt-a', true);
  assert.equal(f.game.data.gems.toIntegerString(), '262');
  await restored.grant('receipt-b', true);
  assert.equal(f.game.data.gems.toIntegerString(), '517');
  assert.deepEqual(f.persisted().gemPurchaseReceipts, ['receipt-a', 'receipt-b']);
  f.game.destroy();
});
