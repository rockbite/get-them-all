import type { TrackingAuthorization } from './PrivacyGate';
import type { PrivacyConfig } from './privacyConfig';

/** Result returned by the native Usercentrics bridge after initialization or an interaction. */
export interface NativeConsentState {
  readonly canRequestAds: boolean;
  readonly personalizedAdsAllowed: boolean;
  readonly privacyOptionsRequired: boolean;
  readonly consentStatus: 'unknown' | 'required' | 'not-required' | 'obtained';
  readonly gdprApplies: boolean | null;
  readonly purposeConsents: string;
  readonly tracking: TrackingAuthorization;
}

export interface ConsentNativePort {
  requestConsentInfo(options: PrivacyConfig): Promise<NativeConsentState>;
  showConsentFormIfRequired(): Promise<NativeConsentState>;
  showPrivacyOptions(): Promise<NativeConsentState>;
  getConsentState(): Promise<NativeConsentState>;
  applyTemporaryDenial(): Promise<void>;
  applyResolvedConsent(): Promise<void>;
  /** iOS: shows the ATT prompt once when undetermined. Android resolves 'unavailable'. */
  requestTracking(): Promise<{ readonly tracking: TrackingAuthorization }>;
  /** QA only: forget stored consent so the next launch asks again. */
  resetConsent(): Promise<void>;
}
