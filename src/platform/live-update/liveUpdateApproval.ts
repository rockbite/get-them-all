import { parseLiveUpdatePolicy, type LiveUpdateRelease } from './live-update-policy';
import { evaluateClientStatus, isBlocking, parseClientStatus, parseNativeBuild } from '../client-status/clientStatusPolicy';
import { evaluateBundle, type InstalledApp } from './bundlePolicy';
import type { LatestBundleInfo } from './LiveUpdatePort';

export function approvedRelease(body: unknown, app: InstalledApp, current: string | null, channel: string | null,
  next: string | null, blocked: readonly string[], installationId: string, now: number): LiveUpdateRelease | null {
  const status = parseClientStatus(body);
  const nativeBuild = parseNativeBuild(app.nativeBuild);
  if (nativeBuild === null || isBlocking(evaluateClientStatus(status, { platform: app.platform, nativeBuild }))) return null;
  const raw = (body as Record<string, unknown>).liveUpdate;
  if (raw === undefined) return null;
  const policy = parseLiveUpdatePolicy(raw);
  if (!policy.enabled || !installationId) return null;
  return policy.releases.find(release => release.channel === channel && Date.parse(release.expiresAt) > now
    && release.bundleId !== next && !blocked.includes(release.bundleId)
    && rolloutBucket(installationId, release.rolloutSeed) < release.rolloutPercentage
    && evaluateBundle({ bundleId: release.bundleId, customProperties: releaseProperties(release) }, current, app).kind === 'apply') ?? null;
}

/** Stable installation selection before any provider contact, independent of account sign-in. */
export function rolloutBucket(installationId: string, seed: string): number {
  let hash = 2166136261;
  for (const character of `${seed}:${installationId}`) hash = Math.imul(hash ^ character.charCodeAt(0), 16777619);
  return (hash >>> 0) / 0x100000000 * 100;
}

export function releaseProperties(release: LiveUpdateRelease): Record<string, string> {
  const properties: Record<string, string> = { clientVersion: release.clientVersion, mandatory: String(release.mandatory), channel: release.channel };
  for (const key of ['androidMin', 'androidMax', 'iosMin', 'iosMax'] as const)
    if (release[key] !== undefined) properties[key] = String(release[key]);
  return properties;
}

export function matchesApproval(latest: LatestBundleInfo, release: LiveUpdateRelease): boolean {
  if (latest.bundleId !== release.bundleId) return false;
  const actual = latest.customProperties ?? {};
  const expected = releaseProperties(release);
  return ['clientVersion', 'mandatory', 'channel', 'androidMin', 'androidMax', 'iosMin', 'iosMax']
    .every(key => actual[key] === expected[key]);
}
