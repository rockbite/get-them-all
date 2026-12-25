import { Capacitor } from '@capacitor/core';

export type NativePlatformName = 'android' | 'ios' | 'web';

/** The one place that asks Capacitor whether the game runs inside the store app. */
export const nativePlatform: { readonly isNative: boolean; readonly platform: NativePlatformName } = {
  isNative: Capacitor.isNativePlatform(),
  platform: Capacitor.getPlatform() as NativePlatformName,
};
