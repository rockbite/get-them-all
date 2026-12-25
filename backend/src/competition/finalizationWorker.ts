import type { ServiceContext } from '../module';
import { transaction } from '../platform/db';
import type { CompetitionAwardHooks } from './hooks';
import { finalizeBucketTransaction, publishFinalizedBucket } from './finalize';

// One in-flight transaction per sweep/pod; yield to other events and calendar work.
export const BUCKETS_PER_SWEEP = 32;

export async function processBucketFinalizations(ctx: ServiceContext, hooks: CompetitionAwardHooks, occurrenceId: string) {
  for (let processed = 0; processed < BUCKETS_PER_SWEEP; processed++) {
    const started = ctx.metrics ? performance.now() : 0;
    const result = await transaction(ctx.db, async tx => {
      // Same key as the legacy sweep's EXCLUSIVE session lock. New workers share
      // it, while old pods and the end boundary cannot overlap a bucket transaction.
      const { rows: [lock] } = await tx.query(
        'SELECT pg_try_advisory_xact_lock_shared(hashtext($1)) AS acquired', [occurrenceId]);
      if (!lock.acquired) return null;
      const now = ctx.clock.now();
      const { rows: [bucket] } = await tx.query<{ id: string }>(
        `SELECT b.id FROM buckets b JOIN occurrences o ON o.id=b.occurrence_id
         WHERE b.occurrence_id=$1 AND b.finalized_at IS NULL
           AND (b.finalize_retry_at IS NULL OR b.finalize_retry_at<=$2)
           AND o.state='ended' AND o.ends_at<=$3
         ORDER BY b.bucket_no LIMIT 1 FOR UPDATE OF b SKIP LOCKED`,
        [occurrenceId, now, new Date(+now - ctx.config.finalizeGraceS * 1000)]);
      if (!bucket) return null;

      // Keep the claim lock across rollback so another pod cannot race the retry
      // metadata. A process/connection crash rolls back the entire transaction.
      await tx.query('SAVEPOINT bucket_awards');
      try {
        const snapshot = await finalizeBucketTransaction(ctx, hooks, tx, bucket.id);
        return { ok: true as const, snapshot };
      } catch (error) {
        await tx.query('ROLLBACK TO SAVEPOINT bucket_awards');
        await tx.query(
          `UPDATE buckets SET finalize_attempts=finalize_attempts+1,finalize_error=$2,
           finalize_retry_at=$3::timestamptz+least(power(2,least(6,finalize_attempts+1)),60)*interval '1 second'
           WHERE id=$1`, [bucket.id, String(error), ctx.clock.now()]);
        return { ok: false as const, bucketId: bucket.id, error };
      }
    }, 'finalization');
    if (!result) return;
    ctx.metrics?.job('bucket_finalization', result.ok ? 'success' : 'failure', started);
    if (result.ok) {
      if (result.snapshot) await publishFinalizedBucket(ctx, result.snapshot);
    } else {
      ctx.log.error({ err: result.error, bucketId: result.bucketId }, 'Bucket finalization failed; retry scheduled');
    }
  }
}

/** Read committed state without SKIP LOCKED: busy and delayed buckets are unfinished too. */
export async function allBucketsFinalized(ctx: ServiceContext, occurrenceId: string) {
  const { rows: [row] } = await ctx.db.query<{ pending: boolean }>(
    'SELECT EXISTS(SELECT 1 FROM buckets WHERE occurrence_id=$1 AND finalized_at IS NULL) AS pending', [occurrenceId]);
  return !row.pending;
}
