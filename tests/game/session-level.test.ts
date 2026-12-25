import assert from 'node:assert/strict';
import test from 'node:test';
import { levelForCity, levels } from '../../src/game/economy/Balance';
import { startingCredit } from '../../src/game/economy/LevelDef';
import { LevelRun } from '../../src/game/economy/LevelRun';
import { admit, amount, analyticsFixture, maxedRun, plain, ringsText, walker } from './analyticsFixture';

const key = 'get-them-out:player';
const fresh = (levelIndex: number) => new LevelRun(levels[levelIndex]).snapshot();
const finishPrice = (levelIndex: number, city = 1) => amount(0).set(levelForCity(levelIndex, city).finishPrice);

test('a level is finished only with every station at max level and the finish price in the wallet', () => {
  const unfinished = analyticsFixture({ rings: ringsText(1e15) }, false);
  assert.equal(unfinished.game.finishLevel(), false);
  assert.equal(unfinished.game.levelFinished, false);
  unfinished.game.destroy();

  const short = analyticsFixture({ rings: finishPrice(0).sub(1).toSaveString(), run: maxedRun(0) }, false);
  assert.equal(short.game.quests.finishReady, true);
  assert.equal(short.game.finishLevel(), false);
  assert.equal(short.persisted().levelIndex, 0);
  short.game.wallet.earn(amount(1));
  assert.equal(short.game.finishLevel(), true);
  assert.equal(short.persisted().levelIndex, 1);
});

test('the final affordable motor can be bought while the finish quest is ready', () => {
  const levelIndex = 1, def = levelForCity(levelIndex, 1);
  const state = maxedRun(levelIndex);
  Object.assign(state.door, { gear: 4, flywheel: 4, motor: def.door.motor.length - 1, size: 1, blade: 0 });
  const fixture = analyticsFixture({ levelIndex, run: state, rings: def.finishPrice.toSaveString(),
    questsClaimed: def.quests!.map(quest => quest.id) });
  const { game } = fixture;
  try {
    assert.ok(game.drainingLevel);
    const price = amount(0).set(game.run.doorPrice('motor')!);
    assert.ok(game.wallet.canAfford(price));
    assert.ok(game.buyDoor('motor'));
    assert.equal(game.run.door.motor, def.door.motor.length);
    assert.equal(fixture.persisted().run.door.motor, def.door.motor.length);
    assert.equal(game.wallet.rings.compareTo(amount(0).set(def.finishPrice).sub(price)), 0);
    assert.equal(game.buyDoor('motor'), false);
    assert.equal(game.drainingLevel, false);
    game.wallet.earn(price);
    assert.ok(game.finishLevel());
    assert.equal(fixture.persisted().run.door.motor, 0);
  } finally {
    game.destroy();
  }
});

test('claiming a completed ring target saves the next level without debiting the wallet', t => {
  const now = 1_700_000_000_000;
  t.mock.method(Date, 'now', () => now);
  const adBreaks = { introducedAt: 7, choiceShown: true, playSeconds: 30 };
  const tutorials = { revealed: ['quests', 'upgrade-dock', 'income-boost', 'balloon-offer'], dismissed: [] };
  const f = analyticsFixture({
    rings: finishPrice(0).add(25).toSaveString(), run: maxedRun(0), gems: 5, admitted: 400, levelAdmitted: 380, createdAt: 5, adBreaks,
    tutorials, levelPeakRings: '5e7', questsClaimed: ['admit', 'motor'], stationCredit: [12], crankHintDone: true, incomeBoostUntil: now + 60_000,
    balloonCooldown: 12, lastAdGrant: 'boost', balloonOffer: { rings: ringsText(40), until: now + 20_000, seconds: 25 },
  });
  const { game } = f;
  let milestones = 0;
  game.onMilestone = () => { milestones++; };
  assert.equal(game.balloonOfferRings, undefined, 'an old save cannot spawn a balloon in venue one');
  const revision = game.revision, balanceBefore = game.wallet.toSave();
  assert.equal(game.finishLevel(), true);
  assert.equal(game.levelFinished, true);
  assert.equal(milestones, 1);
  // The victory screen still shows the full closing balance.
  assert.ok(game.revision > revision);
  assert.equal(game.wallet.toSave(), balanceBefore);

  const saved = f.persisted();
  assert.deepEqual([saved.levelIndex, saved.location, saved.rings, saved.levelAdmitted, saved.savedAt], [1, 0, '0', 0, now]);
  assert.deepEqual(saved.run, fresh(1));
  assert.deepEqual(saved.stationCredit, startingCredit(levels[1]));
  assert.deepEqual(saved.questsClaimed, []);
  assert.equal(saved.levelPeakRings, '0');
  assert.equal(saved.levelSpentRings, '0');
  assert.equal('balloonOffer' in saved, false);
  // What belongs to the player and not to the level is kept.
  assert.deepEqual([saved.gems, saved.admitted, saved.createdAt, saved.crankHintDone, saved.incomeBoostUntil, saved.balloonCooldown, saved.lastAdGrant],
    ['5e0', 400, 5, true, now + 60_000, 12, 'boost']);
  assert.deepEqual(saved.adBreaks, adBreaks);
  assert.deepEqual(saved.tutorials, tutorials);
  assert.deepEqual(f.events('level').map(event => [event.params.level, event.params.level_name]), [[2, 'level_2']]);

  // The session of the finished level admits, buys and saves nothing more.
  const written = f.store.get(key);
  admit(game, 0, 0, false, walker());
  game.tick(10);
  game.flush();
  assert.equal(game.finishLevel(), false);
  assert.equal(game.buyDoor('gear'), false);
  assert.equal(game.grantIncomeBoostAd('late'), false);
  assert.equal(game.grantBalloonOfferAd('late', amount(40), undefined, now + 20_000), false);
  assert.equal(game.balloonOfferRings, undefined);
  assert.equal(f.store.get(key), written);
  assert.equal(game.wallet.toSave(), balanceBefore);
  assert.equal(game.data.admitted, 400);
  // The victory card uses the finished run until the player continues.
  assert.deepEqual([game.levelIndex, game.level], [0, levels[0]]);
  assert.equal(f.controls.reloads, 0);
  game.continueToNextLevel();
  const next = game;
  const run = next.run;
  game.continueToNextLevel();
  assert.equal(next.run, run, 'a second tap keeps the new run');
  assert.equal(f.controls.reloads, 0);
  assert.deepEqual([next.levelIndex, next.level, next.levelFinished], [1, levels[1], false]);
  assert.equal(next.wallet.toSave(), '0');
  assert.deepEqual(next.run.snapshot(), fresh(1));
  assert.equal(next.data.gems.toSaveString(), '5e0');
  assert.equal(f.events('level').length, 1);
  next.destroy();
});

test('the last level leads back to the first one, in the next location', () => {
  const last = levels.length - 1;
  const f = analyticsFixture({ levelIndex: last, location: 4, rings: finishPrice(last, 5).toSaveString(), run: maxedRun(last), gems: 9 });
  assert.equal(f.game.finishLevel(), true);
  const saved = f.persisted();
  assert.deepEqual([saved.levelIndex, saved.location, saved.rings, saved.gems], [0, 5, '0', '9e0']);
  assert.deepEqual(saved.run, fresh(0));
  assert.deepEqual(saved.stationCredit, startingCredit(levels[0]));
  f.game.continueToNextLevel();
  const next = f.game;
  assert.equal(next.level.campaign?.displayedCity, 6);
  assert.equal(f.controls.reloads, 0);
  assert.deepEqual([next.levelIndex, next.data.location], [0, 5]);
  next.destroy();
});

test('a finish the save refuses leaves the level as it was, and can be made again', () => {
  const f = analyticsFixture({ rings: ringsText(finishPrice(0)), run: maxedRun(0), questsClaimed: ['admit'], levelAdmitted: 30 });
  const { game } = f, before = f.store.get(key);
  let milestones = 0;
  game.onMilestone = () => { milestones++; };
  f.controls.failingSave = true;
  assert.throws(() => game.finishLevel(), /quota/);
  assert.equal(game.levelFinished, false);
  assert.equal(milestones, 0);
  assert.deepEqual([game.data.levelIndex, game.data.location, game.data.levelAdmitted], [0, 0, 30]);
  assert.equal(game.data.questsClaimed, game.quests.claimed);
  assert.deepEqual(game.data.run, maxedRun(0));
  assert.equal(game.wallet.canAfford(game.run.finishPrice), true);
  assert.deepEqual([game.data.analytics.highestLevel, game.data.analytics.pending.length], [1, 0]);
  assert.equal(f.store.get(key), before);

  f.controls.failingSave = false;
  // The level is still being played.
  admit(game, 0, 0, false, walker());
  assert.equal(game.data.levelAdmitted, 31);
  assert.equal(game.finishLevel(), true);
  assert.deepEqual([f.persisted().levelIndex, f.persisted().admitted], [1, 1]);
  assert.equal(milestones, 1);
  assert.equal(f.events('level').length, 1);
});

test('an away report still open when the level ends is dropped with the level', () => {
  const f = analyticsFixture({ rings: ringsText(finishPrice(0)), run: maxedRun(0) });
  const { game } = f;
  game.away.tick(180);
  game.away.credit(amount(20));
  game.away.recordInput();
  const report = game.away.report!;
  assert.equal(game.finishLevel(), true);
  assert.equal(game.away.report, undefined);
  assert.equal(game.grantAwayAd('late', amount(40), report), false);
  assert.equal(f.persisted().lastAdGrant, undefined);
});
