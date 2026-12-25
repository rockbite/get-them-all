import { readFileSync, writeFileSync } from 'node:fs';
import plist from 'plist';
import { loadEnv } from 'vite';
import pkg from '../package.json' with { type: 'json' };
import identity from '../config/app.json' with { type: 'json' };
import integrations from '../config/integrations.json' with { type: 'json' };
import iosAds from '../config/ios-ads.json' with { type: 'json' };
import { androidVersionCode } from './ci/android-version.mjs';
import { prepareAppsFlyerIos } from './ios/appsflyer-compat.mjs';

// Xcode packages an effective plist produced from the tracked, credential-free template.
if (process.env.CAPACITOR_PLATFORM_NAME !== 'android') {
  prepareAppsFlyerIos();
  const env = integrations.externalServicesEnabled ? { ...loadEnv('production', process.cwd(), ''), ...process.env } : {};
  if (process.env.IOS_BUILD_NUMBER) env.IOS_BUILD_NUMBER = process.env.IOS_BUILD_NUMBER;
  const meta = env.FACEBOOK_APP_ID || '', token = env.FACEBOOK_CLIENT_TOKEN || '';
  const providers = new Set((env.NATIVE_AUTH_PROVIDERS ?? '').split(',').map(s => s.trim()));
  const info = plist.parse(readFileSync('ios/App/App/Info.plist', 'utf8'));
  const entitlements = plist.parse(readFileSync('ios/App/App/App.entitlements', 'utf8'));
  const schemes = ['getthemout'];
  if (providers.has('facebook') && /^\d+$/.test(meta) && /^[a-zA-Z0-9]+$/.test(token)) {
    Object.assign(info, { FacebookAppID: meta, FacebookClientToken: token, FacebookDisplayName: identity.appName });
    schemes.push('fb' + meta);
  }
  if (providers.has('google') && /^[0-9]+-[a-z0-9]+\.apps\.googleusercontent\.com$/.test(env.NATIVE_GOOGLE_IOS_CLIENT_ID || ''))
    schemes.push(env.NATIVE_GOOGLE_IOS_CLIENT_ID.split('.').reverse().join('.'));
  info.CFBundleURLTypes = [{ CFBundleURLSchemes: schemes }];
  if (providers.has('apple')) entitlements['com.apple.developer.applesignin'] = ['Default'];
  if (env.GAME_CENTER_ENABLED === 'true') {
    info.RockbiteGameCenterEnabled = true;
    entitlements['com.apple.developer.game-center'] = true;
  }
  const admobId = env.ADMOB_IOS_APP_ID || iosAds.admobAppId;
  if (admobId) {
    if (!/^ca-app-pub-\d+~\d+$/.test(admobId)) throw Error('Invalid iOS AdMob app ID');
    info.GADApplicationIdentifier = admobId;
  } else delete info.GADApplicationIdentifier;
  writeFileSync('ios/App/App/Runtime-Info.plist', plist.build(info));
  writeFileSync('ios/App/App/Runtime.entitlements', plist.build(entitlements));
  const path = 'ios/App/App.xcodeproj/project.pbxproj';
  const [major, minor, patch] = pkg.version.split('.').map(Number);
  const code = env.IOS_BUILD_NUMBER ? androidVersionCode(env.IOS_BUILD_NUMBER) : major * 1000000 + minor * 1000 + patch;
  const project = readFileSync(path, 'utf8');
  const next = project.replace(/MARKETING_VERSION = [^;]+;/g, 'MARKETING_VERSION = ' + pkg.version + ';')
    .replace(/CURRENT_PROJECT_VERSION = \d+;/g, 'CURRENT_PROJECT_VERSION = ' + code + ';')
    .replace(/PRODUCT_BUNDLE_IDENTIFIER = [^;]+;/g, 'PRODUCT_BUNDLE_IDENTIFIER = ' + identity.appId + ';');
  if (next !== project) writeFileSync(path, next);
}
