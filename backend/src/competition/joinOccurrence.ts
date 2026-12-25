import { recordPlayedSkin } from '../calendar/playableSkins';
import type { ContentRef } from '../../../src/lte/contract/calendar';
import { transaction } from '../platform/db.js';
import type { PoolClient } from 'pg';
import type { ServiceContext } from '../module.js';
import { ApiError } from '../platform/errors.js';
import { BUCKET_CAPACITY } from './constants.js';
import { defaultProfile, portraitIds } from '../../../src/lte/contract/publicProfile';
import { fillByJoinForecast, type ChooseBucket } from './fillPolicy.js';
import { cacheMember, readLeaderboard, readMember } from './leaderboardCache.js';

export async function openWindow(ctx: ServiceContext, tx: PoolClient, id: string) {
  const w = await ctx.calendar.checkWindow(tx, id);
  if (!w.open)
    throw new ApiError(w.code === 'occurrence_not_found' ? 404 : 409, w.code, 'Event window is closed');
  return w;
}
class LostBucketRace extends Error {}
export async function joinOccurrence(
  ctx: ServiceContext,
  occurrenceId: string,
  playerId: string,
  choose: ChooseBucket = fillByJoinForecast,
  playedSkin?: ContentRef
) {
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const result = await transaction(ctx.db, async (tx) => {
        // Serialize membership creation against deletion, including requests authenticated before it committed.
        const player = await tx.query('SELECT blocked, installation_id, public_profile FROM players WHERE id=$1 AND deleted_at IS NULL FOR SHARE',[playerId]);
        if (!player.rowCount) throw new ApiError(410,'account_deleted','This account was deleted.');
        if (player.rows[0].blocked) throw new ApiError(403,'player_blocked','Player access is blocked.');
        if ((await tx.query('SELECT 1 FROM support_disqualifications WHERE occurrence_id=$1 AND player_id=$2',
          [occurrenceId,playerId])).rowCount)
          throw new ApiError(409,'occurrence_closed','Event window is closed');
        const profile = player.rows[0].public_profile ?? defaultProfile(player.rows[0].installation_id);
        // Serialize only joins to this event. The next decision must see the previous
        // committed membership, including across API replicas and duplicate requests.
        await tx.query("SELECT pg_advisory_xact_lock(hashtextextended('event-join:' || $1, 0))", [occurrenceId]);
        const existing = await tx.query(
          `SELECT m.bucket_id,m.joined_at,o.ends_at FROM bucket_members m
          JOIN occurrences o ON o.id=m.occurrence_id WHERE m.occurrence_id=$1 AND m.player_id=$2`,
          [occurrenceId, playerId]
        );
        if (existing.rowCount) {
          if (playedSkin) {
            await openWindow(ctx, tx, occurrenceId);
            await recordPlayedSkin(tx, occurrenceId, playerId, playedSkin);
          }
          const row = existing.rows[0];
          return {
            created: false, profile,
            joinedAt: row.joined_at as Date,
            endsAt: row.ends_at as Date,
            update: await readMember(tx, occurrenceId, playerId),
          };
        }
        const w = await openWindow(ctx, tx, occurrenceId);
        const choice = await choose(tx, { occurrence: w.occurrence, playerId, now: w.now });
        let bucketId: string;
        if (choice.kind === 'new') {
          const { rows } = await tx.query(
            'SELECT COALESCE(MAX(bucket_no),0)+1 AS n FROM buckets WHERE occurrence_id=$1',
            [occurrenceId]
          );
          const no = rows[0].n;
          bucketId = occurrenceId + '/b-' + String(no).padStart(4, '0');
          await tx.query(
            'INSERT INTO buckets(id,occurrence_id,bucket_no,capacity,created_at) VALUES($1,$2,$3,$4,$5)',
            [bucketId, occurrenceId, no, BUCKET_CAPACITY, w.now]
          );
        } else bucketId = choice.bucketId;
        const reserved = await tx.query(
          `UPDATE buckets SET member_count=member_count+1, capacity=GREATEST(capacity,member_count+1), revision=revision+1
          WHERE id=$1 AND occurrence_id=$2
          AND finalized_at IS NULL RETURNING member_count,revision`,
          [bucketId, occurrenceId]
        );
        if (!reserved.rowCount) throw new LostBucketRace();
        const { member_count: slot, revision } = reserved.rows[0];
        await tx.query(
          `INSERT INTO bucket_members(occurrence_id,player_id,bucket_id,slot_no,display_name,avatar_seed,joined_at,score_revision)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,
          [
            occurrenceId,
            playerId,
            bucketId,
            slot,
            profile.name,
            portraitIds.indexOf(profile.avatar),
            w.now,
            revision,
          ]
        );
        if (playedSkin) await recordPlayedSkin(tx, occurrenceId, playerId, playedSkin);
        return {
          created: true, profile,
          joinedAt: w.now,
          endsAt: w.occurrence.endsAt,
          update: await readMember(tx, occurrenceId, playerId),
        };
      }, 'event_join');
      const { update, created } = result;
      if (created) {
        ctx.log.info({ occurrenceId, playerId, bucketId: update.bucketId, slot: update.member.slot }, 'Joined event');
        await cacheMember(ctx, update);
      }
      const { place, member, bucketSize, capacity } = await readLeaderboard(ctx, update.bucketId, playerId, update.revision);
      return {
        occurrenceId,
        bucketId: update.bucketId,
        created,
        slot: member.slot,
        displayName: result.profile.name,
        avatar: result.profile.avatar,
        avatarSeed: portraitIds.indexOf(result.profile.avatar),
        joinedAt: result.joinedAt.toISOString(),
        score: member.score,
        place,
        bucketSize,
        capacity,
        endsAt: result.endsAt.toISOString(),
        serverTime: ctx.clock.now().toISOString(),
      };
    } catch (err) {
      const sql = err as { code?: string; constraint?: string };
      if (
        err instanceof LostBucketRace ||
        sql.code === '40P01' ||
        (sql.code === '23505' &&
          ['buckets_pkey', 'buckets_no', 'bucket_members_pkey'].includes(sql.constraint ?? ''))
      )
        continue;
      throw err;
    }
  }
  throw new ApiError(503, 'unavailable', 'Please retry joining');
}
