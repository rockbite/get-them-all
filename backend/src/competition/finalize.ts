import type { PoolClient } from 'pg';
import { compareStanding } from './ordering.js';
import type { ServiceContext } from '../module.js';
import { transaction } from '../platform/db.js';
import type { CompetitionAwardHooks } from './hooks.js';
import { buildSnapshot, cacheSnapshot } from './standings.js';
import type { Snapshot } from './snapshot';

export async function finalizeBucket(ctx: ServiceContext, hooks: CompetitionAwardHooks, bucketId: string) {
  const snap = await transaction(ctx.db, tx => finalizeBucketTransaction(ctx, hooks, tx, bucketId), 'finalization');
  if (snap) await publishFinalizedBucket(ctx, snap);
}

export async function publishFinalizedBucket(ctx: ServiceContext, snap: Snapshot) {
  ctx.log.info({ bucketId: snap.bucketId, revision: snap.revision, size: snap.entries.length }, 'Finalized bucket');
  await cacheSnapshot(ctx, snap);
}

/** Caller must keep the bucket claim and its awards in this same transaction. */
export async function finalizeBucketTransaction(ctx: ServiceContext, hooks: CompetitionAwardHooks,
  tx: PoolClient, bucketId: string) {
  const finalizedAt = ctx.clock.now();
  const claim = await tx.query(
    `UPDATE buckets SET finalized_at=$2,revision=revision+1,finalize_error=NULL,finalize_retry_at=NULL
    WHERE id=$1 AND finalized_at IS NULL RETURNING occurrence_id`,
    [bucketId, finalizedAt]
  );
  if (!claim.rowCount) return null;
  const occurrenceId = claim.rows[0].occurrence_id;
  // Final places have not yet been written. Apply the live ordering exactly once.
  const { rows } = await tx.query(
    'SELECT player_id,score,score_revision FROM bucket_members WHERE bucket_id=$1',
    [bucketId]
  );
  const ordered = rows
    .map((m) => ({
      playerId: String(m.player_id),
      score: String(m.score),
      scoreRevision: Number(m.score_revision),
    }))
    .sort(compareStanding);
  const places = ordered.map(({ playerId, score }, i) => ({ playerId, score, place: i + 1 }));
  await tx.query(
    `UPDATE bucket_members m SET final_place=places.n FROM
    unnest($2::text[]) WITH ORDINALITY AS places(player_id,n)
    WHERE m.bucket_id=$1 AND m.player_id=places.player_id`,
    [bucketId, places.map((p) => p.playerId)]
  );
  await hooks.onBucketFinalized(tx, { occurrenceId, bucketId, finalizedAt, places });
  return buildSnapshot(tx, bucketId);
}
