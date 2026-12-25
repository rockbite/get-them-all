import { registerPlugin } from '@capacitor/core';
import type { ConsentNativePort } from './ConsentNativePort';

type NativePlugin = ConsentNativePort & {
  getConsentDiagnostics(): Promise<{
    ready: boolean; settingsId: string | null; status: string;
    analyticsService: boolean | null; advertisingService: boolean | null; appLovinService: boolean | null;
    tcfPresent: boolean; gdprApplies: boolean | null; purposes: string; tracking: string;
    collectionRequested: boolean | null; firebaseDenialRequested: boolean;
  }>;
};

let registered: NativePlugin | undefined;
const nativePrivacy = () => registered ??= registerPlugin<NativePlugin>('RockbitePrivacy');
export const readNativeConsent = () => nativePrivacy().getConsentDiagnostics();

/** Native Usercentrics and ATT bridge. */
export function rockbitePrivacyPort(): ConsentNativePort {
  const plugin = nativePrivacy();
  return {
    requestConsentInfo: options => plugin.requestConsentInfo(options),
    showConsentFormIfRequired: () => plugin.showConsentFormIfRequired(),
    showPrivacyOptions: () => plugin.showPrivacyOptions(),
    getConsentState: () => plugin.getConsentState(),
    applyTemporaryDenial: () => plugin.applyTemporaryDenial(),
    applyResolvedConsent: () => plugin.applyResolvedConsent(),
    requestTracking: () => plugin.requestTracking(),
    resetConsent: () => plugin.resetConsent(),
  };
}
