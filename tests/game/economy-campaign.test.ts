import assert from 'node:assert/strict';
import test from 'node:test';
import { parseRemoteConfigDocument } from '../../src/lte/contract/remoteConfig';
import { remoteConfig } from '../../src/remote-config/RemoteConfig';
import { BigNumber } from '../../src/game-data/BigNumber';
import { campaignPosition, levelForCity, levels, preCampaignLevels } from '../../src/game/economy/Balance';
import { cityPriceMultiplier, referenceDishValue, referencePrepSeconds, referenceRankPrice } from '../../src/game/economy/EconomicReference';
import { LevelRun } from '../../src/game/economy/LevelRun';
import { analyticsFixture, maxedRun } from './analyticsFixture';

const saved = (text: string) => BigNumber.fromSaveString(text);
function matches(actual: BigNumber, expected: string) {
  const ratio = new BigNumber().set(actual).div(saved(expected));
  assert.ok(!ratio.lessThen(new BigNumber().set(1 - 1e-8)) && !new BigNumber().set(1 + 1e-8).lessThen(ratio),
    `${actual.toSaveString()} vs ${expected}`);
}

test('the ordinary Eatventure stand, food stand and truck use their recovered native price and dish exceptions', () => {
  const out = new BigNumber();
  matches(referenceRankPrice(0, 0, 2, 1, out), '3.7799999713897705e0');
  matches(referenceDishValue(0, 0, 4, out), '9.609676942557377e0');
  matches(referenceDishValue(0, 0, 5, out), '1.0883913409951274e1');
  matches(referenceDishValue(2, 0, 10, out), '3.198408547206896e1');
  matches(referenceRankPrice(1, 1, 0, 1, out), '5e1');
  matches(referenceRankPrice(2, 1, 0, 1, out), '2.5e2');
  matches(referenceDishValue(1, 1, 1, out), '8e1');
  matches(referenceDishValue(2, 1, 1, out), '3.2e2');
  assert.deepEqual([0, 1, 2].map(referencePrepSeconds), [5, 10, 15]);
  matches(new BigNumber().set(levels[0].finishPrice), '8.460712618647755e2');
  matches(new BigNumber().set(levels[6].finishPrice), '3.3525753061289136e35');
});

test('station and shop prices scale by city while gear prices and dish values survive map rotation', () => {
  const first = new LevelRun(levelForCity(2, 1));
  for (const [city, factor] of [[1,'1e0'], [22,'3.1e0'], [23,'4e0'], [60,'4.1e1'], [61,'4.2e1'], [161,'1.42e2']] as const) {
    const multiplier = cityPriceMultiplier(city);
    matches(multiplier, factor);
    const run = new LevelRun(levelForCity(2, city));
    for (const [price, base] of [[run.stationCost(0)!, first.stationCost(0)!], [run.stationCost(2)!, first.stationCost(2)!],
      [run.finishPrice, first.finishPrice],
      [run.upgradePrice(run.def.upgrades[0].id), first.upgradePrice(first.def.upgrades[0].id)]]) {
      matches(price, new BigNumber().set(base).mul(multiplier).toSaveString());
    }
    assert.equal(run.doorPrice('gear')!.compareTo(first.doorPrice('gear')!), 0);
    assert.equal(run.def.layoutId, first.def.layoutId);
    matches(run.referenceIncomeAt(0, 1, new BigNumber()), '1.2e0');
  }
  assert.throws(() => levelForCity(2, 0), /City/);
});

test('level 420 and later map passes advance, reset the door at city boundaries, and pay each level receipt once', () => {
  for (const location of [59, 119]) {
    const last = levels.length - 1, current = levelForCity(last, location + 1);
    const f = analyticsFixture({ location, levelIndex: last,
      analytics: { version: 1, trackingStarted: true, highestLevel: 7, nextTutorialStep: 1, features: [], tutorial: {}, pending: [] },
      rings: new BigNumber().set(current.finishPrice).toSaveString(),
      run: { ...maxedRun(last), door: { gear: 1, flywheel: 0, motor: 1, size: 0, blade: 0 } } });
    assert.equal(f.game.data.analytics.highestLevel, (location + 1) * levels.length);
    assert.equal(f.game.finishLevel(), true);
    const next = f.reload();
    const pos = campaignPosition(next.data.location, next.levelIndex);
    assert.deepEqual([pos.displayedCity, pos.mapCity, pos.mapPass, pos.levelNumber, pos.absoluteLevel],
      [location + 2, 1, (location + 1) / 60 + 1, 1, (location + 1) * levels.length + 1]);
    assert.deepEqual(next.level.campaign, { levelIndex: 0, displayedCity: location + 2 });
    assert.equal(next.run.door.gear, 1);
    assert.equal(next.level.layoutId, levels[0].layoutId);
    assert.deepEqual(f.events('level').map(event => event.params.level), [pos.absoluteLevel]);
    next.destroy();
    assert.deepEqual(f.reload().run.snapshot(), next.run.snapshot());
    assert.equal(f.events('level').length, 1);
    f.game.destroy();
  }
});

test('legacy missing spending is reconstructed at the price actually paid before the city curve', () => {
  const original = new LevelRun(preCampaignLevels[0]), spent = new BigNumber().set(original.stationCost(0)!);
  const f = analyticsFixture({ location: 60, levelIndex: 0, run: { ...original.snapshot(), stations: [2] } }, false);
  matches(f.game.data.levelSpentRings, spent.toSaveString());
  matches(f.game.run.stationCost(0)!, referenceRankPrice(0, 0, 2, 61, new BigNumber()).toSaveString());
  assert.deepEqual(f.game.level.campaign, { levelIndex: 0, displayedCity: 61 });
  f.game.destroy();
});

test('a repeat city retains its authored quest receipts and prices the remaining ring target in its own city', () => {
  const f = analyticsFixture({ location: 60, levelIndex: 0, questsClaimed: ['admit', 'first-gear'],
    levelSpentRings: '8e4', rings: '8.2e3' });
  const [quest] = f.game.quests.active();
  assert.equal(quest.id, 'reach-rings');
  if (quest.kind !== 'rings') assert.fail('Expected ring quest');
  matches(quest.target, '8.82e4');
  assert.equal(f.game.claimQuest(quest), true);
  assert.deepEqual(f.reload().quests.claimed, ['admit', 'first-gear', 'reach-rings']);
  f.game.destroy();
});

test('the assigned difficulty prices a campaign purchase, smooths early ranks and falls back as a unit', t => {
  const easy = { priceMultiplier: 0.6, smoothEarlyRanks: true };
  const baseline = { priceMultiplier: 1, smoothEarlyRanks: false };
  const entry = { key: 'difficulty_variant', kind: 'object', value: baseline, test: 1,
    groups: [{ name: 'easy', percent: 100, value: easy }] };
  const used: string[] = [];
  remoteConfig.activate(parseRemoteConfigDocument({ entries: [entry] }), 'fixture', m => used.push(m.group));
  t.after(() => remoteConfig.activate({ entries: [] }, ''));
  const f = analyticsFixture({ levelIndex: 2, rings: '1.5e2', levelSpentRings: '0' });
  const { run } = f.game;
  matches(run.stationCost(1)!, '1.5e2');
  matches(run.stationCost(2)!, '7.5e3');
  const ordinary = new LevelRun(levels[2]);
  matches(run.finishPrice, new BigNumber().set(ordinary.finishPrice).mul(0.6).toSaveString());
  const upgrade = run.def.upgrades[0].id;
  matches(run.upgradePrice(upgrade), new BigNumber().set(ordinary.upgradePrice(upgrade)).mul(0.6).toSaveString());
  assert.equal(run.doorPrice('gear')!.compareTo(ordinary.doorPrice('gear')!), 0);
  assert.equal(run.stationValue(0)!.compareTo(ordinary.stationValue(0)!), 0);
  assert.equal(f.game.buyStation(1), true);
  matches(f.game.data.levelSpentRings, '1.5e2');
  assert.equal(f.reload().run.stationLevels[1], 1);
  assert.deepEqual(used, ['easy']);
  const out = new BigNumber();
  matches(referenceRankPrice(2, 0, 2, 1, out, easy), '2.734512998899579e0');
  matches(referenceRankPrice(2, 0, 11, 1, out, easy), '1.1145129988995793e1');
  matches(referenceRankPrice(2, 0, 2, 1, out, { ...easy, smoothEarlyRanks: false }), '2.1600000858306885e0');

  for (const invalid of [null, '{broken', {}, { priceMultiplier: 0.6 }, { ...easy, priceMultiplier: 0 }]) {
    const raw = { entries: [{ ...entry, value: invalid }] };
    remoteConfig.activate(parseRemoteConfigDocument(raw), 'fixture');
    assert.deepEqual(remoteConfig.difficulty(), baseline);
    matches(f.reload().run.stationCost(2)!, '1.25e4');
  }
});
