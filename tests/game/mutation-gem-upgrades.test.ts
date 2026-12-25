import assert from 'node:assert/strict';
import test from 'node:test';
import { BigNumber } from '../../src/game-data/BigNumber';
import { bundledBalance } from '../../src/game-data/balance/source';
import { activateBalance } from '../../src/game-data/balance/runtime';
import { diffBalance, makeArtifact, materializeArtifact } from '../../src/game-data/balance/patch';
import { readCampaignMutationUpgrades } from '../../src/game-data/balance/campaignUpgrades';
import { levelForCity } from '../../src/game/economy/Balance';
import { LevelRun } from '../../src/game/economy/LevelRun';
import { immediateOffer } from '../../src/game/session/ImmediateUpgrade';
import { canAffordUpgrade } from '../../src/game/session/upgradeAffordability';
import { beginVenue } from '../../src/game/session/beginVenue';
import { analyticsFixture, maxedRun } from './analyticsFixture';

const offer = { id: 'mutation-level-3-gem-speed', campaignLevel: 3, position: 7, gems: '1e1', walkSpeed: 3 };
async function enable() {
  const data = structuredClone(bundledBalance);
  data.campaignUpgrades.push({ ...offer });
  const artifact = await makeArtifact(diffBalance(bundledBalance, data), []);
  const verified = await materializeArtifact(JSON.parse(JSON.stringify(artifact)));
  activateBalance(verified.data, artifact);
  return data;
}

test('a mutation inserts a seventh gem offer only in campaign level three', async t => {
  t.after(() => activateBalance(bundledBalance));
  const control = new LevelRun(levelForCity(2, 1));
  await enable();
  const run = new LevelRun(levelForCity(2, 1));
  assert.equal(run.upgradeOrder[6].id, offer.id);
  assert.equal(run.nextUpgrades(50)[6].id, offer.id);
  assert.equal(run.upgradeCurrency(offer.id), 'gems');
  assert.equal(run.upgradePrice(offer.id).toSaveString(), '1e1');
  assert.deepEqual(run.upgradeOrder.filter(row => row.id !== offer.id).map(row => row.id), control.upgradeOrder.map(row => row.id));
  for (const [index, city] of [[0, 1], [1, 1], [3, 1], [2, 2]])
    assert.ok(!levelForCity(index, city).upgrades.some(row => row.id === offer.id));
  const speed = run.walkSpeed, stationSpeeds = [...run.stationWalkSpeeds];
  assert.ok(run.buyUpgrade(offer.id));
  assert.equal(run.walkSpeed, speed * 3);
  assert.deepEqual(run.stationWalkSpeeds, stationSpeeds.map(value => value * 3));
  assert.equal(run.buyUpgrade(offer.id), false);
});

test('gem purchase is atomic, costs exactly ten gems, and retains its terms after rollback and reload', async t => {
  t.after(() => activateBalance(bundledBalance));
  const data = await enable();
  const f = analyticsFixture({ levelIndex: 2, run: maxedRun(2), rings: '1e20', gems: '9e0' });
  t.after(() => f.game.destroy());
  assert.equal(canAffordUpgrade(f.game, offer.id), false);
  assert.equal(f.game.buyUpgrade(offer.id), false);
  f.game.creditCurrency('gems', new BigNumber('11'));
  const speed = f.game.run.walkSpeed, rings = f.game.wallet.toSave(), spent = f.game.data.levelSpentRings.toSaveString();
  const pending = f.game.data.analytics.pending.length;
  f.controls.failingSave = true;
  assert.throws(() => f.game.buyUpgrade(offer.id), /quota/);
  assert.equal(f.game.data.gems.toSaveString(), '2e1');
  assert.equal(f.game.data.analytics.pending.length, pending);
  assert.equal(f.game.run.has(offer.id), false);
  assert.equal(f.game.run.walkSpeed, speed);
  f.controls.failingSave = false;
  assert.equal(f.game.buyUpgrade(offer.id), true);
  assert.equal(f.game.data.gems.toSaveString(), '1e1');
  assert.equal(f.game.wallet.toSave(), rings);
  assert.equal(f.game.data.levelSpentRings.toSaveString(), spent);
  assert.equal(f.game.run.walkSpeed, speed * 3);
  assert.deepEqual(f.persisted().run.mutationUpgrades, [offer]);
  assert.equal(f.events('upgrade').at(-1)?.params.currency, 'gems');
  assert.equal(f.game.buyUpgrade(offer.id), false);
  // A later treatment must not rewrite terms that were already purchased.
  data.campaignUpgrades[0].walkSpeed = 5;
  activateBalance(data);
  f.game.destroy();
  f.reload();
  assert.equal(f.game.run.walkSpeed, speed * 3);
  activateBalance(bundledBalance);
  f.game.destroy();
  f.reload();
  assert.equal(f.game.run.walkSpeed, speed * 3);
  assert.ok(f.game.run.has(offer.id));
  assert.equal(f.game.data.gems.toSaveString(), '1e1');
  const next = beginVenue(3, 0);
  assert.equal(next.run?.mutationUpgrades, undefined);
  assert.ok(!next.run?.upgrades.includes(offer.id));
});

test('a gem offer cannot be granted through the ring-price ad shortcut', async t => {
  t.after(() => activateBalance(bundledBalance));
  await enable();
  const f = analyticsFixture({ levelIndex: 2, run: maxedRun(2), gems: '2e1' }, false);
  t.after(() => f.game.destroy());
  for (const row of f.game.run.upgradeOrder.slice(0, 6)) f.game.run.buyUpgrade(row.id);
  assert.equal(f.game.run.nextUpgrades(1)[0].id, offer.id);
  assert.equal(immediateOffer(f.game), undefined);
  assert.equal(f.game.grantUpgradeAd('attempt', { id: offer.id, venue: 3 }), false);
});

test('the additional catalog rejects invalid currencies, effects, identities and duplicate slots', () => {
  for (const patch of [{ gems: '1.5' }, { gems: '0' }, { gems: 10 }, { walkSpeed: 0 }, { walkSpeed: 11 },
    { position: 0 }, { position: 1.5 }, { campaignLevel: 0 }, { id: 'existing-row' }, { currency: 'rings' }])
    assert.throws(() => readCampaignMutationUpgrades([{ ...offer, ...patch }]));
  assert.throws(() => readCampaignMutationUpgrades([offer, offer]));
  assert.throws(() => readCampaignMutationUpgrades([offer, { ...offer, id: 'mutation-another' }]));
  assert.throws(() => new LevelRun(levelForCity(3, 1), { ...maxedRun(3), upgrades: [offer.id], mutationUpgrades: [offer] }), /current campaign level/);
});
