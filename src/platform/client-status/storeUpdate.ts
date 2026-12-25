import type { LteStorage } from '../../lte/net/SessionVault';
import { PACKAGE_ID, STORAGE_PREFIX } from '../../shared/constants';
import { compareVersions } from '../live-update/bundlePolicy';

export type StorePlatform = 'android' | 'ios';
export const storeUrl = {
  android: 'https://play.google.com/store/apps/details?id=' + PACKAGE_ID,
  ios: '',
};
const version = /^\d{1,9}\.\d{1,3}\.\d{1,3}$/;

/** The last known minimum survives offline launches. A successful null explicitly lifts it. */
export async function needsStoreUpdate(
  platform: StorePlatform, baseUrl: string, storage: LteStorage,
  fetchMinimums: () => Promise<unknown>, installedVersion: () => Promise<string>, timeoutMs = 2500,
) {
  const key = STORAGE_PREFIX + ':store-minimum:' + baseUrl + ':' + platform;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let minimum: string | null = null;
  try {
    const response = await Promise.race([
      fetchMinimums(),
      new Promise<never>((_, reject) => { timer = setTimeout(() => reject(Error('Store check timed out')), timeoutMs); }),
    ]);
    const value = (response as Record<string, unknown>)?.[platform];
    if (value !== null && (typeof value !== 'string' || !version.test(value))) throw Error('Invalid minimum');
    minimum = value;
    try {
      if (minimum === null) storage.removeItem(key);
      else storage.setItem(key, minimum);
    } catch { /* The fresh response still applies without storage. */ }
  } catch {
    try { minimum = storage.getItem(key); } catch { /* No cached policy. */ }
  } finally {
    clearTimeout(timer);
  }
  if (!minimum || !version.test(minimum)) return false;
  const installed = await installedVersion();
  return compareVersions(installed, minimum) < 0;
}
