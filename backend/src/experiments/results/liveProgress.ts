import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { ServiceContext } from '../../module';
import { ambiguousDevices, rosterDevices } from './roster';

const target = z.object({ id: z.int().positive(), checked: z.int().positive() });
const group = z.object({
  name: z.string(), enrolled: z.int().nonnegative(), started: z.int().nonnegative(), reached: z.int().nonnegative(),
}).refine(g => g.started <= g.enrolled && g.reached <= g.enrolled);
const snapshot = target.extend({ groups: z.array(group).min(1).max(8) });
export type LiveProgress = z.infer<typeof snapshot>;
const key = (ctx: ServiceContext, id: number) => ctx.config.redisPrefix + 'experiment:live-levels:' + id;

export async function readLiveProgress(ctx: ServiceContext, id: number): Promise<LiveProgress | null> {
  const value = await ctx.redis.get(key(ctx, id));
  return value ? JSON.parse(value) : null;
}

export function registerLiveProgress(bridge: FastifyInstance, ctx: ServiceContext) {
  bridge.post('/live-experiments', async () => {
    const checked = +ctx.clock.now();
    const { rows } = await ctx.db.query(
      'SELECT id,started_at,groups FROM config_experiments WHERE started_at <= $1 AND stopped_at IS NULL ORDER BY id',
      [new Date(checked)]);
    return rows.map(r => ({ id: r.id, start: +r.started_at, checked, groups: r.groups.map((g: { name: string }) => g.name) }));
  });
  bridge.post('/live-roster', async (req, reply) => {
    const input = target.extend({ after: z.string().max(256) }).safeParse(req.body);
    if (!input.success) return reply.code(400).send();
    const { id, checked, after } = input.data;
    const { rows } = await ctx.db.query(
      `WITH page AS MATERIALIZED (
         SELECT m.player_id,m.assigned_at,m.group_name,p.installation_id FROM config_enrollments m
         JOIN players p ON p.id=m.player_id WHERE experiment_id=$1 AND m.assigned_at <= $2 AND m.player_id > $3
         ORDER BY m.player_id LIMIT 512)
       ${rosterDevices} ORDER BY player_id`, [id, new Date(checked), after]);
    return { members: rows.map(r => ({ group: r.group_name, at: Math.ceil(Number(r.ms)),
      devices: ambiguousDevices(r.devices, r.reported) ? [] : r.devices })),
      next: rows.length === 512 ? rows.at(-1)!.player_id : null };
  });
  bridge.post('/live-progress', async (req, reply) => {
    const input = snapshot.safeParse(req.body);
    if (!input.success || input.data.checked > +ctx.clock.now()) return reply.code(400).send();
    const data = input.data;
    const { rows: [experiment] } = await ctx.db.query(
      'SELECT groups FROM config_experiments WHERE id=$1 AND started_at <= $2 AND stopped_at IS NULL',
      [data.id, new Date(data.checked)]);
    if (!experiment || JSON.stringify(experiment.groups.map((g: { name: string }) => g.name)) !==
        JSON.stringify(data.groups.map(g => g.name))) return reply.code(409).send();
    // Publish only complete snapshots and preserve the newest on overlapping runs.
    await ctx.redis.eval(`local old=redis.call('GET',KEYS[1])
      if not old or cjson.decode(old).checked < tonumber(ARGV[1]) then
        redis.call('SET',KEYS[1],ARGV[2],'EX',604800)
      end`, 1, key(ctx, data.id), data.checked, JSON.stringify(data));
    return reply.code(204).send();
  });
}
