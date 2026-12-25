import { App } from '@capacitor/app';
import { LiveUpdate } from '@capawesome/capacitor-live-update';
import { RockbiteAnalytics } from '../analytics/RockbiteAnalytics';
import { createAnalyticsFetch } from '../analytics/AnalyticsHttp';
import { collectNativeAnalyticsMetadata } from '../analytics/AnalyticsMetadata';
import { ACCOUNT_PREFIX, CLIENT_VERSION, PACKAGE_ID, STORAGE_PREFIX } from '../shared/constants';
import { nativePlatform } from './native/NativePlatform';
import { readNativeCountry, readNativeDeviceMetadata } from './native/DeviceMetadata';
import { readAnalyticsConfig } from './runtimeConfig';
import { uniqueId } from './UniqueId';

export function installationId() {
  const key = ACCOUNT_PREFIX + ':installation';
  let id = localStorage.getItem(key);
  if (!id) { id = uniqueId(); localStorage.setItem(key, id); }
  return id;
}
export function createSessionAnalytics(userId: string, country: typeof readNativeCountry) {
  const config = readAnalyticsConfig(import.meta.env);
  const assetBuild = typeof __BUILD_ID__ === 'string' && __BUILD_ID__ ? __BUILD_ID__ : undefined;
  const analytics = new RockbiteAnalytics(config, {
    fetch: createAnalyticsFetch(nativePlatform.isNative), storage: localStorage, logger: console,
    now: Date.now, createId: uniqueId, baseParams: { platform: nativePlatform.platform,
      app_package: PACKAGE_ID, app_id: PACKAGE_ID, client_version: CLIENT_VERSION, locale: navigator.language,
      ...(assetBuild ? { build_id: assetBuild } : {}) },
  });
  if (config.enabled) {
    const firstOpenKey = STORAGE_PREFIX + ':first-open';
    const firstVersionKey = STORAGE_PREFIX + ':install-version';
    if (!localStorage.getItem(firstOpenKey)) localStorage.setItem(firstOpenKey, String(Date.now()));
    if (!localStorage.getItem(firstVersionKey)) localStorage.setItem(firstVersionKey, CLIENT_VERSION);
    analytics.addBaseParams({ first_open: Number(localStorage.getItem(firstOpenKey)), install_client_version: localStorage.getItem(firstVersionKey) });
  }
  analytics.identify(userId);
  const metadataReady = config.enabled && nativePlatform.isNative
    ? collectNativeAnalyticsMetadata({ app: () => App.getInfo(), bundle: () => LiveUpdate.getCurrentBundle(),
      device: readNativeDeviceMetadata, country }, assetBuild, params => analytics.addBaseParams(params))
    : Promise.resolve();
  return Object.assign(analytics, { metadataReady, environment: config.env });
}
