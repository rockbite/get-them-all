import { transaction } from '../platform/db.js';
import { compareScores, parseScore, type ScoreResponse } from '../../../src/lte/contract/competition.js';
import { canonicalThreshold } from '../../../src/lte/content/canonicalThreshold.js';
import type { ServiceContext } from '../module.js';
import { ApiError } from '../platform/errors.js';
import { openWindow } from './joinOccurrence.js';
import type { CompetitionAwardHooks } from './hooks.js';
import { cacheMember, readLeaderboard, readMember } from './leaderboardCache.js';

export async function reportScore(
  ctx: ServiceContext,
  hooks: CompetitionAwardHooks,
  ceilings: Map<string, number>,
  occurrenceId: string,
  playerId: string,
  score: string
): Promise<ScoreResponse> {
  parseScore(score);
  const result = await transaction(ctx.db, async (tx) => {
    const membership = await tx.query(
      'SELECT bucket_id,score FROM bucket_members WHERE occurrence_id=$1 AND player_id=$2',
      [occurrenceId, playerId]
    );
    if (!membership.rowCount) throw new ApiError(409, 'not_joined', 'Join this event first');
    const { bucket_id: bucketId, score: initial } = membership.rows[0];
    const unchanged = async () => ({
      vestedAwards: [],
      accepted: false,
      previousScore: initial,
    });
    if (compareScores(score, initial) <= 0) return unchanged();
    const w = await openWindow(ctx, tx, occurrenceId);
    let ceiling = ceilings.get(occurrenceId);
    if (ceiling === undefined) {
      const ref = w.occurrence.balance;
      const content = await ctx.content.load('balance', ref.id, ref.version, tx);
      const balance = content.json as { settings: { milestoneThresholds: string[] } };
      ceiling = canonicalThreshold(balance.settings.milestoneThresholds.at(-1)!).length + 30;
      ceilings.set(occurrenceId, ceiling);
    }
    if (score.length > ceiling) {
      ctx.log.warn({ occurrenceId, playerId, score }, 'Implausible score');
      throw new ApiError(422, 'implausible_score', 'Score exceeds the event ceiling');
    }
    // Match account deletion's player -> bucket -> membership order. KEY SHARE
    // allows ordinary cloud-save updates but fences deletion's FOR UPDATE lock,
    // including the award foreign-key checks later in this transaction.
    const player = await tx.query('SELECT id FROM players WHERE id=$1 AND deleted_at IS NULL FOR KEY SHARE', [playerId]);
    if (!player.rowCount) throw new ApiError(410, 'account_deleted', 'This account was deleted.');
    // Shared bucket locks let different players advance together, but still fence
    // finalization, joins, deletion and rank-dependent sword actions. Lock the
    // bucket BEFORE the member to preserve the ordering of those transactions.
    const concurrent = ctx.config.concurrentScores;
    const bucket = await tx.query('SELECT finalized_at FROM buckets WHERE id=$1 FOR ' + (concurrent ? 'SHARE' : 'UPDATE'), [bucketId]);
    if (bucket.rows[0].finalized_at) throw new ApiError(409, 'occurrence_closed', 'Bucket finalized');
    const current = await tx.query(
      'SELECT score FROM bucket_members WHERE occurrence_id=$1 AND player_id=$2 FOR UPDATE',
      [occurrenceId, playerId]
    );
    if (!current.rowCount) throw new ApiError(409, 'not_joined', 'Join this event first');
    const previousScore = current.rows[0].score;
    if (compareScores(score, previousScore) <= 0) return unchanged();
    if (!concurrent) await tx.query('UPDATE buckets SET revision=revision+1 WHERE id=$1', [bucketId]);
    await tx.query(
      `UPDATE bucket_members SET score=$3,score_revision=score_revision,
       score_updates=score_updates+$5,score_accepted_at=$4 WHERE occurrence_id=$1 AND player_id=$2`,
      [occurrenceId, playerId, score, w.now, concurrent ? 1 : 0]
    );
    const vestedAwards = await hooks.onScoreAccepted(tx, {
      occurrenceId,
      playerId,
      bucketId,
      previousScore,
      score,
      acceptedAt: w.now,
    });
    return { accepted: true, previousScore, vestedAwards };
  }, 'score');
  const { accepted, vestedAwards, previousScore } = result;
  ctx.metrics?.scoreReport(accepted ? 'accepted' : 'unchanged');
  // Read the watermark AFTER commit. Two concurrent transactions can each see
  // themselves as the next revision before either commits; publishing that value
  // would incorrectly claim a complete cache while omitting one player's update.
  const update = await readMember(ctx.db, occurrenceId, playerId);
  if (accepted) await cacheMember(ctx, update);
  const { place, member, bucketSize } = await readLeaderboard(ctx, update.bucketId, playerId, update.revision);
  if (accepted) {
    ctx.log.info(
      {
        occurrenceId,
        bucketId: update.bucketId,
        playerId,
        previousScore,
        score,
        revision: update.revision,
        acceptedAt: update.member.scoreAcceptedAt,
      },
      'Accepted event score'
    );
  }
  return {
    occurrenceId,
    bucketId: update.bucketId,
    result: accepted ? 'accepted' : 'unchanged',
    score: member.score,
    scoreAcceptedAt: member.scoreAcceptedAt,
    place,
    bucketSize,
    vestedAwards,
    serverTime: ctx.clock.now().toISOString(),
  };
}
