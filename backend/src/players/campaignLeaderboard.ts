import { weeklyCampaignRanks } from './weeklyCampaignRanks';
import { ranked, readCampaignRanks, type Position } from './campaignRankIndex';
import { createHash } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { validCountry } from '../../../src/shared/countries';
import { campaignPageSize, campaignRankLimit, globalRankUnlockCity, type CampaignStanding } from '../../../src/shared/campaignLeaderboard';
import type { ServiceContext } from '../module';
import { ApiError } from '../platform/errors';
import { databaseQuery } from '../monitoring/database';

const report = z.object({
  location: z.number().int().min(0).max(999999999),
  levelIndex: z.number().int().min(0).max(6),
  stations: z.array(z.number().int().min(0).max(250)).min(1).max(10),
  revision: z.number().int().nonnegative(),
  country: z.string().refine(validCountry).optional(),
});
const paging = z.object({
  tab: z.enum(['location','join','global']).optional(),
  offset: z.coerce.number().int().min(0).max(campaignRankLimit - 1).default(0),
  limit: z.coerce.number().int().min(1).max(campaignRankLimit).default(campaignPageSize),
  snapshot: z.string().regex(/^[a-f0-9]{32}$/).optional(),
});
const snapshotId = (rows: Position[]) => createHash('sha256').update(JSON.stringify(rows)).digest('hex').slice(0, 32);

export function registerCampaignLeaderboard(api: FastifyInstance, ctx: ServiceContext) {
  api.put('/account/campaign-progress', async req => {
    const parsed = report.safeParse(req.body);
    if (!parsed.success) throw new ApiError(400, 'bad_request', 'Invalid campaign progress.');
    const { location, levelIndex, stations, revision, country } = parsed.data;
    const args = [req.player.id, { location, levelIndex, run: { stations } }, country, revision];
    // Backup writes can already have advanced this score. Avoid locking or rewriting
    // the player for a valid no-op, while keeping reset and eligibility checks.
    const eligible = 'id=$1 AND value IS NOT NULL AND reset_revision <= $4 AND NOT blocked AND deleted_at IS NULL';
    const needsWrite = '(campaign_score IS NULL OR campaign_score < value OR (detected_country IS NULL AND $3::text IS NOT NULL))';
    const score = 'WITH score AS (SELECT campaign_rank_score($2::jsonb) AS value)';
    const result = await databaseQuery<{ decision: 'updated' | 'skipped' | 'recheck' }>(ctx.db, 'campaign',
      `${score}, changed AS (
         UPDATE players SET campaign_score=greatest(value,campaign_score), detected_country=coalesce(detected_country,$3)
         FROM score WHERE ${eligible} AND ${needsWrite}
         RETURNING id
       )
       SELECT CASE WHEN EXISTS (SELECT 1 FROM changed) THEN 'updated'
                   WHEN ${needsWrite} THEN 'recheck' ELSE 'skipped' END AS decision
       FROM players,score WHERE ${eligible}`, args);
    let decision: 'updated' | 'skipped' | 'recheck' | undefined = result.rows[0]?.decision;
    // At READ COMMITTED a competing update may have satisfied the request or
    // reset the account while our UPDATE waited. Only this race needs a fresh snapshot.
    if (decision === 'recheck') {
      const current = await databaseQuery(ctx.db, 'campaign',
        `${score} SELECT 1 FROM players,score WHERE ${eligible} AND NOT ${needsWrite}`, args);
      decision = current.rowCount ? 'skipped' : undefined;
    }
    ctx.metrics?.campaignReport(decision ?? 'rejected');
    if (!decision) throw new ApiError(409, 'progress_rejected', 'Check campaign progress and account revision.');
    return { saved: true };
  });

  api.get('/account/campaign-leaderboard', async req => {
    const parsed = paging.safeParse(req.query);
    if (!parsed.success) throw new ApiError(400, 'bad_request', 'Invalid leaderboard page.');
    const { tab, offset, limit, snapshot } = parsed.data;
    if (tab === 'location' || tab === 'join') return weeklyCampaignRanks(ctx, req.player.id, tab);
    // Older clients omit tab and have only the original worldwide board from level 3.
    if (tab === 'global') {
      // campaign_rank_score packs seven venues per city and reserves four digits for station ranks.
      const access = await ctx.db.query(
        `SELECT 1 FROM players WHERE id=$1 AND NOT blocked AND deleted_at IS NULL
         AND 1 + (campaign_score / 10000 - 1) / 7 >= $2`, [req.player.id, globalRankUnlockCity]);
      if (!access.rowCount) throw new ApiError(403, 'global_leaderboard_locked', 'Unlocks at Location 3');
    }
    if (offset && !snapshot) throw new ApiError(400, 'bad_request', 'Missing leaderboard snapshot.');
    const epoch = (await ctx.db.query('SELECT generation FROM campaign_moderation_epoch')).rows[0].generation;
    const key = ctx.config.redisPrefix + 'campaign:top:v3:' + (epoch === '0' ? '' : epoch + ':');
    let positions: Position[] | undefined;
    if (snapshot) {
      const cached = await ctx.redis.get(key + snapshot).catch(() => null);
      if (cached) positions = JSON.parse(cached);
    }
    // One consistent opening view, including exact self rank beyond the public list.
    // Subsequent pages share the bounded, content-addressed Redis snapshot.
    let nearby: (Position & { place: number })[] = [];
    let own: (Position & { place: number }) | undefined;
    if (!positions || !offset) {
      const result = await readCampaignRanks(ctx, req.player.id);
      positions = result.leaders;
      own = result.self;
      nearby = result.nearby;
    }
    const token = snapshotId(positions);
    if (snapshot && snapshot !== token) throw new ApiError(409, 'standings_changed', 'Reopen standings.');
    if (!offset) await ctx.redis.set(key + token, JSON.stringify(positions), 'EX', 300).catch(() => {});
    const slice = positions.slice(offset, offset + limit);
    const ids = slice.map(p => p.id);
    if (own) ids.push(own.id);
    ids.push(...nearby.map(p => p.id));
    // Resolve identities on each read so profile edits and account removals apply to cached positions.
    const profiles = await ctx.db.query(
      `SELECT id,public_profile,detected_country FROM players WHERE id=ANY($1) AND ${ranked}`, [ids]);
    const people = new Map(profiles.rows.map(p => [p.id, p]));
    function entry(position: Position, place: number): CampaignStanding[] {
      const p = people.get(position.id);
      if (!p) return [];
      const profile = p.public_profile;
      return [{ ...position, place, name: profile.name, avatar: profile.avatar, country: profile.country ?? p.detected_country ?? undefined }];
    }
    return {
      entries: slice.flatMap((p, i) => entry(p, offset + i + 1)),
      nearby: nearby.flatMap(p => entry(p, p.place)),
      self: own && entry(own, own.place)[0], snapshot: token,
      next: offset + limit < positions.length ? offset + limit : null,
    };
  });
}
