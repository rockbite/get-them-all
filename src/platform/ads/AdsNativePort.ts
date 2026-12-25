/**
 * The shape of the local `RockbiteAppLovinMax` Capacitor plugin (native-plugins/rockbite-applovin-max).
 * AdsService only talks to this interface, so tests and the browser simulation use fakes.
 */
export type AdFormat = 'rewarded' | 'interstitial' | 'banner';

export interface NativeAdInfo {
  readonly adUnitId?: string;
  readonly networkName?: string;
  readonly placement?: string;
  readonly revenue?: number;
}

/** Persisted natively the moment MAX reports the reward, so a crash before the grant can be recovered. */
export interface RewardRecord {
  /** Captured before display; both native recovery stores preserve this object verbatim. */
  readonly analytics?: import('../../analytics/AdTelemetry').AdAttempt;
  readonly transactionId: string;
  readonly placement: string;
  /** Caller data needed to grant the reward again after a restart, as a JSON string. */
  readonly payload: string;
}

export interface AdRevenueEvent {
  readonly format: AdFormat;
  /** Older native builds omit the SDK's test-mode flag. */
  readonly isTestAd?: boolean;
  /** Supplied by native builds that correlate each MAX banner creative with its presentation. */
  readonly banner?: BannerImpression;
  readonly adUnitId: string;
  readonly networkName: string;
  readonly placement: string;
  /** USD, as reported by MAX. */
  readonly revenue: number;
  readonly precision: string;
  readonly countryCode: string;
}

export interface BannerImpression {
  readonly id: string;
  readonly placement?: string;
  readonly opportunityNumber?: number;
}

export interface BannerStateEvent {
  readonly visible: boolean;
  /** CSS pixels covered at the bottom of the screen, including the safe-area inset under the banner. */
  readonly height: number;
}

export interface FullscreenAdEvent {
  readonly active: boolean;
  readonly format: 'rewarded' | 'interstitial';
  /** Request captured by the native display callback. Older bridges can omit this. */
  readonly transactionId?: string;
}

export interface AdsInitializeOptions {
  readonly sdkKey: string;
  /** GDPR consent for networks that do not read the TCF string. */
  readonly hasUserConsent: boolean;
  readonly testDeviceIds: readonly string[];
  readonly verboseLogging: boolean;
}

export interface AdsListenerHandle { remove(): Promise<void> }

export interface AdsNativePort {
  /** True for the browser fake. Simulated ads never send revenue and are tagged in analytics. */
  readonly simulated: boolean;
  readonly passThrough?: boolean;
  readonly testAds?: boolean;
  initialize(options: AdsInitializeOptions): Promise<{ readonly countryCode?: string; readonly testMode?: boolean }>;
  setConsent(options: { readonly hasUserConsent: boolean }): Promise<void>;
  loadRewarded(options: { readonly adUnitId: string }): Promise<void>;
  isRewardedReady(options: { readonly adUnitId: string }): Promise<{ readonly ready: boolean }>;
  showRewarded(options: { readonly adUnitId: string; readonly placement: string; readonly recovery: RewardRecord }): Promise<{ readonly rewarded: boolean; readonly ad?: NativeAdInfo }>;
  getPendingReward(): Promise<{ readonly reward?: RewardRecord | null }>;
  acknowledgeReward(options: { readonly transactionId: string }): Promise<void>;
  loadInterstitial(options: { readonly adUnitId: string }): Promise<void>;
  isInterstitialReady(options: { readonly adUnitId: string }): Promise<{ readonly ready: boolean }>;
  showInterstitial(options: { readonly adUnitId: string; readonly placement: string; readonly transactionId: string }): Promise<{ readonly shown: boolean; readonly ad?: NativeAdInfo }>;
  createBanner(options: { readonly adUnitId: string; readonly placement: string; readonly opportunityNumber?: number }): Promise<void>;
  showBanner(): Promise<void>;
  hideBanner(): Promise<void>;
  destroyBanner(): Promise<void>;
  showMediationDebugger(): Promise<void>;
  addListener(event: 'adRevenue', listener: (event: AdRevenueEvent) => void): Promise<AdsListenerHandle>;
  addListener(event: 'bannerState', listener: (event: BannerStateEvent) => void): Promise<AdsListenerHandle>;
  addListener(event: 'bannerPresented', listener: (event: BannerImpression) => void): Promise<AdsListenerHandle>;
  addListener(event: 'fullscreenAd', listener: (event: FullscreenAdEvent) => void): Promise<AdsListenerHandle>;
  addListener(event: 'rewarded', listener: (record: RewardRecord) => void): Promise<AdsListenerHandle>;
}
