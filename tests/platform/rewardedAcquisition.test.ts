import assert from 'node:assert/strict';
import test from 'node:test';
import { eventRvOffer } from '../../src/app/RewardedAds';
import { AdWatchAnalytics } from '../../src/analytics/AdWatchAnalytics';
import { RvFunnel } from '../../src/analytics/RvFunnel';
import { RockbiteAnalytics, type RecordedAnalyticsEvent } from '../../src/analytics/RockbiteAnalytics';
import { gameAdAnalytics, showCampaignInterstitial, type CampaignAdBreak } from '../../src/platform/GameAds';
import { AdsService } from '../../src/platform/ads/AdsService';
import { AdPlacements } from '../../src/platform/ads/AdPlacements';
import type { AdRevenueEvent, AdsNativePort, BannerImpression, FullscreenAdEvent, RewardRecord } from '../../src/platform/ads/AdsNativePort';
import { AcquisitionEvents } from '../../src/platform/attribution/AcquisitionEvents';
import { AppsFlyerAttribution, type AppsFlyerBridge } from '../../src/platform/attribution/AppsFlyerAttribution';
import { readAttributionConfig } from '../../src/platform/attribution/attributionConfig';
import { WEB_PRIVACY_STATE } from '../../src/platform/privacy/PrivacyGate';
import { readAnalyticsConfig } from '../../src/platform/runtimeConfig';

type Event = { eventName: string; eventValue: Record<string, string | number | boolean> };
const settle = () => new Promise(resolve => setTimeout(resolve, 0));
const main = { game_context: 'main' };
const flood = { game_context: 'lte', lte_name: 'the-great-flood', lte_id: 'occ-12' };

async function harness(options: { storage?: Map<string, string>; events?: Event[]; pending?: RewardRecord;
  simulated?: boolean; testAds?: boolean; sdkTestMode?: boolean; failStart?: boolean; funnel?: boolean;
  context?: () => RecordedAnalyticsEvent['params'];
  grant?: (record: RewardRecord) => boolean } = {}) {
  const records = options.storage ?? new Map<string, string>(), events = options.events ?? [];
  const analyticsConfig = readAnalyticsConfig({ VITE_ANALYTICS_ENABLED: 'true', VITE_ANALYTICS_ENV: 'test',
    VITE_ANALYTICS_BASE_URL: 'https://analytics.example.test', VITE_ANALYTICS_CLIENT_SECRET: 'fixture' });
  let refusedWrites = 0, refusedEvent = 'rv_start', failStart = options.failStart ?? false;
  let refuseInternalWrite = false;
  const storage = { getItem: (key: string) => records.get(key) ?? null, setItem(key: string, value: string) {
    if (refusedWrites && key === 'fixture.outbox.v2' && value.includes(refusedEvent)) { refusedWrites--; throw Error('quota'); }
    if (refuseInternalWrite && key === analyticsConfig.queueStorageKey) { refuseInternalWrite = false; throw Error('quota'); }
    records.set(key, value);
  } } as Storage;
  const privacy = { ready: Promise.resolve({ ...WEB_PRIVACY_STATE, thirdPartySdkStartupAllowed: true }),
    showPrivacyOptions: async () => WEB_PRIVACY_STATE };
  let attributionId = 0;
  const paid: Parameters<AppsFlyerBridge['logAdRevenue']>[0][] = [];
  const attribution = new AppsFlyerAttribution({
    config: readAttributionConfig({ VITE_APPSFLYER_DEV_KEY: 'fixture-sdk-key', VITE_APPSFLYER_IOS_APP_ID: '6740000000' }, 'production'),
    platform: 'android', customerUserId: 'installation', storage, storageKey: 'fixture', privacy,
    logger: { info() {}, warn() {} }, createId: () => `binding-${++attributionId}`,
    bridge: { enableTCFDataCollection() {}, initSDK: async () => {}, setCustomerUserId() {},
      startSDK: async () => { if (failStart) throw Error('offline'); },
      logEvent: async (event: Event) => { events.push(event); },
      logAdRevenue: (data: Parameters<AppsFlyerBridge['logAdRevenue']>[0]) => { paid.push(data); },
    } as unknown as AppsFlyerBridge,
  });
  await attribution.started;
  const ua = new AcquisitionEvents('installation', attribution, storage);
  const adEvents: RecordedAnalyticsEvent[] = [];
  let now = 1234;
  const analytics = new RockbiteAnalytics(analyticsConfig, {
    storage, now: () => now, createId: () => 'session', baseParams: {}, logger: { warn() {} },
    async fetch(url, init) {
      if (url.endsWith('/token')) return Response.json({ token: 'fixture' });
      assert.ok(url.endsWith('/logEventsBatch'));
      adEvents.push(...JSON.parse(String(init.body)).events);
      return Response.json({ failedEvents: [] });
    },
  });
  analytics.identify('installation');
  if (options.context) analytics.setContextProvider(options.context);
  const watches = new AdWatchAnalytics(analytics, storage, 'ad-watch-pending');
  const funnel = options.funnel ? new RvFunnel(analytics, storage, 'fixture-rv-funnel') : undefined;
  const listeners = new Map<string, (value: never) => void>();
  let request: RewardRecord | undefined, pending = options.pending, ready = true, id = 0, grants = 0;
  type RewardResult = Awaited<ReturnType<AdsNativePort['showRewarded']>>;
  let resolveShow: (value: RewardResult) => void = () => {}, rejectShow: (error: Error) => void = () => {};
  let interstitial: { placement: string; transactionId: string } | undefined;
  let resolveInterstitial: (value: { shown: boolean }) => void, rejectInterstitial: (error: Error) => void;
  const emit = (name: string, event: unknown) => listeners.get(name)?.(event as never);
  const port = {
    simulated: options.simulated ?? false, testAds: options.testAds ?? false,
    addListener: async (name: string, listener: (value: never) => void) => {
      listeners.set(name, listener); return { remove: async () => { listeners.delete(name); } };
    },
    initialize: async () => ({ testMode: options.sdkTestMode }), setConsent: async () => {}, loadRewarded: async () => {}, loadInterstitial: async () => {},
    createBanner: async () => {}, destroyBanner: async () => {},
    showBanner: async () => emit('bannerState', { visible: true, height: 50 }),
    getPendingReward: async () => ({ reward: pending }),
    acknowledgeReward: async ({ transactionId }: { transactionId: string }) => { if (pending?.transactionId === transactionId) pending = undefined; },
    isRewardedReady: async () => ({ ready }), isInterstitialReady: async () => ({ ready }),
    showRewarded: ({ recovery }: { recovery: RewardRecord }) => {
      // Native recovery owns a copy sent across the bridge before playback.
      request = structuredClone(recovery);
      return new Promise<RewardResult>((resolve, reject) => { resolveShow = resolve; rejectShow = reject; });
    },
    showInterstitial: (request: { placement: string; transactionId: string }) => {
      interstitial = request;
      return new Promise<{ shown: boolean }>((resolve, reject) => { resolveInterstitial = resolve; rejectInterstitial = reject; });
    },
  } as unknown as AdsNativePort;
  const rewarded = ['income_boost', 'away_earnings', 'mini_offer', 'event_balloon'];
  const service = new AdsService({ port, disabledReason: '',
    units: { rewarded: 'reward-unit', interstitial: 'interstitial-unit', banner: 'banner-unit' }, bannerPlacement: 'game',
    init: { sdkKey: 'fixture', testDeviceIds: [], verboseLogging: false },
    placements: new AdPlacements({ rewarded,
      interstitial: ['upgrade_visit_finished', 'level_finished', 'offline_earnings_collected', 'play_with_ads'], banner: ['game'] }),
    analytics: gameAdAnalytics(watches, attribution, ua), attribution, funnel,
    createId: () => `request-${++id}`, isTutorialActive: () => false, logger: { info() {}, warn() {}, error() {} },
  });
  service.connectGameplay({ noAds: () => false, bannerEligible: () => true, blocked: () => false, completed: async () => {} });
  for (const placement of rewarded) service.registerRewardHandler(placement, record => {
    grants++; return options.grant?.(record) ?? true;
  });
  await service.start(privacy);
  await settle();
  return {
    service, attribution, records, events, adEvents, analytics, paid, watches, funnel,
    stages: () => adEvents.filter(e => e.name === 'rv_funnel').map(e => e.params),
    presented(creative: BannerImpression) { emit('bannerPresented', creative); },
    refuseNextInternalWrite() { refuseInternalWrite = true; },
    receiptIds: () => JSON.parse(records.get(analyticsConfig.queueStorageKey)!).receiptIds ?? [],
    revenue(fields: Partial<AdRevenueEvent> = {}) {
      emit('adRevenue', { format: 'banner', placement: 'game', adUnitId: 'banner-unit', networkName: 'network',
        precision: 'exact', revenue: .0012, countryCode: 'US', ...fields } satisfies AdRevenueEvent);
    },
    get interstitial() { return interstitial!; },
    displayInterstitial(transactionId = interstitial!.transactionId) {
      emit('fullscreenAd', { active: true, format: 'interstitial', transactionId } satisfies FullscreenAdEvent);
    },
    closeInterstitial(shown: boolean) {
      emit('fullscreenAd', { active: false, format: 'interstitial' });
      if (shown) resolveInterstitial({ shown }); else rejectInterstitial(Error('display failure'));
    },
    setClock(time: number) { now = time; },
    async flush() { await analytics.flush(); await settle(); },
    get grants() { return grants; }, get request() { return request!; }, get pending() { return pending; },
    display(id = request!.transactionId) { emit('fullscreenAd', { active: true, format: 'rewarded', transactionId: id } satisfies FullscreenAdEvent); },
    complete() { pending = request; emit('rewarded', request); },
    finish(rewarded: boolean, revenue?: number) {
      emit('fullscreenAd', { active: false, format: 'rewarded' }); resolveShow({ rewarded, ad: { revenue } });
    },
    fail() { rejectShow(Error('display failure')); },
    setReady(value: boolean) { ready = value; },
    refuseNextWrites(count = 1, event = 'rv_start') { refusedWrites += count; refusedEvent = event; },
    retryTransport() { failStart = false; attribution.flush(); },
    rv() { return events.filter(event => ['rv_start', 'rv_finish'].includes(event.eventName)); },
    dispose() { service.dispose(); attribution.dispose(); analytics.dispose(); },
  };
}

test('rewarded SDK callbacks route original placement once, before reward fulfillment, and retain receipts on recovery', async () => {
  const h = await harness({ grant: () => { throw Error('save failed'); } });
  const showing = h.service.showRewarded('income_boost', 'original reward');
  await settle();
  assert.deepEqual(h.rv(), [], 'request/readiness is not an impression');
  h.display(); h.display();
  h.complete(); h.complete();
  await settle();
  assert.equal(h.grants, 0, 'completion is observed while the native ad is still open');
  assert.deepEqual(h.rv(), [
    { eventName: 'rv_start', eventValue: { placement: 'income_boost', placement_type: 'rewarded' } },
    { eventName: 'rv_finish', eventValue: { placement: 'income_boost', placement_type: 'rewarded' } },
  ]);
  h.finish(true);
  await assert.rejects(showing, /save failed/);
  await h.flush();
  assert.deepEqual(h.adEvents[0], {
    eventClientId: 'ad_watch:request-1', name: 'ad_watch', time: 1234,
    params: { user_id: 'installation', session_id: 'session',
      local_time: new Date(1234 - new Date(1234).getTimezoneOffset() * 60000).toISOString().slice(0, 19).replace('T', ' '),
      goal: 'income_boost', placement: 'income_boost', is_interstitial: false, is_banner: false, ad_revenue: 0 },
  });
  h.dispose();
  const recovered = await harness({ storage: h.records, events: h.events, pending: h.pending });
  assert.equal(recovered.grants, 1); assert.equal(recovered.pending, undefined);
  assert.equal(recovered.rv().length, 2, 'native recovery and outbox receipts do not repeat callbacks');
  recovered.dispose();
});

test('a paid LTE video keeps its request context through readiness, a switch home and native recovery', async t => {
  let context = main;
  const h = await harness({ funnel: true, context: () => context, grant: () => { throw Error('save failed'); } });
  t.after(() => h.dispose());
  context = flood;
  const offer = eventRvOffer(['event-balloon', flood.lte_id, 30000]);
  const opportunity = h.service.activeFunnel!.observe('available', offer)!;
  h.service.activeFunnel!.observe('opened', offer);
  h.setClock(1500);
  const earned = h.service.showRewarded(offer.goal, JSON.stringify({ instanceId: flood.lte_id }), opportunity);
  // Readiness, display and payment callbacks all arrive after the original event screen closes.
  context = main;
  h.setClock(1800);
  await settle();
  assert.equal(h.request.analytics?.context.lte_id, flood.lte_id);
  h.display();
  h.setClock(2500);
  h.complete();
  h.finish(true, .0145);
  await assert.rejects(earned, /save failed/);
  assert.ok(h.pending);
  h.dispose();

  // The paid watch was queued before the failed grant. Replaying the native request must
  // neither duplicate the watch nor replace it with a pre-display receipt without revenue.
  const next = await harness({ funnel: true, context: () => main, storage: h.records, pending: h.pending });
  t.after(() => next.dispose());
  await next.flush();
  assert.equal(next.grants, 1);
  assert.equal(next.pending, undefined);
  const stages = next.stages().filter(row => row.goal === offer.goal);
  assert.deepEqual(stages.map(row => row.action), ['available', 'opened', 'start', 'complete']);
  assert.deepEqual(next.adEvents.filter(row => row.name === 'rv_funnel' && row.params.goal === offer.goal
    && row.params.attempt_number).map(row => row.time), [1800, 2500]);
  const watches = next.adEvents.filter(row => row.name === 'ad_watch');
  assert.equal(watches.length, 1);
  const { params, time } = watches[0];
  assert.equal(time, 1500);
  assert.equal(params.ad_revenue, .0145);
  assert.equal(params.placement, 'event_balloon');
  assert.equal(params.attempt_number, stages.at(-1)?.attempt_number);
  for (const row of [...stages, params]) {
    assert.equal(row.game_context, 'lte');
    assert.equal(row.lte_name, flood.lte_name);
    assert.equal(row.lte_id, flood.lte_id);
    assert.equal(row.opportunity_number, opportunity.opportunity_number);
  }
});

test('a rejected gameplay grant still records a completed view with the away request placement', async () => {
  const h = await harness({ grant: () => false });
  const showing = h.service.showRewarded('away_earnings', 'saved report');
  await settle(); h.display(); h.complete(); h.finish(true);
  assert.equal(await showing, 'not-earned'); await settle();
  assert.deepEqual(h.rv().map(event => [event.eventName, event.eventValue.placement]), [
    ['rv_start', 'away_earnings'], ['rv_finish', 'away_earnings'],
  ]);
  h.dispose();
});

test('cancel and failure after actual display retain start; missing display, simulation and interstitials do not qualify', async () => {
  const h = await harness();
  let showing = h.service.showRewarded('income_boost');
  await settle(); h.fail(); assert.equal(await showing, 'unavailable');
  h.setReady(false); assert.equal(await h.service.showRewarded('income_boost'), 'unavailable');
  await h.service.showInterstitial('upgrade_visit_finished');
  await settle(); assert.deepEqual(h.rv(), []);
  h.setReady(true);
  const breakAd = h.service.showInterstitial('upgrade_visit_finished');
  await settle(); h.displayInterstitial(); h.closeInterstitial(true); await breakAd;
  showing = h.service.showRewarded('income_boost');
  await settle(); h.display(); h.finish(false); assert.equal(await showing, 'not-earned');
  showing = h.service.showRewarded('away_earnings');
  await settle(); h.display(); h.fail(); assert.equal(await showing, 'unavailable');
  await settle(); assert.deepEqual(h.rv().map(event => event.eventName), ['rv_start', 'rv_start']);
  h.dispose();
  for (const options of [{ simulated: true }, { testAds: true }]) {
    const excluded = await harness(options);
    const result = excluded.service.showRewarded('income_boost');
    await settle(); excluded.display(); excluded.complete(); excluded.finish(true);
    assert.equal(await result, 'earned'); await settle();
    assert.deepEqual(excluded.rv(), []); excluded.dispose();
  }
});

test('refused capture and offline SDK retry retain request identity across duplicates and relaunch', async () => {
  const h = await harness({ failStart: true });
  const showing = h.service.showRewarded('income_boost');
  await settle();
  h.refuseNextWrites(); h.display(); h.display(); h.finish(false);
  await showing; await settle();
  assert.equal(h.attribution.diagnostics().pending.filter(row => row.payload.eventName === 'rv_start').length, 1);
  assert.deepEqual(h.rv(), []); h.dispose();
  const next = await harness({ storage: h.records, events: h.events });
  await settle();
  assert.equal(next.rv().length, 1);
  next.attribution.enqueueEvent('rv_start:request-1', 'rv_start', { placement: 'changed_ui', placement_type: 'rewarded' });
  next.attribution.flush(); await settle();
  assert.deepEqual(next.rv(), [{ eventName: 'rv_start', eventValue: { placement: 'income_boost', placement_type: 'rewarded' } }]);
  next.dispose();
});

test('an uncaptured start keeps its original identity when a later rewarded request displays', async () => {
  const h = await harness({ failStart: true });
  let showing = h.service.showRewarded('income_boost');
  await settle(); h.refuseNextWrites(4); h.display(); h.finish(false); await showing;
  assert.equal(h.attribution.diagnostics().pending.length, 0);
  showing = h.service.showRewarded('away_earnings');
  await settle(); h.display(); h.finish(false); await showing;
  h.retryTransport(); await settle(); await settle();
  assert.deepEqual(h.rv().map(event => event.eventValue.placement).sort(), ['away_earnings', 'income_boost']);
  h.dispose();
});

test('a delayed display callback cannot claim the next rewarded request', async () => {
  const h = await harness();
  let showing = h.service.showRewarded('income_boost');
  await settle(); const old = h.request.transactionId;
  h.display(); h.finish(false); await showing;
  showing = h.service.showRewarded('away_earnings'); await settle();
  h.display(old); await settle();
  assert.equal(h.rv().length, 1);
  h.display(); h.complete(); h.finish(true); await showing; await settle();
  assert.deepEqual(h.rv().map(event => [event.eventName, event.eventValue.placement]), [
    ['rv_start', 'income_boost'], ['rv_start', 'away_earnings'], ['rv_finish', 'away_earnings'],
  ]);
  h.dispose();
});

test('campaign interstitials send one start on display and one finish on dismissal to both destinations', async t => {
  const h = await harness({ context: () => main });
  t.after(() => h.dispose());
  const cases: [CampaignAdBreak, string, string, string?][] = [
    ['doorUpgradeVisitFinished', 'door_upgrade_visit_finished', 'upgrade_visit_finished', 'upgrade_visit_finished'],
    ['stationUpgradeVisitFinished', 'station_upgrade_visit_finished', 'upgrade_visit_finished', 'upgrade_visit_finished'],
    ['generalUpgradeVisitFinished', 'general_upgrade_visit_finished', 'upgrade_visit_finished', 'upgrade_visit_finished'],
    ['levelFinished', 'level_finished', 'level_finished'],
    ['offlineEarningsCollected', 'offline_earnings_collected', 'offline_earnings_collected'],
    ['playWithAds', 'play_with_ads', 'play_with_ads', 'play_with_ads'],
  ];
  for (const [trigger, placement_type, placement, type] of cases) {
    const showing = showCampaignInterstitial(h.service, trigger);
    await h.flush();
    assert.equal(h.interstitial.placement, placement);
    assert.deepEqual(h.events, []);
    assert.deepEqual(h.adEvents, []);

    const fields = { placement_type, placement };
    h.setClock(2000);
    h.displayInterstitial(); h.displayInterstitial();
    await h.flush();
    assert.deepEqual(h.events, [{ eventName: 'it_start', eventValue: fields }]);
    assert.deepEqual(h.adEvents.map(e => e.name), ['it_start']);

    h.setClock(4500);
    h.closeInterstitial(true);
    assert.equal(await showing, true);
    await h.flush();
    assert.deepEqual(h.events.splice(0), [
      { eventName: 'it_start', eventValue: fields }, { eventName: 'it_finish', eventValue: fields },
    ]);
    const internal = h.adEvents.splice(0);
    assert.deepEqual(internal.map(e => e.name), ['it_start', 'it_finish', 'ad_watch']);
    for (const { params } of internal) {
      assert.equal(params.game_context, 'main');
      assert.ok(!('lte_id' in params) && !('lte_name' in params));
    }
    assert.equal(internal[2].params.is_banner, false);
    assert.equal(internal[2].params.is_interstitial, true);
    const watch = internal[2].params;
    assert.deepEqual([watch.goal, watch.placement, watch.type], ['interstitial', placement, type]);
    assert.ok(internal.slice(0, 2).every(row => !('type' in row.params)));
    assert.deepEqual(internal.slice(0, 2).map(e => [e.params.placement_type, e.params.placement, e.time, e.params.user_id]), [
      [placement_type, placement, 2000, 'installation'], [placement_type, placement, 4500, 'installation'],
    ]);
  }
});

test('interstitial display and dismissal retain the main game request while recording the callback times', async t => {
  let context = main;
  const h = await harness({ funnel: true, context: () => context });
  t.after(() => h.dispose());
  const showing = showCampaignInterstitial(h.service, 'playWithAds');
  context = flood;
  h.setClock(2000);
  await settle();
  h.displayInterstitial();
  h.setClock(3900);
  h.closeInterstitial(true);
  assert.equal(await showing, true);
  await h.flush();
  const rows = h.adEvents.filter(row => row.params.placement === 'play_with_ads');
  assert.deepEqual(rows.filter(row => row.name !== 'rv_funnel').map(row => [row.name, row.time]),
    [['it_start', 2000], ['it_finish', 3900], ['ad_watch', 1234]]);
  assert.deepEqual(rows.filter(row => row.name === 'rv_funnel').map(row => row.params.action),
    ['triggered', 'start', 'complete']);
  assert.deepEqual(rows.filter(row => row.params.type !== undefined).map(row => [row.name, row.params.type]),
    [['ad_watch', 'play_with_ads']]);
  for (const { params } of rows) {
    assert.equal(params.game_context, 'main');
    assert.ok(!('lte_id' in params) && !('lte_name' in params));
  }
});

test('a shared banner attributes each creative to its first observation across mode changes', async t => {
  let context = main;
  const h = await harness({ funnel: true, context: () => context });
  t.after(() => h.dispose());
  const campaign = { id: 'campaign', placement: 'game' }, event = { id: 'event', placement: 'game' };
  h.presented(campaign);
  context = flood;
  h.setClock(2000);
  h.revenue({ banner: campaign, revenue: .001 });
  h.presented(event);
  context = main;
  h.setClock(3500);
  h.revenue({ banner: event, revenue: .002 });
  await h.flush();
  assert.deepEqual(h.adEvents.filter(row => row.name === 'ad_watch').map(({ time, params }) =>
    [time, params.game_context, params.lte_id, params.lte_name, params.ad_revenue]), [
    [2000, 'main', undefined, undefined, .001],
    [3500, 'lte', flood.lte_id, flood.lte_name, .002],
  ]);
  assert.deepEqual(h.stages().map(row => [row.action, row.game_context]), [
    ['triggered', 'main'], ['start', 'main'], ['complete', 'main'], ['start', 'lte'], ['complete', 'lte'],
  ]);
});

test('each positive-revenue banner impression carries its own id, callback time and USD revenue into ad_watch', async t => {
  const h = await harness();
  t.after(() => h.dispose());
  assert.equal(h.service.bannerHeight, 50);
  await h.flush();
  assert.deepEqual(h.adEvents, [], 'showing the banner view does not confirm an impression');

  h.revenue();
  h.revenue({ isTestAd: false });
  h.setClock(2000);
  h.revenue({ revenue: .0004, placement: '' });
  await h.flush();
  assert.deepEqual(h.adEvents.map(({ name, time, params }) =>
    [name, time, params.goal, params.placement, params.is_banner, params.is_interstitial, params.ad_revenue, params.user_id]), [
    ['ad_watch', 1234, 'banner', 'game', true, false, .0012, 'installation'],
    ['ad_watch', 1235, 'banner', 'game', true, false, .0012, 'installation'],
    ['ad_watch', 2000, 'banner', 'game', true, false, .0004, 'installation'],
  ]);
  assert.equal(new Set(h.adEvents.map(e => e.eventClientId)).size, 3);
  assert.deepEqual(h.receiptIds(), [], 'recurring impressions do not accumulate permanent reward receipts');
  assert.deepEqual(h.paid.map(e => [e.additionalParameters.ad_type, e.revenue]),
    [['banner', .0012], ['banner', .0012], ['banner', .0004]]);
});

test('a refused banner queue write retries with the original impression id, time and revenue', async t => {
  const h = await harness();
  t.after(() => h.dispose());
  h.refuseNextInternalWrite();
  h.revenue({ revenue: .0045 });
  await h.flush();
  assert.deepEqual(h.adEvents, []);

  h.setClock(9000);
  h.watches.retry();
  h.watches.retry();
  await h.flush();
  assert.deepEqual(h.adEvents.map(e => [e.eventClientId, e.time, e.params.ad_revenue]),
    [['ad_watch:request-1', 1234, .0045]]);
  assert.deepEqual(h.receiptIds(), []);
});

test('zero or invalid banner revenue, test ads and fullscreen revenue callbacks produce no banner watches', async t => {
  const h = await harness();
  t.after(() => h.dispose());
  h.revenue({ precision: '' });
  h.revenue({ precision: undefined });
  h.revenue({ revenue: 0 });
  h.revenue({ revenue: -1 });
  h.revenue({ revenue: NaN });
  h.revenue({ revenue: Infinity });
  h.revenue({ isTestAd: true });
  h.revenue({ format: 'rewarded', placement: 'income_boost' });
  h.revenue({ format: 'interstitial', placement: 'level_finished' });
  await h.flush();
  assert.deepEqual(h.adEvents, []);
  for (const options of [{ simulated: true }, { testAds: true }]) {
    const excluded = await harness(options);
    t.after(() => excluded.dispose());
    excluded.revenue();
    await excluded.flush();
    assert.deepEqual(excluded.adEvents, []);
    assert.deepEqual(excluded.paid, []);
  }
});

test('unavailable, failed, stale and test interstitials only report confirmed stages of real displays', async t => {
  const h = await harness();
  t.after(() => h.dispose());
  h.setReady(false);
  assert.equal(await showCampaignInterstitial(h.service, 'levelFinished'), false);
  h.setReady(true);
  const failed = showCampaignInterstitial(h.service, 'levelFinished');
  await settle();
  const staleId = h.interstitial.transactionId;
  h.closeInterstitial(false);
  assert.equal(await failed, false);
  const shown = showCampaignInterstitial(h.service, 'stationUpgradeVisitFinished');
  await settle(); h.displayInterstitial(staleId); await h.flush();
  assert.deepEqual(h.adEvents, []);
  assert.deepEqual(h.events, []);
  h.displayInterstitial(); h.closeInterstitial(false);
  assert.equal(await shown, false);
  await h.flush();
  assert.deepEqual(h.events, [{ eventName: 'it_start', eventValue: {
    placement_type: 'station_upgrade_visit_finished', placement: 'upgrade_visit_finished',
  } }]);
  assert.deepEqual(h.adEvents.map(e => e.name), ['it_start']);
  for (const options of [{ simulated: true }, { testAds: true }]) {
    const excluded = await harness(options);
    t.after(() => excluded.dispose());
    const showing = showCampaignInterstitial(excluded.service, 'playWithAds');
    await settle(); excluded.displayInterstitial(); excluded.closeInterstitial(true);
    assert.equal(await showing, true);
    await excluded.flush();
    assert.deepEqual(excluded.events, []); assert.deepEqual(excluded.adEvents, []);
  }
});

test('one destination can capture the display while the other retries without duplicating it', async t => {
  const h = await harness();
  t.after(() => h.dispose());
  const showing = showCampaignInterstitial(h.service, 'levelFinished');
  await settle();
  h.refuseNextWrites(1, 'it_start');
  h.displayInterstitial();
  await h.flush();
  assert.deepEqual(h.events, []);
  assert.deepEqual(h.adEvents.map(e => e.name), ['it_start']);

  h.service.retryInterstitialAnalytics();
  h.closeInterstitial(true);
  assert.equal(await showing, true);
  await h.flush();
  assert.deepEqual(h.events.map(e => e.eventName), ['it_start', 'it_finish']);
  assert.deepEqual(h.adEvents.map(e => e.name), ['it_start', 'it_finish', 'ad_watch']);
});

test('an admitted interstitial break survives unavailability and relaunch, and each ready show takes a new attempt', async t => {
  let h = await harness({ funnel: true });
  h.setReady(false);
  assert.equal(await showCampaignInterstitial(h.service, 'levelFinished'), false);
  await h.flush();
  const rows = () => h.stages().filter(row => row.goal === 'interstitial');
  const [{ opportunity_number: opportunity }] = rows();
  assert.deepEqual(rows().map(row => [row.action, row.attempt_number]), [['triggered', 0]]);
  h.dispose();
  h = await harness({ storage: h.records, funnel: true });
  t.after(() => h.dispose());

  const failed = showCampaignInterstitial(h.service, 'doorUpgradeVisitFinished');
  await settle(); h.closeInterstitial(false);
  assert.equal(await failed, false);
  const shown = showCampaignInterstitial(h.service, 'stationUpgradeVisitFinished');
  await settle(); h.displayInterstitial(); h.closeInterstitial(true);
  assert.equal(await shown, true);
  await h.flush();
  assert.deepEqual(rows().map(row => [row.action, row.opportunity_number, row.attempt_number]), [
    ['start', opportunity, 1], ['start', opportunity, 2], ['complete', opportunity, 2],
  ]);
  const watch = h.adEvents.find(e => e.name === 'ad_watch')!.params;
  assert.deepEqual([watch.opportunity_number, watch.attempt_number], [opportunity, 2]);
  assert.equal(watch.type, 'upgrade_visit_finished');
  h.setReady(false);
  await showCampaignInterstitial(h.service, 'levelFinished');
  await h.flush();
  assert.equal(rows().at(-1)?.action, 'triggered');
  assert.notEqual(rows().at(-1)?.opportunity_number, opportunity);
});

test('a rewarded retry and crash recovery keep the offer identity and record only a provider-earned completion', async t => {
  const h = await harness({ funnel: true, grant: () => { throw Error('save failed'); } });
  const offer = { goal: 'mini_offer', key: 'offer-7' };
  const opportunity = h.service.activeFunnel!.observe('available', offer)!;
  h.setReady(false);
  assert.equal(await h.service.showRewarded('mini_offer', '', opportunity), 'unavailable');
  h.setReady(true);
  const cancelled = h.service.showRewarded('mini_offer', '', opportunity);
  await settle(); h.finish(false); await cancelled;
  const earned = h.service.showRewarded('mini_offer', '', opportunity);
  await settle();
  assert.equal(h.request.analytics?.funnel?.opportunity_number, opportunity.opportunity_number);
  h.display(); h.complete(); await h.flush();
  assert.equal(h.stages().filter(r => r.goal === offer.goal && r.action === 'complete').length, 1);
  h.finish(true);
  await assert.rejects(earned, /save failed/);
  await h.flush();
  assert.deepEqual(h.stages().filter(r => r.goal === offer.goal).map(r => [r.action, r.attempt_number]), [
    ['available', 0], ['start', 1], ['start', 2], ['complete', 2],
  ]);
  const watch = h.adEvents.find(e => e.name === 'ad_watch')!.params;
  assert.deepEqual([watch.opportunity_number, watch.attempt_number], [opportunity.opportunity_number, 2]);
  h.dispose();
  const recovered = await harness({ funnel: true, storage: h.records, pending: h.pending });
  t.after(() => recovered.dispose());
  await recovered.flush();
  assert.equal(recovered.grants, 1);
  assert.equal(recovered.stages().filter(r => r.goal === offer.goal).length, 0);
  assert.equal(recovered.adEvents.filter(e => e.name === 'ad_watch').length, 0);
});

test('a banner slot has one trigger and per-creative starts and confirmed impressions, including zero revenue', async t => {
  const h = await harness({ funnel: true });
  t.after(() => h.dispose());
  await h.flush();
  const [{ opportunity_number }] = h.stages();
  const first = { id: 'first', placement: 'game', opportunityNumber: Number(opportunity_number) };
  const refresh = { ...first, id: 'refresh' };
  h.presented(first); h.presented(first);
  h.revenue({ banner: first, revenue: 0 }); h.revenue({ banner: first, revenue: 0 });
  h.setClock(2300);
  h.revenue({ banner: refresh, revenue: .002 });
  h.setClock(2400);
  h.presented(refresh); h.presented(refresh);
  h.revenue({ banner: refresh, revenue: .002 });
  // Older native binaries report paid callbacks without creative/presentation identity.
  h.revenue({ revenue: 0 });
  h.revenue({ precision: '', revenue: .01 }); h.revenue({ revenue: -1 }); h.revenue({ isTestAd: true });
  await h.flush();
  assert.deepEqual(h.stages().map(r => [r.action, r.attempt_number]), [
    ['triggered', 0], ['start', 1], ['complete', 1], ['complete', 2], ['start', 2], ['complete', 3],
  ]);
  assert.ok(h.stages().every(r => r.goal === 'banner' && r.opportunity_number === opportunity_number));
  assert.deepEqual(h.adEvents.filter(e => e.name === 'ad_watch').map(e =>
    [e.time, e.params.opportunity_number, e.params.attempt_number, e.params.ad_revenue]), [[2300, opportunity_number, 2, .002]]);
});

test('simulated, configured test and SDK test-mode ads produce no funnel stages or counters', async t => {
  for (const flags of [{ simulated: true }, { testAds: true }, { sdkTestMode: true }]) {
    const h = await harness({ funnel: true, ...flags });
    t.after(() => h.dispose());
    assert.equal(h.service.activeFunnel, undefined);
    h.presented({ id: 'test' }); h.revenue({ revenue: 0 });
    const shown = showCampaignInterstitial(h.service, 'levelFinished');
    await settle(); h.displayInterstitial(); h.closeInterstitial(true); await shown;
    await h.flush();
    assert.deepEqual(h.stages(), []);
    assert.equal(h.records.has('fixture-rv-funnel'), false);
  }
});
