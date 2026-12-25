import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const original = `#if canImport(FacebookCore)
            AppsFlyerLib.shared().enableFacebookDeferredApplinks(with: FBSDKAppLinkUtility.self)
            call.resolve(["res": "enabled"])
#else
            call.reject("Please install FBSDK First!")
#endif`;
const replacement = `// Resolve the optional Objective-C class without a SwiftPM build-order dependency.
            guard let appLinkUtility = NSClassFromString("FBSDKAppLinkUtility") else {
                call.reject("Please install FBSDK First!")
                return
            }
            AppsFlyerLib.shared().enableFacebookDeferredApplinks(with: appLinkUtility)
            call.resolve(["res": "enabled"])`;

// AppsFlyer 6.18.0 checks canImport but neither imports nor declares FacebookCore.
// Another plugin can make that check true depending on compile order. Resolve the
// optional class at runtime, as AppsFlyer's own Unity bridge does, and keep the
// explicit rejection when Facebook is absent. Remove when upstream fixes this.
export function patchAppsFlyerSource(source) {
  if (source.includes(replacement)) return source;
  if (!source.includes(original)) throw Error('AppsFlyer iOS compatibility patch no longer matches; review the upstream plugin');
  return source.replace(original, replacement);
}

export function prepareAppsFlyerIos(root = 'node_modules/appsflyer-capacitor-plugin') {
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  if (pkg.version !== '6.18.0') throw Error('Review AppsFlyer iOS compatibility patch before upgrading');
  const path = join(root, 'ios/Plugin/AppsFlyerPlugin.swift');
  const source = readFileSync(path, 'utf8');
  const patched = patchAppsFlyerSource(source);
  if (patched !== source) writeFileSync(path, patched);
}
