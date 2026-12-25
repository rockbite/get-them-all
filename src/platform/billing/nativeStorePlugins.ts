import { registerPlugin } from '@capacitor/core';
import { PlayBillingStore, type PlayBillingPlugin } from './PlayBillingStore';
import { StoreKitStore, type StoreKitPlugin } from './StoreKitStore';
import type { StoreAdapter, StorePlatform } from './StoreAdapter';

/** The only place the native billing plugins are registered; tests use fake plugins instead. */
export function createNativeStore(platform: StorePlatform): StoreAdapter {
  return platform === 'android'
    ? new PlayBillingStore(registerPlugin<PlayBillingPlugin>('RockbitePlayBilling'))
    : new StoreKitStore(registerPlugin<StoreKitPlugin>('RockbiteStoreKit'));
}
