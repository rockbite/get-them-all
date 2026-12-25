import { AFConstants, AppsFlyer } from 'appsflyer-capacitor-plugin';
import type { RockbiteAnalytics } from '../../analytics/RockbiteAnalytics';
import { STORAGE_PREFIX } from '../../shared/constants';

/** Register before initSDK so a cached or first-launch conversion cannot race the listener. */
export function observeInstallSource(analytics: RockbiteAnalytics) {
  const key = STORAGE_PREFIX + ':install-source';
  const restore = () => {
    const raw = localStorage.getItem(key);
    if (!raw) return;
    try { analytics.addBaseParams(JSON.parse(raw)); }
    catch { localStorage.removeItem(key); }
  };
  restore();
  return AppsFlyer.addListener(AFConstants.CONVERSION_CALLBACK, e => {
    if (e.callbackName !== AFConstants.onConversionDataSuccess || !e.data) return;
    const fields: Record<string, string> = {};
    for (const name of ['af_status', 'media_source', 'campaign', 'af_channel', 'af_adset', 'af_ad'])
      if (typeof e.data[name] === 'string') fields[name] = e.data[name].slice(0, 256);
    if (!fields.af_status) return;
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(fields));
    restore();
  });
}
