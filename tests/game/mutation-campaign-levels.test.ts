import assert from 'node:assert/strict';
import test from 'node:test';
import mutate from './fixtures/outpost-campaign.mutation.js';
import { BigNumber } from '../../src/game-data/BigNumber';
import { balanceAmount } from '../../src/game-data/balance/amount';
import { bundledBalance } from '../../src/game-data/balance/source';
import { activateBalance } from '../../src/game-data/balance/runtime';
import { applyChanges, diffBalance, makeArtifact, materializeArtifact } from '../../src/game-data/balance/patch';
import { readCampaignLevelBalances } from '../../src/game-data/balance/campaignLevels';
import { levelForCity } from '../../src/game/economy/Balance';
import { LevelRun } from '../../src/game/economy/LevelRun';
import { QuestLog } from '../../src/game/economy/Quests';
import { calibratedCrowdStep, crowdBalance } from '../../src/game/economy/CrowdProgression';
import { beginVenue } from '../../src/game/session/beginVenue';
import { analyticsFixture } from './analyticsFixture';

function treatment() {
  const data = structuredClone(bundledBalance);
  mutate(data, { amount: balanceAmount });
  return data;
}

function close(actual: BigNumber, expected: BigNumber) {
  const tolerance = balanceAmount('1.000000001');
  assert.ok(actual.compareTo(new BigNumber().set(expected).mul(tolerance)) <= 0, `${actual.toSaveString()} > ${expected.toSaveString()}`);
  assert.ok(actual.compareTo(new BigNumber().set(expected).div(tolerance)) >= 0, `${actual.toSaveString()} < ${expected.toSaveString()}`);
}

test('Outpost level 4 reaches rank 100 with the requested prices, income and production; untargeted venues stay unchanged', async t => {
  t.after(() => activateBalance(bundledBalance));
  const unchanged = [levelForCity(6, 1), levelForCity(3, 2), levelForCity(4, 2), levelForCity(5, 2)];
  const data = treatment(), artifact = await makeArtifact(diffBalance(bundledBalance, data), []);
  assert.deepEqual(artifact.changes.map(row => row.path), [['campaignLevels']]);
  activateBalance((await materializeArtifact(artifact)).data, artifact);
  assert.deepEqual([levelForCity(6, 1), levelForCity(3, 2), levelForCity(4, 2), levelForCity(5, 2)], unchanged);
  const entry = beginVenue(3, 0), run = new LevelRun(levelForCity(3, 1), entry.run);
  assert.equal(run.def.maxStationLevel, 100);
  assert.deepEqual(run.def.starLevels, [10, 25, 50, 75, 100]);
  assert.ok(run.def.stations.every(row => row.stars.length === 5));
  assert.equal(run.finishPrice.toSaveString(), '6e12');
  for (let i = 0; i < 4; i++) {
    const station = balanceAmount('50').pow(i), growth = new BigNumber().set(Math.fround([1.2, 1.167, 1.172, 1.175][i]));
    while (run.stationLevels[i] < 100) {
      const rank = run.stationLevels[i];
      const price = rank ? new BigNumber().set(growth).pow(rank - 1).mul(balanceAmount('3')) : balanceAmount('5');
      close(run.stationCost(i)!, price.mul(station));
      assert.equal(run.upgradeStation(i), true);
    }
    assert.equal(run.stationCost(i), undefined);
    assert.equal(run.upgradeStation(i), false);
  }
  assert.equal(run.stationsMaxed, true);
  const baseIncome = run.def.stations.map((_, i) => run.referenceIncomeAt(i, 100, new BigNumber()));
  const seconds = run.def.stations.map((_, i) => run.outingSeconds(i));
  const global = run.def.upgrades.find(row => row.id === 'all-value-1')!;
  assert.equal(global.value, 5);
  assert.equal(new BigNumber().set(global.price).toSaveString(), '2.7e11');
  for (const row of run.upgradeOrder) if (row.value || row.cookSpeedIncrease) assert.equal(run.buyUpgrade(row.id), true);
  const profit = [3000, 150, 150, 15], speed = [8, 4, 4, 4];
  for (let i = 0; i < 4; i++) {
    assert.equal(seconds[i] / run.outingSeconds(i), speed[i]);
    close(run.referenceIncomeAt(i, 100, new BigNumber()), baseIncome[i].mul(new BigNumber().set(profit[i] * speed[i] * 5)));
  }
  const quests = new QuestLog(run, () => 0, () => BigNumber.ZERO, []);
  while (quests.active().some(quest => quest.id !== 'finish')) {
    for (const quest of quests.active()) {
      assert.ok(!quest.id.endsWith('-150'));
      if (quest.id !== 'finish') assert.equal(quests.claim(quest, () => {}), true);
    }
  }
  assert.equal(quests.finishReady, true);
  assert.equal(run.crowdStep, crowdBalance.stepsPerLevel);
  const steps = new Set(Array.from({ length: 400 }, (_, rank) => calibratedCrowdStep(run.def.id, rank, 399)));
  assert.equal(steps.size, crowdBalance.stepsPerLevel);
});

test('level 5 uses Outpost shop prices and rank growth while preserving all upgrade effects and rank-150 income', async t => {
  t.after(() => activateBalance(bundledBalance));
  const baseline = levelForCity(4, 1), original = new LevelRun(baseline);
  const oldRun = new LevelRun(baseline, { ...original.snapshot(), stations: [150, 150, 150, 150, 150],
    upgrades: baseline.upgrades.map(row => row.id) });
  const data = treatment(), artifact = await makeArtifact(diffBalance(bundledBalance, data), []);
  activateBalance((await materializeArtifact(artifact)).data, artifact);
  const run = new LevelRun(levelForCity(4, 1), beginVenue(4, 0).run);
  assert.equal(run.def.maxStationLevel, 150);
  assert.deepEqual(run.def.starLevels, baseline.starLevels);
  assert.equal(run.finishPrice.toSaveString(), '1.3e19');
  assert.equal(run.def.campaignBalance!.upgradePrices!.length, 52);
  assert.deepEqual(run.def.upgrades.map(({ price, ...effect }) => effect), baseline.upgrades.map(({ price, ...effect }) => effect));
  // Independent RV Park price landmarks, including swapped hires/guests and the rounded source amounts.
  const sourcePrices = {
    'crew-2': '3000', 'commuters-3': '15000', 'crew-6': '100e9',
    'a-value-20-5': '800e9', 'd-walkers-2-2': '120e9', 'all-value-1': '13e12',
    'b-value-10-4': '37.1e9', 'c-value-10-4': '1.86e12', 'd-value-5-3': '1.13e12',
    'e-value-3-1': '188e9', 'e-value-5-3': '56.3e12', 'e-value-10-4': '4.64e15', 'e-value-20-5': '750e15',
  };
  for (const [id, price] of Object.entries(sourcePrices))
    close(run.upgradePrice(id), balanceAmount(price).mul(balanceAmount('1.1333333253860474')));
  for (let i = 0; i < 5; i++) {
    const station = balanceAmount('50').pow(i), growth = new BigNumber().set(Math.fround([1.2, 1.2, 1.157, 1.157, 1.152][i]));
    while (run.stationLevels[i] < 150) {
      const rank = run.stationLevels[i];
      const price = rank ? new BigNumber().set(growth).pow(rank - 1).mul(balanceAmount('3')) : balanceAmount('5');
      close(run.stationCost(i)!, price.mul(station));
      assert.equal(run.upgradeStation(i), true);
    }
    assert.equal(run.upgradeStation(i), false);
  }
  assert.equal(run.stationsMaxed, true);
  for (const row of run.upgradeOrder) assert.equal(run.buyUpgrade(row.id), true);
  for (let i = 0; i < 5; i++) {
    close(run.referenceIncomeAt(i, 150, new BigNumber()), oldRun.referenceIncomeAt(i, 150, new BigNumber()));
    assert.equal(run.outingSeconds(i), oldRun.outingSeconds(i));
  }
  // A pre-existing run remains on its original prices even while the treatment is active.
  const resumed = new LevelRun(levelForCity(4, 1), original.snapshot());
  assert.equal(resumed.upgradePrice('a-value-20-5').toSaveString(), '1.2e11');
  assert.equal(resumed.finishPrice.toSaveString(), original.finishPrice.toSaveString());
});

test('level-5 purchases charge the overridden amount and retain prices across changed treatment, rollback and departure', t => {
  t.after(() => activateBalance(bundledBalance));
  activateBalance(treatment());
  const entry = beginVenue(4, 0);
  const f = analyticsFixture({ ...entry, rings: '9e11', stationCreditUnit: 'passengers' }, false);
  try {
    const id = 'a-value-20-5', price = new BigNumber().set(f.game.run.upgradePrice(id));
    assert.equal(f.game.buyUpgrade(id), false);
    const wallet = balanceAmount('1e12');
    f.game.wallet.setBalance(wallet);
    assert.equal(f.game.buyUpgrade(id), true);
    assert.equal(f.game.wallet.toSave(), wallet.sub(price).toSaveString());
    f.game.flush(); f.game.destroy();
    const revised = treatment();
    revised.campaignLevels[1].upgradePrices!.find(row => row.id === 'a-value-20-5')!.price = '1e12';
    activateBalance(revised);
    f.reload(false);
    assert.equal(f.game.run.upgradePrice(id).toSaveString(), price.toSaveString());
    assert.ok(f.game.run.has(id));
    f.game.flush(); f.game.destroy();
    activateBalance(bundledBalance);
    f.reload(false);
    assert.equal(f.game.run.upgradePrice(id).toSaveString(), price.toSaveString());
    assert.equal(f.game.run.finishPrice.toSaveString(), '1.3e19');
    assert.ok(f.game.run.has(id));
    for (let i = 0; i < 5; i++) while (f.game.run.stationLevels[i] < 150) f.game.run.upgradeStation(i);
    f.game.wallet.setBalance(balanceAmount('1.3e19'));
    assert.equal(f.game.finishLevel(), true);
    assert.equal(f.game.data.levelIndex, 5);
    assert.equal(f.game.data.run.campaignBalance, undefined);
    f.game.continueToNextLevel();
    assert.equal(f.game.level.campaignBalance, undefined);
  } finally { f.game.destroy(); }
});

test('level 6 uses Outpost growth and prices with C at ×1500, E at ×10000 and unchanged production bonuses', async t => {
  t.after(() => activateBalance(bundledBalance));
  const baseline = levelForCity(5, 1);
  const data = treatment(), artifact = await makeArtifact(diffBalance(bundledBalance, data), []);
  activateBalance((await materializeArtifact(artifact)).data, artifact);
  const run = new LevelRun(levelForCity(5, 1), beginVenue(5, 0).run);
  assert.equal(run.def.maxStationLevel, 150);
  assert.deepEqual(run.def.starLevels, baseline.starLevels);
  assert.equal(run.finishPrice.toSaveString(), '3.24e22');
  assert.equal(run.def.upgrades.length, 60);
  assert.equal(run.def.campaignBalance!.upgradePrices!.length, 60);
  assert.deepEqual(run.def.upgrades.map(({ price, value, ...effect }) => effect),
    baseline.upgrades.map(({ price, value, ...effect }) => effect));
  const sourcePrices = {
    'a-value-3-1': '20e3', 'b-walkers-2-0': '40e3', 'c-value-10-4': '1.86e12',
    'e-value-3-1': '188e9', 'f-walkers-2-0': '313e9', 'g-walkers-2-0': '15.7e12',
    'crew-5': '12e9', 'crew-6': '20e12', 'crew-7': '56e12', 'all-value-1': '35e15',
    'commuter-groups': '500', 'car-2': '80e6', 'car-3': '110e9', 'car-4': '55e12', 'g-value-20-5': '1.88e21',
  };
  for (const [id, price] of Object.entries(sourcePrices))
    close(run.upgradePrice(id), balanceAmount(price).mul(balanceAmount('1.1666667461395264')));
  for (let i = 0; i < 7; i++) {
    const station = balanceAmount('50').pow(i), growth = new BigNumber().set(Math.fround([1.2, 1.2, 1.172, 1.172, 1.173, 1.172, 1.172][i]));
    while (run.stationLevels[i] < 150) {
      const rank = run.stationLevels[i];
      const price = rank ? new BigNumber().set(growth).pow(rank - 1).mul(balanceAmount('3')) : balanceAmount('5');
      close(run.stationCost(i)!, price.mul(station));
      assert.equal(run.upgradeStation(i), true);
    }
    assert.equal(run.upgradeStation(i), false);
  }
  assert.equal(run.stationsMaxed, true);
  const baseIncome = run.def.stations.map((_, i) => run.referenceIncomeAt(i, 150, new BigNumber()));
  const seconds = run.def.stations.map((_, i) => run.outingSeconds(i));
  for (const row of run.upgradeOrder) assert.equal(run.buyUpgrade(row.id), true);
  for (const [i, profit] of [3000, 3000, 1500, 3000, 10000, 3000, 3000].entries()) {
    close(run.referenceIncomeAt(i, 150, new BigNumber()), baseIncome[i].mul(new BigNumber().set(profit * 5 * 4)));
    assert.equal(seconds[i] / run.outingSeconds(i), 4);
  }
});

test('level-6 profit receipts and prices survive reassignment and rollback, while baseline runs keep original effects', t => {
  t.after(() => activateBalance(bundledBalance));
  const c = 'c-value-10-4', e = 'e-value-3-1';
  const original = new LevelRun(levelForCity(5, 1));
  const saved = { ...original.snapshot(), stations: [150, 150, 150, 150, 150, 150, 150], upgrades: [c, e] };
  activateBalance(treatment());
  const old = new LevelRun(levelForCity(5, 1), saved);
  assert.equal(old.def.upgrades.find(row => row.id === c)!.value, 10);
  assert.equal(old.def.upgrades.find(row => row.id === e)!.value, 3);
  assert.equal(old.upgradePrice(c).toSaveString(), original.upgradePrice(c).toSaveString());
  const entry = beginVenue(5, 0);
  const f = analyticsFixture({ ...entry, rings: '1e16', stationCreditUnit: 'passengers',
    run: { ...entry.run, stations: saved.stations } }, false);
  try {
    const wallet = balanceAmount('1e16'), prices = [c, e].map(id => new BigNumber().set(f.game.run.upgradePrice(id)));
    for (const id of [c, e]) assert.equal(f.game.buyUpgrade(id), true);
    assert.equal(f.game.wallet.toSave(), wallet.sub(prices[0]).sub(prices[1]).toSaveString());
    const income = [2, 4].map(i => f.game.run.referenceIncomeAt(i, 150, new BigNumber()));
    f.game.flush(); f.game.destroy();
    const revised = treatment();
    revised.campaignLevels[2].upgradeProfits![0].value = 7;
    revised.campaignLevels[2].upgradeProfits![1].value = 11;
    revised.campaignLevels[2].upgradePrices!.find(row => row.id === c)!.price = '1e13';
    activateBalance(revised);
    f.reload(false);
    assert.equal(f.game.level.upgrades.find(row => row.id === c)!.value, 5);
    assert.equal(f.game.level.upgrades.find(row => row.id === e)!.value, 10);
    assert.equal(f.game.run.upgradePrice(c).toSaveString(), prices[0].toSaveString());
    f.game.flush(); f.game.destroy();
    activateBalance(bundledBalance);
    f.reload(false);
    for (const [k, i] of [2, 4].entries()) close(f.game.run.referenceIncomeAt(i, 150, new BigNumber()), income[k]);
    assert.ok(f.game.run.has(c) && f.game.run.has(e));
    f.game.wallet.setBalance(balanceAmount('3.239e22'));
    assert.equal(f.game.finishLevel(), false);
    f.game.wallet.setBalance(balanceAmount('3.24e22'));
    assert.equal(f.game.finishLevel(), true);
    assert.equal(f.game.data.levelIndex, 6);
    assert.equal(f.game.data.run.campaignBalance, undefined);
  } finally { f.game.destroy(); }
});

test('level 5 completion enters the level 6 profile from the same mutation', t => {
  t.after(() => activateBalance(bundledBalance));
  activateBalance(treatment());
  const entry = beginVenue(4, 0);
  const f = analyticsFixture({ ...entry, rings: '1.3e19', stationCreditUnit: 'passengers',
    run: { ...entry.run, stations: [150, 150, 150, 150, 150] } }, false);
  try {
    assert.equal(f.game.finishLevel(), true);
    assert.equal(f.persisted().run.campaignBalance.campaignLevel, 6);
    f.game.continueToNextLevel();
    assert.equal(f.game.run.finishPrice.toSaveString(), '3.24e22');
    assert.equal(f.game.level.upgrades.find(row => row.id === 'c-value-10-4')!.value, 5);
    assert.equal(f.game.level.upgrades.find(row => row.id === 'e-value-3-1')!.value, 10);
  } finally { f.game.destroy(); }
});

test('profit overrides accept older profiles and reject global, removed, non-profit or invalid targets', () => {
  const data = treatment(), profile = data.campaignLevels[2], offer = { id: 'c-value-10-4', value: 5 };
  for (const upgradeProfits of [null, [offer, offer], [{ ...offer, station: 'c' }],
    ...['all-value-1', 'c-walkers-2-0', 'crew-6', 'unknown', 'mutation-production-level-4-a'].map(id => [{ ...offer, id }]),
    ...[0, 1, -1, 101, NaN, Infinity, '5'].map(value => [{ ...offer, value }]),
  ]) assert.throws(() => diffBalance(bundledBalance, { ...data, campaignLevels: [{ ...profile, upgradeProfits }] }));
  assert.throws(() => readCampaignLevelBalances([{ ...profile, removedUpgrades: [offer.id],
    upgradePrices: [], upgradeProfits: [offer] }]));
  const { upgradeProfits, ...previous } = profile;
  assert.equal(readCampaignLevelBalances([previous])[0].upgradeProfits, undefined);
  assert.equal(readCampaignLevelBalances([data.campaignLevels[0]])[0].upgradeProfits, undefined);
  assert.throws(() => applyChanges(data, [{ path: ['campaignLevels', 2, 'upgradeProfits', 0, 'value'],
    before: 5, after: 10 }]), /one validated list/);
});

test('price overrides validate existing IDs, positive BigNumbers and saved profiles without the optional field', () => {
  const data = treatment(), profile = data.campaignLevels[1];
  const entry = { id: 'all-value-1', price: '13e12' };
  for (const upgradePrices of [
    null, [{ ...entry, price: '0' }], [{ ...entry, price: '-1' }], [{ ...entry, price: 13 }],
    [{ ...entry, id: 'unknown' }], [entry, entry], [{ ...entry, station: 'a' }],
    [{ ...entry, id: 'mutation-production-level-4-a' }],
  ]) assert.throws(() => diffBalance(bundledBalance, { ...data, campaignLevels: [{ ...profile, upgradePrices }] }));
  assert.throws(() => readCampaignLevelBalances([{ ...profile, removedUpgrades: ['a-value-20-5'],
    upgradePrices: [{ id: 'a-value-20-5', price: '1e12' }] }]));
  const { upgradePrices, ...previous } = profile;
  assert.equal(readCampaignLevelBalances([previous])[0].upgradePrices, undefined);
  assert.throws(() => applyChanges(data, [{ path: ['campaignLevels', 1, 'upgradePrices', 0, 'price'],
    before: profile.upgradePrices![0].price, after: '1e10' }]), /one validated list/);
});

test('existing baseline ranks and purchases survive activation; entered treatment survives reload and rollback until departure', t => {
  t.after(() => activateBalance(bundledBalance));
  const old = new LevelRun(levelForCity(3, 1));
  const snapshot = { ...old.snapshot(), stations: [150, 125, 100, 75], upgrades: ['b-value-20-5', 'walk-3'] };
  const f = analyticsFixture({ levelIndex: 3, location: 0, venueLayout: 'itinerary', run: snapshot }, false);
  f.game.flush(); f.game.destroy();
  activateBalance(treatment());
  f.reload(false);
  assert.deepEqual(f.game.run.stationLevels, snapshot.stations);
  assert.equal(f.game.level.maxStationLevel, 150);
  assert.equal(f.game.run.finishPrice.toSaveString(), old.finishPrice.toSaveString());
  assert.deepEqual(f.game.run.snapshot().upgrades, snapshot.upgrades);
  f.game.destroy();

  const entry = beginVenue(3, 0);
  const mutated = new LevelRun(levelForCity(3, 1), entry.run);
  const active = { ...mutated.snapshot(), stations: [100, 100, 100, 100], upgrades: ['mutation-production-level-4-a'] };
  const g = analyticsFixture({ ...entry, run: active, rings: '5.9e12', stationCreditUnit: 'passengers' }, false);
  g.game.flush(); g.game.destroy();
  const revised = treatment();
  revised.campaignLevels[0].maxStationLevel = 75;
  revised.campaignLevels[0].finishPrice = '3e12';
  revised.campaignLevels[0].productionUpgrades[0].cookSpeedIncrease = 2;
  activateBalance(revised);
  g.reload(false);
  assert.equal(g.game.level.maxStationLevel, 100);
  assert.equal(g.game.run.finishPrice.toSaveString(), '6e12');
  assert.equal(g.game.run.outingSeconds(0), 1);
  g.game.flush(); g.game.destroy();
  activateBalance(bundledBalance);
  g.reload(false);
  try {
    assert.equal(g.game.level.maxStationLevel, 100);
    assert.deepEqual(g.game.run.stationLevels, active.stations);
    assert.deepEqual(g.game.run.snapshot().campaignBalance, active.campaignBalance);
    assert.equal(g.game.run.outingSeconds(0), 1); // base 1 + the saved +4 production purchase
    assert.equal(g.game.finishLevel(), false);
    g.game.wallet.setBalance(balanceAmount('6e12'));
    assert.equal(g.game.finishLevel(), true);
    assert.equal(g.game.data.levelIndex, 4);
    assert.equal(g.game.data.run.campaignBalance, undefined);
    g.game.continueToNextLevel();
    assert.equal(g.game.level.maxStationLevel, levelForCity(4, 1).maxStationLevel);
    assert.equal(new LevelRun(levelForCity(3, 1), beginVenue(3, 0).run).def.maxStationLevel, 150);
  } finally { g.game.destroy(); }
});

test('ordinary level completion selects the mutation on entering level 4', t => {
  t.after(() => activateBalance(bundledBalance));
  activateBalance(treatment());
  const previous = new LevelRun(levelForCity(2, 1));
  const f = analyticsFixture({ levelIndex: 2, stationCreditUnit: 'passengers', rings: previous.finishPrice.toSaveString(),
    run: { ...previous.snapshot(), stations: [75, 75, 75] } }, false);
  try {
    assert.equal(f.game.finishLevel(), true);
    assert.equal(f.persisted().run.campaignBalance.campaignLevel, 4);
    f.game.continueToNextLevel();
    assert.equal(f.game.level.maxStationLevel, 100);
    assert.equal(f.game.run.finishPrice.toSaveString(), '6e12');
  } finally { f.game.destroy(); }
});

test('level profile validation rejects unsupported structure and references before applying any change', () => {
  const profile = treatment().campaignLevels[0];
  for (const patch of [
    { campaignLevel: 7 }, { maxStationLevel: 101 }, { maxStationLevel: 200 }, { rankGrowth: [1.2] },
    { rankGrowth: [1.2, 1, 1.172, 1.175] }, { finishPrice: '0' }, { finishPrice: 6 },
    { removedUpgrades: ['missing'] }, { removedUpgrades: ['crew-7'] }, { removedUpgrades: ['all-value-1'] },
    { removedUpgrades: ['walk-3', 'walk-3'] }, { arbitrary: true },
    { productionUpgrades: [{ ...profile.productionUpgrades[0], station: 'z' }] },
    { productionUpgrades: [{ ...profile.productionUpgrades[0], cookSpeedIncrease: -1 }] },
    { productionUpgrades: [profile.productionUpgrades[0], profile.productionUpgrades[0]] },
  ]) assert.throws(() => diffBalance(bundledBalance, { ...treatment(), campaignLevels: [{ ...profile, ...patch }] }));
  assert.throws(() => readCampaignLevelBalances([profile, profile]));
  assert.throws(() => applyChanges(treatment(), [{ path: ['campaignLevels', 0, 'maxStationLevel'], before: 100, after: 75 }]), /one validated list/);
  assert.throws(() => new LevelRun(levelForCity(4, 1), { ...new LevelRun(levelForCity(4, 1)).snapshot(), campaignBalance: profile }), /different level/);
});
