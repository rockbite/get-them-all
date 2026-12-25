import { registerPlugin } from '@capacitor/core';
import type { AdsListenerHandle, AdsNativePort } from './AdsNativePort';

type NativePlugin = Omit<AdsNativePort, 'simulated' | 'addListener'> & {
  getConsentDiagnostics(): Promise<{
    initialized: boolean; hasUserConsent: boolean | null; requested: boolean | null;
  }>;
  addListener(event: string, listener: (event: never) => void): Promise<AdsListenerHandle>;
};

let registered: NativePlugin | undefined;
const nativeMax = () => registered ??= registerPlugin<NativePlugin>('RockbiteAppLovinMax');
export const readMaxConsent = () => nativeMax().getConsentDiagnostics();

/** The real MAX bridge. Only constructed on Android and iOS (see createAds.ts). */
export function appLovinMaxPort(): AdsNativePort {
  const plugin = nativeMax();
  return {
    simulated: false,
    initialize: options => plugin.initialize(options),
    setConsent: options => plugin.setConsent(options),
    loadRewarded: options => plugin.loadRewarded(options),
    isRewardedReady: options => plugin.isRewardedReady(options),
    showRewarded: options => plugin.showRewarded(options),
    getPendingReward: () => plugin.getPendingReward(),
    acknowledgeReward: options => plugin.acknowledgeReward(options),
    loadInterstitial: options => plugin.loadInterstitial(options),
    isInterstitialReady: options => plugin.isInterstitialReady(options),
    showInterstitial: options => plugin.showInterstitial(options),
    createBanner: options => plugin.createBanner(options),
    showBanner: () => plugin.showBanner(),
    hideBanner: () => plugin.hideBanner(),
    destroyBanner: () => plugin.destroyBanner(),
    showMediationDebugger: () => plugin.showMediationDebugger(),
    addListener: ((event: string, listener: (event: never) => void) => plugin.addListener(event, listener)) as AdsNativePort['addListener'],
  };
}
