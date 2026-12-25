/** Public release approvals. No credentials or device-specific decisions belong here. */
export interface LiveUpdateRelease {
  bundleId: string;
  channel: 'dev' | 'prod';
  clientVersion: string;
  androidMin?: number;
  androidMax?: number;
  iosMin?: number;
  iosMax?: number;
  mandatory: boolean;
  rolloutPercentage: number;
  rolloutSeed: string;
  expiresAt: string;
}

export interface LiveUpdatePolicy {
  schemaVersion: 1;
  enabled: boolean;
  revision: string;
  releases: LiveUpdateRelease[];
}

export const DISABLED_LIVE_UPDATES: LiveUpdatePolicy = {
  schemaVersion: 1, enabled: false, revision: 'disabled', releases: [],
};

/** Shared strict parser: backend rejects bad configuration; clients deny bad approval. */
export function parseLiveUpdatePolicy(value: unknown): LiveUpdatePolicy {
  const body = record(value);
  if (body.schemaVersion !== 1 || typeof body.enabled !== 'boolean') fail('unsupported schema or enabled flag');
  const revision = text(body.revision);
  if (!Array.isArray(body.releases) || body.releases.length > 32) fail('releases must be an array of at most 32 records');
  const releases = body.releases.map(parseRelease);
  for (let i = 0; i < releases.length; i++) {
    for (const prior of releases.slice(0, i)) {
      const release = releases[i];
      if (prior.channel !== release.channel) continue;
      for (const platform of ['android', 'ios'] as const) {
        const min = release[`${platform}Min`], max = release[`${platform}Max`];
        const priorMin = prior[`${platform}Min`], priorMax = prior[`${platform}Max`];
        if (min !== undefined && max !== undefined && priorMin !== undefined && priorMax !== undefined && min <= priorMax && max >= priorMin)
          fail('overlapping release ranges');
      }
    }
  }
  return { schemaVersion: 1, enabled: body.enabled, revision, releases };
}

function parseRelease(value: unknown): LiveUpdateRelease {
  const body = record(value);
  const bundleId = text(body.bundleId), clientVersion = text(body.clientVersion);
  if (!/^[\w-]+$/.test(bundleId)) fail('invalid bundleId');
  if (!/^\d+\.\d{1,3}\.\d{1,3}$/.test(clientVersion)) fail('invalid clientVersion');
  if (body.channel !== 'dev' && body.channel !== 'prod') fail('invalid channel');
  if (typeof body.mandatory !== 'boolean') fail('invalid mandatory flag');
  if (!Number.isInteger(body.rolloutPercentage) || (body.rolloutPercentage as number) < 0 || (body.rolloutPercentage as number) > 100)
    fail('invalid rolloutPercentage');
  const expiresAt = text(body.expiresAt);
  if (!/Z$/.test(expiresAt) || !Number.isFinite(Date.parse(expiresAt))) fail('expiresAt must be UTC');
  const ranges: Partial<LiveUpdateRelease> = {};
  for (const platform of ['android', 'ios'] as const) {
    const min = body[`${platform}Min`], max = body[`${platform}Max`];
    if (min === undefined && max === undefined) continue;
    if (!Number.isSafeInteger(min) || !Number.isSafeInteger(max) || (min as number) < 1 || (max as number) > 9_999_999_999 || (min as number) > (max as number))
      fail(`invalid ${platform} range`);
    ranges[`${platform}Min`] = min as number;
    ranges[`${platform}Max`] = max as number;
  }
  if (ranges.androidMin === undefined && ranges.iosMin === undefined) fail('release has no platform');
  return { ...ranges, bundleId, clientVersion, channel: body.channel, mandatory: body.mandatory,
    rolloutPercentage: body.rolloutPercentage as number, rolloutSeed: text(body.rolloutSeed), expiresAt };
}

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail('expected an object');
  return value as Record<string, unknown>;
}
function text(value: unknown): string {
  if (typeof value !== 'string' || !value.trim() || value.length > 200) fail('expected nonempty text of at most 200 characters');
  return value.trim();
}
function fail(message: string): never { throw new Error(`Live update policy: ${message}`); }
