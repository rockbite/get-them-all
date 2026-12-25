import identity from '../../config/app.json';
import pkg from '../../package.json';

export const PACKAGE_ID = identity.appId;
export const CLIENT_VERSION = pkg.version;
export const STORAGE_PREFIX = 'get-them-out';
export const stagingBuild = import.meta.env?.VITE_DEPLOY_ENV === 'staging' ||
  import.meta.env?.VITE_BUILD_CHANNEL === 'dev' || import.meta.env?.VITE_DEBUG === 'true';
// Existing installs (including older debug builds) used production. Never adopt those records in staging.
export const ACCOUNT_PREFIX = stagingBuild ? STORAGE_PREFIX + ':staging' : STORAGE_PREFIX;

const SEMVER = /^(\d+)\.(\d{1,3})\.(\d{1,3})$/;

/** Android versionCode for `major.minor.patch`: 1.2.34 becomes 1002034. */
export function nativeVersionCode(version: string): number {
  const match = SEMVER.exec(version);
  if (!match) throw new Error(`Client version "${version}" must be major.minor.patch with minor and patch below 1000.`);
  return Number(match[1]) * 1_000_000 + Number(match[2]) * 1_000 + Number(match[3]);
}

/** Native builds sharing major.minor accept the same live-update bundles: 1.2.34 maps to 1002000-1002999. */
export function nativeCompatibilityBand(version: string): { readonly min: number; readonly max: number } {
  const min = Math.floor(nativeVersionCode(version) / 1_000) * 1_000;
  return { min, max: min + 999 };
}
