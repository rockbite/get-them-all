import { AppsFlyer } from 'appsflyer-capacitor-plugin';
import { STORAGE_PREFIX } from '../../shared/constants';
import { nativePlatform } from '../native/NativePlatform';
import type { PrivacyGate } from '../privacy/PrivacyGate';
import type { AttributionConfig } from './attributionConfig';
import { AppsFlyerAttribution, type AppsFlyerBridge } from './AppsFlyerAttribution';
import { nativeAttributionProofVault } from './AttributionProofVault';

export interface CreateAttributionOptions {
  readonly config: AttributionConfig;
  /** AppsFlyer starts only after `privacy.ready` resolves with `thirdPartySdkStartupAllowed`. */
  readonly privacy: PrivacyGate;
  /** The analytics install id; AppsFlyer's customer user id. */
  readonly customerUserId: string;
}

/**
 * Composition-root factory for the one attribution service. Ads and IAP receive the returned port;
 * nothing else imports the AppsFlyer plugin.
 */
export function createAttribution(options: CreateAttributionOptions): AppsFlyerAttribution {
  return new AppsFlyerAttribution({
    ...options,
    platform: nativePlatform.isNative ? nativePlatform.platform : 'web',
    bridge: nativePlatform.isNative ? AppsFlyer as unknown as AppsFlyerBridge : null,
    storage: localStorage,
    storageKey: `${STORAGE_PREFIX}.appsflyer.purchases.v1`,
    proofVault: nativePlatform.isNative ? nativeAttributionProofVault() : undefined,
    logger: console,
  });
}
