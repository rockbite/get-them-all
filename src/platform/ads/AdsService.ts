import type { AdAttempt, InterstitialEvent } from '../../analytics/AdTelemetry';
import { withOriginMode } from '../../analytics/GameModeContext';
import type { RvFunnel, RvOpportunity } from '../../analytics/RvFunnel';
import type { AdRevenueReport, AttributionPort } from '../attribution/AttributionPort';
import type { PrivacyGate, PrivacyState } from '../privacy/PrivacyGate';
import type { AdUnitIds } from './adsConfig';
import type { AdPlacements } from './AdPlacements';
import type { AdFormat, AdsInitializeOptions, AdsListenerHandle, AdsNativePort, AdRevenueEvent, BannerImpression, FullscreenAdEvent, RewardRecord } from './AdsNativePort';

export type RewardedOutcome = 'earned' | 'not-earned' | 'unavailable';
export type AdsStatus = 'disabled' | 'waiting-for-privacy' | 'blocked-by-privacy' | 'initializing' | 'ready' | 'failed';

/** What a rewarded placement grants. Called once per earned ad, or again after a crash before acknowledgment. */
export type RewardHandler = (grant: RewardRecord) => Promise<boolean | void> | boolean | void;

/** The ad slice of GameAnalytics, so tests can record calls. */
export interface AdAnalytics {
  readonly ads: {
    attempt(id: string, placement: string): AdAttempt;
    started(attempt: AdAttempt): boolean;
    interstitial(event: InterstitialEvent): boolean;
    completed(record: RewardRecord): boolean;
    failed(attempt: AdAttempt, reason: 'not_ready' | 'load_failed' | 'show_failed'): boolean;
    watched(format: AdFormat, attempt: AdAttempt): boolean;
    fulfilled(record: RewardRecord): boolean;
  };
}

export interface AdsServiceOptions {
  /** Null when ads are off for this build; `disabledReason` says why. */
  readonly port: AdsNativePort | null;
  readonly disabledReason: string;
  readonly units: AdUnitIds;
  readonly init: Omit<AdsInitializeOptions, 'hasUserConsent'>;
  readonly placements: AdPlacements;
  readonly analytics: AdAnalytics;
  readonly funnel?: RvFunnel;
  readonly attribution: Pick<AttributionPort, 'logAdRevenue'>;
  readonly bannerPlacement?: string;
  /** Interstitials never interrupt the tutorial. Unknown counts as active. */
  readonly isTutorialActive: () => boolean;
  readonly createId: () => string;
  readonly logger: Pick<Console, 'info' | 'warn' | 'error'>;
  readonly onCountry?: (country: string) => void;
}

export interface GameplayAds {
  bannerEligible(): boolean;
  earnedReward?(record: RewardRecord): void;
  noAds(): boolean;
  blocked(): boolean;
  completed(kind: 'rewarded' | 'interstitial'): Promise<void>;
}

/**
 * The one ads owner. Starts MAX only after the privacy flow allows third-party SDKs, keeps one
 * fullscreen ad at a time, grants rewards through registered handlers with crash recovery, paces
 * interstitials, and reports ad events and revenue. Simulated (browser) ads send no analytics.
 */
export class AdsService {
  private gameplay?: GameplayAds;
  connectGameplay(gameplay: GameplayAds): () => void {
    this.gameplay = gameplay;
    return () => { if (this.gameplay === gameplay) this.gameplay = undefined; };
  }
  private statusValue: AdsStatus;
  private initialized = false;
  private sdkTestMode = false;
  private disposed = false;
  private busy = false;
  private currentAttempt?: AdAttempt;
  private currentInterstitial?: { attempt: AdAttempt; placementType: string; displayed: boolean };
  private readonly pendingInterstitialEvents = new Set<InterstitialEvent>();
  private readonly pendingStarts = new Map<string, AdAttempt>();
  private pendingReward: RewardRecord | null = null;
  private bannerState: 'unknown' | 'absent' | 'created' | 'requested';
  private bannerWork?: Promise<void>;
  private bannerHeightValue = 0;
  private bannerOpportunity?: RvOpportunity;
  private readonly bannerImpressions = new Map<string, { attempt: AdAttempt; presented: boolean; completed: boolean }>();
  private readonly pendingBannerWatches = new Map<string, AdAttempt>();
  private fullscreenFormat: FullscreenAdEvent['format'] | null = null;
  private readonly handlers = new Map<string, RewardHandler>();
  private readonly bannerListeners = new Set<(height: number) => void>();
  private readonly fullscreenListeners = new Set<(event: FullscreenAdEvent) => void>();
  private readonly nativeListeners: Promise<AdsListenerHandle>[] = [];
  private unsubscribePrivacy?: () => void;

  constructor(private readonly options: AdsServiceOptions) {
    this.bannerState = options.port && options.bannerPlacement ? 'unknown' : 'absent';
    if (options.bannerPlacement) options.placements.require('banner', options.bannerPlacement);
    this.statusValue = options.port ? 'waiting-for-privacy' : 'disabled';
  }

  get fullscreenBusy() { return this.busy || this.fullscreenFormat !== null; }
  get status(): AdsStatus { return this.statusValue; }
  get passThrough(): boolean { return this.options.port?.passThrough === true; }
  get hasInterstitialUnit(): boolean { return !!this.options.units.interstitial; }
  get simulated(): boolean { return this.options.port?.simulated ?? false; }
  get funnel() {
    return !this.disposed && !this.sdkTestMode && !this.simulated && !this.options.port?.testAds ? this.options.funnel : undefined;
  }
  get activeFunnel() { return this.statusValue === 'ready' ? this.funnel : undefined; }
  /** CSS pixels the bottom banner covers right now (0 when hidden or not loaded). */
  get bannerHeight(): number { return this.bannerHeightValue; }

  /** Call once at boot. Resolves when ads are ready, blocked or disabled; never rejects. */
  async start(privacy: PrivacyGate): Promise<void> {
    const port = this.options.port;
    if (!port) { this.options.logger.warn(`[ads] Disabled: ${this.options.disabledReason}.`); return; }
    this.nativeListeners.push(
      port.addListener('adRevenue', event => this.revenue(event)),
      port.addListener('bannerState', event => this.setBannerHeight(event.visible ? event.height : 0)),
      port.addListener('bannerPresented', event => this.bannerPresented(event)),
      port.addListener('fullscreenAd', event => this.setFullscreen(event)),
      port.addListener('rewarded', record => this.recordCompletion(record)),
    );
    await this.refreshBanner();
    if (this.disposed) return;
    try {
      this.pendingReward = (await port.getPendingReward()).reward ?? null;
      await this.recoverPendingReward();
    } catch (error) { this.options.logger.error('[ads] Could not read a pending rewarded-ad grant.', error); }
    if (port.simulated) {
      this.options.logger.info('[ads] Browser ads: no real ads, no revenue, no ad analytics.');
      await this.applyPrivacy({ flowCompleted: true, thirdPartySdkStartupAllowed: true, personalizedAdsAllowed: false, tracking: 'unavailable', privacyOptionsRequired: false });
      return;
    }
    const state = await privacy.ready;
    if (this.disposed) return;
    let pending = this.applyPrivacy(state);
    this.unsubscribePrivacy = privacy.onChange?.(next => { pending = pending.then(() => this.applyPrivacy(next)); });
    await pending;
  }

  /** Grants for a rewarded placement. Registering also delivers a grant recovered from a crash. */
  registerRewardHandler(placement: string, handler: RewardHandler): () => void {
    this.options.placements.require('rewarded', placement);
    if (this.handlers.has(placement)) throw new Error(`Rewarded placement "${placement}" already has a handler.`);
    this.handlers.set(placement, handler);
    void this.recoverPendingReward().catch(error => this.options.logger.error('[ads] Rewarded grant recovery failed.', error));
    return () => { if (this.handlers.get(placement) === handler) this.handlers.delete(placement); };
  }

  /** For "watch an ad" buttons: false means show the ad-unavailable state instead. */
  async isRewardedAvailable(): Promise<boolean> {
    const port = this.readyPort('rewarded');
    if (!port || this.busy || this.pendingReward) return false;
    return (await port.isRewardedReady({ adUnitId: this.options.units.rewarded }).catch(() => ({ ready: false }))).ready;
  }

  /**
   * Shows a rewarded ad. On 'earned' the placement's handler has already granted the reward. A
   * handler error is rethrown and the native record stays, so the grant is retried next launch.
   */
  async showRewarded(placement: string, payload = '', opportunity?: RvOpportunity): Promise<RewardedOutcome> {
    this.options.placements.require('rewarded', placement);
    const handler = this.handlers.get(placement);
    if (!handler) throw new Error(`Rewarded placement "${placement}" has no reward handler; call registerRewardHandler first.`);
    if (this.busy || this.pendingReward) return 'unavailable';
    const port = this.readyPort('rewarded');
    if (!port) return 'unavailable';
    const adUnitId = this.options.units.rewarded;
    const attempt = this.options.analytics.ads.attempt(this.options.createId(), placement);
    this.currentAttempt = attempt;
    if (this.pendingReward) return this.fail('rewarded', placement, 'reward-recovery-pending');
    this.busy = true;
    try {
      if (!(await port.isRewardedReady({ adUnitId }).catch(() => ({ ready: false }))).ready) {
        void port.loadRewarded({ adUnitId }).catch(() => {});
        return this.fail('rewarded', placement, 'not-loaded');
      }
      if (!this.readyPort('rewarded')) return 'unavailable';
      if (opportunity && this.activeFunnel) this.track(() => this.activeFunnel?.start(opportunity, attempt));
      const record: RewardRecord = { transactionId: attempt.id, placement, payload, ...(port.testAds ? {} : { analytics: attempt }) };
      let result;
      try { result = await port.showRewarded({ adUnitId, placement, recovery: record }); }
      catch (error) { return this.fail('rewarded', placement, 'show-failed', error); }
      finally { this.closeFullscreen('rewarded'); }
      if (result.rewarded && !this.simulated) {
        this.track(() => this.funnel?.closeInterstitial());
        await this.gameplay?.completed('rewarded').catch(error => this.options.logger.warn('[ads] Rewarded cooldown could not be checkpointed.', error));
      }
      attempt.revenue = result.ad?.revenue;
      if (!result.rewarded) return 'not-earned';
      this.pendingReward = record;
      return await this.grantReward(port, record, handler) ? 'earned' : 'not-earned';
    } finally {
      this.captureStarts();
      this.busy = false; this.currentAttempt = undefined;
    }
  }

  /** Why an interstitial may not show now (pacing, first session, tutorial), or null. */
  interstitialBlock(): 'not-ready' | 'protected' | 'tutorial' | null {
    if (this.options.isTutorialActive()) return 'tutorial';
    if (!this.gameplay) return 'not-ready';
    return this.gameplay.noAds() || this.gameplay.blocked() ? 'protected' : null;
  }

  /** Shows an interstitial if pacing allows and one is loaded. `ignorePacing` is for developer cheats only. */
  async showInterstitial(placement: string, options: { readonly ignorePacing?: boolean; readonly placementType?: string } = {}): Promise<boolean> {
    this.options.placements.require('interstitial', placement);
    const port = this.readyPort('interstitial');
    if (!port || this.busy || this.gameplay?.noAds() || (!options.ignorePacing &&
        this.interstitialBlock())) return false;
    const adUnitId = this.options.units.interstitial;
    const attempt = this.options.analytics.ads.attempt(this.options.createId(), placement);
    const placementType = options.placementType ?? placement;
    let opportunity: RvOpportunity | undefined;
    if (!options.ignorePacing) this.track(() => { opportunity = this.funnel?.triggerInterstitial(placement); });
    let result;
    this.busy = true;
    try {
      if (!(await port.isInterstitialReady({ adUnitId }).catch(() => ({ ready: false }))).ready) {
        void port.loadInterstitial({ adUnitId }).catch(() => {});
        this.fail('interstitial', placement, 'not-loaded');
        return false;
      }
      if (!this.readyPort('interstitial') || this.gameplay?.noAds() || (!options.ignorePacing && this.gameplay?.blocked())) return false;
      if (opportunity) this.track(() => this.funnel?.start(opportunity, attempt));
      this.currentInterstitial = { attempt, placementType, displayed: false };
      result = await port.showInterstitial({ adUnitId, placement, transactionId: attempt.id });
    }
    catch (error) { this.fail('interstitial', placement, 'show-failed', error); return false; }
    finally { this.currentInterstitial = undefined; this.busy = false; this.closeFullscreen('interstitial'); }
    if (!result.shown) return false;
    // MAX resolves shown only on hide. A fullscreen close also fires on display failure.
    this.recordInterstitial('it_finish', attempt, placementType);
    if (!this.simulated) await this.gameplay?.completed('interstitial').catch(error => this.options.logger.warn('[ads] Interstitial cooldown could not be checkpointed.', error));
    attempt.revenue = result.ad?.revenue;
    this.track(() => this.funnel?.complete(attempt));
    this.track(() => this.funnel?.closeInterstitial());
    this.track(a => a.ads.watched('interstitial', attempt));
    return true;
  }

  private wantsBanner() {
    return !this.disposed && !!this.options.bannerPlacement && !!this.readyPort('banner') &&
      this.gameplay?.bannerEligible() === true;
  }

  /** Serialize native changes. Eligibility can change while MAX creates or shows the view. */
  refreshBanner(): Promise<void> {
    if (this.bannerWork) return this.bannerWork;
    const wanted = this.wantsBanner();
    if (!wanted && this.bannerState === 'absent') this.bannerOpportunity = undefined;
    if (this.bannerState === (wanted ? 'requested' : 'absent'))
      return Promise.resolve();
    this.bannerWork = this.syncBanner().catch(error => {
      this.options.logger.warn('[ads] Could not update the bottom banner.', error);
    }).finally(() => { this.bannerWork = undefined; });
    return this.bannerWork;
  }

  private async syncBanner() {
    const port = this.options.port!;
    // An account switch or live update can reload JS while a previous native banner survives.
    if (this.bannerState === 'unknown') {
      await port.destroyBanner();
      this.bannerState = 'absent';
    }
    if (this.wantsBanner()) {
      if (this.bannerState === 'absent') {
        const placement = this.options.bannerPlacement!;
        this.track(() => {
          if (!this.bannerOpportunity && this.funnel)
            this.bannerOpportunity = this.funnel.triggerBanner(this.options.createId(), placement);
        });
        await port.createBanner({ adUnitId: this.options.units.banner, placement, opportunityNumber: this.bannerOpportunity?.opportunity_number });
        this.bannerState = 'created';
      }
      if (this.wantsBanner()) {
        await port.showBanner();
        this.bannerState = 'requested';
      }
    }
    if (this.bannerState !== 'absent' && !this.wantsBanner()) {
      await port.destroyBanner();
      this.bannerState = 'absent';
      this.bannerOpportunity = undefined;
      this.setBannerHeight(0);
    }
  }

  /** UI insets: called with the covered height in CSS pixels whenever it changes. */
  onBannerHeight(listener: (height: number) => void): () => void {
    this.bannerListeners.add(listener);
    return () => this.bannerListeners.delete(listener);
  }

  /**
   * Fullscreen ad opened/closed, e.g. to pause music (iOS keeps the WebView active under an ad).
   * Every open is followed by exactly one close, also when the show call fails or rejects.
   */
  onFullscreenAd(listener: (event: FullscreenAdEvent) => void): () => void {
    this.fullscreenListeners.add(listener);
    return () => this.fullscreenListeners.delete(listener);
  }

  /** MAX Mediation Debugger, available in mobile release builds as well. */
  async showMediationDebugger(): Promise<void> {
    if (!this.options.port || !this.initialized) throw new Error(`Ads are ${this.statusValue}; the mediation debugger needs an initialized SDK.`);
    await this.options.port.showMediationDebugger();
  }

  dispose(): void {
    this.disposed = true;
    void this.refreshBanner();
    this.setBannerHeight(0);
    this.unsubscribePrivacy?.();
    for (const handle of this.nativeListeners) void handle.then(listener => listener.remove()).catch(() => {});
    this.nativeListeners.length = 0;
    this.bannerListeners.clear();
    this.fullscreenListeners.clear();
  }

  private async applyPrivacy(state: PrivacyState): Promise<void> {
    if (this.disposed) return;
    const port = this.options.port!;
    if (!state.thirdPartySdkStartupAllowed) {
      this.statusValue = 'blocked-by-privacy';
      if (this.initialized) await port.setConsent({ hasUserConsent: false }).catch(() => {});
      await this.refreshBanner();
      this.options.logger.info('[ads] Consent does not allow third-party SDKs; ads stay off.');
      return;
    }
    try {
      if (this.initialized) await port.setConsent({ hasUserConsent: state.personalizedAdsAllowed });
      else {
        this.statusValue = 'initializing';
        const initialized = await port.initialize({ ...this.options.init, hasUserConsent: state.personalizedAdsAllowed });
        this.sdkTestMode = initialized?.testMode === true;
        if (!port.simulated && initialized?.countryCode) this.options.onCountry?.(initialized.countryCode);
        this.initialized = true;
      }
      if (this.disposed) return;
      this.statusValue = 'ready';
    } catch (error) {
      this.statusValue = 'failed';
      this.options.logger.error('[ads] Provider failed to initialize.', error);
      return;
    }
    await this.refreshBanner();
    const { rewarded, interstitial } = this.options.units;
    if (rewarded) void port.loadRewarded({ adUnitId: rewarded }).catch(error => this.options.logger.warn('[ads] Rewarded preload failed.', error));
    if (interstitial) void port.loadInterstitial({ adUnitId: interstitial }).catch(error => this.options.logger.warn('[ads] Interstitial preload failed.', error));
  }

  private recordCompletion(record: RewardRecord) {
    // MAX has durably confirmed the view. The funnel owns its own delivery retry.
    if (record.analytics) this.track(() => this.funnel?.complete(record.analytics!));
    return this.track(analytics => {
      this.gameplay?.earnedReward?.(record);
      return analytics.ads.completed(record);
    });
  }

  private async recoverPendingReward(): Promise<void> {
    const record = this.pendingReward, port = this.options.port;
    if (!record || !port || this.busy) return;
    this.recordCompletion(record);
    if (!this.options.placements.has('rewarded', record.placement)) {
      this.options.logger.error(`[ads] Dropping a recovered reward for unregistered placement "${record.placement}".`);
      this.pendingReward = null;
      await port.acknowledgeReward({ transactionId: record.transactionId });
      return;
    }
    const handler = this.handlers.get(record.placement);
    if (!handler) return;
    this.busy = true;
    try { await this.grantReward(port, record, handler); }
    finally { this.busy = false; }
  }

  private async grantReward(port: AdsNativePort, record: RewardRecord, handler: RewardHandler): Promise<boolean> {
    // Native success/recovery proves the view completed even when gameplay cannot grant it.
    if (this.recordCompletion(record) === false)
      throw new Error('Rewarded completion capture needs retry. Native reward retained.');
    if (record.analytics && this.track(a => a.ads.watched('rewarded', record.analytics!)) === false)
      throw new Error('Ad watch capture needs retry. Native reward retained.');
    const accepted = (await handler(record)) !== false;
    if (accepted && this.track(a => a.ads.fulfilled(record)) === false)
      throw new Error('Reward saved, but analytics capture needs retry. Native recovery receipt retained.');
    await port.acknowledgeReward({ transactionId: record.transactionId });
    this.pendingReward = null;
    return accepted;
  }

  private readyPort(format: AdFormat): AdsNativePort | null {
    return this.statusValue === 'ready' && this.options.units[format] ? this.options.port : null;
  }

  private fail(format: AdFormat, placement: string, reason: string, error?: unknown): 'unavailable' {
    if (error !== undefined) this.options.logger.warn(`[ads] ${format} ${placement}: ${reason}.`, error);
    if (format === 'rewarded' && this.currentAttempt && (reason === 'not-loaded' || reason === 'show-failed'))
      this.track(a => a.ads.failed(this.currentAttempt!, reason === 'not-loaded' ? 'not_ready' : 'show_failed'));
    return 'unavailable';
  }

  private revenue(event: AdRevenueEvent): void {
    if (this.disposed || this.statusValue !== 'ready' || this.simulated || this.options.port?.testAds || event.isTestAd ||
        !Number.isFinite(event.revenue) || event.revenue < 0) return;
    if (event.revenue > 0 && event.countryCode) this.options.onCountry?.(event.countryCode);
    if (event.format === 'banner' && event.precision && !this.sdkTestMode) {
      const placement = event.placement || this.options.bannerPlacement;
      if (placement) this.track(({ ads }) => {
        const impression = this.bannerImpression(event.banner, placement);
        if (impression.completed) return;
        // Older binaries only confirm the impression. Never manufacture a presentation callback.
        this.funnel?.start(this.opportunityForBanner(event.banner), impression.attempt, false);
        this.funnel?.complete(impression.attempt);
        impression.completed = true;
        if (event.revenue > 0) {
          const paid = ads.attempt(impression.attempt.id, placement);
          const observed = { ...impression.attempt, time: paid.time, revenue: event.revenue,
            context: { ...impression.attempt.context, local_time: paid.context.local_time } };
          this.pendingBannerWatches.set(observed.id, observed);
          this.retryBannerWatches();
        }
      });
    }
    if (event.revenue === 0) return;
    const report: AdRevenueReport = {
      network: event.networkName, adUnitId: event.adUnitId, format: event.format, placement: event.placement,
      revenueUsd: event.revenue, precision: event.precision, country: event.countryCode,
    };
    try { this.options.attribution.logAdRevenue(report); }
    catch (error) { this.options.logger.warn('[ads] Attribution ad revenue failed.', error); }
  }

  private opportunityForBanner(creative?: BannerImpression): RvOpportunity | undefined {
    if (creative?.opportunityNumber) return { goal: 'banner', opportunity_number: creative.opportunityNumber };
    return this.bannerOpportunity;
  }

  private bannerImpression(creative: BannerImpression | undefined, placement: string) {
    const existing = creative && this.bannerImpressions.get(creative.id);
    if (existing) return existing;
    const attempt = this.options.analytics.ads.attempt(creative?.id ?? this.options.createId(), placement);
    const impression = { attempt, presented: false, completed: false };
    if (creative) {
      // Keep recent creatives for reordered and repeated callbacks, including late refresh callbacks.
      if (this.bannerImpressions.size >= 128)
        this.bannerImpressions.delete(this.bannerImpressions.keys().next().value!);
      this.bannerImpressions.set(creative.id, impression);
    }
    return impression;
  }

  private bannerPresented(creative: BannerImpression): void {
    const funnel = this.activeFunnel;
    const placement = creative.placement || this.options.bannerPlacement;
    if (!funnel || !placement) return;
    this.track(() => {
      const impression = this.bannerImpression(creative, placement);
      if (impression.presented) return;
      // A genuine late presentation keeps the identity and context allocated by the paid callback.
      funnel.start(this.opportunityForBanner(creative), impression.attempt);
      impression.presented = true;
    });
  }

  private retryBannerWatches(): void {
    for (const [id, attempt] of this.pendingBannerWatches) {
      if (this.track(({ ads }) => ads.watched('banner', attempt)) === false) break;
      this.pendingBannerWatches.delete(id);
    }
  }

  private setFullscreen(event: FullscreenAdEvent): void {
    if (event.active && event.format === 'interstitial') {
      const current = this.currentInterstitial;
      if (event.transactionId && event.transactionId !== current?.attempt.id) return;
      if (current && !current.displayed) {
        current.displayed = true;
        this.recordInterstitial('it_start', current.attempt, current.placementType);
      }
    }
    if (event.active && event.format === 'rewarded' && this.currentAttempt) {
      if (event.transactionId && event.transactionId !== this.currentAttempt.id) return;
      this.pendingStarts.set(this.currentAttempt.id, this.currentAttempt);
    }
    // Repeat callbacks and close/failure settlement may retry a refused durable enqueue.
    this.captureStarts();
    if (event.active === (this.fullscreenFormat !== null)) return;
    this.fullscreenFormat = event.active ? event.format : null;
    for (const listener of this.fullscreenListeners) listener(event);
  }

  private captureStarts(): void {
    for (const [id, attempt] of this.pendingStarts)
      if (this.track(a => a.ads.started(attempt)) !== false) this.pendingStarts.delete(id);
  }

  private recordInterstitial(name: InterstitialEvent['name'], attempt: AdAttempt, placementType: string): void {
    this.track(analytics => {
      const observed = analytics.ads.attempt(attempt.id, attempt.placement);
      observed.context = withOriginMode(observed.context, attempt.context);
      this.pendingInterstitialEvents.add({ name, attempt: observed, placementType });
    });
    this.retryInterstitialAnalytics();
  }

  /** A refused enqueue retries with the original callback time, context and request id. */
  retryInterstitialAnalytics(): void {
    for (const event of this.pendingInterstitialEvents) {
      if (this.track(a => a.ads.interstitial(event)) !== false) this.pendingInterstitialEvents.delete(event);
    }
    this.retryBannerWatches();
  }

  /** The show call settled: a close the native side never sent must not leave the game muted. */
  private closeFullscreen(format: FullscreenAdEvent['format']): void {
    if (this.fullscreenFormat) this.setFullscreen({ active: false, format });
  }

  private setBannerHeight(height: number): void {
    if (height === this.bannerHeightValue) return;
    this.bannerHeightValue = height;
    for (const listener of this.bannerListeners) listener(height);
  }

  /** Simulated ads never report; false lets rewarded recovery retain an uncaptured accepted outcome. */
  private track(report: (analytics: AdAnalytics) => boolean | void): boolean | void {
    if (this.simulated || this.options.port?.testAds) return;
    try { return report(this.options.analytics); }
    catch (error) { this.options.logger.warn('[ads] Ad analytics failed.', error); return false; }
  }
}
