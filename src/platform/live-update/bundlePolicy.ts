import { nativeVersionCode } from '../../shared/constants';

/** What the client knows about the binary and the web bundle it is running. */
export interface InstalledApp {
  readonly platform: 'android' | 'ios';
  /** package.json version of the running web bundle (built-in or live update). */
  readonly clientVersion: string;
  /** Live-update band of the running client: bundles must stay inside it (see nativeCompatibilityBand). */
  readonly nativeBand: { readonly min: number; readonly max: number };
  /** Store binary version (Android versionName, iOS CFBundleShortVersionString). */
  readonly nativeVersionName: string;
  /** Store build number (Android versionCode, iOS CFBundleVersion). */
  readonly nativeBuild: string;
}

export interface LatestBundle {
  readonly bundleId: string | null;
  readonly customProperties?: Readonly<Record<string, string>>;
}

export type BundleSkipReason =
  | 'missing-client-version'
  | 'not-newer-than-binary'
  | 'older-than-running'
  | 'outside-native-band'
  | 'outside-build-range';

export type BundleVerdict =
  | { readonly kind: 'none' }
  | { readonly kind: 'skip'; readonly bundleId: string; readonly reason: BundleSkipReason; readonly detail: string }
  | { readonly kind: 'apply'; readonly bundleId: string; readonly clientVersion: string; readonly mandatory: boolean };

const SEMVER = /^\d+\.\d+\.\d+$/;

/** Compares numeric major.minor.patch versions; throws on anything else. */
export function compareVersions(a: string, b: string): number {
  if (!SEMVER.test(a) || !SEMVER.test(b)) throw new Error(`Cannot compare versions "${a}" and "${b}".`);
  const x = a.split('.').map(Number), y = b.split('.').map(Number);
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
}

/**
 * A store update overtook the active live update: the binary's own web bundle is at least as new,
 * so the downloaded bundle must be dropped. Only meaningful while a live-update bundle is active.
 */
export function isStaleAfterStoreUpdate(app: InstalledApp): boolean {
  return SEMVER.test(app.nativeVersionName) && compareVersions(app.nativeVersionName, app.clientVersion) >= 0;
}

/**
 * Client-side guard on top of Capawesome's own channel and build-number filters. A bundle is used
 * only when the upload script's metadata proves it targets this binary; anything else is skipped.
 */
export function evaluateBundle(latest: LatestBundle, currentBundleId: string | null, app: InstalledApp): BundleVerdict {
  const bundleId = latest.bundleId?.trim();
  if (!bundleId || bundleId === currentBundleId) return { kind: 'none' };
  const properties = latest.customProperties ?? {};
  const skip = (reason: BundleSkipReason, detail: string): BundleVerdict => ({ kind: 'skip', bundleId, reason, detail });

  const clientVersion = properties.clientVersion?.trim() ?? '';
  if (!SEMVER.test(clientVersion)) return skip('missing-client-version', `clientVersion "${clientVersion}"`);
  // Every live update bumps the patch version, so equal to the binary means older or identical code.
  if (SEMVER.test(app.nativeVersionName) && compareVersions(clientVersion, app.nativeVersionName) <= 0)
    return skip('not-newer-than-binary', `${clientVersion} <= binary ${app.nativeVersionName}`);
  if (compareVersions(clientVersion, app.clientVersion) < 0)
    return skip('older-than-running', `${clientVersion} < running ${app.clientVersion}`);
  const code = nativeVersionCode(clientVersion);
  if (code < app.nativeBand.min || code > app.nativeBand.max)
    return skip('outside-native-band', `${clientVersion} is outside ${app.nativeBand.min}-${app.nativeBand.max}`);

  const min = parseBuild(properties[`${app.platform}Min`]), max = parseBuild(properties[`${app.platform}Max`]);
  const build = parseBuild(app.nativeBuild);
  if (min === null || max === null || build === null || build < min || build > max)
    return skip('outside-build-range', `${app.platform} build ${app.nativeBuild} vs ${properties[`${app.platform}Min`]}-${properties[`${app.platform}Max`]}`);

  // Only an explicit "false" lets a bundle wait for the next launch; missing or odd values block startup.
  return { kind: 'apply', bundleId, clientVersion, mandatory: properties.mandatory !== 'false' };
}

function parseBuild(value: string | undefined): number | null {
  const text = value?.trim() ?? '';
  return /^[1-9]\d{0,9}$/.test(text) ? Number(text) : null;
}
