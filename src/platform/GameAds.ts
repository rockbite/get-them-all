import { BigNumber } from '../game-data/BigNumber';
import { readMiniQuote } from '../game/offers/MiniOfferPolicy';
import { awayAdBonus } from '../game/AwayEarnings';
import type { GameSession } from '../game/GameSession';
import type { AnalyticsParams, RockbiteAnalytics } from '../analytics/RockbiteAnalytics';
import { deliverEventAd, eventAdPlacements, observeEventAdBinding, timedRvOffer, type EventAdPlacement, type RewardedAds } from '../app/RewardedAds';
import type { RvFunnel } from '../analytics/RvFunnel';
import { AdsService, type AdAnalytics, type GameplayAds, type RewardHandler } from './ads/AdsService';
import type { RewardRecord } from './ads/AdsNativePort';
import { appLovinMaxPort } from './ads/appLovinMaxPlugin';
import { AdPlacements } from './ads/AdPlacements';
import type { InterstitialTrigger } from './ads/InterstitialConfig';
import type { AdsConfig } from './ads/adsConfig';
import type { AcquisitionEvents } from './attribution/AcquisitionEvents';
import type { AttributionPort } from './attribution/AttributionPort';
import type { PrivacyGate } from './privacy/PrivacyGate';
import { uniqueId } from './UniqueId';
import { AdWatchAnalytics } from '../analytics/AdWatchAnalytics';
import { normalizeCountry } from '../analytics/AnalyticsMetadata';
import { STORAGE_PREFIX } from '../shared/constants';

// Older native builds can still deliver a pending reward under this placement.
const legacyBalloonPlacement = 'scavenger';

export type CampaignAdBreak = InterstitialTrigger | 'playWithAds';
const campaignInterstitials = {
  doorUpgradeVisitFinished: { placementType: 'door_upgrade_visit_finished', placement: 'upgrade_visit_finished' },
  stationUpgradeVisitFinished: { placementType: 'station_upgrade_visit_finished', placement: 'upgrade_visit_finished' },
  generalUpgradeVisitFinished: { placementType: 'general_upgrade_visit_finished', placement: 'upgrade_visit_finished' },
  levelFinished: { placementType: 'level_finished', placement: 'level_finished' },
  offlineEarningsCollected: { placementType: 'offline_earnings_collected', placement: 'offline_earnings_collected' },
  playWithAds: { placementType: 'play_with_ads', placement: 'play_with_ads' },
} satisfies Record<CampaignAdBreak, { placementType: string; placement: string }>;

export function showCampaignInterstitial(service: AdsService, trigger: CampaignAdBreak) {
  const { placementType, placement } = campaignInterstitials[trigger];
  return service.showInterstitial(placement, { placementType });
}

/**
 * An amount from a reward payload, where it travels as BigNumber save text.
 * A payload written before that carries a number: its reward was priced for a
 * game the save no longer holds, and it is not granted.
 */
const payloadAmount = (value: unknown) => typeof value === 'string' ? BigNumber.fromSaveString(value) : undefined;

/** Settlement may resume on the next launch, after the originating balloon has departed. */
export function fulfillBalloonReward(game: GameSession, id: string, payload: string, origin?: AnalyticsParams) {
  const { createdAt, rings, gems, offerUntil } = JSON.parse(payload);
  if (createdAt !== game.data.createdAt || (gems !== undefined && rings !== undefined)) return false;
  const amount = payloadAmount(gems ?? rings);
  return !!amount && game.grantBalloonOfferAd(id, amount, origin, offerUntil, gems === undefined ? 'rings' : 'gems');
}

export function fulfillMiniOfferReward(game: GameSession, id: string, payload: string, origin?: AnalyticsParams) {
  const { createdAt, quote } = JSON.parse(payload);
  const reward = readMiniQuote(quote);
  return createdAt === game.data.createdAt && !!reward && game.inventory.miniOffers.claim(reward, id, 'rewarded_ad', origin);
}

export function fulfillEventReward(playerCreatedAt: number, placement: EventAdPlacement, record: RewardRecord) {
  const payload = JSON.parse(record.payload);
  if (payload.createdAt !== playerCreatedAt || typeof payload.instanceId !== 'string') return false;
  let target;
  if (placement === 'event-package-action') {
    // Read pending receipts from both generations of the web runtime.
    target = payload.actionInstance ?? payload.outbreakRound;
    if (payload.skinHash !== undefined) {
      if (typeof payload.skinHash !== 'string' || !/^[0-9a-f]{64}$/.test(payload.skinHash)) return false;
      target = {skinHash:payload.skinHash, instance:target};
    }
  } else if (placement === 'event-mini-offer') {
    target = readMiniQuote(payload.quote);
    if (target?.kind !== 'superDoor') return false;
  } else if (placement === 'event-away-earnings') target = payload.awayQuote;
  else if (placement === 'event-balloon') target = payload.offerUntil;
  return deliverEventAd(payload.instanceId, placement, record.transactionId, target);
}

export function gameAdAnalytics(watches: Pick<AdWatchAnalytics, 'attempt' | 'watched' | 'interstitial'>, attribution: AttributionPort,
  ua: AcquisitionEvents): AdAnalytics {
  return { ads: {
    attempt: (id, placement) => watches.attempt(id, placement),
    started: a => attribution.enqueueEvent?.('rv_start:' + a.id, 'rv_start', { placement: a.placement, placement_type: 'rewarded' }) ?? true,
    completed: record => ua.rewardedViewed(record.transactionId, record.placement),
    failed: (a, reason) => attribution.enqueueEvent?.('rv_error:' + a.id, 'rv_error', { placement: a.placement, placement_type: 'rewarded', error_type: reason }) ?? true,
    interstitial({ name, attempt, placementType }) {
      const fields = { placement_type: placementType, placement: attempt.placement };
      const appsFlyerAccepted = attribution.enqueueEvent?.(name + ':' + attempt.id, name, fields) ?? true;
      const internalAccepted = watches.interstitial(name, attempt, fields);
      return appsFlyerAccepted && internalAccepted;
    },
    watched: (format, a) => watches.watched(format, a),
    fulfilled: record => ua.reward(record.transactionId, record.placement),
  } };
}

export function connectGameAds(game: GameSession, platform: 'ios' | 'android', config: AdsConfig,
  privacy: PrivacyGate, analytics: RockbiteAnalytics, attribution: AttributionPort, ua: AcquisitionEvents,
  gameplay: GameplayAds, onCountry: (geo: string) => void, onBannerHeight: (height: number) => void, funnel?: RvFunnel) {
  const watches = new AdWatchAnalytics(analytics, localStorage, STORAGE_PREFIX + ':ad-watch-pending');
  const country = (value: string) => {
    const geo = normalizeCountry(value);
    if (geo) {
      analytics.addBaseParams({ geo });
      onCountry(geo);
    }
  };
  let retryIn = 0;
  const service = new AdsService({
    port: config.enabled ? { ...appLovinMaxPort(), testAds: config.testDeviceIds.length > 0 } : null, disabledReason: config.disabledReason ?? '',
    units: config[platform], init: { sdkKey: config.sdkKey, testDeviceIds: config.testDeviceIds, verboseLogging: config.verboseLogging },
    placements: new AdPlacements({
      rewarded: ['daily_quest_reroll', 'mini_offer', 'sandwich_offer', 'puzzle_replay', 'away_earnings', 'income_boost', 'balloon_offer', 'immediate_upgrade',
        'daily_cash', ...eventAdPlacements.map(key => key.replaceAll('-', '_')), legacyBalloonPlacement],
      interstitial: [...new Set(Object.values(campaignInterstitials).map(ad => ad.placement))],
      banner: ['game'],
    }),
    analytics: gameAdAnalytics(watches, attribution, ua),
    funnel,
    bannerPlacement: 'game',
    attribution,
    createId: uniqueId, isTutorialActive: () => false, onCountry: country, logger: console,
  });
  let fullscreen = false;
  let interruptionVersion = 0;
  service.onFullscreenAd(e => { fullscreen = e.active; interruptionVersion++; });
  service.connectGameplay(gameplay);
  service.onBannerHeight(onBannerHeight);
  service.registerRewardHandler('puzzle_replay', record => {
    const { createdAt, puzzleId } = JSON.parse(record.payload);
    // The earned result unlocks a retry in the still-open puzzle. Recovery acknowledges
    // this transient permission; it must never reopen an old puzzle or award gems.
    return createdAt === game.data.createdAt && Number.isSafeInteger(puzzleId) && puzzleId > 0;
  });
  service.registerRewardHandler('away_earnings', record => {
    const payload = JSON.parse(record.payload);
    if (payload.createdAt !== game.data.createdAt) return false;
    const bonus = payloadAmount(payload.bonus), rings = payloadAmount(payload.report?.rings);
    if (!bonus) return false;
    return game.grantAwayAd(record.transactionId, bonus, rings && { ...payload.report, rings }, record.analytics?.context);
  });
  service.registerRewardHandler('income_boost', record => {
    if (JSON.parse(record.payload).createdAt !== game.data.createdAt) return false;
    return game.grantIncomeBoostAd(record.transactionId, record.analytics?.context);
  });
  service.registerRewardHandler('mini_offer', record => fulfillMiniOfferReward(game, record.transactionId, record.payload, record.analytics?.context));
  service.registerRewardHandler('sandwich_offer', record => {
    const { createdAt, target } = JSON.parse(record.payload);
    return createdAt === game.data.createdAt && game.inventory.supplyRun.watch(target, record.transactionId, undefined, record.analytics?.context);
  });
  service.registerRewardHandler('daily_quest_reroll', record => {
    const { createdAt, target } = JSON.parse(record.payload);
    return createdAt === game.data.createdAt && game.dailyQuests.reroll(record.transactionId, target);
  });
  service.registerRewardHandler('daily_cash', record => {
    const { createdAt, day } = JSON.parse(record.payload);
    return createdAt === game.data.createdAt && Number.isSafeInteger(day) &&
      game.inventory.dailyCash.grantAd(record.transactionId, day, record.analytics?.context);
  });
  service.registerRewardHandler('immediate_upgrade', record => {
    const { createdAt, target } = JSON.parse(record.payload);
    return createdAt === game.data.createdAt && game.grantUpgradeAd(record.transactionId, target, 'rewarded_ad', record.analytics?.context);
  });
  const grantBalloonReward: RewardHandler = record => fulfillBalloonReward(game, record.transactionId, record.payload, record.analytics?.context);
  service.registerRewardHandler('balloon_offer', grantBalloonReward);
  service.registerRewardHandler(legacyBalloonPlacement, grantBalloonReward);
  let eventHandlersRegistered = false;
  const stopWatchingEvent = observeEventAdBinding(() => {
    if (eventHandlersRegistered) return;
    eventHandlersRegistered = true;
    for (const placement of eventAdPlacements) {
      service.registerRewardHandler(placement.replaceAll('-', '_'), record => fulfillEventReward(game.data.createdAt, placement, record));
    }
  });
  let ready = false, checking = false, nextCheck = 0;
  const rewarded: RewardedAds = {
    isReady() {
      if (service.status !== 'ready') return false;
      // HUD placements share the preloaded MAX rewarded unit.
      if (!checking && performance.now() >= nextCheck) {
        checking = true;
        void service.isRewardedAvailable().then(value => { ready = value; }).finally(() => {
          checking = false; nextCheck = performance.now() + 1000;
        });
      }
      return ready;
    },
    async show(...request) {
      const [placement, rings] = request;
      const { createdAt } = game.data;
      const report = game.away.report;
      let placementId: string;
      let payload: object;
      switch (placement) {
        case 'puzzle-replay':
          if (!Number.isSafeInteger(rings) || rings <= 0) return 'unavailable';
          placementId = 'puzzle_replay';
          payload = { createdAt, puzzleId: rings };
          break;
        case 'mini-offer':
          if (rings !== game.inventory.miniOffers.active?.quote) return 'unavailable';
          placementId = 'mini_offer';
          payload = { createdAt, quote: rings };
          break;
        case 'daily-quest-reroll':
          placementId = 'daily_quest_reroll';
          payload = { createdAt, target: rings };
          break;
        case 'sandwich-offer':
          placementId = 'sandwich_offer';
          payload = { createdAt, target: rings };
          break;
        case 'immediate-upgrade':
          placementId = 'immediate_upgrade';
          payload = { createdAt, target: rings };
          break;
        case 'event-mini-offer':
          placementId = 'event_mini_offer';
          payload = { createdAt, instanceId: rings, quote: request[2] };
          break;
        case 'event-away-earnings':
          placementId = 'event_away_earnings';
          payload = { createdAt, instanceId: rings, awayQuote: request[2] };
          break;
        case 'event-balloon':
          placementId = 'event_balloon';
          payload = { createdAt, instanceId: rings, offerUntil: request[2] };
          break;
        case 'event-package-action':
          placementId = 'event_package_action';
          // The native journal can also replay after a live-update rollback.
          if (typeof request[2] === 'object') {
            payload = {createdAt, instanceId:rings, skinHash:request[2].skinHash, actionInstance:request[2].instance};
          } else {
            payload = {createdAt, instanceId:rings, actionInstance:request[2], outbreakRound:request[2]};
          }
          break;
        case 'event-income-boost':
        case 'event-blue-cash':
          placementId = placement.replaceAll('-', '_');
          payload = { createdAt, instanceId: rings };
          break;
        case 'away-earnings':
          if (!report) return 'unavailable';
          placementId = 'away_earnings';
          payload = { createdAt, report: { id: report.id, seconds: report.seconds, capSeconds: report.capSeconds,
              people: report.people, bought: report.bought, rings: report.rings.toSaveString() },
            bonus: awayAdBonus(report, new BigNumber()).toSaveString() };
          break;
        case 'balloon-offer':
          if (!rings || rings !== game.balloonRewardAmount) return 'unavailable';
          placementId = 'balloon_offer';
          payload = { createdAt, [game.balloonCurrency]: rings.toSaveString(), offerUntil: game.balloonOfferUntil };
          break;
        case 'income-boost':
          placementId = 'income_boost';
          payload = { createdAt };
          break;
        case 'daily-cash':
          placementId = 'daily_cash';
          payload = { createdAt, day: rings };
          break;
      }
      ready = false;
      const opportunity = service.activeFunnel?.opportunity(timedRvOffer(game, request));
      const outcome = await service.showRewarded(placementId, JSON.stringify(payload), opportunity);
      return outcome === 'earned' ? 'granted' : outcome === 'not-earned' ? 'dismissed' : 'unavailable';
    },
  };
  void service.start(privacy).catch(error => console.warn('Ads unavailable.', error));
  return {
    rewarded, get rvFunnel() { return service.funnel; },
    get fullscreenBusy() { return service.fullscreenBusy; }, get fullscreen() { return fullscreen; },
    get interruptionVersion() { return interruptionVersion; },
    tick(dt: number) {
      retryIn -= dt;
      if (retryIn <= 0) {
        retryIn = 5;
        void service.refreshBanner();
        service.retryInterstitialAnalytics();
        funnel?.retry();
        try { watches.retry(); } catch (error) { console.warn('Ad watch analytics recovery pending.', error); }
      }
    },
    get interstitialAvailable() { return service.hasInterstitialUnit && service.status === 'ready'; },
    showInterstitial: (trigger: CampaignAdBreak) => showCampaignInterstitial(service, trigger),
    showMediationDebugger: () => service.showMediationDebugger(),
    refreshBanner: () => { void service.refreshBanner(); },
    dispose() { stopWatchingEvent(); service.dispose(); },
  };
}
