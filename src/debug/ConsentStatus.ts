import type { readMaxConsent } from '../platform/ads/appLovinMaxPlugin';
import type { AppsFlyerAttribution } from '../platform/attribution/AppsFlyerAttribution';
import type { readNativeConsent } from '../platform/privacy/rockbitePrivacyPlugin';
import type { PrivacyState } from '../platform/privacy/PrivacyGate';
import type { PrivacyConfig } from '../platform/privacy/privacyConfig';

export interface ConsentReaders {
  privacy: typeof readNativeConsent;
  max: typeof readMaxConsent;
  started(): Promise<{ isStarted: boolean }>;
  app(): {
    config: PrivacyConfig;
    state: PrivacyState | null;
    attribution: ReturnType<AppsFlyerAttribution['consentDiagnostics']>;
  };
}

// A missing plugin on an older shell should not hide other readings or leak a raw native error.
async function read<T>(query: () => Promise<T>): Promise<T | undefined> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([query(), new Promise<undefined>(resolve => {
      timer = setTimeout(() => resolve(undefined), 2500);
    })]);
  } catch { return undefined; }
  finally { clearTimeout(timer); }
}

const flag = (value: boolean | null | undefined) => value == null ? 'unknown' : String(value);

export async function consentReport(readers: ConsentReaders): Promise<string[]> {
  const [uc, max, started] = await Promise.all([read(readers.privacy), read(readers.max), read(readers.started)]);
  const { config, state, attribution } = readers.app();
  const lines = [
    'Consent status',
    'settingsId' in config ? '[App] Settings ID = ' + config.settingsId : '[App] Ruleset ID = ' + config.rulesetId,
    '[App] Personalized ads = ' + flag(state?.personalizedAdsAllowed),
  ];
  if (state?.temporaryDenial) lines.push('[App] Temporary denial. Stored choices may be stale.');
  if (uc) {
    lines.push(
      '[Plugin] Usercentrics ready = ' + flag(uc.ready),
      '[App] Consent status = ' + uc.status,
      '[SDK] Settings ID = ' + (uc.settingsId || 'unknown'),
      '[SDK callback] Firebase Analytics service = ' + flag(uc.analyticsService),
      '[SDK callback] Firebase ads service = ' + flag(uc.advertisingService),
      '[SDK callback] AppLovin service = ' + flag(uc.appLovinService),
      '[Storage] GDPR applies = ' + flag(uc.gdprApplies),
      '[Storage] TCF present = ' + flag(uc.tcfPresent),
      '[Storage] TCF purposes 1-4 = ' + (/^[01]{4}$/.test(uc.purposes) ? uc.purposes : 'unknown'),
      '[OS] ATT = ' + uc.tracking,
    );
  } else lines.push('Usercentrics, TCF and ATT unavailable');

  if (max) {
    lines.push('[Plugin] MAX initialized = ' + flag(max.initialized),
      '[SDK] MAX hasUserConsent = ' + flag(max.hasUserConsent),
      '[App] MAX requested = ' + flag(max.requested));
    if (max.requested != null && max.hasUserConsent != null && max.requested !== max.hasUserConsent)
      lines.push('MISMATCH - MAX differs from app request');
  } else lines.push('MAX readings unavailable');

  lines.push(
    '[Plugin] AppsFlyer started = ' + (started ? flag(started.isStarted) : 'unavailable'),
    '[App] AppsFlyer phase = ' + attribution.phase,
    '[App] TCF collection requested = ' + (attribution.tcf == null ? 'none' : flag(attribution.tcf)),
    '[App] Manual denial = ' + flag(attribution.manualDenial),
  );
  if (attribution.pending) lines.push('[App] AppsFlyer update pending or failed');
  lines.push('AppsFlyer payload unavailable. Check logs.');
  if (uc) {
    lines.push('[App] Firebase collection requested = ' + flag(uc.collectionRequested));
    if (uc.firebaseDenialRequested) lines.push('[App] Firebase flags = all four denied');
    else if (uc.ready) lines.push('[App] Firebase flags via UC mediation');
  } else lines.push('Firebase requests unavailable');
  lines.push('Firebase consent SDK readback unavailable.',
    'Check logs for analytics_storage, ad_storage,',
    'ad_user_data and ad_personalization.');
  return lines;
}
