import assert from 'node:assert/strict';
import test from 'node:test';
import { BigNumber } from '../../src/game-data/BigNumber';
import { dailyComplete, dailyTemplate, dailyQuestRules, readDailyQuests, saveDailyQuests, type DailyReward } from '../../src/game/daily-quests/DailyQuestData';
import { drawDailyBoard, ringQuestAllowed, ringQuestTarget } from '../../src/game/daily-quests/DailyQuestDraw';
import { dailyCashDay, nextDailyCashDay } from '../../src/game/session/CampaignDailyCash';
import { cardsForLevel, managerCard, managerDef, managerRoster } from '../../src/game/managers/ManagerEconomy';
import { dailyQuestMarkers } from '../../src/game-markers/dailyQuestMarkers';
import { ticketedRewardedAds } from '../../src/app/TicketedRewardedAds';
import { analyticsFixture, maxedRun, walker } from './analyticsFixture';
import { dailyQuestsFlag, remoteConfig } from '../../src/remote-config/RemoteConfig';

test.beforeEach(() => remoteConfig.setUnassignedFlag(dailyQuestsFlag, true));
test.afterEach(() => { remoteConfig.activate({ entries: [] }, ''); });

type Fixture = ReturnType<typeof analyticsFixture>;
const bn = (value: string) => value.includes('e') ? BigNumber.fromSaveString(value) : new BigNumber(value);
const fixture = () => analyticsFixture({ levelIndex: 4, rings: '1e90', cash: '1e8', gems: '1e5', adTickets: '3e0' });
const seeded = (seed: number) => () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 0x100000000);
function board(f: Fixture, ids = ['levels', 'rings_120m', 'ads_5', 'boxes_1', 'station_easy']) {
  const state = f.game.dailyQuests.state!;
  state.quests.forEach((quest, i) => {
    Object.assign(quest, { id: ids[i], progress: bn('0'), target: bn('100'), completedAt: undefined,
      claimedAt: undefined, shown: false, progressStep: 0, reward: { kind: 'gems', amount: bn('3') } });
  });
  state.quests[2].target = bn('4');
  f.game.savePlayerData();
  return state;
}
function advance(f: Fixture, family: Parameters<Fixture['game']['dailyQuests']['stage']>[0], value = '1') {
  f.game.inventory.commitPermanent(() => f.game.dailyQuests.stage(family, bn(value)));
}

test('missing and disabled flags prevent assignments even at the unlock level', () => {
  for (const value of [undefined, false]) {
    remoteConfig.activate({ entries: value === undefined ? [] : [
      { key: 'daily_quests_enabled', kind: 'flag', value, test: 0, groups: [] },
    ] }, 'player');
    const f = fixture();
    assert.equal(f.game.dailyQuests.unlocked, false);
    assert.equal(f.game.dailyQuests.state, undefined);
    assert.equal(f.events('daily_quest').length, 0);
    f.game.destroy();
  }
});

test('switching quests off preserves a saved board without granting or advancing it', () => {
  const f = fixture(), daily = f.game.dailyQuests;
  daily.complete(1);
  const saved = saveDailyQuests(daily.state);
  remoteConfig.setUnassignedFlag(dailyQuestsFlag, false);
  assert.equal(daily.active, false);
  assert.equal(daily.claim(1, daily.state!.dayNumber), undefined);
  daily.refresh(daily.state!.nextResetAt);
  assert.deepEqual(saveDailyQuests(daily.state), saved);
  f.game.destroy();
});

// Calendar tests use local constructors so the boundary also works outside UTC.
test('unlock is absolute level 5 and the first day skips a reset less than six hours away', t => {
  let now = new Date(2026, 11, 8, 23, 0).getTime();
  t.mock.method(Date, 'now', () => now);
  const locked = analyticsFixture({ levelIndex: 3 });
  assert.equal(locked.game.data.dailyQuests, undefined);
  locked.game.jumpToLevel(4);
  const first = locked.game.dailyQuests.state!;
  assert.equal(first.dayNumber, 1);
  assert.equal(first.quests.length, 5);
  assert.equal(first.nextResetAt, new Date(2026, 11, 10, 4).getTime());
  assert.equal(locked.events('feature_unlock').filter(row => row.params.feature_id === 'daily_quests').length, 1);
  assert.equal(locked.events('daily_quest').filter(row => row.params.action === 'assigned').length, 5);
  locked.game.destroy();
  now = new Date(2026, 11, 8, 22).getTime();
  const existing = analyticsFixture({ location: 1, levelIndex: 0 });
  assert.equal(existing.game.dailyQuests.state!.nextResetAt, new Date(2026, 11, 9, 4).getTime());
  existing.game.destroy();
});

test('boards hold 2 easy, 2 normal and 1 hard quest within family, type, eligibility and boost limits', () => {
  const f = fixture(), { game } = f;
  const random = seeded(1839);
  const boosts = ['double_income', 'fivefold_income', 'super_door'];
  let ringBoards = 0;
  for (let day = 0; day < 500; day++) {
    const quests = drawDailyBoard(game, Date.now(), random, true);
    const rows = quests.map(q => dailyTemplate(q.id));
    assert.equal(new Set(rows.map(row => row.family)).size, 5);
    assert.deepEqual(rows.map(row => row.difficulty), ['easy', 'easy', 'normal', 'normal', 'hard']);
    const upgradeLimit = rows[4].family === 'levels' ? 2 : 3;
    for (const row of rows) assert.ok(rows.filter(other => other.type === row.type).length <= (row.type === 'upgrade' ? upgradeLimit : 2));
    assert.ok(!rows.some(row => row.family === 'manager'), 'no owned manager has cards for two level-ups');
    const boxes = rows.find(row => row.family === 'boxes');
    if (boxes) assert.ok(boxes.target! <= game.inventory.availableGifts.length + game.venueReward.boxes);
    quests.slice(0, 4).forEach(q => assert.ok(!boosts.includes(q.reward.kind), 'only the hard quest pays boosts'));
    ringBoards += Number(rows.some(row => row.family === 'rings'));
  }
  assert.ok(ringBoards > 50 && ringBoards < 150, 'about one board in five offers the ring quest when it is allowed');
  for (let day = 0; day < 50; day++)
    assert.ok(!drawDailyBoard(game, Date.now(), random, false).some(q => dailyTemplate(q.id).family === 'rings'));
  assert.equal(ringQuestAllowed(undefined, 1), true);
  assert.equal(ringQuestAllowed(4, 7), false, 'no ring quest in the three quest days after one');
  assert.equal(ringQuestAllowed(4, 8), true);
  // A fully purchased venue still supplies reachable upgrade families via the documented fallback.
  game.destroy();
  const maxed = analyticsFixture({ levelIndex: 4, run: maxedRun(4) });
  for (const row of maxed.game.level.upgrades) maxed.game.run.buyUpgrade(row.id);
  for (const id of ['gear', 'flywheel', 'motor', 'size', 'blade'] as const)
    while (maxed.game.run.doorPrice(id)) maxed.game.run.upgradeDoor(id);
  assert.equal(drawDailyBoard(maxed.game, Date.now(), random, true).length, 5);
  maxed.game.destroy();
});

test('the manager quest is offered only when cards in hand pay for two level-ups', () => {
  const f = fixture(), { game } = f;
  const random = seeded(77);
  const id = managerRoster.find(manager => !manager.eventExclusive && !manager.premiumExclusive && manager.rarity === 'common')!.id;
  const managerBoards = () => {
    let count = 0;
    for (let day = 0; day < 300; day++)
      count += Number(drawDailyBoard(game, Date.now(), random, false).some(q => dailyTemplate(q.id).family === 'manager'));
    return count;
  };
  game.data.managers[id] = { level: 1, cards: cardsForLevel(2) };
  assert.equal(managerBoards(), 0);
  game.data.managers[id] = { level: 1, cards: cardsForLevel(2) + cardsForLevel(3) };
  assert.ok(managerBoards() > 0);
  game.destroy();
});

test('ring targets omit temporary boosts, round down, and preserve their completed fraction on venue changes', () => {
  const f = fixture();
  const game = f.game;
  const plain = ringQuestTarget(game, 600).toSaveString();
  game.data.incomeBoostUntil = Date.now() + 100_000;
  game.data.consumableUntil = { doubleIncome: Date.now() + 100_000, fivefoldIncome: Date.now() + 100_000 };
  assert.equal(ringQuestTarget(game, 600).toSaveString(), plain);
  const state = board(f), ring = state.quests[1];
  ring.target = bn('1e120'); ring.progress = bn('2.5e119');
  const preserved = saveDailyQuests(state)!;
  assert.equal(readDailyQuests(preserved)!.quests[1].progress.toSaveString(), '2.5e119');
  game.jumpToLevel(5);
  const next = game.dailyQuests.state!.quests[1];
  const expected = new BigNumber().set(next.target).mul(bn('0.25'));
  assert.ok(next.progress.equals(expected));
  assert.equal(game.dailyQuests.state!.quests[0].progress.toSaveString(), '0', 'cheat jumps do not finish levels');
  game.destroy();
});

test('live fares and ring purchases count, spending and away rewards do not', () => {
  const f = fixture(), { game } = f;
  board(f);
  game.admit(0, 0, false, walker(), bn('20'));
  assert.equal(game.dailyQuests.state!.quests[1].progress.toSaveString(), '2e1');
  game.wallet.spend(bn('10'));
  const report = { id: 'offline', seconds: 300, rings: bn('50'), people: 1, bought: 0 };
  game.away.report = report;
  game.data.offlineOffer = report;
  game.finishAwayReport(report, true);
  assert.equal(game.dailyQuests.state!.quests[1].progress.toSaveString(), '2e1');
  const quote = game.ringShop.instantRings(new BigNumber());
  assert.equal(game.ringShop.buy('instantRings', quote), true);
  assert.ok(game.dailyQuests.state!.quests[1].progress.compareTo(bn('20')) > 0);
  game.destroy();
});

test('claim, Super Door activation and analytics roll back together; duplicate claims pay nothing', () => {
  const f = fixture(), { game } = f;
  const state = board(f);
  const reward: DailyReward = { kind: 'super_door', amount: bn('300') };
  state.quests[0].reward = reward;
  advance(f, 'levels', '100');
  const before = game.dailyQuests.state;
  f.controls.failingSave = true;
  assert.throws(() => game.dailyQuests.claim(1, state.dayNumber), /quota/);
  assert.equal(game.dailyQuests.state, before);
  assert.equal(game.data.consumableUntil.superDoor, undefined);
  assert.equal(f.events('daily_quest').filter(row => row.params.action === 'claimed').length, 0);
  f.controls.failingSave = false;
  const now = Date.now();
  game.data.consumableUntil.superDoor = now + 7_200_000;
  assert.ok(game.dailyQuests.claim(1, state.dayNumber, now));
  assert.equal(game.data.consumableUntil.superDoor, now + 7_500_000);
  assert.equal(game.dailyQuests.claim(1, state.dayNumber, now), undefined);
  assert.equal(f.events('daily_quest').filter(row => row.params.action === 'claimed').length, 1);
  assert.equal(f.persisted().dailyQuests.quests[0].claimedAt, now);
  game.destroy();
});

test('rollover auto-claims completed rewards and bonus once, expires unfinished work, and never stacks missed days', t => {
  let now = new Date(2026, 11, 8, 12).getTime();
  t.mock.method(Date, 'now', () => now);
  const f = fixture(), { game } = f;
  board(f);
  game.dailyQuests.complete();
  const cash = game.data.cash.toSaveString(), gems = new BigNumber().set(game.data.gems);
  const day = game.dailyQuests.state!.dayNumber;
  const due = game.dailyQuests.state!.nextResetAt;
  const saved = saveDailyQuests(game.dailyQuests.state);
  f.controls.failingSave = true;
  now = due;
  assert.throws(() => game.dailyQuests.refresh(), /quota/);
  assert.deepEqual(saveDailyQuests(game.dailyQuests.state), saved);
  assert.equal(game.data.gems.toSaveString(), gems.toSaveString());
  f.controls.failingSave = false;
  now += 8 * 86_400_000;
  game.dailyQuests.refresh();
  assert.equal(game.dailyQuests.state!.dayNumber, day + 1);
  assert.ok(game.data.gems.equals(gems.add(bn('15'))));
  assert.equal(game.data.cash.toSaveString(), cash);
  assert.equal(game.dailyQuests.state!.summary!.length, 6);
  assert.equal(game.dailyQuests.completed, 0);
  assert.equal(f.events('daily_quest').filter(row => row.params.action === 'bonus_claimed').length, 1);
  const current = game.dailyQuests.state;
  now -= 20 * 86_400_000;
  game.dailyQuests.refresh();
  assert.equal(game.dailyQuests.state, current, 'clock rollback keeps the new board');
  game.destroy();
  const restored = f.reload();
  assert.equal(restored.dailyQuests.state!.dayNumber, day + 1);
  assert.equal(restored.dailyQuests.state!.summary!.length, 6);
  restored.dailyQuests.dismissSummary();
  assert.equal(f.persisted().dailyQuests.summary, undefined);
  restored.destroy();
});

test('partial rollover pays completed rows only and event mode defers all progress and rollover', t => {
  let now = new Date(2026, 11, 8, 12).getTime();
  t.mock.method(Date, 'now', () => now);
  const f = fixture(), { game } = f;
  board(f); advance(f, 'ads', '4'); advance(f, 'rings', '40');
  const state = game.dailyQuests.state!;
  game.suspend();
  now = state.nextResetAt + 1000;
  game.dailyQuests.refresh(); game.dailyQuests.stage('rings', bn('100'));
  assert.equal(game.dailyQuests.state, state);
  const providers = dailyQuestMarkers(game);
  assert.equal(providers[1].evaluate({ nowMs: now, flags: new Set() }).count, 0);
  game.resume();
  assert.equal(game.dailyQuests.state!.dayNumber, state.dayNumber + 1);
  assert.equal(game.dailyQuests.state!.summary!.length, 1);
  assert.equal(game.dailyQuests.completed, 0);
  game.destroy();
});

test('rerolls debit one ticket with the replacement, preserve slot and limits, and ignore stale callbacks', async t => {
  let now = new Date(2026, 11, 8, 12).getTime();
  t.mock.method(Date, 'now', () => now);
  const f = fixture(), { game } = f;
  board(f, ['station_easy', 'rings_120m', 'ads_5', 'boxes_1', 'levels']);
  assert.equal(game.dailyQuests.rerollTarget(5), undefined, 'the hard quest is never rerolled');
  const before = game.dailyQuests.state!, target = game.dailyQuests.rerollTarget(1)!;
  assert.ok(target);
  const ads = ticketedRewardedAds(game, () => undefined);
  f.controls.failingSave = true;
  await assert.rejects(ads.show('daily-quest-reroll', target), /quota/);
  assert.equal(game.data.adTickets.toSaveString(), '3e0');
  assert.equal(game.dailyQuests.state, before);
  f.controls.failingSave = false;
  assert.equal(game.redeemAdTicket('daily-ticket', 'daily-quest-reroll', target), true);
  const after = game.dailyQuests.state!;
  assert.equal(game.data.adTickets.toSaveString(), '2e0');
  assert.equal(after.rerollUsed, true);
  assert.equal(after.quests[0].slot, 1);
  assert.ok(!before.quests.some(q => dailyTemplate(q.id).family === dailyTemplate(after.quests[0].id).family));
  assert.equal(dailyTemplate(after.quests[0].id).difficulty, 'easy', 'a reroll keeps the difficulty');
  assert.equal(after.quests[0].progress.toSaveString(), '0');
  assert.equal(after.quests[2].progress.toSaveString(), '1e0', 'the ticket counts as one ad');
  assert.equal(game.redeemAdTicket('daily-ticket', 'daily-quest-reroll', target), true);
  assert.equal(game.data.adTickets.toSaveString(), '2e0');
  assert.equal(game.dailyQuests.rerollTarget(2), undefined);
  now = after.nextResetAt;
  game.dailyQuests.refresh();
  board(f);
  assert.equal(game.redeemAdTicket('late-ticket', 'daily-quest-reroll', target), false);
  assert.equal(game.data.adTickets.toSaveString(), '2e0');
  assert.equal(game.dailyQuests.reroll('late-video', target), true, 'late video is acknowledged without replacing anything');
  assert.equal(game.dailyQuests.state!.rerollUsed, false);
  assert.equal(game.dailyQuests.state!.quests[2].progress.toSaveString(), '1e0');
  game.dailyQuests.reroll('late-video', target);
  assert.equal(game.dailyQuests.state!.quests[2].progress.toSaveString(), '1e0');
  game.destroy();
});

test('purchases, manager upgrades, boxes and successful ad grants feed the matching collectors atomically', () => {
  const f = fixture(), { game } = f;
  board(f, ['station_easy', 'gate_easy', 'ads_5', 'boxes_1', 'manager_upgrade']);
  const before = game.dailyQuests.state;
  f.controls.failingSave = true;
  assert.throws(() => game.buyStation(0), /quota/);
  assert.equal(game.dailyQuests.state, before);
  f.controls.failingSave = false;
  assert.ok(game.buyStation(0));
  const door = (['gear', 'flywheel', 'motor', 'size', 'blade'] as const).find(id => game.run.doorPrice(id) && game.run.doorOffered(id))!;
  assert.ok(game.buyDoor(door));
  const id = managerRoster.find(manager => !manager.eventExclusive && !manager.premiumExclusive && manager.rarity === 'common')!.id;
  game.data.managers[id] = { level: 1, cards: 20 };
  assert.ok(game.upgradeManager(id));
  assert.ok(game.buyManagerBox('small'));
  assert.ok(game.grantIncomeBoostAd('income-video'));
  assert.ok(game.grantIncomeBoostAd('income-video'));
  for (const quest of game.dailyQuests.state!.quests) assert.equal(quest.progress.toSaveString(), '1e0');
  game.destroy();
});

test('completion milestones and impressions persist, and opening the panel never clears the red dot', () => {
  const f = fixture(), { game } = f;
  board(f);
  advance(f, 'rings', '80'); advance(f, 'rings', '30');
  game.dailyQuests.shown(); game.dailyQuests.shown();
  game.flush();
  const records = f.events('daily_quest');
  assert.deepEqual(records.filter(row => row.params.action === 'progress').map(row => row.params.progress_pct), [25, 50, 75]);
  assert.equal(records.filter(row => row.params.action === 'completed').length, 1);
  assert.equal(records.filter(row => row.params.action === 'shown').length, 5);
  const q = game.dailyQuests.state!.quests[1];
  assert.ok(dailyComplete(q));
  const provider = dailyQuestMarkers(game)[1];
  assert.equal(provider.evaluate({ nowMs: Date.now(), flags: new Set() }).count, 1);
  const day = game.dailyQuests.state!.dayNumber;
  assert.ok(game.dailyQuests.claim(2, day));
  assert.equal(provider.evaluate({ nowMs: Date.now(), flags: new Set() }).count, 0);
  game.destroy();
  const restored = f.reload();
  restored.dailyQuests.shown();
  assert.equal(f.events('daily_quest').filter(row => row.params.action === 'shown').length, 5);
  restored.destroy();
});

test('bonus can be claimed before individual rewards and a maxed card converts like box cards', () => {
  const f = fixture(), { game } = f;
  board(f); game.dailyQuests.complete();
  const state = game.dailyQuests.state!, id = state.bonus.managerId!;
  game.data.managers[id] = { level: managerCard(game.data, id).maxLevel, cards: 0 };
  game.data.cash = bn('0');
  const beforeCash = new BigNumber().set(game.data.cash);
  assert.ok(game.dailyQuests.claimBonus(state.dayNumber));
  assert.equal(game.dailyQuests.claimable, 5);
  assert.ok(game.data.cash.compareTo(beforeCash) > 0);
  assert.equal(game.dailyQuests.claimBonus(state.dayNumber), undefined);
  assert.equal(f.events('daily_quest').find(row => row.params.action === 'bonus_claimed')?.params.card_rarity, managerDef(id).rarity);
  game.destroy();
});

test('daily settings share the existing local reset boundary', () => {
  const now = new Date(2026, 2, 29, 3, 59).getTime();
  assert.equal(dailyCashDay(now, dailyQuestRules.resetHour), dailyCashDay(now));
  assert.equal(new Date(nextDailyCashDay(now)).getHours(), 4);
});

test('a committed level finish advances its daily objective once, and a failed save advances nothing', () => {
  const f = analyticsFixture({ levelIndex: 4, run: maxedRun(4), rings: '1e90' });
  board(f);
  const state = f.game.dailyQuests.state;
  f.controls.failingSave = true;
  assert.throws(() => f.game.finishLevel(), /quota/);
  assert.equal(f.game.dailyQuests.state, state);
  assert.equal(state!.quests[0].progress.toSaveString(), '0');
  f.controls.failingSave = false;
  assert.equal(f.game.finishLevel(), true);
  assert.equal(f.game.finishLevel(), false);
  assert.equal(f.game.dailyQuests.state!.quests[0].progress.toSaveString(), '1e0');
  f.game.destroy();
});

test('buying a timed boost at reset preserves the automatically granted quest timer', t => {
  let now = new Date(2026, 11, 8, 12).getTime();
  t.mock.method(Date, 'now', () => now);
  const f = fixture();
  board(f);
  const state = f.game.dailyQuests.state!;
  state.quests[0].reward = { kind: 'super_door', amount: bn('300') };
  advance(f, 'levels', '100');
  now = state.nextResetAt;
  assert.equal(f.game.ringShop.buy('doubleIncome'), true);
  assert.equal(f.game.data.consumableUntil.superDoor, now + 300_000);
  assert.ok(f.game.data.consumableUntil.doubleIncome! > now);
  f.game.destroy();
});

test('malformed saved rewards and impossible completion progress are discarded safely', () => {
  const f = fixture(), saved = saveDailyQuests(f.game.dailyQuests.state)!;
  saved.bonus.managerId = 'unknown-manager';
  assert.equal(readDailyQuests(saved), undefined);
  saved.bonus.managerId = managerRoster[0].id;
  saved.quests[0].completedAt = Date.now();
  saved.quests[0].progress = '0';
  assert.equal(readDailyQuests(saved), undefined);
  f.game.destroy();
});
