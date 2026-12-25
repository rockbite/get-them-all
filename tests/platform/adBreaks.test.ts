import assert from 'node:assert/strict';
import test from 'node:test';
import { AdBreakPolicy, protectAdBreaksAfterPurchase, reachedAdBreakMilestone, type AdBreakState } from '../../src/platform/ads/AdBreakPolicy';
import { defaultInterstitialConfig, parseInterstitialConfig } from '../../src/platform/ads/InterstitialConfig';
import { noAdsProduct } from '../../src/platform/billing/NoAdsProduct';

test('opening the plea leaves the choice pending until Play with Ads is saved', () => {
  const now = 4 * 3600_000;
  let disk: AdBreakState = { introducedAt: 0, choiceShown: false, playSeconds: 0 };
  let state = { ...disk };
  const save = () => { disk = { ...state }; };
  let policy = new AdBreakPolicy(state, save, () => true);
  policy.tick(179, now);
  assert.equal(policy.trigger('stationUpgradeVisitFinished', now), undefined);
  policy.tick(1, now);
  assert.equal(policy.trigger('stationUpgradeVisitFinished', now), 'choice');
  assert.equal(disk.choiceShown, false);
  policy.background(now);
  state = { ...disk }; policy = new AdBreakPolicy(state, save, () => true);
  policy.tick(120, now);
  assert.equal(policy.trigger('stationUpgradeVisitFinished', now), 'choice');
  policy.playWithAds();
  assert.equal(disk.choiceShown, true);
  assert.equal(disk.playSeconds, 0);
  state = { ...disk }; policy = new AdBreakPolicy(state, save, () => true);
  assert.equal(policy.trigger('stationUpgradeVisitFinished', now), undefined);
  policy.tick(180, now);
  assert.equal(policy.trigger('stationUpgradeVisitFinished', now), 'ad');
  // A no-fill retains eligibility. A completed rewarded or interstitial restarts spacing.
  assert.equal(policy.trigger('stationUpgradeVisitFinished', now), 'ad');
  policy.resetSpacing('interstitial');
  assert.equal(policy.trigger('stationUpgradeVisitFinished', now), undefined);
  policy.tick(180, now);
  policy.background(now);
  policy.tick(900, now);
  assert.equal(policy.trigger('stationUpgradeVisitFinished', now), undefined);
  policy.foreground(now + 301000);
  policy.tick(119, now + 301000);
  assert.equal(policy.trigger('stationUpgradeVisitFinished', now + 301000), undefined);
  policy.tick(1, now + 301000);
  assert.equal(policy.trigger('stationUpgradeVisitFinished', now + 301000), 'ad');
});

test('resuming a ready break requires active grace even after a short pause', () => {
  for (const [awayMs, grace] of [[1, 30], [299_999, 30], [300_000, 120]]) {
    const state: AdBreakState = { introducedAt: 0, choiceShown: true, playSeconds: 180, spacingSource: 'interstitial' };
    const policy = new AdBreakPolicy(state, () => {}, () => true);
    let now = 180_000;
    policy.tick(180, now);
    assert.equal(policy.trigger('stationUpgradeVisitFinished', now), 'ad');
    policy.background(now);
    policy.foreground(now += awayMs);
    assert.equal(policy.trigger('stationUpgradeVisitFinished', now), undefined);
    policy.tick(grace - 1, now += (grace - 1) * 1000);
    assert.equal(policy.trigger('stationUpgradeVisitFinished', now), undefined);
    policy.foreground(now); // Duplicate lifecycle notification without another pause.
    policy.tick(1, now += 1000);
    assert.equal(policy.trigger('stationUpgradeVisitFinished', now), 'ad');
  }
});

test('a brief pause preserves longer grace and never advances ad spacing', () => {
  const state: AdBreakState = { introducedAt: 0, choiceShown: true, playSeconds: 0 };
  const policy = new AdBreakPolicy(state, () => {}, () => true);
  policy.tick(20, 20_000);
  policy.background(20_000);
  policy.tick(200, 220_000);
  policy.foreground(220_000);
  assert.equal(policy.status.graceSeconds, 100);
  assert.equal(state.playSeconds, 20);
});

test('No Ads grants once and is already owned on the next launch', async () => {
  const values = new Map<string, string>();
  const storage = { getItem: (k: string) => values.get(k) ?? null, setItem: (k: string, v: string) => { values.set(k, v); } };
  let grants = 0;
  const open = () => noAdsProduct(storage, 'player', () => { grants++; });
  const owner = open();
  assert.equal(owner.owned(), false);
  assert.equal(owner.product.consumable, false);
  await owner.product.grant('receipt', false);
  const restarted = open();
  assert.equal(restarted.owned(), true);
  assert.deepEqual(await restarted.product.grant('receipt', false), { firstPayment: true });
  assert.equal(grants, 1);
});

test('a failed first-choice save leaves the next trigger on the choice path', () => {
  const now = 4 * 3600_000;
  const state = { introducedAt: 0, choiceShown: false, playSeconds: 180 };
  let writable = false;
  const policy = new AdBreakPolicy(state, () => { if (!writable) throw Error('storage unavailable'); }, () => true);
  policy.tick(120, now);
  assert.equal(policy.trigger('stationUpgradeVisitFinished', now), 'choice');
  assert.throws(() => policy.playWithAds(), /storage unavailable/);
  writable = true;
  assert.equal(state.choiceShown, false);
  assert.equal(policy.trigger('stationUpgradeVisitFinished', now), 'choice');
});

test('a full cooldown can first trigger halfway through the third campaign venue', () => {
  const now = 240_000;
  const state = { introducedAt: 0, choiceShown: false, playSeconds: 0 };
  let location = 0, levelIndex = 0, ranks = [75];
  const policy = new AdBreakPolicy(state, () => {}, () => reachedAdBreakMilestone(location * 7 + levelIndex + 1, ranks, 75));
  policy.tick(240, now);
  assert.equal(policy.trigger('stationUpgradeVisitFinished', now), undefined);
  levelIndex = 1; ranks = [75, 75];
  assert.equal(policy.trigger('stationUpgradeVisitFinished', now), undefined);
  levelIndex = 2; ranks = [1, 0, 0];
  assert.equal(policy.trigger('stationUpgradeVisitFinished', now), undefined);
  ranks = [54, 39, 19];
  assert.equal(policy.trigger('stationUpgradeVisitFinished', now), undefined);
  ranks[2]++;
  assert.equal(policy.trigger('stationUpgradeVisitFinished', now), 'choice');
  state.choiceShown = true;
  assert.equal(policy.trigger('stationUpgradeVisitFinished', now), 'ad');
  levelIndex = 3; ranks = [1, 0, 0, 0];
  assert.equal(policy.trigger('stationUpgradeVisitFinished', now), 'ad');
  location = 1; levelIndex = 0; ranks = [1];
  assert.equal(policy.trigger('stationUpgradeVisitFinished', now), 'ad');
});

test('only foreground time outside the protected purchase period counts', () => {
  const hour = 3_600_000;
  const state: AdBreakState = { introducedAt: 0, choiceShown: false, playSeconds: 0 };
  const policy = new AdBreakPolicy(state, () => {}, () => true);
  policy.tick(180, hour + 180_000);
  assert.equal(policy.trigger('stationUpgradeVisitFinished', hour + 180_000), 'choice');
  protectAdBreaksAfterPurchase(state, hour + 180_000);
  const until = hour + 180_000 + 15 * 24 * hour;
  assert.equal(state.purchaseProtectedUntil, until);
  policy.tick(1000, until);
  assert.equal(state.playSeconds, 0);
  policy.tick(190, until + 90_000);
  assert.equal(state.playSeconds, 90);
  policy.tick(90, until + 180_000);
  assert.equal(policy.trigger('stationUpgradeVisitFinished', until + 180_000), 'choice');
});

test('new permanent purchase covers interstitials; retired entitlement also covers banners after restore', async () => {
  const values = new Map<string, string>();
  const storage = { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); } };
  const read = (id: string) => noAdsProduct(storage, id, () => {});
  const modern = read('modern');
  await modern.product.grant('new-receipt', false);
  assert.equal(read('modern').bannersRemoved(), false);
  const returning = read('legacy');
  assert.equal(returning.legacyProduct.recoveryOnly, true);
  await returning.legacyProduct.grant('original-receipt', false);
  assert.equal(read('legacy').owned(), true);
  assert.equal(read('legacy').bannersRemoved(), true);
  assert.equal(read('another-player').owned(), false);
});

test('invalid interstitial fields fall back independently and the control can be blank', () => {
  for (const raw of ['', '{', 'null', '[]', '{}']) assert.deepEqual(parseInterstitialConfig(raw), defaultInterstitialConfig);
  const config = parseInterstitialConfig(JSON.stringify({
    cooldowns: { afterRewardedAdSeconds: 0, afterPurchaseDays: -1 },
    start: { campaignVenue: 0, stationProgressPercent: 25 }, triggers: { levelFinished: true, doorUpgradeVisitFinished: 'no' },
  }));
  assert.deepEqual(config, { ...defaultInterstitialConfig,
    cooldowns: { ...defaultInterstitialConfig.cooldowns, afterRewardedAdSeconds: 0 },
    start: { campaignVenue: 3, stationProgressPercent: 25 }, triggers: { ...defaultInterstitialConfig.triggers, levelFinished: true },
  });
});

test('first choice, rewarded cooldown and enabled triggers use the assigned policy', () => {
  const state: AdBreakState = { introducedAt: 0, choiceShown: false, playSeconds: 0 };
  const config = parseInterstitialConfig(JSON.stringify({
    triggers: { doorUpgradeVisitFinished: false, levelFinished: true },
    cooldowns: { afterRewardedAdSeconds: 240 }, sessionGrace: { activeSeconds: 0 }, showImmediatelyAfterPlayWithAds: true,
  }));
  const policy = new AdBreakPolicy(state, () => {}, () => true, config);
  policy.tick(180, 500000);
  assert.equal(policy.trigger('doorUpgradeVisitFinished', 500000), undefined);
  assert.equal(policy.trigger('levelFinished', 500000), 'choice');
  assert.equal(policy.playWithAds(), true);
  assert.equal(policy.playWithAds(), false);
  assert.equal(policy.eligible(500000), true); // A no-fill leaves the next trigger eligible.
  policy.resetSpacing('rewarded');
  const resumed = new AdBreakPolicy({ ...state }, () => {}, () => true, config);
  resumed.tick(239, 800000);
  assert.equal(resumed.trigger('levelFinished', 800000), undefined);
  resumed.tick(1, 801000);
  assert.equal(resumed.trigger('levelFinished', 801000), 'ad');
  assert.equal(resumed.trigger('offlineEarningsCollected', 801000), undefined);
});
