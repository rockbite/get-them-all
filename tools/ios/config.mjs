import { readFileSync } from 'node:fs';
import { validateBackend } from '../ci/game-backend.mjs';
import { validateAnalyticsConfig } from '../ci/validate-analytics-config.mjs';
import { androidVersionCode } from '../ci/android-version.mjs';
import identity from '../../config/app.json' with { type: 'json' };
import ads from '../../config/ios-ads.json' with { type: 'json' };

export function iosBuildEnvironment(env) {
  if (!['dev', 'prod'].includes(env.BUILD_CHANNEL)) throw Error('Invalid iOS build channel');
  androidVersionCode(env.IOS_BUILD_NUMBER);
  if (!/^[A-Z0-9]{10}$/.test(env.IOS_TEAM_ID ?? '')) throw Error('IOS_TEAM_ID is required');
  if (!/^\d+$/.test(env.APP_STORE_CONNECT_APP_ID ?? '')) throw Error('Numeric APP_STORE_CONNECT_APP_ID is required');
  const configured = {
    ...env, NODE_ENV: 'production', VITE_DEBUG: String(env.BUILD_CHANNEL === 'dev'),
    VITE_BUILD_CHANNEL: env.BUILD_CHANNEL,
    VITE_DEPLOY_ENV: env.BUILD_CHANNEL === 'dev' ? 'staging' : 'production',
    VITE_ANALYTICS_ENV: env.BUILD_CHANNEL === 'dev' ? 'staging' : 'prod',
    VITE_APPSFLYER_IOS_APP_ID: env.APP_STORE_CONNECT_APP_ID,
    // Both variants are delivered through TestFlight, which uses Apple's sandbox receipts.
    VITE_APPSFLYER_RECEIPT_SANDBOX: 'true',
    ADMOB_IOS_APP_ID: ads.admobAppId,
    VITE_APPLOVIN_IOS_REWARDED_AD_UNIT_ID: ads.rewarded,
    VITE_APPLOVIN_IOS_INTERSTITIAL_AD_UNIT_ID: ads.interstitial,
    VITE_APPLOVIN_IOS_BANNER_AD_UNIT_ID: ads.banner,
    NATIVE_AUTH_PROVIDERS: '', GAME_CENTER_ENABLED: 'false',
  };
  validateAnalyticsConfig(configured);
  if (!env.VITE_APPLOVIN_SDK_KEY?.trim() || /placeholder|replace_me|your_/i.test(env.VITE_APPLOVIN_SDK_KEY))
    throw Error('VITE_APPLOVIN_SDK_KEY is required');
  validateBackend(configured);
  const url = new URL(env.VITE_PURCHASE_VALIDATION_BASE_URL);
  if (url.protocol !== 'https:' || url.username || url.password) throw Error('Invalid VITE_PURCHASE_VALIDATION_BASE_URL');
  if (env.VITE_PURCHASE_VALIDATION_CLIENT_ID !== identity.appId) throw Error('Purchase validator client must match the app');
  return configured;
}

export function validateProfile(profile, env, certificate) {
  if (!profile.TeamIdentifier?.includes(env.IOS_TEAM_ID)) throw Error('Signing team mismatch');
  const entitlements = profile.Entitlements;
  if (entitlements?.['application-identifier'] !== `${env.IOS_TEAM_ID}.${identity.appId}`) throw Error('Profile bundle ID mismatch');
  if (entitlements['get-task-allow'] !== false || profile.ProvisionsAllDevices || profile.ProvisionedDevices)
    throw Error('An App Store distribution profile is required');
  if (new Date(profile.ExpirationDate).getTime() <= Date.now()) throw Error('Provisioning profile expired');
  if (!profile.DeveloperCertificates?.some(value => Buffer.from(value, 'base64').equals(certificate.raw)))
    throw Error('Certificate is not included in the profile');
  if (Date.parse(certificate.validTo) <= Date.now() || Date.parse(certificate.validFrom) > Date.now()) throw Error('Distribution certificate is not valid');
}

export const bundleId = identity.appId;
export const version = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url))).version;
