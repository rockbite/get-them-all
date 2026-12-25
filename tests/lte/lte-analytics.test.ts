import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { registerPlugin } from '@capacitor/core';
import { bindEventAdRewards } from '../../src/app/RewardedAds';
import { ticketedRewardedAds } from '../../src/app/TicketedRewardedAds';
import { connectGameAds } from '../../src/platform/GameAds';
import { readAdsConfig } from '../../src/platform/ads/adsConfig';
import { AcquisitionEvents } from '../../src/platform/attribution/AcquisitionEvents';
import { noopAttribution } from '../../src/platform/attribution/AttributionPort';
import { WEB_PRIVACY_STATE } from '../../src/platform/privacy/PrivacyGate';
import { watchPackageAction } from '../../src/ui/lte/watchPackageAction';
import { eventGameplay } from '../../src/lte/eventClass/EventGameplay';
import type { GameSession } from '../../src/game/GameSession';
import type { World } from '../../src/game/World';
import { LteVisitAnalytics } from '../../src/analytics/LteAnalytics';
import { gameModeContext } from '../../src/analytics/GameModeContext';
import { RockbiteAnalytics, type RecordedAnalyticsEvent } from '../../src/analytics/RockbiteAnalytics';
import { readAnalyticsConfig } from '../../src/platform/runtimeConfig';
import { EventEntryFlow } from '../../src/lte/EventEntryFlow';
import type { OfferSummary } from '../../src/lte/economy/EventOffers';
import { ModeController } from '../../src/lte/ModeController';
import { EventSaveStore } from '../../src/lte/save/EventSaveStore';
import { LteHttp } from '../../src/lte/net/LteHttp';
import type { OccurrenceDescriptor, CalendarResponse } from '../../src/lte/contract/calendar';
import type { EventContent } from '../../src/lte/content/types';
import { GemJournal } from '../../src/game/session/GemJournal';
import { BigNumber } from '../../src/game-data/BigNumber';
import type { PlayerData } from '../../src/storage/PlayerSave';
import { clearPlayerSave, SAVE_KEY } from '../../src/storage/playerSaveScope';
import { loadLteBalance } from '../../vendor/lte-runner/src/runtime';
import source from '../../backend/lte/balances/tpb-b2/1/balance.json';

const user = '84df9513-1e5d-4e7e-90e9-5f9cb6aec553';
const owner = 'p-test001';
const ref = { id: 'flood', version: 1, bytes: 1, sha256: 'a'.repeat(64) };
const occ: OccurrenceDescriptor = {
  id: 'occ-0047', revision: 1, skin: ref, playableSkin: { ...ref, version: 2, sha256: 'b'.repeat(64) },
  balance: ref, rewardPack: ref, startsAt: new Date(0).toISOString(), endsAt: new Date(900000).toISOString(), minClientVersion: null,
};
function memoryStorage() {
  const entries = new Map<string, string>();
  return {
    get length() { return entries.size; },
    key: i => Array.from(entries.keys())[i] ?? null,
    getItem: key => entries.get(key) ?? null,
    setItem(key, value) { entries.set(key, value); },
    removeItem(key) { entries.delete(key); },
    clear() { entries.clear(); },
  } as Storage;
}

function fixture(t: TestContext, capacity = 50) {
  const storage = memoryStorage();
  const store = new EventSaveStore(storage);
  const sent: RecordedAnalyticsEvent[] = [];
  let next = 0, time = 1000, level = 4, player = owner, visible = true;
  const events = new RockbiteAnalytics({
    ...readAnalyticsConfig({ VITE_ANALYTICS_ENABLED: 'true', VITE_ANALYTICS_BASE_URL: 'https://example.test',
      VITE_ANALYTICS_CLIENT_SECRET: 'test-credential', VITE_ANALYTICS_ENV: 'staging' }),
    maxQueuedEvents: capacity,
  }, {
    storage, baseParams: { platform: 'android' }, now: () => time, createId: () => 'id-' + ++next,
    logger: console, fetch: async (url, init) => {
      const data = JSON.parse(String(init.body));
      if (url.endsWith('/token')) {
        assert.equal(data.userId, user);
        return Response.json({ token: 'test-token' });
      }
      assert.equal(data.env, 'staging');
      sent.push(...data.events);
      return Response.json({ failedEvents: [] });
    },
  });
  events.identify(user);
  let modes: ModeController | undefined;
  const data = { gems: new BigNumber('100'), adTickets: new BigNumber('2') } as PlayerData;
  events.setContextProvider(() => ({ level, session_number: 1, ...gameModeContext(modes?.mode),
    balance: JSON.stringify(data.gems.compareToNumber(0) > 0 ? { gems: data.gems.toIntegerString() } : {}) }));
  t.after(() => events.dispose());
  const resume = () => new LteVisitAnalytics({
    events, storage, playerId: () => player, accountCurrent: () => store.accountCurrent,
    canObserve: () => visible, activeOccurrence: () => occ, hasSave: id => store.ids(player).includes(id),
  });
  return { data, events, sent, store, storage, resume, time: () => time,
    attach(controller: ModeController) { modes = controller; },
    changeContext() { level++; time += 3000; }, switchPlayer(id: string) { player = id; },
    visible(value: boolean) { visible = value; } };
}

function playable(t: TestContext, failFirst = false, capacity = 50) {
  const h = fixture(t, capacity);
  Object.defineProperty(globalThis, 'window', { configurable: true, value: new EventTarget() });
  Object.defineProperty(globalThis, 'document', { configurable: true, value: Object.assign(new EventTarget(), { hidden: false }) });
  t.after(() => { Reflect.deleteProperty(globalThis, 'window'); Reflect.deleteProperty(globalThis, 'document'); });
  const balance = loadLteBalance(structuredClone(source));
  const stations = balance.businesses.filter(b => balance.season.activeBusinessIds.includes(b.active.id))
    .sort((a,b) => a.visualSlot - b.visualSlot).map((b, slot) => ({ businessId: b.id, slot }));
  const content = { balance, refs: { skin: occ.playableSkin, balance: ref, rewardPack: ref },
    venue: { layoutId: 'ferry-terminal', stations }, managers: new Map(),
    stages: [{ threshold: '1000', stage: 1, items: [] }, { threshold: '1e40', stage: 2, items: [] }],
  } as unknown as EventContent;
  const snapshot: CalendarResponse = { serverTime: occ.startsAt, refreshAfterSeconds: 60, next: null, previous: null,
    active: { occurrence: occ, joined: false, eligibility: { eligible: true, reason: null } }, awards: { outstanding: 0 } };
  const calendar = { snapshot, serverNow: h.time, refresh: async () => snapshot, onChange: () => () => {} };
  const { data } = h;
  const game = { data, ringShop: { permanentMultiplier: 1 }, gemJournal: new GemJournal(data, () => {}), away: {}, suspend() {}, resume() {} };
  const hud = { root: { visible: true }, busy: false };
  let mounts = 0, joins = 0;
  const create = () => {
    const analytics = h.resume();
    const modes = new ModeController({
      analytics, store: h.store, game, homeHud: hud, playerId: () => owner, calendar, notify() {},
      loadContent: async () => content, mount() {
        if (failFirst && !mounts++) throw Error('scene failed');
        return { session: {}, hud, dispose() {} };
      },
    } as unknown as ConstructorParameters<typeof ModeController>[0]);
    h.attach(modes);
    const flow = new EventEntryFlow({ analytics, calendar, modes, loadContent: async () => content,
      join: async () => { joins++; } });
    return { analytics, modes, flow };
  };
  const settle = () => new Promise(resolve => setImmediate(resolve));
  return { h, game, balance, create, settle, joins: () => joins };
}

test('a package action watch keeps the played LTE and occurrence when the video finishes back home', async t => {
  const { h, game, create, settle } = playable(t);
  const { modes, flow } = create();
  t.after(() => modes.destroy());
  flow.enter(occ.id, 'notification');
  await settle();
  const live = modes.mode;
  assert.ok(live.kind === 'event');
  const { economy } = live.visit;
  eventGameplay({ gate: {}, plaza: { dense: {} } } as World, economy)
    .offer({ title: '', description: '', icon: [], instance: 1 });

  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: h.storage });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
    else Reflect.deleteProperty(globalThis, 'localStorage');
  });
  registerPlugin('RockbiteAppLovinMax', { web: async () => ({
    initialize: async () => ({}), addListener: async () => ({ remove: async () => {} }),
    getPendingReward: async () => ({}), destroyBanner: async () => {},
    loadRewarded: async () => {}, loadInterstitial: async () => {}, isRewardedReady: async () => ({ ready: true }),
    showRewarded: async () => ({ rewarded: true, ad: { revenue: .012 } }), acknowledgeReward: async () => {},
  }) });
  t.after(bindEventAdRewards((...args) => modes.applyAdReward(...args)));
  const privacy = { ready: Promise.resolve({ ...WEB_PRIVACY_STATE, thirdPartySdkStartupAllowed: true }),
    showPrivacyOptions: async () => WEB_PRIVACY_STATE };
  const campaign = game as unknown as GameSession;
  const bridge = connectGameAds(campaign, 'android', readAdsConfig({ VITE_APPLOVIN_SDK_KEY: 'a'.repeat(86) }, 'production'),
    privacy, h.events, noopAttribution, new AcquisitionEvents(user, noopAttribution, h.storage),
    { noAds: () => false, bannerEligible: () => false, blocked: () => false, completed: async () => {} },
    () => {}, () => {});
  t.after(() => bridge.dispose());
  const ads = ticketedRewardedAds(campaign, () => bridge.rewarded);
  for (let i = 0; i < 20 && !ads.isReady('event-package-action', true); i++) await settle();
  const watching = watchPackageAction(ads, live.occurrenceId, 1, n => economy.reservePackageAction(n),
    false, live.visit.persistence.record.content.skin.sha256);
  flow.goHome();
  h.changeContext();
  assert.equal(await watching, 'granted');
  await h.events.flush();
  const watches = h.sent.filter(row => row.name === 'ad_watch');
  assert.equal(watches.length, 1);
  const { params, time } = watches[0];
  assert.deepEqual([params.goal, params.placement, params.game_context, params.lte_name, params.lte_id],
    ['event_package_action', 'event_package_action', 'lte', 'flood', 'occ-0047']);
  assert.deepEqual([time, params.level, params.ad_revenue], [1000, 4, .012]);
  assert.ok(!('type' in params));
});

test('a failed first mount, a retry and a direct return emit distinct, linked LTE visits through Rockbite', async t => {
  const { h, create, settle, joins } = playable(t, true);
  const first = create();
  const monetization = () => {
    const { game_context, lte_id, lte_name } = h.events.capture('purchase_intent').params;
    return [game_context, lte_id, lte_name];
  };
  assert.deepEqual(monetization(), ['main', undefined, undefined]);
  first.analytics.available(occ);
  first.analytics.available(occ);
  first.analytics.briefingOpen(occ, 'active');
  first.flow.prepare(occ.id);
  await settle();
  assert.deepEqual(monetization(), ['main', undefined, undefined]);
  first.flow.enter(occ.id);
  await settle();
  assert.equal(first.flow.phase.kind, 'failed');
  assert.deepEqual(first.modes.mode, { kind: 'home' });
  assert.ok(h.store.load(owner, occ.id));
  assert.deepEqual(monetization(), ['main', undefined, undefined]);
  first.flow.retry();
  await settle();
  const live = first.modes.mode;
  if (live.kind !== 'event') throw Error('retry did not mount');
  assert.deepEqual(monetization(), ['lte', 'occ-0047', 'flood']);
  first.analytics.update(.01, .01);
  first.analytics.update(2, 2);
  first.analytics.pause();
  first.analytics.update(20, 0);
  first.analytics.update(.01, .01);
  first.analytics.update(1, 1);
  live.visit.economy.runtime.creditCollected('123456789012345678901234567890');
  first.flow.goHome();
  first.flow.goHome();
  assert.deepEqual(monetization(), ['main', undefined, undefined]);
  first.modes.destroy();
  h.changeContext();
  const second = create();
  second.analytics.available(occ);
  second.flow.enter(occ.id, 'notification');
  await settle();
  assert.deepEqual(monetization(), ['lte', 'occ-0047', 'flood']);
  second.modes.goHome(true);
  assert.deepEqual(monetization(), ['main', undefined, undefined]);
  second.modes.destroy();
  assert.equal(joins(), 1);
  await h.events.flush();
  assert.ok(h.sent.every(row => row.name === 'lte' && row.params.lte_player_id === owner &&
    row.params.user_id === user && row.params.lte_id === occ.id && row.params.lte_name === 'flood' &&
    row.params.session_number === 1));
  const rows = h.sent.map(row => row.params);
  assert.deepEqual(rows.map(r => r.action), ['available', 'briefing_open', 'enter_attempt', 'enter_failed',
    'enter_attempt', 'enter', 'exit', 'enter_attempt', 'enter', 'exit']);
  const [, briefing, failed, failure, retry, enter, exit, notification, back, restricted] = rows;
  assert.equal(failure.failure_phase, 'switching');
  assert.equal(failure.failure_reason, 'save');
  assert.equal(failure.entry_flow_id, failed.entry_flow_id);
  assert.equal(retry.briefing_id, briefing.briefing_id);
  assert.notEqual(retry.entry_flow_id, failed.entry_flow_id);
  assert.equal(retry.entry_flow_id, enter.entry_flow_id);
  assert.equal(exit.entry_flow_id, enter.entry_flow_id);
  assert.equal(enter.entry_type, 'first');
  assert.equal(enter.skin_version, 2);
  assert.equal(enter.skin_source, 'played');
  assert.equal(enter.lte_gameplay_time, 0);
  assert.equal(exit.lte_gameplay_time, .05);
  assert.equal(exit.stage, 1);
  assert.equal(exit.score, '123456789012345678901234567890');
  assert.equal(exit.exit_reason, 'home');
  assert.equal(exit.level, 4);
  assert.equal(back.level, 5);
  assert.equal(back.lte_gameplay_time, .05);
  assert.equal(back.entry_type, 'return');
  assert.equal(back.entry_flow_id, notification.entry_flow_id);
  assert.equal(back.entry_source, 'notification');
  assert.equal(back.briefing_id, undefined);
  assert.equal(restricted.exit_reason, 'restricted');
  assert.equal(new Set(h.sent.map(r => r.eventClientId)).size, rows.length);
});

test('full queue survives relaunch and a player switch without retiming or repeating available', async t => {
  const h = fixture(t, 1);
  const a = h.resume();
  h.visible(false);
  a.available(occ);
  h.visible(true);
  a.available(occ);
  a.briefingOpen(occ, 'active');
  h.changeContext();
  await h.events.flush();
  assert.deepEqual(h.sent.map(r => r.params.action), ['available']);
  h.switchPlayer('p-next');
  const b = h.resume();
  b.available(occ);
  await h.events.flush();
  assert.equal(h.sent[1].params.lte_player_id, 'p-next');
  h.switchPlayer(owner);
  const c = h.resume();
  c.flush();
  c.available(occ);
  await h.events.flush();
  assert.deepEqual(h.sent.map(r => r.params.action), ['available', 'available', 'briefing_open']);
  assert.equal(h.sent[2].time, 1001);
  assert.equal(h.sent[2].params.level, 4);
  assert.equal(h.sent[2].params.lte_player_id, owner);
});

test('preparing the briefing can fail without consuming a play attempt', async t => {
  const h = fixture(t);
  const analytics = h.resume();
  analytics.briefingOpen(occ, 'active');
  analytics.failed(occ.id, 'downloading', 'download', true);
  analytics.attempt(occ.id, 'briefing');
  analytics.failed(occ.id, 'joining', 'offline');
  analytics.failed(occ.id, 'joining', 'offline');
  await h.events.flush();
  const rows = h.sent.map(r => r.params);
  assert.deepEqual(rows.map(r => r.action), ['briefing_open', 'enter_failed', 'enter_attempt', 'enter_failed']);
  assert.equal(rows[1].entry_source, 'prepare');
  assert.equal(rows[1].entry_flow_id, undefined);
  assert.equal(rows[3].entry_flow_id, rows[2].entry_flow_id);
});

test('the HUD retries after a storage outage and an expired account cannot recreate cleared analytics', async t => {
  const h = fixture(t);
  const a = h.resume();
  const unavailable = t.mock.method(h.storage, 'getItem', () => { throw Error('storage unavailable'); });
  const warnings = t.mock.method(console, 'warn', () => {});
  for (let i = 0; i < 120; i++) a.available(occ);
  assert.equal(warnings.mock.callCount(), 1);
  unavailable.mock.restore();
  a.update(5, 0);
  a.available(occ);
  a.update(5, 0);
  a.available(occ);
  await h.events.flush();
  assert.deepEqual(h.sent.map(row => row.params.action), ['available']);
  clearPlayerSave(h.storage, SAVE_KEY);
  a.briefingOpen(occ, 'active');
  a.attempt(occ.id, 'briefing');
  a.pause();
  await h.events.flush();
  assert.equal(h.sent.length, 1);
  assert.ok(!Array.from({ length: h.storage.length }, (_, i) => h.storage.key(i)).some(key => key?.startsWith(SAVE_KEY + ':')));
});

test('only enabled participation and award writes carry analytics binding, without modifying the saved claim', async () => {
  const requests: unknown[] = [];
  const http = new LteHttp('/api/lte', user, '1.2.3', memoryStorage(), async (url, init) => {
    if (String(url).endsWith('/players')) return Response.json({ playerId: owner, secret: 'z'.repeat(43) });
    requests.push(init?.body ? JSON.parse(String(init.body)) : undefined);
    return Response.json({});
  });
  const join = '/v1/occurrences/occ-0047/join';
  await http.request('POST', join);
  http.setAnalyticsEnvironment('staging');
  await http.request('POST', join, { playedSkin: ref });
  await http.request('PUT', '/v1/occurrences/occ-0047/score', { score: '12345678901234567890' });
  const body = { requestId: 'saved-claim', awardIds: ['award1'] };
  await http.account('POST', '/award-claims', body);
  await http.request('GET', '/v1/calendar');
  http.setAnalyticsEnvironment();
  await http.request('POST', join);
  const binding = { lteAnalyticsId: user, lteAnalyticsEnv: 'staging' };
  assert.deepEqual(requests, [undefined, { ...binding, playedSkin: ref }, { ...binding, score: '12345678901234567890' },
    { ...binding, requestId: 'saved-claim', awardIds: ['award1'] }, undefined, undefined]);
  assert.deepEqual(Object.keys(body), ['requestId', 'awardIds']);
});

test('a mounted LTE reports real quest loot and a last-gem spend through a full queue and relaunch', async t => {
  const { h, balance, create, settle } = playable(t, false, 2);
  const first = create();
  first.flow.enter(occ.id, 'notification');
  await settle();
  const live = first.modes.mode;
  assert.ok(live.kind === 'event');
  const { economy } = live.visit;
  economy.runtime.creditCollected('10000');
  const claim = economy.claimQuest('easy');
  assert.ok(claim?.box);
  assert.equal(economy.claimQuest('easy'), null);
  const box = balance.storeCrates[0].id;
  assert.ok(economy.buyStoreBox(box));
  assert.equal(economy.buyStoreBox(box), null);
  first.flow.goHome();
  first.modes.destroy();
  h.changeContext();
  const resumed = h.resume();
  for (let i = 0; i < 4; i++) { await h.events.flush(); resumed.flush(); }
  const rows = h.sent.filter(row => row.name === 'lte_quest' || row.name === 'gems');
  assert.deepEqual(rows.map(row => row.name), ['lte_quest', 'gems']);
  for (const { params, time } of rows) {
    assert.equal(params.game_context, 'lte');
    assert.equal(params.lte_id, occ.id);
    assert.equal(params.lte_name, 'flood');
    assert.equal(params.lte_player_id, owner);
    assert.equal(params.level, 4);
    assert.equal(time, 1000);
  }
  const [quest, debit] = rows.map(row => row.params);
  assert.equal(quest.action, 'claimed');
  assert.equal(quest.quest_lane, 'easy');
  assert.equal(quest.quest_number, 1);
  assert.equal(quest.quest_id, claim.questId);
  assert.equal(quest.reward_box_id, claim.box.boxId);
  assert.equal(JSON.parse(String(quest.reward_items)).length, claim.box.rewards.length);
  assert.deepEqual([debit.trans_type, debit.origin_type, debit.origin, debit.value, debit.transaction_count],
    ['sink', 'shop', 'box:' + box, 100, 1]);
  assert.equal(JSON.parse(String(debit.balance)).gems, '0');
  assert.equal(h.sent.some(row => row.name === 'quest'), false);
});

test('priced LTE offers share one activation across redraws, reminder opens and later visits', async t => {
  const { h, create, settle } = playable(t);
  const { analytics, modes, flow } = create();
  const paid: OfferSummary = { id: 'early', purchase: 'unavailable', storeReference: 'price-tier', presentation: 'initial',
    valueMultiplier: 2, expiresAtMs: 10000, businessId: null, goalId: null, milestoneIndex: 0 };
  const gems: OfferSummary = { ...paid, id: 'bonus', storeReference: undefined, purchase: 'gems', gems: new BigNumber('50') };
  analytics.offerAvailable(gems);
  flow.enter(occ.id, 'notification');
  await settle();
  assert.equal(modes.mode.kind, 'event');
  analytics.offerShown(paid);
  analytics.offerShown(paid, 'tier1');
  analytics.offerAvailable(paid, 'tier1');
  analytics.offerShown(paid, 'tier1');
  analytics.offerAvailable({ ...paid, id: 'other' }, 'tier1');
  analytics.offerAvailable(gems);
  analytics.offerShown(gems);
  analytics.gemOfferTap(gems);
  const ref = analytics.offerRef(gems.id);
  assert.ok(ref);
  flow.goHome();
  assert.equal(analytics.offerRef(gems.id), undefined);
  modes.destroy();
  const next = create();
  next.flow.enter(occ.id, 'notification');
  await settle();
  assert.deepEqual(next.analytics.offerRef(gems.id), ref);
  next.analytics.offerShown(gems);
  next.analytics.gemOfferTap(gems);
  next.analytics.gemOfferPurchased(gems);
  next.analytics.gemOfferPurchased(gems);
  next.flow.goHome();
  next.modes.destroy();
  await h.events.flush();
  const offers = h.sent.filter(row => row.name === 'offer');
  assert.equal(new Set(offers.map(row => row.time)).size, offers.length);
  assert.ok(offers.every(({ params }) => params.game_context === 'lte' && params.lte_id === occ.id && params.lte_name === 'flood'));
  const native = offers.filter(row => row.params.sku === 'tier1');
  assert.deepEqual(native.map(({ params }) => [params.offer_id, params.action]),
    [['early', 'available'], ['early', 'shown'], ['other', 'available']]);
  assert.notEqual(native[0].params.offer_instance_id, native[2].params.offer_instance_id);
  const virtual = offers.filter(row => row.params.offer_instance_id === ref.offer_instance_id);
  assert.ok(virtual.every(row => row.params.price === 50 && row.params.price_currency === 'gems'));
  assert.deepEqual(virtual.map(row => row.params.action), ['available', 'shown', 'purchase_tap', 'purchase_tap', 'purchase']);
  assert.equal(offers.length, native.length + virtual.length);
});
