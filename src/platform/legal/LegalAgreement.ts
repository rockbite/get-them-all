import { App } from '@capacitor/app';
import publisher from '../../../config/publisher.json';
import { CLIENT_VERSION, STORAGE_PREFIX, nativeVersionCode } from '../../shared/constants';
import { nativePlatform } from '../native/NativePlatform';

/** The game version whose terms the player accepted on this device. A device record: campaign resets keep it. */
export const legalAgreementKey = STORAGE_PREFIX + ':legal-agreement-version';

/** AppQuantum asks again on the first launch of every newer version. */
export function legalAgreementDue(accepted: string | null, current: string) {
  if (!accepted) return true;
  try {
    return nativeVersionCode(accepted) < nativeVersionCode(current);
  } catch {
    // A record that is not a version cannot show which terms were accepted, so the player is asked again.
    return true;
  }
}

/** Offline, the links in the window cannot open: the player goes straight in and is asked again on reconnect. */
export async function publisherReachable(online = navigator.onLine, request: typeof fetch = fetch, timeoutMs = 3000) {
  if (online === false) return false;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    await request(publisher.termsOfServiceUrl, {
      method: 'HEAD', mode: 'no-cors', cache: 'no-store', credentials: 'omit', signal: controller.signal,
    });
    return true;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Shows the legal agreement window on Android and iOS until the player accepts the current version's terms.
 * The caller starts every service that collects data only after this resolves.
 * `preview` shows it on any platform and whatever was accepted before, for development.
 */
export async function settleLegalAgreement(present: () => Promise<void>, preview = false, storage: Storage = localStorage) {
  if (!preview && (!nativePlatform.isNative || !legalAgreementDue(storage.getItem(legalAgreementKey), CLIENT_VERSION))) return true;
  if (!await publisherReachable()) return false;
  // A backButton listener replaces Android's default, which would leave the app with the window unanswered.
  const back = nativePlatform.platform === 'android' ? App.addListener('backButton', () => {}) : undefined;
  try {
    await present();
  } finally {
    void back?.then(handle => handle.remove());
  }
  storage.setItem(legalAgreementKey, CLIENT_VERSION);
  return true;
}
