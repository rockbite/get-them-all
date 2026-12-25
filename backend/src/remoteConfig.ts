import { configDelivery, recordExperimentReports } from './experiments/delivery';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { ServiceContext } from './module';
import { ApiError } from './platform/errors';
import {
  assignRemoteConfig,
  REMOTE_CONFIG_KEY,
  type RemoteConfigEntry,
} from '../../src/lte/contract/remoteConfig';

const report = z.object({
  playerId: z.string(),
  userId: z.uuid(),
  items: z
    .array(
      z.object({
        key: z.string().regex(REMOTE_CONFIG_KEY),
        test: z.number().int().positive(),
        used: z.boolean(),
      }),
    )
    .min(1)
    .max(100),
});

export function registerPlayerConfig(api: FastifyInstance, ctx: ServiceContext) {
  const deliver = configDelivery(ctx.db);
  api.get<{ Querystring: { objects?: string; strings?: string; mutationBase?: string; mutationProtocol?: string } }>('/remote-config', async req =>
    deliver(req.player, String(req.headers['x-client-version']), req.query.objects === '1', req.query.strings === '1',
      req.query.mutationProtocol === '1' ? req.query.mutationBase : undefined));
  api.post('/remote-config/exposures', async (req) => {
    const parsed = report.safeParse(req.body);
    if (!parsed.success) throw new ApiError(400, 'bad_request', 'Invalid experiment report.');
    const { playerId, userId, items } = parsed.data;
    if (playerId !== req.player.id)
      throw new ApiError(409, 'account_changed', 'The experiment belongs to another player.');
    const configs = await ctx.db.query<RemoteConfigEntry>(
      'SELECT * FROM remote_config WHERE key=ANY($1::text[])',
      [items.map((x) => x.key)],
    );
    const assigned = [];
    for (const cfg of configs.rows) {
      const matching = items.filter((item) => item.key === cfg.key && item.test === cfg.test);
      if (!matching.length) continue;
      const { group } = assignRemoteConfig(cfg, playerId);
      if (group)
        assigned.push({
          key: cfg.key,
          test: cfg.test,
          group_name: group,
          used: matching.some((item) => item.used),
        });
    }
    await recordExperimentReports(ctx.db, playerId, userId, items);
    if (assigned.length) await ctx.db.query(
      `WITH owner AS (SELECT id FROM players WHERE id=$1 AND deleted_at IS NULL FOR SHARE)
       INSERT INTO remote_config_members(key,test,player_id,user_id,group_name,first_used_at)
       SELECT x.key,x.test,owner.id,$2,x.group_name,CASE WHEN x.used THEN now() END
       FROM owner CROSS JOIN jsonb_to_recordset($3::jsonb) AS x(key text,test int,group_name text,used boolean)
       ON CONFLICT (key,test,player_id,user_id) DO UPDATE SET first_used_at=excluded.first_used_at
       WHERE remote_config_members.first_used_at IS NULL AND excluded.first_used_at IS NOT NULL`,
      [playerId, userId, JSON.stringify(assigned)],
    );
    return { ok: true };
  });
}
