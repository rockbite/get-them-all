import { registerPlugin } from '@capacitor/core';
import type { AnalyticsParams } from '../../analytics/RockbiteAnalytics';
import { nativeDeviceParams, normalizeCountry } from '../../analytics/AnalyticsMetadata';

interface DeviceMetadataPlugin {
  getDeviceInfo(): Promise<{ deviceModel?: string; osVersion?: string }>;
  getCountry(): Promise<{ country?: string }>;
}
const plugin = registerPlugin<DeviceMetadataPlugin>('RockbiteDeviceCountry');

/** Native facts only. Never interpret a desktop-style WebView UA as the device's OS. */
export async function readNativeDeviceMetadata(): Promise<AnalyticsParams> {
  return nativeDeviceParams(await plugin.getDeviceInfo());
}

/** Android reports the current network country. Unsupported/unavailable sources remain omitted. */
export async function readNativeCountry(): Promise<AnalyticsParams> {
  const geo = normalizeCountry((await plugin.getCountry()).country);
  return geo ? { geo } : {};
}
