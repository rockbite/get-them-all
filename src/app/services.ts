import { DevicePreferences } from '../accounts/DevicePreferences';
import { RockbiteAnalytics } from '../analytics/RockbiteAnalytics';
import type { AnalyticsEvents } from '../analytics/AnalyticsEvents';
import { uniqueId } from '../platform/UniqueId';
import type { RewardedAds } from './RewardedAds';
import { readAppRuntimeConfig } from './runtimeConfig';
import { PuzzleTelemetry } from './PuzzleTelemetry';

export interface AppServiceProviders {
  /** A dedicated, consent-ready provider; never inferred from the original game's environment. */
  readonly analytics?: AnalyticsEvents;
  readonly rewardedAds?: RewardedAds;
  readonly dispose?: () => void;
}

const unavailableAds: RewardedAds = {
  isReady: () => false,
  show: async () => 'unavailable',
};

/** Owns local preferences and integration seams once for the lifetime of this application. */
export function createAppServices(storage: Storage, providers: AppServiceProviders = {}) {
  const config = readAppRuntimeConfig();
  const key = config.accountPrefix + ':installation';
  let installationId = storage.getItem(key);
  if (!installationId) { installationId = uniqueId(); storage.setItem(key, installationId); }
  const localAnalytics = new RockbiteAnalytics(config.analytics, {
    storage, now: Date.now, createId: uniqueId, logger: console,
    // Disabled analytics must never invoke transport, including during shutdown.
    fetch: async () => { throw Error('Get Them Out analytics transport is not configured.'); },
    baseParams: { app_package: config.packageId, app_id: config.packageId, client_version: config.version },
  });
  localAnalytics.identify(installationId);
  if (providers.analytics) config.integrations.analytics = { enabled: true, reason: 'Dedicated provider supplied.' };
  if (providers.rewardedAds) config.integrations.ads = { enabled: true, reason: 'Dedicated provider supplied.' };
  const telemetry = providers.analytics ? new PuzzleTelemetry(storage, providers.analytics) : undefined;
  return {
    config, installationId, device: new DevicePreferences(storage),
    analytics: providers.analytics ?? localAnalytics,
    rewardedAds: providers.rewardedAds ?? unavailableAds,
    integrations: config.integrations,
    createPuzzleAnalytics: (id: number, completedCount: number) => telemetry?.create(id, completedCount),
    flushAnalytics: () => telemetry?.flush(),
    dispose() { telemetry?.flush(); localAnalytics.dispose(); providers.dispose?.(); },
  };
}
export type AppServices = ReturnType<typeof createAppServices>;
