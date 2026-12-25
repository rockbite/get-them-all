import { portraitIds, type PublicProfile } from '../../../src/lte/contract/publicProfile';
import { displayedProfile } from '../players/displayedProfile.js';
import type { Queryable, ServiceContext } from '../module.js';
import { ApiError } from '../platform/errors.js';
import type { Member } from './snapshot.js';
import { readLeaderboard } from './leaderboardCache.js';
export { buildSnapshot, ownPlace } from './snapshot.js';
export { cacheSnapshot } from './leaderboardCache.js';

export async function standingProfiles(db:Queryable,ids:string[]) {
  const { rows } = await db.query<{
    id: string; installation_id: string; public_profile: PublicProfile | null; detected_country: string | null;
  }>('SELECT id, installation_id, public_profile, detected_country FROM players WHERE id=ANY($1::text[]) AND deleted_at IS NULL', [ids]);
  return new Map(rows.map(row => [row.id, displayedProfile(row, row.installation_id)]));
}
export function standingRow(m:Member, place:number, profile:PublicProfile) {
  return {place,slot:m.slot,displayName:profile.name,avatar:profile.avatar,country:profile.country,
    avatarSeed:portraitIds.indexOf(profile.avatar),score:m.score};
}

export async function standings(
  ctx: ServiceContext,
  occurrenceId: string,
  playerId: string,
  top: number,
  around: number
) {
  const occurrence = await ctx.calendar.occurrence(occurrenceId);
  if (!occurrence) throw new ApiError(404, 'occurrence_not_found', 'Unknown occurrence');
  // Validate the cache revision against durable metadata, including deletions and missed writes.
  const membership = await ctx.db.query(
    `SELECT b.id,competition_revision(b) AS revision FROM bucket_members m JOIN buckets b ON b.id=m.bucket_id
     WHERE m.occurrence_id=$1 AND m.player_id=$2`, [occurrenceId, playerId]);
  if (!membership.rowCount) throw new ApiError(409, 'not_joined', 'Join this event first');
  const bucketId = String(membership.rows[0].id);
  const view = await readLeaderboard(ctx, bucketId, playerId, Number(membership.rows[0].revision), top, around);
  const { place, member, bucketSize, visible } = view;
  // Rank snapshots are cached. Resolve just the visible players' current identities on every read.
  const profiles = await standingProfiles(ctx.db,visible.map(entry=>entry.m.playerId));
  if (!profiles.has(playerId)) throw new ApiError(410, 'account_deleted', 'This account was deleted.');
  const row = (m: Member, place:number) => standingRow(m, place, profiles.get(m.playerId)!);
  const now = ctx.clock.now();
  return {
    occurrenceId,
    bucketId,
    phase: view.final ? 'final' : now >= occurrence.endsAt ? 'closing' : 'live',
    revision: view.revision,
    bucketSize,
    capacity: view.capacity,
    endsAt: occurrence.endsAt.toISOString(),
    serverTime: now.toISOString(),
    self: { ...row(member, place), introduced: profiles.get(playerId)!.introduced, scoreAcceptedAt: member.scoreAcceptedAt },
    entries: visible.filter(({m}) => profiles.has(m.playerId)).map(({m, place}) => ({ ...row(m, place), self: m.playerId === playerId })),
  };
}
