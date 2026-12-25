import { readdirSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';

const root = 'PrivacyInfo.xcprivacy';

export function trackingDomains(manifest, path) {
  const { NSPrivacyTracking: tracking, NSPrivacyTrackingDomains: domains = [] } = manifest;
  if (tracking !== undefined && typeof tracking !== 'boolean')
    throw Error(path + ': NSPrivacyTracking must be a boolean');
  if (!Array.isArray(domains) || domains.some(domain => typeof domain !== 'string' || !domain.trim()))
    throw Error(path + ': NSPrivacyTrackingDomains must contain non-empty strings');
  if (domains.length && tracking !== true)
    throw Error(path + ': tracking domains require NSPrivacyTracking=true');
  if (tracking && !domains.length)
    throw Error(path + ': NSPrivacyTracking=true requires tracking domains');
  return domains;
}

export function verifyPrivacyManifests(app, archivedPlist, source) {
  const manifest = archivedPlist(root);
  if (!isDeepStrictEqual(manifest, source)) throw Error('Archived ' + root + ' differs from the app source');
  const declared = new Set(trackingDomains(manifest, root));
  for (const path of readdirSync(app, { recursive: true })) {
    if (path === root || !path.endsWith('.xcprivacy')) continue;
    for (const domain of trackingDomains(archivedPlist(path), path)) {
      if (!declared.has(domain)) throw Error(path + ': review missing app tracking domain ' + domain);
    }
  }
}
