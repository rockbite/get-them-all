import { bannerEligible } from '../../src/platform/ads/BannerPolicy';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AdsService } from '../../src/platform/ads/AdsService';
import { AdPlacements } from '../../src/platform/ads/AdPlacements';
import type { AdsNativePort, BannerStateEvent, RewardRecord } from '../../src/platform/ads/AdsNativePort';
import { WEB_PRIVACY_STATE, type PrivacyState } from '../../src/platform/privacy/PrivacyGate';

test('consent controls the banner, a dismissal never grants, and earned rewards save before native acknowledgement', async () => {
  const calls: string[] = [];
  let earned = false, onBanner: (e: BannerStateEvent) => void = () => {}, onPrivacy: (s: PrivacyState) => void = () => {};
  let onRevenue: (event: { format: string; revenue: number }) => void = () => {};
  let rewarded = 0;
  let pendingCreate: Promise<void> | undefined;
  const port = {
    addListener: async (name: string, fn: (e: BannerStateEvent) => void) => {
      if (name === 'bannerState') onBanner = fn;
      if (name === 'adRevenue') onRevenue = fn as unknown as typeof onRevenue;
      return { remove: async () => {} };
    },
    getPendingReward: async () => ({}), initialize: async () => { calls.push('init'); },
    showMediationDebugger: async () => { calls.push('debugger'); },
    setConsent: async () => {}, createBanner: async () => { calls.push('create'); await pendingCreate; },
    showBanner: async () => onBanner({ visible: true, height: 58 }),
    destroyBanner: async () => { calls.push('destroy'); }, loadRewarded: async () => {},
    isRewardedReady: async () => ({ ready: true }), showRewarded: async () => ({ rewarded: earned }),
    acknowledgeReward: async () => { calls.push('ack'); },
  } as unknown as AdsNativePort;
  const service = new AdsService({ port, units: { rewarded: 'unit', interstitial: '', banner: 'unit2' },
    bannerPlacement: 'game', disabledReason: '', logger: { info() {}, warn() {}, error() {} },
    init: { sdkKey: 'sdk', testDeviceIds: [], verboseLogging: false }, createId: () => 'id', isTutorialActive: () => false,
    placements: new AdPlacements({ rewarded: ['away_earnings'], banner: ['game'], interstitial: [] }),
    attribution: { logAdRevenue() {} }, analytics: { ads: {
      attempt: (id, placement) => ({ id, placement, time: 0, context: {} }), started: () => true, failed: () => true,
      interstitial: () => true,
      watched: () => true, completed: () => true, fulfilled: () => true,
    } },
  });
  let legacyOwner = false;
  service.connectGameplay({
    noAds: () => true, bannerEligible: () => !legacyOwner,
    earnedReward: () => { rewarded++; },
    blocked: () => false, completed: async () => {},
  });
  service.registerRewardHandler('away_earnings', (r: RewardRecord) => { calls.push('credit:' + r.payload); return true; });
  let answerPrivacy!: (state: PrivacyState) => void;
  const privacyReady = new Promise<PrivacyState>(resolve => { answerPrivacy = resolve; });
  const startup = service.start({ ready: privacyReady, showPrivacyOptions: async () => WEB_PRIVACY_STATE,
    onChange: fn => { onPrivacy = fn; return () => {}; } });
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(service.status, 'waiting-for-privacy');
  assert.deepEqual(calls, ['destroy'], 'only stale banner cleanup is allowed while privacy is unanswered');
  await assert.rejects(service.showMediationDebugger(), /needs an initialized SDK/);
  assert.deepEqual(calls, ['destroy'], 'the Settings shortcut cannot bypass unanswered privacy');
  answerPrivacy(WEB_PRIVACY_STATE);
  await startup;
  assert.deepEqual(calls.splice(0), ['destroy'], 'webview reload clears any native banner from the previous session');
  assert.equal(service.bannerHeight, 0);
  await assert.rejects(service.showMediationDebugger(), /needs an initialized SDK/);
  onPrivacy({ ...WEB_PRIVACY_STATE, thirdPartySdkStartupAllowed: true });
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(service.interstitialBlock(), 'protected', 'the removal purchase suppresses automatic breaks');
  assert.equal(service.bannerHeight, 58); assert.deepEqual(calls.splice(0), ['init', 'create']);
  await service.showMediationDebugger();
  assert.deepEqual(calls.splice(0), ['debugger']);
  assert.equal(service.status, 'ready');
  assert.equal(await service.showRewarded('away_earnings', '15'), 'not-earned'); assert.deepEqual(calls, []);
  assert.equal(rewarded, 0);
  onRevenue({ format: 'interstitial', revenue: 0.002 });
  await service.refreshBanner();
  assert.equal(service.bannerHeight, 58, 'paid interstitials do not affect the banner');
  earned = true;
  assert.equal(await service.showRewarded('away_earnings', '15'), 'earned'); assert.deepEqual(calls.splice(0), ['credit:15', 'ack']);
  assert.ok(rewarded > 0);
  legacyOwner = true;
  await service.refreshBanner();
  assert.equal(service.bannerHeight, 0, 'ownership removes an already visible banner');
  assert.deepEqual(calls.splice(0), ['destroy']);

  // A reward, purchase or privacy change can arrive while createBanner is crossing the bridge.
  let finishCreate!: () => void;
  pendingCreate = new Promise(resolve => { finishCreate = resolve; });
  legacyOwner = false;
  const creating = service.refreshBanner();
  assert.equal(service.refreshBanner(), creating);
  legacyOwner = true;
  finishCreate();
  await creating;
  assert.deepEqual(calls.splice(0), ['create', 'destroy']);
  assert.equal(service.bannerHeight, 0);

  legacyOwner = false;
  await service.refreshBanner();
  assert.equal(service.bannerHeight, 58);
  onPrivacy(WEB_PRIVACY_STATE); await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(service.bannerHeight, 0);
  assert.deepEqual(calls, ['create', 'destroy']);
  service.dispose();
});

test('bottom banners use elapsed time since first play and a permanent purchase or reward exemption', () => {
  const first = Date.UTC(2026, 11, 8, 23, 59);
  const boundary = first + 48 * 3_600_000;
  assert.equal(bannerEligible(true, false, first, boundary - 1), false);
  assert.equal(bannerEligible(true, false, first, boundary), true);
  assert.equal(bannerEligible(false, false, first, boundary), false);
  assert.equal(bannerEligible(true, true, first, boundary), false);
});
