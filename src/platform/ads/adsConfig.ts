import { hasUsableIntegrationValue, type DeploymentEnvironment, type RuntimeEnv } from '../runtimeConfig';
import { list } from '../privacy/privacyConfig';
import { GAME_AD_IDS, type PlatformAdIds } from './gameAdIds';

export interface AdUnitIds {
  /** Empty when the unit is missing or a placeholder; that format then reports "unavailable". */
  readonly rewarded: string;
  readonly interstitial: string;
  readonly banner: string;
}

export interface AdsConfig {
  readonly enabled: boolean;
  /** Why native ads are off; logged once so a missing key is never mistaken for working ads. */
  readonly disabledReason: string | null;
  /** AppLovin SDK key. Public: it ships inside every app binary. */
  readonly sdkKey: string;
  readonly android: AdUnitIds;
  readonly ios: AdUnitIds;
  /** GAID / IDFA values that MAX treats as test devices. Ignored in production. */
  readonly testDeviceIds: readonly string[];
  readonly verboseLogging: boolean;
  /**
   * Browser-only fake ads behind confirm dialogs. Only takes effect in debug builds (RuntimeContext),
   * so a production bundle can never report a simulated ad as watched.
   */
  readonly webSimulation: boolean;
}

/** `defaults` are the per-platform fallbacks; any VITE_APPLOVIN_* value overrides them. */
export function readAdsConfig(env: RuntimeEnv, deployment: DeploymentEnvironment, defaults = GAME_AD_IDS): AdsConfig {
  const sdkKey = override(env.VITE_APPLOVIN_SDK_KEY) || defaults.applovinSdkKey;
  const enabled = hasUsableIntegrationValue(sdkKey);
  return {
    enabled,
    disabledReason: enabled ? null : 'VITE_APPLOVIN_SDK_KEY is missing or a placeholder',
    sdkKey: enabled ? sdkKey : '',
    android: units(env, 'ANDROID', defaults.android),
    ios: units(env, 'IOS', defaults.ios),
    testDeviceIds: deployment === 'production' ? [] : list(env.VITE_APPLOVIN_TEST_DEVICE_IDS),
    verboseLogging: deployment !== 'production',
    webSimulation: text(env.VITE_ADS_WEB_SIMULATION) === 'true',
  };
}

function units(env: RuntimeEnv, platform: 'ANDROID' | 'IOS', fallback: PlatformAdIds): AdUnitIds {
  const unit = (format: 'REWARDED' | 'INTERSTITIAL' | 'BANNER') => {
    const key = format.toLowerCase() as 'rewarded' | 'interstitial' | 'banner';
    const value = override(env[`VITE_APPLOVIN_${platform}_${format}_AD_UNIT_ID`]) || fallback[key];
    return hasUsableIntegrationValue(value) ? value : '';
  };
  return { rewarded: unit('REWARDED'), interstitial: unit('INTERSTITIAL'), banner: unit('BANNER') };
}

/** An env value overrides its fallback only when it is usable (not empty or a placeholder). */
function override(value: string | boolean | undefined): string {
  const value_ = text(value);
  return hasUsableIntegrationValue(value_) ? value_ : '';
}

function text(value: string | boolean | undefined): string {
  return typeof value === 'string' ? value.trim() : '';
}
