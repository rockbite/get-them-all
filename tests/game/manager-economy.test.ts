import assert from 'node:assert/strict';
import test from 'node:test';
import { BigNumber } from '../../src/game-data/BigNumber';
import { levels } from '../../src/game/economy/Balance';
import { EvacuationEffects } from '../../src/game/economy/EvacuationEffects';
import { upgradeCashQuote } from '../../src/game/economy/upgradeCashQuote';
import { LevelRun } from '../../src/game/economy/LevelRun';
import { PassengerFares } from '../../src/game/economy/PassengerFares';
import { rewardPayload } from '../../src/game/rewards/RewardPayload';
import { settleAway } from '../../src/game/session/settleAway';
import { PlayerSave } from '../../src/storage/PlayerSave';
import { AwardInbox } from '../../src/lte/awards/AwardInbox';
import { parseAward } from '../../src/lte/contract/awards';
import monsterRewards from '../../backend/lte/reward-packs/main-managers-a/3/pack.json';
import { boxCards, campaignCardPool, cardsForLevel, readManagerProgress, exclusivePowerAt, grantCards, grantPremiumManager, levelManager, managerCard, managerRoster, managerUpgradeOffer, managerBonuses,
  venueCards, venueReward, type ManagerAccount } from '../../src/game/managers/ManagerEconomy';
import { analyticsFixture, maxedRun } from './analyticsFixture';

const cash = (text: string) => new BigNumber().setString(text);
const newAccount = (): ManagerAccount => ({ cash: new BigNumber(), managers: {} });

test('Dinosaur Breakout grants permanent Epic cards and Legendary levels with their original progression', () => {
  const ranger = rewardPayload({ kind: 'manager-cards', managerId: 'explorer', count: 1 });
  const wrangler = rewardPayload({ kind: 'event-manager-level', managerId: 'raptor-wrangler' });
  assert.equal(ranger.manager?.rarity, 'epic');
  assert.equal(wrangler.manager?.rarity, 'legendary');
  const account = newAccount();
  grantCards(account, 'explorer', 1);
  const card = managerCard(account, 'explorer');
  assert.equal(card.circleBonus, .01);
  assert.equal(card.abilityValue, .012);
  assert.equal(card.cashCost.toIntegerString(), '300');
  for (const manager of managerRoster.filter(m => m.scope === 'event')) {
    assert.equal(manager.rarity, manager.eventExclusive ? 'legendary' : 'epic');
    assert.equal(managerCard(account, manager.id).maxLevel, 10);
    const save = { [manager.id]: { level: 10, cards: 0 } };
    assert.deepEqual(readManagerProgress(save, 0), save);
    assert.throws(() => readManagerProgress({ [manager.id]: { level: 11, cards: 0 } }, 0));
  }
  account.managers.explorer.level = 10;
  grantCards(account, 'explorer', 1);
  assert.equal(account.cash.toIntegerString(), '300');
});

test('the featured event draw stays separate from standard Epic draws and daily cards', () => {
  assert.ok(campaignCardPool(2, 0).every(m => m.scope !== 'event'));
  // Select the last eligible manager in each pool, where a leaked Ranger would appear.
  function draw(roll: number) {
    let i = 0;
    return boxCards('event', 1, 2, 0, 'explorer', [], () => i++ % 2 ? .999 : roll);
  }
  assert.ok(draw(.8).every(id => id === 'firefighter'));
  assert.ok(draw(.89).every(id => id === 'executive'));
  assert.ok(draw(.9).every(id => id === 'explorer'));
});

test('all nine exclusive managers gain power on every repeat and cannot be sourced or leveled through the shop', () => {
  const managers = managerRoster.filter(manager => manager.eventExclusive);
  assert.equal(new Set(managers.map(manager => manager.event)).size, 9);
  for (const { id } of managers) {
    const account = { cash: cash('1e12'), managers: { [id]: { level: 1, cards: 100 } } };
    assert.throws(() => boxCards('event', 1, 30, 6, id));
    assert.throws(() => grantCards(account, id, 1));
    assert.equal(managerUpgradeOffer(account, id), undefined);
    assert.equal(levelManager(account, id), false);
    assert.deepEqual(exclusivePowerAt(id, 0), {});
    let previous = 0;
    for (let level = 1; level <= managerCard(account, id).maxLevel; level++) {
      account.managers[id].level = level;
      const card = managerCard(account, id);
      assert.ok(card.abilityValue > previous, id + ' level ' + level);
      assert.deepEqual(managerBonuses(account.managers).sources, [exclusivePowerAt(id, level)]);
      previous = card.abilityValue;
    }
  }
});

test('Nasser is visible before purchase, stays out of drops, and uses owned legendary upgrades', () => {
  const id = 'nasser', account = newAccount();
  assert.ok(managerRoster.find(m => m.id === id && m.rarity === 'legendary' && m.premiumExclusive));
  assert.equal(managerCard(account, id).level, 0);
  assert.equal(managerUpgradeOffer(account, id), undefined);
  assert.throws(() => grantCards(account, id, 1), /premium pack/);
  assert.equal(rewardPayload({ kind: 'manager-cards', managerId: id, count: 1 }).grant, undefined);
  assert.equal(rewardPayload({ kind: 'event-manager-level', managerId: id }).grant, undefined);
  for (const roll of [.95, .975, .999]) {
    for (const box of ['big', 'event'] as const) {
      let selector = true;
      const draw = () => (selector = !selector) ? roll : (box === 'big' ? .97 : .87);
      assert.ok(!boxCards(box, 1, 2, 0, 'astronaut', [], draw).includes(id));
    }
  }
  grantPremiumManager(account, id);
  assert.ok(Math.abs(managerCard(account, id).circleBonus - .15) < 1e-12);
  assert.equal(managerCard(account, id).abilityValue, 6);
  account.cash.set(550);
  assert.equal(managerUpgradeOffer(account, id)?.gems.toIntegerString(), '100');
  grantCards(account, id, 1);
  assert.ok(levelManager(account, id));
  grantPremiumManager(account, id);
  assert.deepEqual(account.managers[id], { level: 2, cards: 0 });
  assert.equal(managerCard(account, id).circleBonus, .2);
});

test('waiting Nasser fares advance only on a successful save and carry into the next venue', () => {
  const f = analyticsFixture({ levelIndex: 1, run: { ...maxedRun(1), guestFareProgress: 7 }, rings: '1e100',
    managers: { nasser: { level: 1, cards: 0 } }, stationCredit: [4, 0], stationCreditUnit: 'passengers' }, false);
  f.game.data.plaza = { queued: [2, 0], slotRemainders: [0, 0], fares: [[[1, '3e0'], [1, '7e0']], []] };
  const collect = () => settleAway(f.game, new PlayerSave(), 600, 0, 'idle');
  f.controls.failingSave = true;
  assert.throws(collect, /quota/);
  assert.equal(f.game.run.snapshot().guestFareProgress, 7);
  f.controls.failingSave = false;
  const paid = collect();
  const expected = new BigNumber('25').add(new BigNumber().set(f.game.run.stationValue(0)).mul(2)).mul(.5);
  assert.equal(paid.rings.compareTo(expected), 0);
  assert.equal(f.persisted().run.guestFareProgress, 3);
  assert.equal(collect().rings.compareToNumber(0), 0);
  assert.ok(f.game.finishLevel());
  assert.equal(f.reload(false).run.snapshot().guestFareProgress, 3);
  f.game.destroy();
});

test('the four exclusive fare prizes retain their advertised combined campaign power', () => {
  const effects = new EvacuationEffects(), account = newAccount();
  for (const [id, quality] of [
    ['frost-medic', 2], ['deepwater-diver', 3.75], ['ufo-spotter', 4.8625], ['kaiju-tracker', 6.645],
  ] as const) {
    account.managers[id] = { level: 1, cards: 0 };
    const { sources, circleBonus } = managerBonuses(account.managers);
    effects.replaceManagers(sources, circleBonus);
    assert.equal(circleBonus, 0);
    assert.ok(Math.abs(effects.expectedQuality - quality) < 1e-10, id);
  }
});

test('the first three free boxes have two, one and two fixed cards across the first two renovations that award gear', () => {
  assert.deepEqual([0, 1, 2].map(i => venueReward(1, i).boxes), [0, 1, 2]);
  assert.deepEqual(venueCards(1, 0), []);
  assert.deepEqual(venueCards(1, 1), ['rail-conductor', 'rail-conductor']);
  assert.deepEqual(venueCards(1, 2), ['transit-driver', 'medic', 'dispatcher']);
  for (let venue = 0; venue < levels.length; venue++) {
    assert.equal(venueCards(2, venue).length, 2 * venueReward(2, venue).boxes);
  }
  assert.ok(boxCards('big', 1, 2, 0, undefined, [], () => .99).every(id => id === 'executive'));
  assert.ok(boxCards('event', 1, 2, 0, 'astronaut', [], () => .99).every(id => id === 'astronaut'));
});

test('first card recruits, paid levels consume both resources, cap liquidates spare and future cards', () => {
  const account = newAccount(), id = 'rail-conductor';
  grantCards(account, id, 2);
  assert.equal(managerCard(account, id).level, 1);
  assert.equal(levelManager(account, id), false);
  account.cash.set(cash('35'));
  assert.equal(levelManager(account, id), true);
  const second = managerCard(account, id);
  assert.deepEqual([second.level, second.cards, second.requiredCards], [2, 0, 2]);
  assert.ok(Math.abs(second.circleBonus - .033) < 1e-9);
  assert.equal(second.cashCost.compareTo(cash('70')), 0);
  assert.equal(account.cash.toSaveString(), '0');
  assert.equal(cardsForLevel(16), 45);
  account.managers[id] = { level: 29, cards: cardsForLevel(30) + 2 };
  account.cash = cash('35').mul(cardsForLevel(30));
  assert.equal(levelManager(account, id), true);
  grantCards(account, id, 2);
  assert.deepEqual(account.managers[id], { level: 30, cards: 0 });
  assert.equal(account.cash.compareTo(cash('140')), 0);
});

test('ordinary cash subtraction leaves an exact balance for the next purchase', () => {
  const account: ManagerAccount = { cash: cash('190'), managers: { 'rail-conductor': { level: 4, cards: 5 } } };
  assert.ok(levelManager(account, 'rail-conductor'));
  assert.equal(account.cash.toSaveString(), '1.5e1');
});

test('a funded permanent upgrade refreshes scoped departures, wheel headroom and unpaid base fares', () => {
  const effects = new EvacuationEffects(() => .01), run = new LevelRun(levels[1], maxedRun(1), effects);
  const ledger = new PassengerFares(run, [0, 0]);
  const before = new BigNumber().set(run.stationValue(1));
  ledger.release(1, 1);
  const account = newAccount();
  grantCards(account, 'rail-conductor', 2);
  account.cash.set(cash('35'));
  levelManager(account, 'rail-conductor');
  grantCards(account, 'dispatcher', 1);
  grantCards(account, 'astronaut', 1);
  grantCards(account, 'mayor', 1);
  const bonuses = managerBonuses(account.managers);
  effects.replaceManagers(bonuses.sources, bonuses.circleBonus);
  run.refreshEffects();
  assert.equal(effects.instantArrival('bus'), false);
  assert.equal(effects.groupSize(2, 'bus'), 2);
  assert.equal(effects.groupSize(2, 'subway'), 4);
  assert.ok(effects.instantArrival('subway'));
  assert.equal(run.totalSlotsPerSecond, run.totalWalkersPerSecond);
  assert.ok(before.lessThen(run.stationValue(1)));
  ledger.release(1, 1);
  const restored = new PassengerFares(run, [0, 2], ledger.snapshot());
  assert.equal(restored.settle(1, 1, 1, new BigNumber()).compareTo(run.stationValue(1)), 0);
  assert.equal(restored.settle(1, 1, 1, new BigNumber()).compareTo(new BigNumber().set(run.stationValue(1)).mul(7.5).round()), 0);
});

test('venue cash, boxes, event rewards and gem purchases survive reload and failed writes', t => {
  t.mock.method(Math, 'random', () => 0);
  const f = analyticsFixture({ levelIndex: 1, managers: {}, run: maxedRun(1), rings: '1e12', gems: '3e1' }, false);
  assert.equal(f.game.managersUnlocked, false);
  f.controls.failingSave = true;
  assert.throws(() => f.game.finishLevel(), /quota/);
  assert.equal(f.game.managersUnlocked, false);
  assert.equal(f.game.data.cash.toSaveString(), '0');
  f.controls.failingSave = false;
  assert.ok(f.game.finishLevel());
  assert.equal(f.game.finishLevel(), false);
  let game = f.reload(false);
  const id = 'rail-conductor';
  assert.equal(game.levelIndex, 2);
  assert.equal(game.managersUnlocked, false);
  assert.deepEqual(game.data.managerGiftBoxes, [0]);
  f.controls.failingSave = true;
  assert.throws(() => game.inventory.openManagerGift(), /quota/);
  assert.equal(game.managersUnlocked, false);
  assert.deepEqual(game.data.managerGiftBoxes, [0]);
  f.controls.failingSave = false;
  assert.deepEqual(game.inventory.openManagerGift()?.cards, [id, id]);
  assert.equal(game.managersUnlocked, true);
  assert.equal(game.managerCircleBonus, .03);
  assert.equal(game.managerCard(id).abilityValue, 0);
  game = f.reload(false);
  assert.equal(game.inventory.openManagerGift(), undefined);
  assert.deepEqual(game.data.managers[id], { level: 1, cards: 1 });
  f.controls.failingSave = true;
  assert.throws(() => game.buyManagerBox('small'), /quota/);
  assert.equal(game.data.gems.toIntegerString(), '30');
  f.controls.failingSave = false;
  assert.deepEqual(game.buyManagerBox('small'), [id, id]);
  assert.equal(game.data.cash.compareTo(cash('50')), 0);
  f.controls.failingSave = true;
  assert.throws(() => game.upgradeManager(id), /quota/);
  assert.equal(game.data.cash.compareTo(cash('50')), 0);
  assert.equal(game.data.gems.compareTo(cash('0')), 0);
  f.controls.failingSave = false;
  assert.ok(game.upgradeManager(id));
  assert.equal(game.buyManagerBox('small'), undefined);
  assert.ok(game.grantManagerEvent(1, 'astronaut', 1));
  assert.equal(game.grantManagerEvent(1, 'astronaut', 1), false);
  assert.equal(game.grantManagerEvent(1, 'admiral', 3), false);
  assert.ok(game.grantManagerEvent(1, 'astronaut', 3));
  game = f.reload(false);
  assert.equal(game.grantManagerEvent(1, 'astronaut'), false);
  assert.deepEqual(game.data.managers[id], { level: 2, cards: 2 });
  assert.deepEqual(game.data.managers.astronaut, { level: 1, cards: 2 });
  assert.equal(game.data.cash.compareTo(cash('615')), 0);
  assert.equal(game.data.gems.toSaveString(), '0');
  game.destroy();
});

test('first clear pays cash alone and unclaimed tutorial boxes stay in opening order across reloads', () => {
  const first = analyticsFixture({ run: maxedRun(0), rings: '1e12', managers: {} }, false);
  assert.ok(first.game.finishLevel());
  const second = first.reload(false);
  assert.equal(second.data.cash.toIntegerString(), '50');
  assert.deepEqual(second.data.managerGiftBoxes, []);
  assert.equal(second.managersUnlocked, false);
  second.destroy();
  const third = analyticsFixture({ levelIndex: 2, run: maxedRun(2), rings: '1e15', managers: {}, managerGiftBoxes: [0] }, false);
  assert.ok(third.game.finishLevel());
  const fourth = third.reload(false);
  assert.deepEqual(fourth.data.managerGiftBoxes, [0, 1, 2]);
  const boxes = [
    { cards: ['rail-conductor', 'rail-conductor'], profit: .03 },
    { cards: ['transit-driver'], profit: .06 },
    { cards: ['medic', 'dispatcher'], profit: .12 },
  ];
  for (const { cards, profit } of boxes) {
    assert.deepEqual(fourth.inventory.openManagerGift()?.cards, cards);
    assert.ok(Math.abs(fourth.managerCircleBonus - profit) < 1e-10);
  }
  assert.equal(fourth.inventory.openManagerGift(), undefined);
  assert.equal(fourth.managerCard('rail-conductor').canUpgrade, true);
  assert.ok(fourth.upgradeManager('rail-conductor'));
  assert.equal(fourth.managerCard('rail-conductor').abilityValue, .04);
  fourth.destroy();
});

test('the first chest alone funds the Conductor upgrade with venue cash', () => {
  const f = analyticsFixture({ levelIndex: 1, run: maxedRun(1), rings: '1e12', cash: '5e1', managers: {}, managerGiftBoxes: [] }, false);
  assert.ok(f.game.finishLevel());
  const game = f.reload(false);
  assert.deepEqual(game.inventory.openManagerGift()?.cards, ['rail-conductor', 'rail-conductor']);
  const restored = f.reload(false);
  assert.deepEqual(restored.data.managers['rail-conductor'], { level: 1, cards: 1 });
  assert.ok(restored.inventory.beginManagerIntroduction());
  assert.equal(restored.data.cash.toIntegerString(), '100');
  assert.ok(restored.upgradeManager('rail-conductor'));
  assert.equal(restored.data.cash.toIntegerString(), '65');
  assert.deepEqual(f.reload(false).data.managers['rail-conductor'], { level: 2, cards: 0 });
});

test('a deferred Conductor gift covers only the first guided cash shortfall after an event upgrade', async () => {
  const f = analyticsFixture({ levelIndex: 3, cash: '2.85e2', gems: '3.2e1', managerGiftBoxes: [0, 1, 2], managers: {} }, false);
  const game = f.game;
  const award = parseAward({ id: 'monster-stage-9', occurrenceId: 'monster', kind: 'stage', stage: 9,
    state: 'vested', rewardPack: 'main-managers-a', items: monsterRewards.stages[8].items,
    vestedAt: '2026-01-01T00:00:00.000Z', expiresAt: '2026-01-15T00:00:00.000Z' });
  const inbox = new AwardInbox({ list: async () => ({ awards: [], occurrences: {} }) }, game.inventory,
    () => Date.parse(award.vestedAt), async () => {}, async () => {});
  inbox.accept([award]);
  assert.ok((await inbox.claim([award.id]))[0].ok);
  const marine = managerUpgradeOffer(game.data, 'marine');
  assert.ok(marine);
  assert.equal(marine.gems.toIntegerString(), '3');
  assert.ok(game.buyManagerUpgrade(marine));
  assert.equal(game.data.cash.toIntegerString(), '0');
  assert.deepEqual(game.inventory.openManagerGift()?.cards, ['rail-conductor', 'rail-conductor']);
  assert.equal(game.managerCard('rail-conductor').canUpgrade, false);

  f.controls.failingSave = true;
  assert.throws(() => game.inventory.beginManagerIntroduction(), /quota/);
  assert.equal(game.data.cash.toIntegerString(), '0');
  assert.equal(game.data.managerIntroPending, true);
  f.controls.failingSave = false;
  assert.ok(game.inventory.beginManagerIntroduction());
  const restored = f.reload(false);
  assert.equal(restored.inventory.beginManagerIntroduction(), false);
  assert.equal(restored.data.cash.toIntegerString(), '35');
  assert.ok(restored.upgradeManager('rail-conductor'));
  assert.deepEqual(restored.data.managers['rail-conductor'], { level: 2, cards: 0 });
  assert.equal(restored.data.cash.toIntegerString(), '0');
  assert.equal(restored.data.gems.toIntegerString(), '29');
  assert.equal(f.reload(false).inventory.beginManagerIntroduction(), false);
});

test('the Conductor introduction preserves spare cash, fills only the gap, and skips an already upgraded recruit', () => {
  for (const [level, before, after, show] of [[1, '34', '35', true], [1, '160', '160', true], [2, '0', '0', false]] as const) {
    const { game } = analyticsFixture({ levelIndex: 2, cash: cash(before).toSaveString(), managerGiftSchedule: 2, managerGiftBoxes: [],
      managers: { 'rail-conductor': { level, cards: 1 } }, managerIntroPending: true }, false);
    assert.equal(game.inventory.beginManagerIntroduction(), show);
    assert.equal(game.data.cash.toIntegerString(), after);
    assert.equal(game.managerCard('rail-conductor').cards, 1);
    assert.equal(game.inventory.beginManagerIntroduction(), false);
  }
});

test('old saves between the two chest claims receive the moved card exactly once', () => {
  for (const [levelIndex, boxes, expected] of [[2, [0], 0], [2, [], 1], [3, [1, 2], 1], [3, [2], 0]] as const) {
    const f = analyticsFixture({ levelIndex, managerGiftBoxes: boxes, managers: { 'rail-conductor': { level: 1, cards: 0 } } }, false);
    assert.equal(f.game.managerCard('rail-conductor').cards, expected);
    assert.equal(f.reload(false).managerCard('rail-conductor').cards, expected);
  }
});

test('ordinary venue boxes retain their draws and grant cards only when opened', () => {
  const fixture = analyticsFixture({ levelIndex: 3, run: maxedRun(3), rings: '1e30', managers: {}, managerGiftBoxes: [0] }, false);
  assert.ok(fixture.game.finishLevel());
  const game = fixture.reload(false);
  const [first, ...ordinary] = game.data.managerGiftBoxes;
  assert.equal(first, 0);
  assert.equal(ordinary.length, 3);
  assert.ok(ordinary.every(box => Array.isArray(box) && box.length === 2));
  assert.deepEqual(game.data.managers, {});
  game.inventory.openManagerGift();
  assert.ok(game.data.managerIntroPending);
  fixture.controls.failingSave = true;
  assert.throws(() => game.inventory.openManagerGift(), /quota/);
  assert.deepEqual(game.data.managerGiftBoxes, ordinary);
  fixture.controls.failingSave = false;
  assert.deepEqual(game.inventory.openManagerGift()?.cards, ordinary[0]);
  const restored = fixture.reload(false);
  assert.deepEqual(restored.data.managerGiftBoxes, ordinary.slice(1));
  assert.ok(restored.data.managerIntroPending);
  restored.destroy();
});

test('a returning roster keeps the original profit and ability across reloads', () => {
  const fixture = analyticsFixture({ levelIndex: 1, managers: { 'rail-conductor': { level: 1, cards: 0 } } }, false);
  for (const game of [fixture.game, fixture.reload(false)]) {
    assert.equal(game.managersUnlocked, true);
    assert.ok(Math.abs(game.managerCircleBonus - .103) < 1e-10);
    assert.equal(game.managerCard('rail-conductor').abilityValue, .04);
    assert.equal(game.venueReward.tutorialBoxes, undefined);
    game.destroy();
  }
});

test('cash packs exchange gems for permanent cash and roll both balances back on a save failure', () => {
  const locked = analyticsFixture({ gems: '5e2' }, false);
  assert.equal(locked.game.buyManagerCash('cash-small'), false);
  locked.game.destroy();

  const f = analyticsFixture({ levelIndex: 1, gems: '7.3e2', cash: '1e1' }, false);
  f.controls.failingSave = true;
  assert.throws(() => f.game.buyManagerCash('cash-large'), /quota/);
  assert.equal(f.game.data.gems.compareTo(cash('730')), 0);
  assert.equal(f.game.data.cash.compareTo(cash('10')), 0);
  f.controls.failingSave = false;
  for (const [id, gemsLeft, cashOwned] of [
    ['cash-small', '680', '260'], ['cash-medium', '500', '1260'], ['cash-large', '0', '4260'],
  ] as const) {
    assert.ok(f.game.buyManagerCash(id));
    assert.equal(f.game.data.gems.compareTo(cash(gemsLeft)), 0);
    assert.equal(f.game.data.cash.compareTo(cash(cashOwned)), 0);
  }
  assert.equal(f.game.buyManagerCash('cash-small'), false);
  const restored = f.reload(false);
  assert.equal(restored.data.cash.compareTo(cash('4260')), 0);
  assert.equal(restored.data.gems.toSaveString(), '0');
  restored.destroy();
});

test('away cash uses wall time, preserves partial banknotes and cannot be claimed twice', t => {
  let now = 100_000_000;
  t.mock.method(Date, 'now', () => now);
  const f = analyticsFixture({ savedAt: now - 3599_000 }, false);
  assert.equal(f.game.data.cash.compareTo(cash('4')), 0);
  assert.equal(f.game.away.report!.cash!.compareTo(cash('4')), 0);
  const repeat = f.reload(false);
  assert.equal(repeat.away.report!.id, f.persisted().offlineOffer.id);
  repeat.finishAwayReport(repeat.away.report!, false);
  now += 1000;
  const next = f.reload(false);
  assert.equal(next.data.cash.compareTo(cash('5')), 0);
  now += 48 * 3600_000;
  const capped = f.reload(false);
  assert.equal(capped.data.cash.compareTo(cash('125')), 0);
  capped.destroy();
});

test('Fire Chief extends the cash cap and a live idle report pays only once', t => {
  const now = 200_000_000;
  t.mock.method(Date, 'now', () => now);
  const f = analyticsFixture({ savedAt: now - 36 * 3600_000, managers: { firefighter: { level: 1, cards: 0 } } }, false);
  const { game } = f;
  assert.equal(game.data.cash.compareTo(cash('150')), 0);
  game.finishAwayReport(game.away.report!, false);
  game.away.tick(3600);
  game.away.recordInput();
  assert.equal(game.away.report, undefined);
  game.away.recordInput();
  assert.equal(game.data.cash.compareTo(cash('155')), 0);
  game.destroy();
});

test('ordinary quests alternate cash with gems, and star bonuses still pay gems', () => {
  const f = analyticsFixture({ rings: '1e12', levelAdmitted: 3 }, false);
  const { game } = f;
  let quest = game.quests.active()[0];
  assert.equal(game.questReward(quest).currency, 'gems');
  assert.ok(game.claimQuest(quest));
  quest = game.quests.active()[0];
  assert.equal(game.questReward(quest).currency, 'cash');
  assert.ok(game.buyDoor('gear'));
  assert.ok(game.claimQuest(quest));
  assert.equal(game.data.cash.compareTo(cash('15')), 0);
  assert.equal(game.data.gems.compareTo(cash('1')), 0);
  while (game.run.stationLevels[0] < game.level.starLevels[0]) assert.ok(game.buyStation(0));
  assert.equal(game.data.gems.compareTo(cash('2')), 0);
  game.destroy();
});

test('upgrade quotes price only the missing resources and respect recruitment and caps', () => {
  const account = newAccount(), id = 'rail-conductor';
  assert.equal(managerUpgradeOffer(account, id), undefined);
  account.managers[id] = { level: 2, cards: 1 };
  account.cash = cash('75');
  let quote = managerUpgradeOffer(account, id)!;
  assert.deepEqual([quote.missingCards, quote.missingCash.toIntegerString(), quote.gems.toIntegerString()], [1, '0', '6']);
  account.managers[id].cards = 2;
  assert.equal(managerUpgradeOffer(account, id), undefined);
  for (const [owned, price, granted, spare] of [
    ['69', '1', '5', '4'], ['65', '1', '5', '0'], ['64', '2', '10', '4'], ['0', '14', '70', '0'],
  ]) {
    account.cash = cash(owned);
    quote = managerUpgradeOffer(account, id)!;
    assert.equal(quote.missingCards, 0);
    assert.deepEqual([quote.gems, quote.cashGranted, quote.surplusCash].map(value => value.toIntegerString()), [price, granted, spare]);
  }
  account.managers[id].level = 30;
  assert.equal(managerUpgradeOffer(account, id), undefined);
});

test('confirming the same top-up twice buys one level, including after a failed save and retry', () => {
  const id = 'rail-conductor';
  const f = analyticsFixture({ levelIndex: 1, cash: '3.1e1', gems: '2e1', managers: { [id]: { level: 2, cards: 0 } } }, false);
  const { game } = f;
  const quote = managerUpgradeOffer(game.data, id)!;
  assert.deepEqual([quote.missingCards, quote.missingCash.toIntegerString(), quote.gems.toIntegerString()], [2, '39', '20']);
  game.data.gems = cash('19');
  assert.equal(game.buyManagerUpgrade(quote), false);
  game.data.gems = cash('20');
  game.data.cash = cash('32');
  assert.equal(game.buyManagerUpgrade(quote), false);
  game.data.cash = cash('31');
  f.controls.failingSave = true;
  assert.throws(() => game.buyManagerUpgrade(quote), /quota/);
  assert.deepEqual(game.data.managers[id], { level: 2, cards: 0 });
  assert.equal(game.data.gems.toIntegerString(), '20');
  assert.equal(game.data.cash.toIntegerString(), '31');
  f.controls.failingSave = false;
  assert.equal(game.buyManagerUpgrade(quote), true);
  assert.equal(game.buyManagerUpgrade(quote), false);
  const restored = f.reload(false);
  assert.deepEqual(restored.data.managers[id], { level: 3, cards: 0 });
  assert.equal(restored.data.gems.toSaveString(), '0');
  assert.equal(restored.data.cash.toIntegerString(), '1');
  restored.destroy();
});

test('cash fills use available shelves, whole gem tender and the largest equal-price grant', () => {
  for (const [missing, gems, granted] of [
    ['0', '0', '0'], ['0.01', '1', '5'], ['895', '179', '895'], ['896', '180', '1000'],
    ['900', '180', '1000'], ['2695', '499', '2695'], ['2696', '500', '3000'],
    ['3001', '501', '3005'], ['3998', '680', '4000'], ['22000', '3680', '22000'],
  ]) {
    const fill = upgradeCashQuote(cash(missing));
    assert.deepEqual([fill.gems.toIntegerString(), fill.cash.toIntegerString()], [gems, granted], missing);
  }
  const mediumOnly = upgradeCashQuote(cash('2900'), { medium: true, large: false });
  assert.deepEqual([mediumOnly.gems.toIntegerString(), mediumOnly.cash.toIntegerString()], ['540', '3000']);
  const partialOnly = upgradeCashQuote(cash('10000.01'), { medium: false, large: false });
  assert.deepEqual([partialOnly.gems.toIntegerString(), partialOnly.cash.toIntegerString()], ['2001', '10005']);
});

test('a legacy player retains bulk change, unopened gifts and the roster across a paid level', () => {
  const id = 'smiling-president', gift = ['medic', 'dispatcher'];
  const f = analyticsFixture({ cash: '1.5e2', gems: '1.8e2', legacyManagerBalance: true,
    managers: { [id]: { level: 2, cards: 2 } }, managerGiftBoxes: [gift] }, false);
  const quote = managerUpgradeOffer(f.game.data, id)!;
  assert.deepEqual([quote.missingCash, quote.cashGranted, quote.surplusCash, quote.gems].map(value => value.toIntegerString()),
    ['950', '1000', '50', '180']);
  assert.ok(f.game.buyManagerUpgrade(quote));
  const restored = f.reload(false);
  assert.equal(restored.data.gems.toIntegerString(), '0');
  assert.equal(restored.data.cash.toIntegerString(), '50');
  assert.deepEqual(restored.data.managers[id], { level: 3, cards: 0 });
  assert.equal(restored.data.legacyManagerBalance, true);
  assert.deepEqual(restored.inventory.openManagerGift()?.cards, gift);
  restored.destroy();
});

test('the Big Box charges 150 gems and missing cards follow the manager’s upgrade rules', () => {
  const f = analyticsFixture({ levelIndex: 4, gems: '1.5e2', managers: { 'rail-conductor': { level: 1, cards: 0 } } }, false);
  assert.equal(f.game.buyManagerBox('big')?.length, 6);
  assert.equal(f.game.data.gems.toIntegerString(), '0');
  f.game.destroy();
  const account = newAccount();
  account.cash = cash('550');
  const expected = { common: '6', rare: '15', epic: '40', legendary: '100' };
  for (const { id, rarity, scope, eventExclusive } of managerRoster) {
    if (eventExclusive) continue;
    account.managers[id] = { level: 1, cards: 0 };
    assert.equal(managerUpgradeOffer(account, id)?.gems.toIntegerString(), scope === 'event' ? '100' : expected[rarity], id);
  }
});

test('short absences pay due banknotes silently and preserve the queue through 300 seconds', t => {
  const now = 1_800_000_000_000;
  t.mock.method(Date, 'now', () => now);
  for (const seconds of [120, 299, 300]) {
    const f = analyticsFixture({ savedAt: now - seconds * 1000, awayCashSeconds: 600,
      stationCreditUnit: 'passengers', stationCredit: [3] }, false);
    assert.equal(f.game.away.report, undefined);
    assert.equal(f.game.data.cash.compareTo(cash('1')), 0);
    assert.equal(f.game.wallet.toSave(), '0');
    assert.deepEqual(f.game.data.stationCredit, [3]);
    f.game.destroy();
  }
});

test('offline production survives reload, caps across absences and retries a failed collection', t => {
  let now = 1_800_000_000_000;
  t.mock.method(Date, 'now', () => now);
  const f = analyticsFixture({ savedAt: now - 600_000 }, false);
  const original = f.game.away.report!;
  assert.equal(original.rings.compareTo(cash('72')), 0);
  assert.equal(f.game.wallet.toSave(), '0');
  now += 24 * 3600_000;
  const game = f.reload(false), report = game.away.report!;
  assert.equal(report.id, original.id);
  assert.equal(report.rings.compareTo(cash('1296')), 0);
  assert.equal(report.capSeconds, 10800);
  assert.equal(game.wallet.toSave(), '0');
  f.controls.failingSave = true;
  assert.throws(() => game.finishAwayReport(report, false), /quota/);
  assert.equal(game.wallet.toSave(), '0');
  assert.equal(game.data.offlineOffer, report);
  f.controls.failingSave = false;
  game.finishAwayReport(report, false);
  game.finishAwayReport(report, false);
  const collected = f.reload(false);
  assert.equal(collected.away.report, undefined);
  assert.equal(collected.wallet.rings.compareTo(cash('1296')), 0);
  collected.destroy();
});

test('a recovered rewarded receipt collects the quoted offline bonus exactly once', t => {
  const now = 1_800_000_000_000;
  t.mock.method(Date, 'now', () => now);
  const f = analyticsFixture({ savedAt: now - 301_000 }, false);
  const report = f.game.away.report!;
  assert.equal(report.rings.compareTo(cash('36')), 0);
  f.controls.failingSave = true;
  assert.throws(() => f.game.grantAwayAd('offline-ad', report.rings, report), /quota/);
  assert.equal(f.game.data.offlineOffer, report);
  f.controls.failingSave = false;
  assert.ok(f.game.grantAwayAd('offline-ad', report.rings, report));
  const game = f.reload(false);
  assert.ok(game.grantAwayAd('offline-ad', report.rings, report));
  assert.equal(game.away.report, undefined);
  assert.equal(game.wallet.rings.compareTo(cash('72')), 0);
  game.destroy();
});

test('the starter offer opens once and a recovered payment atomically delivers one recruit, one big box and 100 gems', () => {
  const f = analyticsFixture({ levelIndex: 2, run: maxedRun(2), managers: { 'rail-conductor': {level:1,cards:0} },
    managerGiftBoxes: [], managerIntroPending:true, gems:'0' }, false);
  const game = f.game;
  assert.equal(game.inventory.introduceStarterPack(100), false);
  game.data.managerIntroPending = false;
  assert.ok(game.inventory.introduceStarterPack(100));
  assert.equal(game.data.starterPackEndsAt, 100 + 7*24*60*60*1000);
  assert.equal(game.inventory.introduceStarterPack(500), false);
  f.controls.failingSave = true;
  assert.throws(() => game.grantStarterPack('verified-1'), /quota/);
  assert.equal(game.data.starterPackReceipt, undefined);
  assert.equal(game.data.managers['smiling-president'], undefined);
  assert.deepEqual(game.data.managerGiftBoxes, []);
  assert.equal(game.data.gems.toIntegerString(), '0');
  f.controls.failingSave = false;
  game.grantStarterPack('verified-1');
  const restored = f.reload(false);
  restored.grantStarterPack('verified-1');
  restored.grantStarterPack('restored-receipt');
  assert.equal(restored.data.gems.toIntegerString(), '100');
  assert.deepEqual(restored.data.managers['smiling-president'], {level:1,cards:0});
  assert.deepEqual(restored.data.gemPurchaseReceipts, ['verified-1']);
  assert.equal(restored.data.managerGiftBoxes.length, 1);
  const box = restored.inventory.openManagerGift();
  assert.equal(box?.type, 'big');
  assert.equal(box?.cards.length, 6);
  assert.equal(restored.inventory.openManagerGift(), undefined);
  restored.destroy();
});
