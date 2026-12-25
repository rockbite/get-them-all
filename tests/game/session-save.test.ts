import assert from 'node:assert/strict';
import test from 'node:test';
import { balance } from '../../src/game/UpgradeCatalog';
import { levelForCity, levels, preCampaignLevels } from '../../src/game/economy/Balance';
import { startingCredit } from '../../src/game/economy/LevelDef';
import { LevelRun } from '../../src/game/economy/LevelRun';
import { PlayerSave } from '../../src/storage/PlayerSave';
import { saveDailyQuests } from '../../src/game/daily-quests/DailyQuestData';
import { admit, analyticsFixture, plain, ringsText, walker } from './analyticsFixture';

const closedDoor = { gear: 0, flywheel: 0, motor: 0, size: 0, blade: 0 };
const fresh = (levelIndex: number) => new LevelRun(levels[levelIndex]).snapshot();

test('retired subway upgrades refund once, preserving station, wallet and quest earnings', () => {
  const f = analyticsFixture({ levelIndex: 0, rings: '2e1', levelSpentRings: '7e2',
    run: { ...fresh(0), stations: [6], upgrades: ['walk-1', 'a-value-1'] }, stationCredit: [9] }, false);
  for (let visit = 0; visit < 2; visit++) {
    if (visit) f.reload(false);
    const saved = f.persisted();
    assert.equal(saved.rings, '5.7e2');
    assert.equal(saved.levelSpentRings, '1.5e2');
    assert.deepEqual(saved.run.stations, [6]);
    assert.deepEqual(saved.stationCredit, [9]);
    assert.deepEqual(saved.run.upgrades, []);
  }
  f.game.destroy();
});

test('a new player starts the first level with nothing, in a version 3 save', t => {
  const now = 1_700_000_000_000;
  t.mock.method(Date, 'now', () => now);
  const f = analyticsFixture(undefined, false);
  const saved = f.persisted();
  assert.equal(saved.version, 3);
  assert.equal(saved.bannerExempt, false);
  assert.deepEqual([saved.createdAt, saved.savedAt, saved.adBreaks.introducedAt], [now, now, now]);
  assert.deepEqual([saved.rings, saved.gems, saved.admitted, saved.location, saved.levelIndex, saved.levelAdmitted], ['0', '0', 0, 0, 0, 0]);
  assert.deepEqual(saved.run, fresh(0));
  assert.deepEqual(saved.stationCredit, startingCredit(levels[0]));
  assert.deepEqual(saved.questsClaimed, []);
  // The quest cards are there from the start of the first level, and nothing else is.
  assert.deepEqual(saved.tutorials, { revealed: ['quests'], dismissed: [] });
  assert.deepEqual([saved.crankHintDone, saved.incomeBoostUntil, saved.balloonCooldown], [false, 0, balance.balloonSpawnSeconds]);
  assert.equal('balloonOffer' in saved, false);
  assert.equal(f.game.level, levels[0]);
  f.game.destroy();
});

test('a version 3 save comes back as it was written, and every save is stamped with its time', t => {
  let now = 1_700_000_000_000;
  t.mock.method(Date, 'now', () => now);
  const f = analyticsFixture({
    levelIndex: 1, location: 2, rings: ringsText(1e6), gems: 4, adTickets: '2.5e1', admitted: 900, levelAdmitted: 7, crankHintDone: true,
    incomeBoostUntil: now + 60_000, balloonCooldown: 33, lastAdGrant: 'boost', lastBalloonOfferAd: 'balloon',
    balloonOffer: { rings: ringsText(70), until: now + 20_000, seconds: 25 },
    tutorials: { revealed: ['upgrade-dock', 'quests'], dismissed: [] }, questsClaimed: ['motor'],
  });
  const { game } = f;
  assert.deepEqual(game.level, levelForCity(1, 3));
  assert.equal(game.buyStation(1), true);
  assert.equal(game.buyDoor('gear'), true);
  assert.equal(game.buyUpgrade('a-people-1'), true);
  admit(game, 0, 0, false, walker(1, 3));
  f.world.held = [2.5, 4];
  const plaza = { queued: [2, 4], slotRemainders: [.25, .875], wheelGroups: [[], [1, 1]] };
  Object.assign(f.world, { plazaSnapshot: () => plaza });
  now += 5000;
  game.destroy();

  const written = f.persisted();
  assert.equal(written.savedAt, now);
  assert.deepEqual(written.run, { stations: [1, 1], upgrades: ['a-people-1'], door: { ...closedDoor, gear: 1 } });
  assert.deepEqual(written.stationCredit, [2.5, 4]);
  assert.deepEqual(new PlayerSave().load().plaza, plaza);
  assert.deepEqual([written.admitted, written.levelAdmitted, written.location, written.gems], [903, 10, 2, '4e0']);

  const back = f.reload(false);
  assert.deepEqual(f.persisted(), written);
  const { stationCreditUnit, managerGiftSchedule, ...savedData } = written;
  assert.equal(managerGiftSchedule, 2);
  assert.equal(stationCreditUnit, 'passengers');
  assert.equal(written.adTickets, '2.5e1');
  assert.equal(written.doorPassages, '3e0', 'counts the new group and starts the migrated player at zero');
  assert.deepEqual(JSON.parse(JSON.stringify({
    ...back.data,
    levelSpentRings: back.data.levelSpentRings.toSaveString(),
    levelPeakRings: back.data.levelPeakRings.toSaveString(),
    gems: back.data.gems.toSaveString(),
    cash: back.data.cash.toSaveString(),
    adTickets: back.data.adTickets.toSaveString(),
    doorPassages: back.data.doorPassages.toSaveString(),
    dailyQuests: saveDailyQuests(back.data.dailyQuests),
  })), savedData);
  assert.deepEqual(back.run.snapshot(), written.run);
  assert.equal(back.wallet.toSave(), written.rings);
  assert.deepEqual(back.quests.claimed, ['motor']);
  assert.equal(back.balloonOfferUntil, now + 15_000);
  back.destroy();
});

test('event admissions survive travel and reload without importing an event twice', () => {
  const f = analyticsFixture({ admitted: 12345 }, false);
  const { game } = f;
  assert.equal(game.data.doorPassages.toIntegerString(), '0');
  admit(game, 0, 0, true, walker(0, 4));
  game.collectEventDoorPassages('ev1', '6e0');
  game.collectEventDoorPassages('ev2', '2e0');
  game.jumpToLevel(1);
  const back = f.reload(false);
  back.collectEventDoorPassages('ev1', '6e0');
  back.collectEventDoorPassages('ev1', '5e0');
  f.controls.failingSave = true;
  assert.throws(() => back.collectEventDoorPassages('ev1', '9e0'), /quota/);
  assert.equal(back.data.doorPassages.toIntegerString(), '12');
  f.controls.failingSave = false;
  back.collectEventDoorPassages('ev1', '9e0');
  assert.equal(back.data.doorPassages.toIntegerString(), '15');
  assert.equal(f.persisted().doorPassages, '1.5e1');
  back.destroy();
});

test('a version 2 save keeps its installed wheel, the install, ad state and analytics on entering the campaign', () => {
  const analytics = { version: 1, trackingStarted: true, features: ['promotion', 'motor'], nextTutorialStep: 3, highestLevel: 2, pending: [],
    tutorial: { turn_wheel: { step: 1, started: true, complete: true }, first_promotion: { step: 2, started: true, complete: true } } };
  const until = Date.now() + 60_000;
  const adBreaks = { introducedAt: 222, choiceShown: true, playSeconds: 90 };
  const f = analyticsFixture({
    version: 2, createdAt: 111, adBreaks: { ...adBreaks, motorUnlocked: true }, lastAdGrant: 'grant', lastBalloonOfferAd: 'balloon', analytics,
    rings: 5000, admitted: 800, crankHintDone: true, promotionSeen: true, incomeBoostUntil: until,
    levels: { promo: 9, gear: 3 }, pass: { branches: 1, stamps: 4 }, guestStamps: 6,
    tutorials: { firstVisit: { step: 'complete', revealed: ['upgrade-dock'] } },
    balloonOffer: { rings: 40, until: Date.now() + 60_000, seconds: 25 },
  }, false);
  const saved = f.persisted();
  assert.equal(saved.version, 3);
  assert.deepEqual([saved.createdAt, saved.lastAdGrant, saved.lastBalloonOfferAd], [111, 'grant', 'balloon']);
  assert.deepEqual(saved.adBreaks, adBreaks);
  assert.deepEqual(saved.analytics, { ...analytics, highestLevel: 4 });
  assert.deepEqual([saved.rings, saved.gems, saved.admitted, saved.levelIndex, saved.location], ['0', '0', 800, 3, 0]);
  assert.deepEqual([saved.crankHintDone, saved.incomeBoostUntil], [true, until]);
  assert.deepEqual(saved.tutorials, { revealed: ['upgrade-dock', 'quests', 'income-boost', 'balloon-offer'], dismissed: [] });
  assert.deepEqual(saved.run.door, { gear: 4, flywheel: 4, motor: 7, size: 3, blade: 1 });
  assert.deepEqual(f.reload(false).run.door, saved.run.door);
  for (const gone of ['balloonOffer', 'levels', 'pass', 'promotionSeen', 'guestStamps']) assert.equal(gone in saved, false, gone);
  f.game.destroy();

  // The balloon receipt had another name once.
  const older = analyticsFixture({ version: 1, lastScavengerAd: 'scavenger' }, false);
  assert.equal(older.persisted().lastBalloonOfferAd, 'scavenger');
  older.game.destroy();
});

test('a field the save cannot hold starts from its default, one field at a time', () => {
  const f = analyticsFixture({
    createdAt: -1, savedAt: 'yesterday', crankHintDone: 'yes', rings: 12, gems: -1, admitted: 1.5, location: 'x', levelIndex: 99,
    levelAdmitted: null, stationCredit: [1, 2, 3], questsClaimed: ['admit', 7], incomeBoostUntil: -4, lastAdGrant: 9,
    balloonCooldown: 1e9, balloonOffer: { rings: ringsText(5), until: Date.now() - 1, seconds: 25 },
    tutorials: { revealed: ['gems', 'no-such-part'], dismissed: 'none' },
  }, false);
  const saved = f.persisted();
  assert.ok(saved.createdAt > 0);
  assert.ok(saved.savedAt > 0);
  assert.deepEqual([saved.crankHintDone, saved.rings, saved.gems, saved.admitted, saved.location, saved.levelIndex, saved.levelAdmitted],
    [false, '0', '0', 0, 0, 0, 0]);
  assert.deepEqual(saved.stationCredit, [0]);
  assert.deepEqual(saved.questsClaimed, []);
  assert.deepEqual([saved.incomeBoostUntil, saved.balloonCooldown], [0, balance.balloonSpawnSeconds]);
  assert.equal('lastAdGrant' in saved, false);
  assert.equal('balloonOffer' in saved, false);
  // The level starts over, which brings the quest cards.
  assert.deepEqual(saved.tutorials, { revealed: ['gems', 'quests'], dismissed: [] });
  f.game.destroy();

  // Rings are BigNumber save text and never below zero.
  for (const rings of ['-5e0', 'abc', '5', '1e', '', null, { mantissa: 5 }]) {
    const bad = analyticsFixture({ rings, gems: 3 }, false);
    assert.equal(bad.persisted().rings, '0', JSON.stringify(rings));
    assert.equal(bad.persisted().gems, '3e0');
    bad.game.destroy();
  }
  // With the level under way the session writes nothing as it loads, so the save still holds the text it read.
  for (const rings of ['0', '7.5e-1', '3.3e0', '1.2345e18']) {
    const good = analyticsFixture({ rings, levelAdmitted: 1 }, false);
    assert.equal(good.persisted().rings, rings);
    assert.equal(plain(good.game.wallet.rings), Number(rings));
    good.game.destroy();
  }

  // A balloon offer needs a real amount, time left and a duration.
  const until = Date.now() + 60_000;
  for (const offer of [{ rings: '0', until, seconds: 25 }, { rings: 40, until, seconds: 25 }, { rings: ringsText(40), until, seconds: 0 }]) {
    const bad = analyticsFixture({ balloonOffer: offer }, false);
    assert.equal('balloonOffer' in bad.persisted(), false, JSON.stringify(offer));
    bad.game.destroy();
  }
  const kept = analyticsFixture({ balloonOffer: { rings: ringsText(40), until, seconds: 25 } }, false);
  assert.deepEqual(kept.persisted().balloonOffer, { rings: ringsText(40), until, seconds: 25 });
  kept.game.destroy();
});

test('a saved run that does not fit the level starts that level fresh and says so', t => {
  const warn = t.mock.method(console, 'warn', () => {});
  const fits = analyticsFixture({ rings: ringsText(50), run: { stations: [7], upgrades: [levels[0].upgrades[0].id], door: { ...closedDoor, gear: 1 } } }, false);
  assert.equal(warn.mock.callCount(), 0);
  assert.deepEqual(fits.game.run.snapshot(), { stations: [7], upgrades: [levels[0].upgrades[0].id], door: { ...closedDoor, gear: 1 } });
  fits.game.destroy();

  const top = levels[0].maxStationLevel;
  const misfits: unknown[] = [
    { stations: [3, 1], upgrades: [], door: closedDoor },
    { stations: [top + 1], upgrades: [], door: closedDoor },
    { stations: [3], upgrades: ['no-such-upgrade'], door: closedDoor },
    { stations: [3], upgrades: [], door: { ...closedDoor, blade: 5 } },
    { stations: [3], upgrades: [] },
    'run', null,
  ];
  for (const run of misfits) {
    warn.mock.resetCalls();
    const f = analyticsFixture({ rings: ringsText(50), gems: 2, questsClaimed: ['admit'], run }, false);
    assert.equal(warn.mock.callCount(), 1, JSON.stringify(run));
    assert.deepEqual(f.game.run.snapshot(), fresh(0));
    assert.deepEqual(f.persisted().run, fresh(0));
    // The rest of the save is read as usual.
    assert.deepEqual([f.persisted().rings, f.persisted().gems, f.persisted().questsClaimed], [ringsText(50), '2e0', ['admit']]);
    f.game.destroy();
  }
});

test('unreadable analytics receipts stop the load and leave the save as it was', () => {
  assert.throws(() => analyticsFixture({ rings: ringsText(9), analytics: { version: 2 } }, false), /analytics receipts are unreadable/);
  // The fixture's storage is still the global one.
  assert.deepEqual(JSON.parse(localStorage.getItem('get-them-out:player')!),
    { version: 3, wheelCatalog: 1, run: fresh(0), rings: ringsText(9), analytics: { version: 2 } });
});

test('extended campaign layouts migrate held walkers to passenger credit once and preserve purchases', () => {
  for (const [levelIndex, originalCount] of [[4,4],[5,5],[6,5]]) {
    const level = levels[levelIndex];
    const stations = Array.from({ length: originalCount }, (_, i) => 10-i);
    const credit = stations.map(n => n+.5);
    const run = { stations, upgrades: ['plaza-1'], door: { ...closedDoor, gear: 1 } };
    const f = analyticsFixture({ levelIndex, run, stationCredit: credit, rings: '3e18', questsClaimed: ['open-b'] }, false);
    const added = Array(level.stations.length-originalCount).fill(0);
    // The saved credit was counted in the wheel slots of the pre-campaign run.
    const legacy = new LevelRun(preCampaignLevels[levelIndex], { ...run, stations: [...stations, ...added] });
    const passengers = credit.map((held, i) => held * legacy.passengersPerSlot(i));
    for (let read = 0; read < 2; read++) {
      const saved = f.persisted();
      assert.deepEqual(saved.run, { ...run, stations: [...stations,...added] });
      assert.deepEqual(saved.stationCredit, [...passengers,...added]);
      assert.equal(saved.rings, '3e18');
      assert.deepEqual(saved.questsClaimed, ['open-b']);
      if (!read) f.reload(false);
    }
    f.game.destroy();
  }
});

test('an unfinished seven-layout campaign preserves its paid routes and boards, then adopts the city itinerary', () => {
  // City 47's fifth stop used to be Fast Food (five routes). Its native Mocktail Bar has four.
  const levelIndex = 4, location = 46;
  const ranks = levels[levelIndex].stations.map(() => 150);
  const held = [4, 0, 0, 0, 3];
  const plaza = { queued: held, slotRemainders: [0, .2, 0, 0, .4], wheelGroups: [[2], [], [], [], [1, 2]] };
  const receipt = 'e-value-5-3';
  const f = analyticsFixture({ levelIndex, location, stationCreditUnit: 'passengers', stationCredit: held, plaza,
    levelSpentRings: '7.3e32', rings: '4.5e40', gems: '3e2', levelAdmitted: 200,
    tutorials: { revealed: ['quests', 'income-boost', 'balloon-offer'], dismissed: [] },
    run: { stations: ranks, door: { ...closedDoor, gear: 3 }, upgrades: [receipt, 'plaza-1'] } }, false);
  assert.equal(levelForCity(levelIndex, location + 1).stations.length, 4);
  for (let load = 0; load < 2; load++) {
    if (load) f.reload(false);
    const game = f.game;
    assert.equal(game.data.venueLayout, 'previous');
    assert.equal(game.level.referenceService?.restaurant, 'FastFood');
    assert.deepEqual(game.run.stationLevels, ranks);
    assert.deepEqual(game.run.snapshot().upgrades, [receipt, 'plaza-1']);
    assert.equal(game.run.door.gear, 3);
    assert.equal(game.data.rings, '4.5e40');
    assert.equal(game.data.levelSpentRings.toSaveString(), '7.3e32');
    assert.equal(game.data.gems.toSaveString(), '3e2');
    assert.deepEqual(game.data.stationCredit, held);
    assert.deepEqual(game.data.plaza, plaza);
  }
  assert.ok(f.game.finishLevel());
  assert.equal(f.persisted().venueLayout, 'itinerary');
  const next = f.reload(false);
  assert.equal(next.levelIndex, levelIndex + 1);
  assert.equal(next.level.referenceService?.restaurant, 'DriveThru');
  assert.deepEqual(next.run.snapshot().upgrades, []);
  assert.equal(next.level.stations.length, 7);
  next.destroy();
});

test('a shared route count does not transfer an old paid crew receipt to a different restaurant', () => {
  // City 47 originally used Fine Dining's table and staff layout at the finale.
  const location = 46, levelIndex = 6, run = fresh(levelIndex);
  run.upgrades.push('motor-tune-up');
  const old = analyticsFixture({ location, levelIndex, run }, false);
  assert.equal(old.game.level.referenceService?.restaurant, 'FineDining');
  assert(old.game.run.has('motor-tune-up'));
  old.game.destroy();
  const current = analyticsFixture({ location, levelIndex, run, venueLayout: 'itinerary', levelSpentRings: '0' }, false);
  assert.equal(current.game.level.referenceService?.restaurant, 'DriveThruTakeOut');
  assert(current.game.run.has('motor-tune-up'));
  current.game.destroy();
});

test('banner exemption survives reload and upgrades older saves using their available evidence', () => {
  for (const [input, expected] of [
    [{ lastBalloonOfferAd: 'earned' }, true],
    [{ gemPurchaseReceipts: ['verified'] }, true],
    [{ adBreaks: { choiceShown: true } }, false],
    [{ bannerHistory: 'none', adBreaks: { choiceShown: true }, lastTicketGrant: 'ticket' }, false],
    [{ bannerHistory: 'interstitial' }, false],
    [{ bannerHistory: 'exempt' }, true],
  ] as const) {
    const fixture = analyticsFixture(input, false);
    assert.equal(fixture.reload(false).data.bannerExempt, expected);
    fixture.game.destroy();
  }
});
