import { moderationStore } from '../debug/ModerationStore';
import { activeBalanceArtifact } from '../game-data/balance/runtime';
import { nativeSupport } from './support/nativeSupport';
import { createAccountLogin } from './native/AccountLogin';
import { bannerAdsKey, bannerEligible } from './ads/BannerPolicy';
import { remoteConfig } from '../remote-config/RemoteConfig';
import { EventOfferStore } from './billing/EventOfferStore';
import { permanentProfitProduct } from './billing/PermanentProfitProduct';
import { StarterPackStore, starterPackProduct } from './billing/StarterPackStore';
import type { Message } from '../localization';
import { pulse } from './native/GameHaptics';
import { DevicePreferences } from '../accounts/DevicePreferences';
import type { PluginListenerHandle } from '@capacitor/core';
import { PushNotifications } from '@capacitor/push-notifications';
import { AppsFlyer } from 'appsflyer-capacitor-plugin';
import { GameAnalyticsActiveTime } from '../analytics/GameplayTime';
import { AnalyticsSessions } from '../analytics/AnalyticsSessions';
import { gameContext } from '../analytics/GameContext';
import { gameModeContext } from '../analytics/GameModeContext';
import type { Mode } from '../lte/ModeController';
import { PurchaseAnalytics } from '../analytics/PurchaseAnalytics';
import { RvFunnel } from '../analytics/RvFunnel';
import { ActiveFrameClock } from '../analytics/ActiveFrameClock';
import { webVideoProvider, type RewardedAds } from '../app/RewardedAds';
import { LegacyTicketWallet } from '../app/LegacyTicketWallet';
import { AccountAdProtection } from './billing/AccountAdProtection';
import { LegacyTicketService } from './billing/LegacyTicketService';
import { ticketedRewardedAds } from '../app/TicketedRewardedAds';
import { campaignAdBreakMilestone, campaignAdBreakPolicy } from '../experiments/early-game/EarlyGameAdBreak';
import { ticketProducts, TicketPackStore } from './billing/TicketPackStore';
import { CLIENT_VERSION, STORAGE_PREFIX, nativeCompatibilityBand } from '../shared/constants';
import type { GameSession } from '../game/GameSession';
import { readAdsConfig } from './ads/adsConfig';
import { createSessionAnalytics, installationId } from './analyticsSession';
import { readAttributionConfig } from './attribution/attributionConfig';
import { createAttribution } from './attribution/createAttribution';
import { observeInstallSource } from './attribution/installSource';
import { AcquisitionEvents } from './attribution/AcquisitionEvents';
import { bindGameMilestones } from './attribution/GameMilestones';
import { NO_ADS_ID, NO_ADS_USD_LABEL, noAdsProduct } from './billing/NoAdsProduct';
import { gemProducts, GemPackStore, supplyRunProducts } from './billing/GemPackStore';
import { debugCheckout } from './billing/debugCheckout';
import { StoreError } from './billing/StoreAdapter';
import { createStoreBilling, type BillingProduct } from './billing/StoreBilling';
import { initializeCrashReporting, closeCrashReporting, setCrashUser } from './crash/CrashReporting';
import { readCrashReportingConfig } from './crash/crashReportingConfig';
import { chooseOpeningCity } from '../game/Hometown';
import { readNativeCountry } from './native/DeviceMetadata';
import { connectGameAds, type CampaignAdBreak } from './GameAds';
import { LiveUpdateService, type LiveUpdateStatus } from './live-update/LiveUpdateService';
import { readLiveUpdateConfig } from './live-update/liveUpdateConfig';
import { capawesomeLiveUpdatePort } from './live-update/capawesomeLiveUpdatePort';
import { installAppLifecycle } from './native/AppLifecycle';
import { nativePlatform } from './native/NativePlatform';
import { NativeEventPush } from './notifications/NativeEventPush';
import { NativeReminders } from './notifications/NativeReminders';
import { WebReminders, supportsWebReminders } from './notifications/WebReminders';
import type { ReminderState } from './notifications/reminderPlan';
import { LteHttp } from '../lte/net/LteHttp';
import { defaultGameApi } from '../lte/net/lteConfig';
import { BigNumber } from '../game-data/BigNumber';
import { GameNotifications } from './notifications/GameNotifications';
import { readPushConfig } from './notifications/pushConfig';
import { NativePrivacyGate } from './privacy/NativePrivacyGate';
import { WEB_PRIVACY_STATE, type PrivacyGate, type PrivacyState } from './privacy/PrivacyGate';
import { readPrivacyConfig } from './privacy/privacyConfig';
import { readMaxConsent } from './ads/appLovinMaxPlugin';
import { readNativeConsent, rockbitePrivacyPort } from './privacy/rockbitePrivacyPlugin';
import { setting } from './runtimeConfig';
import { uniqueId } from './UniqueId';

const env = import.meta.env;
const deployment = env.VITE_DEPLOY_ENV === 'staging' ? 'staging' : env.DEV ? 'local' : 'production';
const webPrivacy: PrivacyGate = {
  ready: Promise.resolve(WEB_PRIVACY_STATE), showPrivacyOptions: async () => WEB_PRIVACY_STATE,
};
const warn = (error: unknown) => console.warn('Platform service unavailable.', error);

export async function startGamePlatform(game: GameSession, http: LteHttp | undefined, settleLegal: () => Promise<boolean>,
  currentMode: () => Mode | undefined) {
  const { platform } = nativePlatform;
  const testConfig = platform !== 'web' && (import.meta.env.DEV || import.meta.env.VITE_DEBUG === 'true')
    ? (await import('../debug/ConsentCheatCommand')).consumeEuConsentTest(localStorage) : undefined;
  const gate = platform === 'web' ? null : new NativePrivacyGate(rockbitePrivacyPort(),
    testConfig ?? readPrivacyConfig(deployment), platform, console, settleLegal);
  if (gate) await gate.start();
  else await settleLegal();
  return createGamePlatform(game, http, gate, currentMode);
}

function createGamePlatform(game: GameSession, http: LteHttp | undefined, nativePrivacy: NativePrivacyGate | null,
  currentMode: () => Mode | undefined) {
  const device = new DevicePreferences(localStorage);
  const { platform } = nativePlatform;
  initializeCrashReporting(readCrashReportingConfig(env, deployment, CLIENT_VERSION), { platform, logger: console });
  const userId = installationId();
  setCrashUser(userId);
  let networkCountry: string | undefined, adCountry: string | undefined;
  // Share the single local telephony read with telemetry, even when telemetry is disabled.
  const country = platform === 'android' ? readNativeCountry().then(params => {
    if (typeof params.geo === 'string') networkCountry = params.geo;
    return params;
  }).catch(() => ({})) : Promise.resolve({});
  game.chooseOpeningCity = () => {
    const agree = !networkCountry || !adCountry || networkCountry === adCountry;
    const geo = agree ? networkCountry ?? adCountry : undefined;
    let zone: string | undefined;
    try { zone = Intl.DateTimeFormat().resolvedOptions().timeZone; } catch { /* Use the country favorite. */ }
    return chooseOpeningCity(geo, zone);
  };
  const analytics = createSessionAnalytics(userId, () => country);
  http?.setAnalyticsEnvironment(analytics.enabled ? analytics.environment : undefined);
  if (nativePrivacy) {
    const applyPrivacy = (state: PrivacyState) => analytics.addBaseParams({ personalized_ads_allowed: state.personalizedAdsAllowed });
    applyPrivacy(nativePrivacy.state!);
    nativePrivacy.onChange(applyPrivacy);
  }
  const adsConfig = readAdsConfig(env, deployment);
  const funnel = platform !== 'web' && analytics.enabled && !adsConfig.testDeviceIds.length
    ? RvFunnel.load(analytics, localStorage, STORAGE_PREFIX + ':rv-funnel:' + userId, env.VITE_RV_FUNNEL_ENABLED !== 'false')
    : undefined;
  const purchaseAnalytics = new PurchaseAnalytics(analytics, localStorage, userId);
  const playTime = new GameAnalyticsActiveTime(console, STORAGE_PREFIX, () => userId, analytics);
  let sessions: AnalyticsSessions;
  analytics.setContextProvider(() => ({ ...gameContext(game), ...gameModeContext(currentMode()),
    ...(remoteConfig.analyticsGroups ? { ab_groups: remoteConfig.analyticsGroups } : {}),
    ...(activeBalanceArtifact() ? { balance_hash: activeBalanceArtifact()!.hash, mutation_versions: JSON.stringify(activeBalanceArtifact()!.versions) } : {}),
    gameplay_time: playTime.totalMinutes(), is_payer: Number(purchaseAnalytics.isPayer),
    ...(sessions?.contextId ? { session_id: sessions.contextId, session_number: sessions.number } : {}) }));
  const afConfig = readAttributionConfig(env, deployment);
  const source = platform !== 'web' && afConfig.enabled ? Promise.resolve(observeInstallSource(analytics)).catch(() => null) : null;
  const privacy = nativePrivacy ?? webPrivacy;
  const attribution = createAttribution({ config: afConfig, privacy, customerUserId: userId });
  let appsFlyerId: string | undefined;
  attribution.onAttributionId?.(id => {
    appsFlyerId = id;
    analytics.addBaseParams({ appsflyer_id: id });
  });
  const ua = new AcquisitionEvents(userId, attribution, localStorage);
  let ads: ReturnType<typeof connectGameAds> | undefined;
  function exemptFromBanners() {
    if (game.data.bannerExempt) return;
    game.data.bannerExempt = true;
    try { game.savePlayerData(); }
    catch (error) { game.data.bannerExempt = false; throw error; }
    ads?.refreshBanner();
  }
  const atAdBreakMilestone = () => campaignAdBreakMilestone(game);
  const policy = campaignAdBreakPolicy(game);
  // StoreKit restores also work in native builds that have no seasonal events endpoint.
  const walletHttp = http ?? (platform === 'ios' ? new LteHttp(defaultGameApi, userId, CLIENT_VERSION) : undefined);
  const accountProtection = new AccountAdProtection(localStorage, () => walletHttp?.currentPlayerId ?? null);
  const refreshAds = () => {
    game.revision++;
    game.upgradeRevision++;
    ads?.refreshBanner();
  };
  const noAds = noAdsProduct(localStorage, userId, refreshAds, purchase => {
    // Store ownership is already saved. The store returns this non-consumable again
    // on launch or reconnect if the ticket service cannot complete this claim.
    void legacyService?.claim(purchase).then(() => legacyWallet?.refresh()).catch(warn);
  }, accountProtection.owned);
  const legacyService: LegacyTicketService | undefined = walletHttp && new LegacyTicketService(walletHttp, receiptId => {
    const previous = noAds.bannersRemoved();
    accountProtection.reconcile(receiptId);
    if (previous !== noAds.bannersRemoved()) refreshAds();
  });
  const legacyWallet = legacyService ? new LegacyTicketWallet(game, localStorage, legacyService) : undefined;
  const webPlaytest = platform === 'web' && (env.DEV || env.VITE_WEB_PLAYTEST === 'true');
  const eventOfferStore: EventOfferStore | undefined = platform !== 'web' || webPlaytest
    ? new EventOfferStore(() => checkout, platform === 'ios' ? 'ios' : 'android') : undefined;
  const products: BillingProduct[] = [...(eventOfferStore?.products ?? []), noAds.product, noAds.legacyProduct, permanentProfitProduct(game.ringShop), ...gemProducts(game), ...supplyRunProducts(game), ...ticketProducts(game), starterPackProduct(game), starterPackProduct(game, true)];
  const simulated = import.meta.env.DEV && import.meta.env.VITE_MODERATION_QA === 'true' &&
    platform === 'web' && location.hostname === '127.0.0.1';
  const billing = simulated ? moderationStore(products,userId) : createStoreBilling(platform, env, userId, attribution, products, purchaseAnalytics,
    () => { funnel?.closeInterstitial(); exemptFromBanners(); });
  const checkout = webPlaytest && !simulated ? debugCheckout(products) : billing;
  const webVideo: RewardedAds = {
    isReady: placement => !!webVideoProvider(placement, webPlaytest, window.getThemOutRewardedAds)?.isReady(placement),
    async show(...request) {
      const video = webVideoProvider(request[0], webPlaytest, window.getThemOutRewardedAds);
      if (!video) return 'unavailable';
      const result = await video.show(...request);
      if (webPlaytest && (result === 'granted' || result === 'rewarded')) policy.resetSpacing('rewarded');
      return result;
    },
  };
  const rewarded = ticketedRewardedAds(game, () => platform === 'web' ? webVideo : ads?.rewarded, legacyWallet,
    () => ads ? ads.rvFunnel : funnel);
  let uiBlocked = () => true;
  let showAdBreakChoice: (() => void) | undefined;
  const blocked = () => document.hidden || !sessions?.id || !!ads?.fullscreen || !!billing?.busy ||
    !!game.away.report || !game.data.crankHintDone || game.tutorial.isShowing('station-hint') || uiBlocked();
  const canOfferBreak = () => !blocked() && !noAds.owned() && (ads?.interstitialAvailable || webPlaytest);
  function showBreak(trigger: CampaignAdBreak) {
    if (!canOfferBreak() || !policy.eligible(Date.now())) return;
    if (ads) void ads.showInterstitial(trigger).catch(warn);
    else policy.resetSpacing('interstitial');
  }
  const noAdsOffer = {
    visible: () => !!checkout && game.data.adBreaks.choiceShown && !noAds.owned() &&
      (game.data.debugClearedVenues === undefined || atAdBreakMilestone()),
    playWithAds: () => policy.playWithAds() ? () => showBreak('playWithAds') : undefined,
    owned: noAds.owned,
    available: () => purchaseAnalytics.available(NO_ADS_ID),
    shown: () => purchaseAnalytics.shown(NO_ADS_ID),
    async price() {
      if (platform === 'web') return checkout ? NO_ADS_USD_LABEL : undefined;
      return (await billing?.prices())?.find(item => item.productId === NO_ADS_ID)?.priceLabel;
    },
    async buy(standalone = false): Promise<Message | void> {
      if (noAds.owned()) return;
      if (!checkout) return platform === 'web' ? 'Purchases are available in the mobile game.' : 'Store unavailable. Please try again later.';
      try {
        if (await checkout.buy(NO_ADS_ID, standalone) || noAds.owned()) return;
        return 'Waiting for purchase confirmation.';
      } catch (error) {
        if (noAds.owned()) return;
        if (error instanceof StoreError && error.code === 'cancelled') return 'Purchase cancelled.';
        if (error instanceof StoreError && error.code === 'pending') return 'Waiting for purchase confirmation.';
        return 'Purchase could not be confirmed. Please try later.';
      }
    },
  };
  const stopBilling = billing?.listen().catch(warn);
  const controller = new AbortController();
  const support = platform === 'web' ? undefined : nativeSupport(() => http?.currentPlayerId, () => ({
    platform, appsFlyerId: nativePrivacy?.state?.thirdPartySdkStartupAllowed ? appsFlyerId : undefined,
    payer: purchaseAnalytics.isPayer,
    level: game.cityPosition().absoluteLevel, city: game.data.location + 1,
  }), controller.signal);
  const pushConfig = readPushConfig(env);
  const nativeReminders = platform === 'web' ? null : new NativeReminders(platform, pushConfig,
    http && pushConfig.enabled ? new NativeEventPush(http, userId) : undefined);
  const web = platform === 'web' && http && supportsWebReminders() ? new WebReminders(http, userId) : null;
  const delivery = nativeReminders ?? web;
  let eventReminders: (() => ReminderState) | undefined;
  const notifications = delivery && new GameNotifications(delivery, () => ({
    ...eventReminders?.(),
    earningsIn: !game.levelFinished && !game.suspended && game.run.offlineProductionPerSecond(new BigNumber()).compareTo(BigNumber.ZERO) > 0
      ? Math.max(0, game.offlineCapSeconds - (game.data.offlineOffer?.seconds ?? 0)) * 1000 : undefined,
  }));
  let savedToken = '';
  // AppsFlyer uses APNs on iOS and FCM on Android. Never pass the iOS FCM token to this API.
  let apns: Promise<PluginListenerHandle> | undefined;
  const offerToken = async () => {
    if (!afConfig.enabled || !savedToken || !(await privacy.ready).thirdPartySdkStartupAllowed ||
        nativePrivacy?.state?.thirdPartySdkStartupAllowed !== true || controller.signal.aborted) return;
    await AppsFlyer.updateServerUninstallToken({ token: savedToken });
  };
  if (platform === 'android') nativeReminders?.onToken(token => { savedToken = token ?? ''; void offerToken().catch(warn); });
  if (platform === 'ios' && afConfig.enabled && pushConfig.enabled) {
    apns = PushNotifications.addListener('registration', e => {
      savedToken = e.value; void offerToken().catch(warn);
    });
  }
  attribution.onAttributionId?.(() => void offerToken().catch(warn));
  let entry: { source: string; at: number } | undefined;
  let pendingSwordEvent: string | undefined;
  let onSwordPush: ((id:string) => void) | undefined;
  void notifications?.start((origin, occurrence) => {
    if (origin==='sword' && occurrence) {
      if (onSwordPush) onSwordPush(occurrence);
      else pendingSwordEvent=occurrence;
    }
    if (!sessions?.id) entry = { source: origin, at: Date.now() };
    else sessions.notificationOpened(origin);
  }).catch(warn);
  const retryConsent = () => {
    if (!document.hidden && navigator.onLine && nativePrivacy?.state?.temporaryDenial)
      void nativePrivacy.retry().catch(warn);
  };
  const statusUrl = setting(env.VITE_CLIENT_STATUS_URL);
  const liveConfig = readLiveUpdateConfig(env);
  const live = platform === 'web' ? null : new LiveUpdateService(capawesomeLiveUpdatePort(), {
    platform, clientVersion: CLIENT_VERSION, nativeBand: nativeCompatibilityBand(CLIENT_VERSION),
    config: liveConfig, log: console, installationId: userId,
    privacyAllowed: async () => (nativePrivacy?.state ?? await privacy.ready).thirdPartySdkStartupAllowed,
    fetchStatus: async signal => {
      if (!statusUrl) return null;
      const response = await fetch(statusUrl, { signal, credentials: 'omit', cache: 'no-store' });
      if (!response.ok) throw Error('Live update approval unavailable.');
      return response.json();
    },
  });
  const sessionKey = STORAGE_PREFIX + ':sessions:' + userId;
  if (!localStorage.getItem(sessionKey)) localStorage.setItem(sessionKey, JSON.stringify({
    count: Math.max(0, Number(localStorage.getItem(STORAGE_PREFIX + ':session-count')) || 0), pending: [],
  }));
  sessions = new AnalyticsSessions({ capture: analytics.capture.bind(analytics),
    deliver: event => !analytics.enabled || analytics.deliver(event) }, localStorage, sessionKey, uniqueId, Date.now, warn,
  event => {
    const { session_id, session_number, entry_point, entry_notification_kind } = event.params;
    attribution.enqueueEvent?.('session:' + session_id, 'session_start', { session_id, session_number, entry_point,
      ...(entry_notification_kind ? { entry_notification_kind } : {}) } as Record<string, string | number | boolean>);
  }, { startPublicationDelayMs: platform === 'web' ? 0 : 500,
    enrichStart: () => analytics.metadataParams() });
  const activeFrames = new ActiveFrameClock();
  let retryIn = 0;
  function foreground() {
    if (sessions.id) return;
    support?.refresh();
    nativePrivacy?.foreground();
    policy.foreground(Date.now());
    ads?.refreshBanner();
    void legacyWallet?.refresh().catch(warn);
    if (billing && ads) void billing.recover().catch(warn);
    sessions.foreground(entry && Date.now() - entry.at < 30000 ? entry.source : undefined);
    analytics.sessionId = sessions.id;
    entry = undefined;
    activeFrames.reset();
    attribution.flush?.();
    void notifications?.foreground().catch(warn);
    if (liveConfig.enabled && statusUrl) void live?.onForeground().catch(warn);
  }
  function background() {
    if (!sessions.id) return;
    policy.background(Date.now());
    playTime.flush();
    sessions.background();
    void analytics.flush({ keepalive: true });
    void notifications?.background().catch(warn);
  }
  window.addEventListener('online', () => {
    retryConsent();
    void legacyWallet?.refresh().catch(warn);
    void billing?.recover().catch(warn);
  }, { signal: controller.signal });
  // Connectivity may have returned while the offline flags were being applied, before the listener existed.
  if (nativePrivacy?.state?.temporaryDenial && navigator.onLine) {
    const timer = setTimeout(retryConsent, 3000);
    controller.signal.addEventListener('abort', () => clearTimeout(timer), { once: true });
  }
  if (!document.hidden) foreground();
  // Capture recovered purchase grants even when the native store answers before the HUD is mounted.
  if (analytics.enabled) game.bindAnalytics(analytics);
  installAppLifecycle({ foreground: () => { retryConsent(); foreground(); }, background }, controller.signal);
  window.addEventListener('pagehide', background, { signal: controller.signal });
  window.addEventListener('pageshow', () => { if (!document.hidden) foreground(); }, { signal: controller.signal });
  const retry = platform !== 'web' && afConfig.enabled ? setInterval(() => attribution.flush?.(), 30000) : undefined;
  return {
    accountLogin: createAccountLogin(async () => nativePrivacy?.state ?? await privacy.ready),
    get detectedCountry() { return networkCountry ?? adCountry; },
    setSwordPushHandler(handler?: (id:string) => void) {
      onSwordPush=handler;
      if (handler && pendingSwordEvent) { const id=pendingSwordEvent; pendingSwordEvent=undefined; handler(id); }
    },
    setEventReminders(read?: () => ReminderState) { eventReminders = read; },
    support, notifications, ua, billing, noAdsOffer, rewarded, eventOfferStore,
    lteEvents: analytics.enabled ? analytics : undefined,
    showAdsDebugger: deployment === 'staging' ? () => {
      void ads?.showMediationDebugger().catch(warn);
    } : undefined,
    adBreakStatus() {
      return { earlyGame: !!game.data.earlyGameEnabled, venue: game.cityPosition().absoluteLevel,
        ...policy.status, noAds: noAds.owned(), adAvailable: !!ads?.interstitialAvailable || webPlaytest,
        hidden: document.hidden, session: !!sessions.id, fullscreen: !!ads?.fullscreen,
        billing: !!billing?.busy, away: !!game.away.report, crankDone: !!game.data.crankHintDone,
        stationHint: game.tutorial.isShowing('station-hint'), uiBlocked: uiBlocked(),
        arrival: game.data.haykBalloonArrival };
    },
    profitCheckout: checkout,
    starterStore: checkout ? new StarterPackStore(checkout, game, () => networkCountry ?? adCountry) : undefined,
    ticketStore: checkout ? new TicketPackStore(checkout) : undefined,
    gemStore: platform === 'web' && !checkout ? undefined : new GemPackStore(checkout),
    get privacyRequired() { return nativePrivacy?.state?.privacyOptionsRequired ?? false; },
    openPrivacy: () => privacy.showPrivacyOptions(),
    consentStatus: (import.meta.env.DEV || import.meta.env.VITE_DEBUG === 'true') && nativePrivacy ? {
      privacy: readNativeConsent, max: readMaxConsent, started: () => AppsFlyer.isSDKStarted(),
      app: () => ({ config: nativePrivacy.config, state: nativePrivacy.state, attribution: attribution.consentDiagnostics() }),
    } : undefined,
    resetConsent: (import.meta.env.DEV || import.meta.env.VITE_DEBUG === 'true') && nativePrivacy
      ? () => nativePrivacy.resetConsent() : undefined,
    async checkUpdate(present: (status: LiveUpdateStatus) => void) {
      if (!live) return false;
      if (!liveConfig.enabled || !statusUrl) { await live.markReady(); return false; }
      return live.startupCheck(present);
    },
    bind(game: GameSession, isUiBlocked: () => boolean, showChoice: () => void, onBannerHeight: (height: number) => void) {
      uiBlocked = isUiBlocked;
      showAdBreakChoice = showChoice;
      bindGameMilestones(game, ua);
      game.onUpgrade = () => {
        if (platform !== 'web' && device.vibration) pulse('crisp', .6);
      };
      if (platform !== 'web') {
        if (ua.hasRewardedGrant || purchaseAnalytics.isPayer) exemptFromBanners();
        ads = connectGameAds(game, platform, adsConfig, privacy, analytics, attribution, ua, {
          noAds: noAds.owned,
          bannerEligible: () => !noAds.owned() && !purchaseAnalytics.isPayer && bannerEligible(
            remoteConfig.flag(bannerAdsKey, false), !!game.data.bannerExempt, game.data.createdAt, Date.now()),
          earnedReward: record => {
            if (JSON.parse(record.payload).createdAt === game.data.createdAt) exemptFromBanners();
          },
          blocked: () => blocked() || !game.data.adBreaks.choiceShown || !policy.eligible(Date.now()),
          completed: async kind => policy.resetSpacing(kind),
        }, geo => { adCountry = geo; }, onBannerHeight, funnel);
      }
      if (!sessions.id) policy.background(Date.now());
      game.onInterstitialTrigger = trigger => {
        if (!canOfferBreak()) return;
        // Arrival closes in the next venue. The trigger belongs to the venue just cleared.
        const firstVenue = game.data.earlyGameEnabled ? 2 : game.interstitialConfig.start.campaignVenue;
        if (trigger === 'levelFinished' && game.cityPosition().absoluteLevel - 1 < firstVenue) return;
        const result = policy.trigger(trigger, Date.now());
        if (result === 'choice') showChoice();
        if (result === 'ad') showBreak(trigger);
      };
    },
    get reviewBlocked() { return document.hidden || !sessions.id || !!ads?.fullscreenBusy || !!billing?.busy; },
    get fullscreenAd() { return ads?.fullscreen ?? false; },
    tick(dt: number) {
      support?.syncPlayer();
      if (game.data.earlyGameEnabled && !document.hidden) atAdBreakMilestone();
      if (!noAds.owned() && !blocked()) policy.tick(dt, Date.now());
      if (game.data.earlyGameEnabled && !game.levelFinished && showAdBreakChoice && canOfferBreak())
        policy.introduce(Date.now(), showAdBreakChoice);
      ads?.tick(dt);
      const eligible = analytics.enabled && !!sessions.id && !document.hidden && !ads?.fullscreen && !billing?.busy && dt > 0;
      const elapsed = activeFrames.sample(performance.now(), eligible,
        (ads?.interruptionVersion ?? 0) + (billing?.interruptionVersion ?? 0));
      if (elapsed > 0) playTime.update(elapsed, Date.now());
      retryIn += dt;
      if (retryIn >= 5) {
        retryIn = 0; sessions.retry();
        try { purchaseAnalytics.retry(); } catch (error) { warn(error); }
      }
      return elapsed;
    },
    dispose() {
      http?.setAnalyticsEnvironment();
      game.onOfflineCollected = undefined;
      game.onInterstitialTrigger = undefined;
      playTime.flush(); sessions.dispose();
      try { purchaseAnalytics.retry(); } catch (error) { warn(error); }
      controller.abort(); clearInterval(retry); ads?.dispose(); notifications?.dispose();
      void source?.then(h => h?.remove()); void apns?.then(h => h.remove()).catch(warn);
      void stopBilling?.then(stop => stop?.());
      attribution.dispose?.(); analytics.dispose(); closeCrashReporting();
    },
  };
}
export type GamePlatform = ReturnType<typeof createGamePlatform>;
export type GameCommerce = Pick<GamePlatform, 'gemStore' | 'ticketStore' | 'rewarded'> & Partial<Pick<GamePlatform, 'eventOfferStore'>>;
