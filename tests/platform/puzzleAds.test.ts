import assert from 'node:assert/strict';
import test from 'node:test';
import { registerPlugin } from '@capacitor/core';
import { connectGameAds } from '../../src/platform/GameAds';
import { readAdsConfig } from '../../src/platform/ads/adsConfig';
import type { RewardRecord } from '../../src/platform/ads/AdsNativePort';
import { WEB_PRIVACY_STATE } from '../../src/platform/privacy/PrivacyGate';
import { AcquisitionEvents } from '../../src/platform/attribution/AcquisitionEvents';
import { noopAttribution } from '../../src/platform/attribution/AttributionPort';
import type { RockbiteAnalytics } from '../../src/analytics/RockbiteAnalytics';
import { ticketedRewardedAds } from '../../src/app/TicketedRewardedAds';
import { webRewardedAds, webVideoProvider, type RewardedAds } from '../../src/app/RewardedAds';
import { analyticsFixture } from '../game/analyticsFixture';

test('puzzle replay reaches the MAX rewarded bridge and only an earned callback grants it', async t => {
  const f = analyticsFixture({ adTickets: '5e0' });
  t.after(() => f.game.destroy());
  const config = readAdsConfig({ VITE_APPLOVIN_SDK_KEY: 'a'.repeat(86), VITE_APPLOVIN_TEST_DEVICE_IDS: 'qa-device',
    VITE_APPLOVIN_ANDROID_REWARDED_AD_UNIT_ID: 'puzzle-test-rewarded' }, 'production');
  assert.deepEqual(config.testDeviceIds, [], 'production ignores configured test devices');
  let answer!: (value: { rewarded: boolean }) => void;
  const shows: { adUnitId: string; placement: string; recovery: RewardRecord }[] = [];
  const acknowledgments: string[] = [], cooldowns: string[] = [];
  registerPlugin('RockbiteAppLovinMax', { web: async () => ({
    initialize: async (options: { testDeviceIds: string[] }) => { assert.deepEqual(options.testDeviceIds, []); },
    setConsent: async () => {},
    addListener: async () => ({ remove: async () => {} }),
    getPendingReward: async () => ({}),
    destroyBanner: async () => {},
    loadRewarded: async () => {}, loadInterstitial: async () => {},
    isRewardedReady: async () => ({ ready: true }),
    showRewarded: async (options: typeof shows[number]) => {
      shows.push(options);
      return new Promise(resolve => { answer = resolve; });
    },
    acknowledgeReward: async ({ transactionId }: { transactionId: string }) => { acknowledgments.push(transactionId); },
  }) });
  const analytics = {
    capture: (name: string, params: object, eventClientId: string) => ({ name, params, eventClientId, time: 1 }),
    deliver: () => true,
  } as unknown as RockbiteAnalytics;
  const privacy = { ready: Promise.resolve({ ...WEB_PRIVACY_STATE, thirdPartySdkStartupAllowed: true }),
    showPrivacyOptions: async () => WEB_PRIVACY_STATE };
  const bridge = connectGameAds(f.game, 'android', config, privacy, analytics, noopAttribution,
    new AcquisitionEvents('puzzle-test', noopAttribution, localStorage),
    { noAds: () => false, bannerEligible: () => false, blocked: () => false,
      completed: async kind => { cooldowns.push(kind); } }, () => {}, () => {});
  t.after(() => bridge.dispose());
  const ads = ticketedRewardedAds(f.game, () => bridge.rewarded);
  for (let i = 0; i < 20 && !ads.isReady('puzzle-replay', true); i++) await new Promise(resolve => setImmediate(resolve));
  assert.equal(ads.isReady('puzzle-replay', true), true);
  for (const earned of [false, true]) {
    const request = ads.show('puzzle-replay', 1);
    for (let i = 0; i < 20 && shows.length < (earned ? 2 : 1); i++) await new Promise(resolve => setImmediate(resolve));
    const shown = shows.at(-1)!;
    assert.equal(shown.adUnitId, config.android.rewarded);
    assert.equal(shown.placement, 'puzzle_replay');
    assert.deepEqual(JSON.parse(shown.recovery.payload), { createdAt: f.game.data.createdAt, puzzleId: 1 });
    answer({ rewarded: earned });
    assert.equal(await request, earned ? 'granted' : 'dismissed');
    if (!earned) {
      // Refresh the shared preload readiness cache before the next offer.
      t.mock.method(performance, 'now', () => 10000);
      ads.isReady('puzzle-replay', true);
      await new Promise(resolve => setImmediate(resolve));
    }
  }
  assert.equal(shows.length, 2);
  assert.deepEqual(acknowledgments, [shows[1].recovery.transactionId]);
  assert.deepEqual(cooldowns, ['rewarded']);
  assert.equal(f.game.data.adTickets.toSaveString(), '5e0', 'the video button does not silently spend a ticket');
  assert.equal(f.game.data.gems.toSaveString(), '0', 'retry permission does not grant campaign gems');
});

test('production web cannot fall back to a fake puzzle ad and tickets cannot bypass a missing video', async t => {
  assert.equal(webVideoProvider('puzzle-replay', false), undefined);
  assert.equal(webVideoProvider('puzzle-replay', true), webRewardedAds, 'explicit web playtests keep their developer provider');
  const live: RewardedAds = { isReady: () => true, show: async () => 'dismissed' };
  assert.equal(webVideoProvider('puzzle-replay', false, live), live);
  const f = analyticsFixture({ adTickets: '5e0' });
  t.after(() => f.game.destroy());
  const ads = ticketedRewardedAds(f.game, () => undefined);
  assert.equal(ads.isReady('puzzle-replay'), false);
  assert.equal(await ads.show('puzzle-replay', 1), 'unavailable');
  assert.equal(f.game.data.adTickets.toSaveString(), '5e0');
});
