import assert from 'node:assert/strict';
import test from 'node:test';
import { upgradeAnalyticsParams, upgradeTypes } from '../../src/analytics/UpgradeAnalytics';
import { gameContext } from '../../src/analytics/GameContext';
import { levels } from '../../src/game/economy/Balance';
import { LevelRun } from '../../src/game/economy/LevelRun';
import { admit, amount, analyticsFixture, maxedRun, plain, ringsText, walker } from './analyticsFixture';

const closedDoor = { gear: 0, flywheel: 0, motor: 0, size: 0, blade: 0 };
const level = levels[0], entry = level.upgrades[0];
const prices = new LevelRun(level);
const firstGearUnlocks = level.door.flywheel.length ? ['motor', 'flywheel'] : ['motor'];
const stationCost = prices.stationCost(0)!, gearPrice = prices.doorPrice('gear')!;

test('station, list and door purchases report the upgrade with the wallet it left; refused ones report nothing', () => {
  const entryPrice = prices.upgradePrice(entry.id);
  const afterStation = amount(2).add(gearPrice).add(entryPrice);
  const f = analyticsFixture({ rings: amount(0).set(afterStation).add(stationCost).toSaveString() });
  assert.equal(f.game.buyStation(0), true);
  assert.equal(f.game.buyDoor('gear'), true);
  assert.equal(f.game.buyUpgrade(entry.id), true);
  assert.equal(f.game.buyDoor('gear'), false);
  assert.equal(f.game.buyDoor('blade'), false);
  assert.equal(f.game.buyUpgrade(entry.id), false);
  f.game.destroy();
  const rows = f.events('upgrade');
  assert.deepEqual(rows.map(e => [e.params.upgrade_type, e.params.upgrade_level, e.params.price, e.params.currency]), [
    ['station_' + level.stations[0].id, 2, plain(stationCost), 'rings'],
    ['Gear', 1, plain(gearPrice), 'rings'],
    ['list_' + entry.id, 1, plain(entryPrice), 'rings'],
  ]);
  assert(rows.every(row => !('upgrade' in row.params)));
  assert.deepEqual(rows.map(row => row.params.level), [1, 1, 1]);
  assert.equal(rows[0].params.rings, plain(afterStation));
  assert.equal(rows[2].params.rings, 2);
  assert.deepEqual(JSON.parse(String(rows[2].params.balance)), { rings: '2' });
  // Buying the first gear opens the motor in this venue.
  assert.deepEqual(f.events('feature_unlock').map(e => e.params.feature_id), firstGearUnlocks);
});

test('gems are in the wallet context beside rings, and an empty wallet lists neither', () => {
  const f = analyticsFixture({ rings: gearPrice.toSaveString(), gems: 3 });
  assert.equal(f.game.buyDoor('gear'), true);
  const row = f.events('upgrade')[0];
  assert.equal(row.params.rings, 0);
  assert.deepEqual(JSON.parse(String(row.params.balance)), { gems: '3' });
  f.game.destroy();
});

test('door upgrades use the names on the controls, and queued events from older builds keep theirs', () => {
  assert.deepEqual(upgradeTypes, { gear: 'Gear', flywheel: 'Flywheel', motor: 'Motor', size: 'Door size', blade: 'Door blades' });
  const retained = (upgrade: string) => upgradeAnalyticsParams('upgrade', { upgrade, upgrade_level: 3 });
  assert.deepEqual(retained('motor'), { upgrade_level: 3, upgrade_type: 'Motor' });
  assert.deepEqual(retained('promo'), { upgrade_level: 3, upgrade_type: 'Walk-ins' });
  assert.deepEqual(retained('seats'), { upgrade_level: 3, upgrade_type: 'Fleet partner' });
  assert.throws(() => retained('no-such-upgrade'), /Unknown analytics upgrade/);
});

test('tutorial exposure and completion retain ordering through returns and never repeat', () => {
  const f = analyticsFixture();
  f.game.tutorialHintShown('turn_wheel');
  f.game.tutorialHintShown('turn_wheel');
  f.game.destroy(); f.reload();
  f.game.tutorialHintShown('turn_wheel');
  f.world.gate.manualAngle = 1.1;
  f.game.tick(.02);
  f.game.tick(9);
  f.game.destroy(); f.reload();
  f.game.tick(.02);
  assert.deepEqual(f.events('tutorial').map(e => [e.params.action, e.params.step, e.params.step_name]), [
    ['start', 1, 'turn_wheel'], ['complete', 1, 'turn_wheel'],
  ]);
  f.game.destroy();
});

test('existing saves baseline what the door offers, the tutorial and the level without backfill', () => {
  const f = analyticsFixture({ levelIndex: 1, rings: ringsText(1e6), crankHintDone: true,
    run: { stations: [4, 0], upgrades: [], door: { ...closedDoor, gear: 2 } } });
  f.game.tutorialHintShown('turn_wheel');
  assert.equal(f.rows.size, 0);
  assert.equal(f.game.buyDoor('motor'), true);
  f.game.destroy();
  assert.deepEqual(f.events('feature_unlock').map(e => e.params.feature_id), ['size']);
  assert.equal(f.events('level').length, 0);
  assert.equal(f.events('upgrade')[0].params.level, 2);
});

test('enabling analytics after disabled gameplay baselines prior unlocks without losing future tracking', () => {
  const f = analyticsFixture({ levelIndex: 1, rings: ringsText(1e6) }, false);
  assert.equal(f.game.buyDoor('gear'), true);
  assert.equal(f.rows.size, 0);
  f.game.destroy(); f.reload();
  assert.equal(f.rows.size, 0);
  assert.equal(f.game.buyDoor('motor'), true);
  f.game.destroy();
  assert.deepEqual(f.events('feature_unlock').map(e => e.params.feature_id), ['size']);
});

test('failed delivery retains outcome records across reload with original action context', () => {
  const f = analyticsFixture({ rings: gearPrice.toSaveString() });
  f.controls.accepting = false;
  assert.equal(f.game.buyDoor('gear'), true);
  f.game.wallet.earn(amount(1000));
  f.game.destroy();
  const original = f.persisted().analytics.pending;
  assert.deepEqual(original.map((event: { name: string }) => event.name), ['upgrade', ...firstGearUnlocks.map(() => 'feature_unlock')]);
  assert.equal(original[0].params.rings, 0);
  f.controls.accepting = true;
  f.reload();
  assert.deepEqual([...f.rows.values()], original);
  assert.equal(f.persisted().analytics.pending.length, 0);
  f.game.destroy(); f.reload();
  assert.equal(f.rows.size, original.length);
  f.game.destroy();
});

test('finishing a level records the level reached once, and purchases in it carry the new level', () => {
  const closingBalance = amount(0).set(level.finishPrice).add(7);
  const f = analyticsFixture({ rings: closingBalance.toSaveString(), run: { ...maxedRun(0), door: { ...closedDoor, gear: 1, motor: 1 } } });
  assert.equal(f.game.finishLevel(), true);
  assert.equal(f.game.finishLevel(), false);
  const reached = f.events('level')[0];
  assert.deepEqual([reached.params.level, reached.params.level_name], [2, 'level_2']);
  // The wallet in the event is what the finished level left behind.
  assert.equal(reached.params.rings, plain(closingBalance));
  assert.equal(f.persisted().analytics.highestLevel, 2);
  f.reload();
  for (const upgrade of ['gear', 'motor'] as const) {
    f.game.wallet.earn(f.game.run.doorPrice(upgrade)!);
    assert.equal(f.game.buyDoor(upgrade), true);
  }
  assert.deepEqual(f.events('upgrade').map(e => [e.params.upgrade_level, e.params.level]), [[2, 2], [1, 2]]);
  f.game.destroy();
  assert.deepEqual(f.events('feature_unlock').map(e => e.params.feature_id), ['size']);
  assert.equal(f.events('level').length, 1);
});

test('the first layout in the next city records a new absolute level', () => {
  const last = levels.length - 1;
  const f = analyticsFixture({ levelIndex: last, rings: ringsText(levels[last].finishPrice), run: maxedRun(last) });
  assert.equal(f.game.finishLevel(), true);
  assert.equal(f.persisted().levelIndex, 0);
  assert.deepEqual(f.events('level').map(row => row.params.level), [levels.length + 1]);
  assert.equal(f.persisted().analytics.highestLevel, levels.length + 1);
});

test('save failure rolls back a purchase and a finished level with their receipts before a retry', () => {
  const f = analyticsFixture({ rings: amount(0).set(prices.finishPrice).add(gearPrice).toSaveString(), run: maxedRun(0) });
  f.controls.failingSave = true;
  assert.throws(() => f.game.buyDoor('gear'));
  assert.throws(() => f.game.finishLevel());
  assert.equal(f.game.data.analytics.pending.length, 0);
  assert.equal(f.game.data.analytics.highestLevel, 1);
  f.controls.failingSave = false;
  assert.equal(f.game.buyDoor('gear'), true);
  assert.equal(f.game.finishLevel(), true);
  assert.equal(f.events('upgrade').length, 1);
  assert.equal(f.events('level').length, 1);
});

test('native boost grants retain one reward record through failed save, enqueue failure, and recovery', () => {
  const f = analyticsFixture();
  f.controls.failingSave = true;
  assert.throws(() => f.game.grantIncomeBoostAd('boost-1'));
  assert.equal(f.game.data.incomeBoostUntil, 0);
  assert.equal(f.game.data.lastAdGrant, undefined);
  assert.equal(f.game.data.analytics.pending.length, 0);
  f.controls.failingSave = false; f.controls.accepting = false;
  assert(f.game.grantIncomeBoostAd('boost-1'));
  const until = f.game.data.incomeBoostUntil;
  assert(f.game.grantIncomeBoostAd('boost-1'));
  assert.equal(f.game.data.incomeBoostUntil, until);
  f.game.destroy(); f.controls.accepting = true; f.reload();
  assert(f.game.grantIncomeBoostAd('boost-1'));
  assert.equal(f.game.grantIncomeBoostAd(''), false);
  const rewards = f.events('reward_claim');
  assert.equal(rewards.length, 1);
  assert.deepEqual([rewards[0].params.reward_type, rewards[0].params.value, rewards[0].params.duration_sec], ['income_boost', 1, 300]);
  f.game.destroy();
});

test('Balloon offer credits the quoted rings once across storage failures, other ads and recovery', () => {
  const f = analyticsFixture({ levelIndex: 2, rings: ringsText(10), tutorials: { revealed: ['balloon-offer'], dismissed: [] } });
  f.game.startBalloonOffer(amount(25), 30);
  f.controls.failingSave = true;
  const expires = f.game.balloonOfferUntil, offered = f.game.balloonOfferRings!;
  assert.throws(() => f.game.grantBalloonOfferAd('flight', offered, undefined, expires));
  assert.equal(plain(f.game.wallet.rings), 10);
  assert.equal(f.game.balloonOfferRings, offered);
  assert.equal(f.game.data.lastBalloonOfferAd, undefined);
  f.controls.failingSave = false;
  assert(f.game.grantBalloonOfferAd('flight', offered, undefined, expires));
  assert.equal(f.game.balloonOfferRings, undefined);
  assert.equal(f.persisted().lastBalloonOfferAd, 'flight');
  assert(f.game.grantIncomeBoostAd('boost'));
  f.reload();
  f.game.startBalloonOffer(amount(25), 60);
  // The same receipt again, as a recovered native reward would deliver it from its payload.
  assert(f.game.grantBalloonOfferAd('flight', amount(25), undefined, expires));
  assert.equal(plain(f.game.wallet.rings), 35);
  assert.equal(plain(f.game.balloonOfferRings!), 25);
  assert.equal(f.game.grantBalloonOfferAd('', amount(25), undefined, f.game.balloonOfferUntil), false);
  assert.equal(f.game.grantBalloonOfferAd('zero', amount(0), undefined, f.game.balloonOfferUntil), false);
  assert.equal(plain(f.game.wallet.rings), 35);
  const claims = f.events('reward_claim').filter(e => e.params.reward_id === 'balloon_offer');
  assert.deepEqual(claims.map(e => [e.params.reward_type, e.params.value]), [['rings', 25]]);
  f.game.destroy();
});

test('an expired balloon flight can pay a started ad without consuming the next offer', t => {
  const f = analyticsFixture({ levelIndex: 2, rings: ringsText(10), tutorials: { revealed: ['balloon-offer'], dismissed: [] } });
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  f.game.startBalloonOffer(amount(25), 30);
  const firstFlight = f.game.balloonOfferUntil, first = f.game.balloonOfferRings!;
  now += 29999;
  assert.equal(f.game.balloonOfferRings, first);
  now++;
  assert.equal(f.game.balloonOfferRings, undefined);
  f.game.startBalloonOffer(amount(25), 30);
  const second = f.game.balloonOfferRings!;
  // Each flight has its own amount, so the HUD can tell one from the next.
  assert.notEqual(second, first);
  assert(f.game.grantBalloonOfferAd('late-video', first, undefined, firstFlight));
  assert.equal(plain(f.game.wallet.rings), 35);
  assert.equal(f.game.balloonOfferRings, second);
  f.game.destroy();
});

test('recovered ad grant retains origin identity but captures the fulfilled wallet and event time', () => {
  const f = analyticsFixture({ rings: ringsText(10), levelIndex: 1 });
  f.controls.isPayer = 1;
  const origin = { session_id: 'ad-origin', session_number: 8, level: 1, gameplay_time: 700, build: 'original-build',
    rings: 1, balance: '{"rings":"1"}', time: 1, local_time: 'old-time', is_payer: 0 };
  const report = { id: 'report-origin', seconds: 180, rings: amount(20), people: 2, bought: 0 };
  assert(f.game.grantAwayAd('recovered', amount(40), report, origin));
  const row = f.events('away_report')[0];
  assert.equal(row.params.session_id, 'ad-origin');
  assert.equal(row.params.level, 1);
  assert.equal(row.params.gameplay_time, 700);
  assert.equal(row.params.build, 'original-build');
  assert.equal(row.params.rings, 50);
  assert.equal(JSON.parse(String(row.params.balance)).rings, '50');
  assert.deepEqual([row.params.base_rings, row.params.bonus_rings], [20, 40]);
  assert.equal(row.params.is_payer, 1);
  assert.equal(row.params.local_time, '1970-01-01 00:02:03');
  assert.equal(row.params.time, undefined);
  assert.equal(row.time, 123456);
  assert(f.game.grantIncomeBoostAd('delayed-boost', origin));
  const boost = f.events('reward_claim')[0];
  assert.equal(boost.params.session_id, 'ad-origin');
  assert.equal(boost.params.rings, 50);
  assert.equal(JSON.parse(String(boost.params.balance)).rings, '50');
  assert.equal(boost.params.is_payer, 1);
  assert.equal(boost.params.duration_sec, 300);
  f.game.destroy();
});

test('a recovered away grant commits rings and receipt together, even if the first write fails', () => {
  const f = analyticsFixture({ rings: ringsText(4) });
  f.controls.failingSave = true;
  const grant = () => f.game.grantAwayAd('ad-1', amount(8));
  assert.throws(grant);
  assert.equal(plain(f.game.wallet.rings), 4);
  assert.equal(f.game.data.lastAdGrant, undefined);
  f.controls.failingSave = false;
  assert.equal(grant(), true);
  assert.equal(grant(), true);
  assert.equal(plain(f.game.wallet.rings), 12);
  assert.equal(f.persisted().lastAdGrant, 'ad-1');
  // The refused attempt took its rings back out, which leaves float noise in the saved text.
  assert.equal(Number(Number(f.persisted().rings).toPrecision(12)), 12);
  f.game.destroy();
});

test('away report logs actual exposure and exactly one chosen outcome, retaining recovered report identity', () => {
  const f = analyticsFixture({ stationCredit: [0] });
  f.game.away.tick(180); f.game.away.credit(amount(20)); f.game.away.recordInput();
  const report = f.game.away.report!;
  assert.equal(plain(report.rings), 20);
  assert.equal(f.events('away_report').length, 0);
  f.game.showAwayReport(report); f.game.showAwayReport(report);
  // The ad's reward handler rebuilds the report from its payload.
  const recovered = () => ({ ...report, rings: amount(20) });
  assert(f.game.grantAwayAd('away-1', amount(40), recovered()));
  assert(f.game.grantAwayAd('away-1', amount(40), recovered()));
  f.game.finishAwayReport(report, false, true);
  assert.deepEqual(f.events('away_report').map(e => [e.params.action, e.params.report_id, e.params.base_rings, e.params.bonus_rings]),
    [['shown', report.id, 20, 0], ['bonus_claim', report.id, 20, 40]]);
  assert.equal(f.events('reward_claim').length, 0);
  assert.equal(plain(f.game.wallet.rings), 40);
  f.game.away.tick(180); f.game.away.credit(amount(2)); f.game.away.recordInput();
  const next = f.game.away.report!;
  f.game.showAwayReport(next); f.game.finishAwayReport(next, false);
  assert.equal(f.events('away_report').at(-1)?.params.action, 'continue');
  assert.equal(plain(f.game.wallet.rings), 40);

  // Where the caller applies the reward, finishing the report adds the ad's share of it.
  f.game.away.tick(180); f.game.away.credit(amount(5)); f.game.away.recordInput();
  const rewarded = f.game.away.report!;
  f.game.finishAwayReport(rewarded, true);
  assert.equal(f.game.away.report, undefined);
  assert.equal(plain(f.game.wallet.rings), 50);
  assert.deepEqual([f.events('away_report').at(-1)?.params.action, f.events('away_report').at(-1)?.params.bonus_rings], ['bonus_claim', 10]);
  f.game.destroy();
});

test('fresh campaign boot, weighted admissions, visible prompts and accepted actions survive retries', () => {
  const f = analyticsFixture(undefined, false);
  // Startup recovery reads and writes a fresh save before GameSession binds analytics.
  f.game.destroy(); f.reload();
  assert.equal(f.events('level_start').length, 1);
  assert.equal(f.events('level_start')[0].params.station_progress_pct, 0);
  f.controls.accepting = false;
  const q = f.game.quests.active()[0];
  assert.equal(f.game.claimQuest(q), false);
  admit(f.game, 0, 0, false, walker(0, 2));
  admit(f.game, 0, 0, false, walker(0, 2));
  f.game.tutorialHintShown('claim_admission_quest');
  f.controls.failingSave = true;
  assert.throws(() => f.game.claimQuest(q));
  assert.deepEqual(f.game.quests.claimed, []);
  assert.equal(f.game.data.analytics.pending.some(e => e.name === 'quest'), false);
  f.controls.failingSave = false;
  assert.equal(f.game.claimQuest(q), true);
  assert.equal(f.game.claimQuest(q), false);
  f.game.tutorialHintShown('open_upgrade_dock');
  f.game.tutorialPanelOpened('open_upgrade_dock', 'guide', 'gear');
  f.game.tutorialHintShown('open_first_station_card');
  f.game.tutorialPanelOpened('open_first_station_card', 'tap', 0);
  f.game.destroy(); f.controls.accepting = true; f.reload();
  f.game.tutorialPanelOpened('open_upgrade_dock', 'tap', 'gear');
  f.game.tutorialPanelOpened('open_first_station_card', 'tap', 0);
  assert.deepEqual(f.events('tutorial').map(({params: p}) => [p.step, p.step_name, p.action]), [
    [2, 'admit_1', 'complete'], [3, 'admit_2', 'complete'], [4, 'admit_3', 'complete'],
    [5, 'claim_admission_quest', 'start'], [5, 'claim_admission_quest', 'complete'],
    [6, 'open_upgrade_dock', 'start'], [6, 'open_upgrade_dock', 'complete'],
    [7, 'open_first_station_card', 'start'], [7, 'open_first_station_card', 'complete'],
  ]);
  const panels = f.events('tutorial').filter(e => e.params.open_source);
  assert.deepEqual(panels.map(e => [e.params.open_source, e.params.target_id]), [['guide', 'gear'], ['tap', 'a']]);
  assert.deepEqual(f.events('quest').map(e => [e.params.level, e.params.quest_id, e.params.action]), [[1, 'admit', 'claimed']]);
  assert.equal(f.events('level_start').length, 1);
  f.game.destroy();
});

test('station rank progress separates the free rank, paid openings, stars, maxing and venue passage', () => {
  const f = analyticsFixture({ rings: ringsText(1e15) });
  f.game.tutorialPanelOpened('open_first_station_card', 'tap', 0);
  assert.equal(f.events('tutorial').length, 0); // Old save, exposure history unknown.
  f.controls.failingSave = true;
  assert.throws(() => f.game.buyStation(0));
  assert.equal(gameContext(f.game).station_progress_pct, 0);
  f.controls.failingSave = false;
  while (f.game.buyStation(0)) { /* max the starting station */ }
  const rows = f.events('upgrade');
  assert.equal(rows.length, 24);
  const first = rows[0].params, last = rows.at(-1)!.params;
  assert.deepEqual([first.station_id, first.station_action, first.upgrade_level, first.station_progress_pct], ['a', 'upgrade', 2, 4]);
  assert.deepEqual([last.station_star, last.station_ranks_bought, last.station_ranks_required, last.station_progress_pct], [true, 24, 24, 100]);
  assert.equal(gameContext(f.game).station_progress_pct, 100);
  assert.equal(f.events('level_complete').length, 0);
  f.controls.failingSave = true;
  assert.throws(() => f.game.finishLevel());
  assert.equal(f.game.data.analytics.pending.some(e => e.name === 'level_complete'), false);
  f.controls.failingSave = false;
  assert(f.game.finishLevel());
  assert.deepEqual(f.events('level_complete').map(e => [e.params.level, e.params.station_progress_pct]), [[1, 100]]);
  assert.equal(f.events('level_start').length, 0);
  f.reload(); // Reopening after Finish is also a real entry to level 2.
  f.game.wallet.earn(f.game.run.stationCost(1)!);
  assert(f.game.buyStation(1));
  const opened = f.events('upgrade').at(-1)!.params;
  assert.deepEqual([opened.level, opened.station_action, opened.station_id, opened.stations_open, opened.station_ranks_bought,
    opened.station_ranks_required, opened.station_progress_pct], [2, 'open', 'b', 2, 1, 99, 1]);
  f.game.destroy(); f.reload();
  assert.deepEqual(f.events('level_start').map(e => [e.params.level, e.params.station_progress_pct]), [[2, 0]]);
  f.game.destroy();
});
