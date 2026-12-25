import { ACCOUNT_PREFIX, CLIENT_VERSION, PACKAGE_ID, STORAGE_PREFIX } from '../shared/constants';
import { readAnalyticsConfig } from '../platform/runtimeConfig';

export const dormantIntegrations = [
  'billing', 'ads', 'attribution', 'remoteConfig', 'cloudSave', 'authentication',
  'pushNotifications', 'liveUpdate', 'crashReporting', 'support', 'storeReview',
] as const;
export type IntegrationId = 'analytics' | typeof dormantIntegrations[number];
export interface IntegrationStatus { readonly enabled: boolean; readonly reason: string }

/** V1 is an isolated prototype. Dedicated services are connected through the composition root. */
export function readAppRuntimeConfig() {
  return {
    appName: 'Get Them Out', packageId: PACKAGE_ID, version: CLIENT_VERSION,
    storagePrefix: STORAGE_PREFIX, accountPrefix: ACCOUNT_PREFIX,
    analytics: readAnalyticsConfig({ VITE_ANALYTICS_ENABLED: 'false' }),
    integrations: Object.fromEntries(['analytics', ...dormantIntegrations].map(id => [id, {
      enabled: false, reason: 'Awaiting dedicated Get Them Out configuration and product activation.',
    }])) as Record<IntegrationId, IntegrationStatus>,
  };
}
export type AppRuntimeConfig = ReturnType<typeof readAppRuntimeConfig>;
