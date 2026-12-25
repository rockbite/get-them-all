import assert from 'node:assert/strict';
import test from 'node:test';
import { bundledBalance } from '../../src/game-data/balance/source';
import { activateBalance, activeBalance } from '../../src/game-data/balance/runtime';
import { applyChanges, diffBalance, makeArtifact, materializeArtifact } from '../../src/game-data/balance/patch';
import { balanceAmount } from '../../src/game-data/balance/amount';
import { levelForCity } from '../../src/game/economy/Balance';
import { campaignQuestCash } from '../../src/game/economy/CampaignQuestPayouts';
import { remoteConfig } from '../../src/remote-config/RemoteConfig';
import { analyticsFixture } from './analyticsFixture';
import { awayAdBonus } from '../../src/game/AwayEarnings';
import { BigNumber } from '../../src/game-data/BigNumber';
import { miniOfferItem, readMiniQuote } from '../../src/game/offers/MiniOfferPolicy';
import { rewardPayload } from '../../src/game/rewards/RewardPayload';
import { GameSession } from '../../src/game/GameSession';
import { PlayerSave } from '../../src/storage/PlayerSave';
import type { World } from '../../src/game/World';
import { campaignRewardedBoostSeconds } from '../../src/remote-config/rewardedBoostDuration';

test('mutation changes real purchase prices and rewards; rollback rebuilds the original catalogs', async t => {
  t.after(() => { activateBalance(bundledBalance); remoteConfig.activate({ entries: [] }, ''); });
  const before = levelForCity(0, 1).stations[0].firstCost.toSaveString();
  const data = structuredClone(bundledBalance);
  data.economy.firstRankPrice = balanceAmount(data.economy.firstRankPrice).mul(balanceAmount('0.5')).toSaveString();
  data.rewards.questCash = '8e0';
  data.ads.cooldowns.afterInterstitialSeconds = 300;
  data.progression.incomeBoostSeconds = 420;
  remoteConfig.activate({ entries: [{ key: 'campaign_x2_boost_rewarded_ad_duration', kind: 'number', value: 5, test: 0, groups: [] }] }, 'test');
  const artifact = await makeArtifact(diffBalance(bundledBalance, data), []);
  const resolved = await materializeArtifact(artifact);
  activateBalance(resolved.data, artifact);
  assert.equal(levelForCity(0, 1).stations[0].firstCost.toSaveString(), '1.5e0');
  assert.equal(campaignQuestCash.toSaveString(), '8e0');
  assert.equal(campaignRewardedBoostSeconds(1), 420);
  const f = analyticsFixture({ rings: '1e2' }, false);
  try {
    const cost = f.game.run.stationCost(0)!;
    const expected = BigNumber.fromSaveString(f.game.data.rings).sub(cost);
    assert.equal(f.game.buyStation(0), true);
    assert.equal(f.game.wallet.toSave(), expected.toSaveString());
    assert.equal(f.game.interstitialConfig.cooldowns.afterInterstitialSeconds, 300);
  } finally { f.game.destroy(); }
  activateBalance(bundledBalance);
  assert.equal(levelForCity(0, 1).stations[0].firstCost.toSaveString(), before);
  assert.equal(campaignQuestCash.toSaveString(), '2e0');
});

test('artifact verification rejects wrong builds, altered bytes and structural/persistent changes atomically', async () => {
  const data = structuredClone(bundledBalance);
  data.difficulty.priceMultiplier = 0.8;
  const artifact = await makeArtifact(diffBalance(bundledBalance, data), []);
  await assert.rejects(materializeArtifact({ ...artifact, baseHash: '0'.repeat(64) }), /Incompatible/);
  await assert.rejects(materializeArtifact({ ...artifact, changes: [] }), /hash mismatch/);
  assert.throws(() => applyChanges(bundledBalance, [{ path: ['shops', 0, 'restaurant'], before: bundledBalance.shops[0].restaurant, after: 'other' }]), /protected/);
  assert.throws(() => diffBalance(bundledBalance, { ...bundledBalance, shops: [] }), /Keys|length/);
  assert.throws(() => applyChanges(bundledBalance, [{ path: ['__proto__', 'polluted'], before: null, after: true }]), /path/);
  for (const change of [
    { path: ['managers', 'boxes', 'small', 'draws'], before: 2, after: 4 },
    { path: ['shops', 0, 'service', 'customerSlots'], before: 3, after: 6 },
    { path: ['progression', 'eventFirstDelay'], before: 25, after: 50 },
  ]) assert.throws(() => applyChanges(bundledBalance, [change]), /protected/);
  assert.equal(activeBalance(), bundledBalance);
});

test('mini-offer BigNumber quotes survive persistence and grant their exact amount', () => {
  const quote = readMiniQuote({ id: 'mutation-gems', kind: 'gems', amount: '1.8e1001' });
  assert.ok(quote);
  assert.equal(rewardPayload(miniOfferItem(quote)).quantity.toSaveString(), '1.8e1001');
  const f = analyticsFixture({}, false);
  try {
    assert.equal(f.game.inventory.miniOffers.claim(quote, 'ad-mutation-gems', 'rewarded_ad'), true);
    assert.equal(f.persisted().gems, '1.8e1001');
    assert.equal(readMiniQuote({ id: 'fraction', kind: 'gems', amount: '1.5' }), undefined);
    const data = structuredClone(bundledBalance);
    data.progression.miniOffers.incomeSeconds = 0.5;
    assert.throws(() => diffBalance(bundledBalance, data), /whole seconds/);
  } finally { f.game.destroy(); }
});

test('launch settles the previous balance before activation and preserves fractional cash progress', async t => {
  let now = 1_700_000_000_000;
  t.mock.method(Date, 'now', () => now);
  t.after(() => activateBalance(bundledBalance));
  const old = structuredClone(bundledBalance);
  old.managers.away.secondsPerCash = 1200;
  const oldArtifact = await makeArtifact(diffBalance(bundledBalance, old), []);
  activateBalance(old, oldArtifact);
  const f = analyticsFixture({ savedAt: now, awayCashSeconds: 900, run: { stations: [10], upgrades: [],
    door: { gear: 0, flywheel: 0, motor: 0, size: 0, blade: 0 } }, stationCredit: [0] }, false);
  f.game.flush();
  const saved = f.persisted();
  f.game.destroy();
  activateBalance(bundledBalance);
  const next = structuredClone(bundledBalance);
  next.economy.dishValue = '8e4'; next.managers.away.secondsPerCash = 600;
  const artifact = await makeArtifact(diffBalance(bundledBalance, next), []);
  now += 600_000;
  const game = new GameSession(new PlayerSave(), f.world as unknown as World, () => activateBalance(next, artifact));
  try {
    assert.equal(game.run.stationLevels[0], 10);
    assert.equal(game.data.cash.toSaveString(), BigNumber.fromSaveString(saved.cash).add(balanceAmount('1')).toSaveString());
    assert.equal(game.data.awayCashSeconds, 150);
    assert.equal(game.data.offlineOffer!.rings.toSaveString(),
      BigNumber.fromSaveString(saved.offlineBalance.rate).mul(balanceAmount('600')).round().toSaveString());
    assert.equal(game.data.balanceVersion!.hash, artifact.hash);
  } finally { game.destroy(); }
});

test('currency mutations retain large exponents without native-number conversion', () => {
  const value = balanceAmount('9e1000').mul(balanceAmount('2'));
  assert.equal(value.toSaveString(), '1.8e1001');
  assert.equal(balanceAmount('0.0005').toSaveString(), '5e-4');
  const data = applyChanges(bundledBalance, [{ path: ['rewards', 'questCash'], before: '2', after: value.toSaveString() }]);
  assert.equal(data.rewards.questCash, '1.8e1001');
});

test('saved offline production and offered ad bonus retain their terms after a balance change', async t => {
  let now = 1_700_000_000_000;
  t.mock.method(Date, 'now', () => now);
  t.after(() => activateBalance(bundledBalance));
  const f = analyticsFixture({ levelIndex: 0, savedAt: now, run: { stations: [10], upgrades: [],
    door: { gear: 0, flywheel: 0, motor: 0, size: 0, blade: 0 } }, stationCredit: [0] }, false);
  f.game.flush();
  const original = f.persisted().offlineBalance;
  f.game.destroy();
  const next = structuredClone(bundledBalance);
  next.economy.dishValue = '8e4'; next.progression.offlineProductionFraction = 0.5; next.progression.awayAdMultiplier = 7;
  const artifact = await makeArtifact(diffBalance(bundledBalance, next), []);
  activateBalance(next, artifact);
  now += 600_000;
  f.reload(false);
  try {
    const offer = f.game.data.offlineOffer!;
    assert.ok(offer);
    assert.equal(offer.rings.toSaveString(), BigNumber.fromSaveString(original.rate).mul(balanceAmount('600')).round().toSaveString());
    assert.equal(offer.adMultiplier, original.adMultiplier);
    assert.equal(awayAdBonus(offer, new BigNumber()).toSaveString(),
      new BigNumber().set(offer.rings).mul(balanceAmount(String(original.adMultiplier - 1))).toSaveString());
  } finally { f.game.destroy(); }
});
