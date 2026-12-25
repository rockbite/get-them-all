import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import plist from 'plist';
import { bundleId, version, iosBuildEnvironment } from './config.mjs';
import { verifyGameBackend } from '../ci/game-backend.mjs';
import { verifyAnalyticsRuntime } from '../ci/validate-analytics-config.mjs';
import { hasBundledString } from '../ci/bundled-string.mjs';
import { verifyArchivedFrameworks } from './framework-compat.mjs';
import { verifyPrivacyManifests } from './privacy-manifests.mjs';

const env = { ...iosBuildEnvironment(process.env), NODE_BINARY: process.execPath };
const dir = env.IOS_STATE_DIR;
if (!dir || !env.IOS_PROVISIONING_PROFILE_SPECIFIER || !env.IOS_KEYCHAIN_PATH) throw Error('Run iOS signing setup first');
const derivedData = join(dir, 'DerivedData');
const run = (command, args) => execFileSync(command, args, { env, stdio: 'inherit' });
const xcode = execFileSync('xcodebuild', ['-version'], { env, encoding: 'utf8' });
if (Number(/Xcode (\d+)/.exec(xcode)?.[1] ?? 0) < 26) throw Error('Xcode 26 or newer is required');
run('npm', ['run', 'build']);
const javascript = readdirSync('dist/assets').filter(name => name.endsWith('.js'))
  .map(name => readFileSync(join('dist/assets', name), 'utf8')).join('\n');
verifyAnalyticsRuntime(javascript, env);
verifyGameBackend(javascript, env.BUILD_CHANNEL);
for (const name of ['VITE_APPLOVIN_SDK_KEY', 'VITE_APPLOVIN_IOS_REWARDED_AD_UNIT_ID',
  'VITE_APPLOVIN_IOS_INTERSTITIAL_AD_UNIT_ID', 'VITE_APPLOVIN_IOS_BANNER_AD_UNIT_ID', 'VITE_APPSFLYER_IOS_APP_ID']) {
  if (!hasBundledString(javascript, env[name])) throw Error(`iOS web bundle is missing ${name}`);
}
writeFileSync('dist/ios-build-info.json', JSON.stringify({ bundleId, version, build: env.IOS_BUILD_NUMBER, channel: env.BUILD_CHANNEL, sha: env.GITHUB_SHA }));
run('npx', ['--no-install', 'cap', 'sync', 'ios']);
// Resolve newly added exact adapter pins and their network SDKs before the locked archive.
// SwiftPM retains existing compatible Package.resolved entries. The archive below cannot re-resolve.
// Resolve into the archive's job-owned directory instead of retaining a second
// multi-gigabyte SourcePackages tree in the shared runner's default DerivedData.
run('xcodebuild', ['-resolvePackageDependencies', '-project', 'ios/App/App.xcodeproj', '-scheme', 'App', '-derivedDataPath', derivedData]);
const archive = join(dir, 'App.xcarchive');
// Keep exact lockfile versions, but let SwiftPM fetch revisions missing from the runner cache.
// Only the app target consumes ET_APP_PROVISIONING_PROFILE; SDK resource bundles must not inherit it.
// Keep concurrent compiler memory bounded on the shared 8 GB Intel Mac.
// Xcode 26's explicit Swift modules also add framework flags through generated
// linker-args.resp files. Patching Yandex's static archive cannot remove those.
// Disable that path and suppress SwiftUICore in newly compiled objects as well.
// These must be invocation-wide settings so SwiftPM dependency targets receive
// them too; putting them only on the App target leaves package autolinks active.
const swiftCompatibilitySettings = [
  'SWIFT_ENABLE_EXPLICIT_MODULES=NO',
  'OTHER_SWIFT_FLAGS=$(inherited) -Xfrontend -disable-autolink-framework -Xfrontend SwiftUICore',
];
run('xcodebuild', ['-jobs', '2', '-onlyUsePackageVersionsFromResolvedFile', '-project', 'ios/App/App.xcodeproj', '-scheme', 'App', '-configuration', 'Release', '-destination', 'generic/platform=iOS', '-archivePath', archive, '-derivedDataPath', derivedData, 'archive', ...swiftCompatibilitySettings, `DEVELOPMENT_TEAM=${env.IOS_TEAM_ID}`, 'CODE_SIGN_STYLE=Manual', `CODE_SIGN_IDENTITY=${env.IOS_SIGNING_CERTIFICATE}`, `ET_APP_PROVISIONING_PROFILE=${env.IOS_PROVISIONING_PROFILE_SPECIFIER}`, `OTHER_CODE_SIGN_FLAGS=--keychain ${env.IOS_KEYCHAIN_PATH}`, `CURRENT_PROJECT_VERSION=${env.IOS_BUILD_NUMBER}`, `MARKETING_VERSION=${version}`, 'APS_ENVIRONMENT=production', `LIVE_UPDATE_CHANNEL=${env.BUILD_CHANNEL}`, 'DEBUG_INFORMATION_FORMAT=dwarf-with-dsym']);
const app = join(archive, 'Products/Applications/App.app');
const archivedPlist = name => plist.parse(execFileSync('plutil', ['-convert', 'xml1', '-o', '-', join(app, name)], { encoding: 'utf8' }));
const info = archivedPlist('Info.plist');
if (info.CFBundleIdentifier !== bundleId || String(info.CFBundleVersion) !== env.IOS_BUILD_NUMBER || info.CFBundleShortVersionString !== version) throw Error('Archived app identity/version mismatch');
if (info.GADApplicationIdentifier !== env.ADMOB_IOS_APP_ID || !info.NSUserTrackingUsageDescription) throw Error('Archived ad/privacy configuration missing');
const firebase = archivedPlist('GoogleService-Info.plist');
const registration = plist.parse(readFileSync('ios/App/App/GoogleService-Info.plist', 'utf8'));
if (firebase.BUNDLE_ID !== bundleId || firebase.GOOGLE_APP_ID !== registration.GOOGLE_APP_ID || !firebase.GOOGLE_APP_ID ||
    info.FIREBASE_ANALYTICS_COLLECTION_ENABLED !== false ||
    ['ANALYTICS_STORAGE', 'AD_STORAGE', 'AD_USER_DATA', 'AD_PERSONALIZATION_SIGNALS']
      .some(key => info['GOOGLE_ANALYTICS_DEFAULT_ALLOW_' + key] !== false)) throw Error('Archived Firebase Analytics registration or initial consent gate is incorrect');
verifyPrivacyManifests(app, archivedPlist, plist.parse(readFileSync('ios/App/App/PrivacyInfo.xcprivacy', 'utf8')));
verifyArchivedFrameworks(app, info.MinimumOSVersion);
run('codesign', ['--verify', '--deep', '--strict', app]);
// Export uses the self-contained archive; release job-owned intermediates before packaging/upload.
rmSync(derivedData, { recursive: true });
mkdirSync('ios/build', { recursive: true });
writeFileSync('ios/build/archive-receipt.json', JSON.stringify({ bundleId, version, build: env.IOS_BUILD_NUMBER, channel: env.BUILD_CHANNEL, sha: env.GITHUB_SHA, minimumOS: info.MinimumOSVersion }, null, 2));
console.log(`Verified iOS archive ${version} (${env.IOS_BUILD_NUMBER}).`);
