interface NativeBuildThresholds { android: number; ios: number }
interface ClientStatusResponse {
  minimumVersion: NativeBuildThresholds; recommendedVersion?: NativeBuildThresholds;
  maintenance: { active: boolean; message?: string; until?: string };
}
export type ClientPlatform = 'android' | 'ios' | 'web';

export interface InstalledClient {
  readonly platform: ClientPlatform;
  /** The store binary's build code (Android versionCode, iOS CFBundleVersion); null on the web. */
  readonly nativeBuild: number | null;
}

export type BlockingVerdict =
  | { readonly kind: 'maintenance'; readonly message: string | null; readonly until: string | null }
  | { readonly kind: 'update-required'; readonly build: number; readonly minimum: number };

export type ClientStatusVerdict =
  | { readonly kind: 'ok' }
  | BlockingVerdict
  | { readonly kind: 'update-recommended'; readonly build: number; readonly recommended: number };

export const OK: ClientStatusVerdict = { kind: 'ok' };

export function isBlocking(verdict: ClientStatusVerdict): verdict is BlockingVerdict {
  return verdict.kind === 'maintenance' || verdict.kind === 'update-required';
}

/**
 * Maintenance applies everywhere. Version floors compare the native binary's build code, never the
 * web bundle version: a live update changes the bundle but cannot change the native shell.
 * The web build has no store binary, so only maintenance applies there.
 */
export function evaluateClientStatus(status: ClientStatusResponse, client: InstalledClient): ClientStatusVerdict {
  if (status.maintenance.active)
    return { kind: 'maintenance', message: status.maintenance.message ?? null, until: status.maintenance.until ?? null };
  if (client.platform === 'web' || client.nativeBuild === null) return OK;
  const build = client.nativeBuild;
  const minimum = status.minimumVersion[client.platform];
  if (build < minimum) return { kind: 'update-required', build, minimum };
  const recommended = status.recommendedVersion?.[client.platform];
  if (recommended !== undefined && build < recommended) return { kind: 'update-recommended', build, recommended };
  return OK;
}

/** Validates GET /client-status. Unknown fields are ignored so the server can add switches. */
export function parseClientStatus(value: unknown): ClientStatusResponse {
  const body = record(value, 'body');
  const maintenance = record(body.maintenance, 'maintenance');
  if (typeof maintenance.active !== 'boolean') throw contract('maintenance.active must be a boolean');
  const message = optionalString(maintenance.message, 'maintenance.message');
  const until = optionalString(maintenance.until, 'maintenance.until');
  if (until !== undefined && !Number.isFinite(Date.parse(until))) throw contract('maintenance.until must be an ISO time');
  return {
    maintenance: { active: maintenance.active, ...(message ? { message } : {}), ...(until ? { until } : {}) },
    minimumVersion: thresholds(body.minimumVersion, 'minimumVersion'),
    ...(body.recommendedVersion === undefined ? {} : { recommendedVersion: thresholds(body.recommendedVersion, 'recommendedVersion') }),
  };
}

/** Capacitor App.getInfo().build as a number; null when the binary reports something else. */
export function parseNativeBuild(raw: string | null | undefined): number | null {
  const text = raw?.trim() ?? '';
  return /^\d+$/.test(text) && Number.isSafeInteger(Number(text)) ? Number(text) : null;
}

function thresholds(value: unknown, path: string): NativeBuildThresholds {
  const body = record(value, path);
  return { android: buildCode(body.android, `${path}.android`), ios: buildCode(body.ios, `${path}.ios`) };
}

function buildCode(value: unknown, path: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) throw contract(`${path} must be a whole number of 0 or more`);
  return value;
}

function optionalString(value: unknown, path: string): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'string') throw contract(`${path} must be a string`);
  return value.trim() || undefined;
}

function record(value: unknown, path: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw contract(`${path} must be an object`);
  return value as Record<string, unknown>;
}

function contract(detail: string): Error {
  return new Error(`Client status contract violation: ${detail}.`);
}
