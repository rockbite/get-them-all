import { normalizeCountry } from '../analytics/AnalyticsMetadata';
import { remoteConfig } from './RemoteConfig';

export function premiumStarterEnabled(): boolean {
  return remoteConfig.premiumStarterPack()?.enabled === true;
}

export function premiumStarterEligible(country: string | undefined): boolean {
  const config = remoteConfig.premiumStarterPack();
  if (!config?.enabled) return false;
  const detected = normalizeCountry(country);
  return !!detected && config.countries.includes(detected);
}
