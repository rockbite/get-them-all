import type { FastifyInstance } from 'fastify';
import type { ServiceContext, MembershipReader } from '../module.js';
import { registerSwordHolder } from './swordHolder';
import { rateLimit } from '../platform/rateLimit.js';
import { ApiError } from '../platform/errors.js';
import { SCORE_PATTERN, parseScore } from '../../../src/lte/contract/competition.js';
import { requestedSkin } from '../calendar/playableSkins';
import { joinOccurrence } from './joinOccurrence.js';
import { reportScore } from './reportScore.js';
import { standings } from './standings.js';
import { finalizeBucket } from './finalize.js';
import { allBucketsFinalized, processBucketFinalizations } from './finalizationWorker';
import type { CompetitionAwardHooks } from './hooks.js';
type Params = { occurrenceId: string };
const path = '/occurrences/:occurrenceId/';
export function registerCompetition(
  v1: FastifyInstance,
  ctx: ServiceContext,
  hooks: CompetitionAwardHooks
): { membership: MembershipReader } {
  registerSwordHolder(v1, ctx);
  const ceilings = new Map<string, number>();
  v1.post<{ Params: Params }>(path + 'join', (req) =>
    joinOccurrence(ctx, req.params.occurrenceId, req.player.id, undefined, requestedSkin(req.body))
  );
  v1.put<{ Params: Params; Body: { score: unknown } }>(
    path + 'score',
    {
      bodyLimit: 1024,
      // Validate before Fastify's schema coercion can turn a JSON number into digits.
      preValidation: async (req) => {
        try {
          parseScore(req.body?.score);
        } catch {
          throw new ApiError(400, 'bad_request', 'Invalid score');
        }
      },
      schema: {
        body: {
          type: 'object',
          required: ['score'],
          properties: { score: { type: 'string', pattern: SCORE_PATTERN } },
        },
      },
    },
    async (req) => {
      await rateLimit(ctx, 'score:' + req.player.id, 4, 10);
      return reportScore(
        ctx,
        hooks,
        ceilings,
        req.params.occurrenceId,
        req.player.id,
        parseScore(req.body.score)
      );
    }
  );
  v1.get<{ Params: Params; Querystring: { top?: number; around?: number } }>(
    path + 'standings',
    {
      schema: {
        querystring: {
          type: 'object',
          properties: {
            top: { type: 'integer', minimum: 0, maximum: 200 },
            around: { type: 'integer', minimum: 0, maximum: 100 },
          },
        },
      },
    },
    (req) =>
      standings(ctx, req.params.occurrenceId, req.player.id, req.query.top ?? 10, req.query.around ?? 3)
  );
  if (ctx.config.sharedBucketFinalization) {
    ctx.calendar.onFinalizing('competition', id => processBucketFinalizations(ctx, hooks, id));
  }
  ctx.calendar.onEnded('competition', async (occurrence) => {
    if (ctx.config.sharedBucketFinalization) return allBucketsFinalized(ctx, occurrence.id);
    const buckets = await ctx.db.query(
      'SELECT id FROM buckets WHERE occurrence_id=$1 AND finalized_at IS NULL ORDER BY bucket_no',
      [occurrence.id]
    );
    let first: unknown;
    for (const row of buckets.rows) {
      const started = ctx.metrics ? performance.now() : 0;
      try {
        await finalizeBucket(ctx, hooks, row.id);
        ctx.metrics?.job('bucket_finalization', 'success', started);
      } catch (err) {
        ctx.metrics?.job('bucket_finalization', 'failure', started);
        ctx.log.error({ err, bucketId: row.id }, 'Bucket finalization failed');
        first ??= err;
      }
    }
    if (first) throw first;
  });
  return {
    membership: {
      async joinedOccurrenceIds(playerId, limit) {
        return (
          await ctx.db.query(
            'SELECT occurrence_id FROM bucket_members WHERE player_id=$1 ORDER BY joined_at DESC LIMIT $2',
            [playerId, limit]
          )
        ).rows.map((row) => row.occurrence_id);
      },
      async joinedCount(id) {
        return Number(
          (
            await ctx.db.query(
              'SELECT COALESCE(SUM(member_count),0) AS n FROM buckets WHERE occurrence_id=$1',
              [id]
            )
          ).rows[0].n
        );
      },
    },
  };
}
