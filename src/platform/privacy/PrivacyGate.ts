/**
 * Shared contract between consent (owned by src/platform/privacy) and every SDK that may only
 * start after the privacy flow: ads (AppLovin MAX) and attribution (AppsFlyer).
 *
 * Order on native: Usercentrics, then eligible iOS ATT -> `ready` resolves ->
 * MAX initialize and AppsFlyer start read `thirdPartySdkStartupAllowed`.
 * On web `ready` resolves immediately with everything false except `flowCompleted`.
 */
export type TrackingAuthorization = 'authorized' | 'denied' | 'restricted' | 'not-determined' | 'unavailable';

export interface PrivacyState {
  /** Denied flags while waiting for a successful reconnect, never a saved choice. */
  readonly temporaryDenial?: boolean;
  /** The consent flow ran to the end (shown, skipped as not required, or failed open per policy). */
  readonly flowCompleted: boolean;
  /** Third-party SDKs (ads, attribution) may initialize. False only when policy forbids startup. */
  readonly thirdPartySdkStartupAllowed: boolean;
  /** The user allowed personalised ads / data sharing (GDPR purpose consent). */
  readonly personalizedAdsAllowed: boolean;
  /** iOS App Tracking Transparency result; 'unavailable' on Android and web. */
  readonly tracking: TrackingAuthorization;
  /** The user is in a region where a privacy-options entry point must be shown in settings. */
  readonly privacyOptionsRequired: boolean;
}

export interface PrivacyGate {
  /** Returns the latest decision after startup, including any changes since launch. */
  readonly ready: Promise<PrivacyState>;
  /** Re-opens the consent/privacy options form from settings. Resolves with the new state. */
  showPrivacyOptions(): Promise<PrivacyState>;
  /**
   * Called when reconnect or a settings edit changes the decision after
   * `ready`, so ads and attribution can re-apply consent. Returns an unsubscribe function.
   */
  onChange?(listener: (state: PrivacyState) => void): () => void;
}

export const WEB_PRIVACY_STATE: PrivacyState = {
  flowCompleted: true,
  thirdPartySdkStartupAllowed: false,
  personalizedAdsAllowed: false,
  tracking: 'unavailable',
  privacyOptionsRequired: false,
};
