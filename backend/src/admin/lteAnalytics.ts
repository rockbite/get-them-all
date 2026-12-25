import { promisify } from 'node:util';
import { gzip, gunzip } from 'node:zlib';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { canonicalThreshold } from '../../../src/lte/content/canonicalThreshold';
import { occurrenceSelect, type OccurrenceRow } from '../calendar/window';
import type { ServiceContext } from '../module';
import { clientVersionPattern } from '../platform/clientVersion';
import { digest } from './auth';

const hourMs = 3_600_000;
const pageSize = 512;
const compress = promisify(gzip);
const decompress = promisify(gunzip);
const count = z.int().nonnegative();
const job = z.strictObject({
  id: z.string().regex(/^occ-[0-9]{4,}$/), start: count, end: count, checked: count,
});
const rosterRequest = job.extend({ cursor: z.string().regex(/^p-[a-z0-9]{3,32}$/).optional() });

function breakdown(key: RegExp) {
  return z.array(z.strictObject({
    key: z.string().regex(key), count: z.int().positive(), users: count,
    usd: z.number().nonnegative(), unpriced: count,
  }).refine(row => row.users <= row.count && row.unpriced <= row.count)).max(256)
    .refine(rows => new Set(rows.map(row => row.key)).size === rows.length);
}

// Counts are increments. A participant can be a first viewer at several placements
// but contributes only once to the event's viewer count.
const hourly = z.strictObject({
  hour: z.int().positive(), eligible: count, participants: count, matched: count, viewers: count, payers: count,
  ads: breakdown(/^event_[a-z0-9_]{1,64}$/),
  iap: breakdown(/^com\.rockbite\.getthemout\.lte_offer_[0-9]{1,8}$/),
});
const segment = z.strictObject({
  version: z.union([z.literal(''), z.string().regex(clientVersionPattern)]),
  geo: z.string().regex(/^(?:[A-Z]{2})?$/),
  hours: z.array(hourly).min(1),
  stages: z.array(count),
});
const snapshot = job.extend({ segments: z.array(segment) });
type Job = z.infer<typeof job>;
type Snapshot = z.infer<typeof snapshot>;
export type LteRun = Snapshot & { title: string; finalized: boolean };

function validUsers(rows: z.infer<typeof hourly>['ads'], totals: Map<string, number>, first: number, reached: number) {
  let newUsers = 0;
  for (const row of rows) {
    const users = (totals.get(row.key) ?? 0) + row.users;
    if (!users || users > reached) return false;
    totals.set(row.key, users);
    newUsers += row.users;
  }
  return first <= newUsers;
}

function validSnapshot(data: Snapshot, stageCount: number, memberCount: number) {
  const lastHour = Math.ceil((Math.min(data.checked, data.end) - data.start) / hourMs);
  const seen = new Set<string>();
  let total = 0;
  for (const part of data.segments) {
    const key = part.version + '/' + part.geo;
    if (seen.has(key)) return false;
    seen.add(key);
    const placementViewers = new Map<string, number>();
    const tierBuyers = new Map<string, number>();
    let previous = 0, eligible = 0, participants = 0, matched = 0, viewers = 0, payers = 0;
    for (const row of part.hours) {
      if (row.hour <= previous || row.hour > lastHour) return false;
      previous = row.hour;
      eligible += row.eligible;
      participants += row.participants;
      matched += row.matched;
      viewers += row.viewers;
      payers += row.payers;
      if (participants > eligible || matched > participants || viewers > matched || payers > matched) return false;
      if (!validUsers(row.ads, placementViewers, row.viewers, viewers) ||
          !validUsers(row.iap, tierBuyers, row.payers, payers)) return false;
    }
    // For finished runs, every entrant occupies exactly one highest-stage bin, including zero.
    if (part.stages.length || (data.checked >= data.end && participants)) {
      if (part.stages.length !== stageCount + 1 ||
          part.stages.reduce((n, value) => n + value, 0) !== participants) return false;
    }
    total += participants;
  }
  return total === memberCount;
}

// Include quiet runs even when participation is zero. Ignore empty sub-hour calendar tests.
async function calendar(ctx: ServiceContext, now: Date) {
  return (await ctx.db.query<OccurrenceRow>(occurrenceSelect + `
    WHERE o.state IN ('scheduled','active','ended','finalized') AND o.starts_at <= $1
      AND (o.ends_at > $1 OR o.ends_at - o.starts_at >= interval '1 hour'
        OR EXISTS (SELECT 1 FROM bucket_members m WHERE m.occurrence_id=o.id))
    ORDER BY o.starts_at,o.id`, [now])).rows;
}

async function thresholds(ctx: ServiceContext, run: OccurrenceRow) {
  const content = await ctx.content.load('balance', run.balance.id, run.balance.version);
  const { settings } = content.json as { settings: { milestoneThresholds: string[] } };
  return settings.milestoneThresholds.map(canonicalThreshold);
}

function snapshotKey(ctx: ServiceContext, run: OccurrenceRow) {
  return ctx.config.redisPrefix + 'admin:lte-analytics:' + [run.id, +run.startsAt, +run.endsAt].join(':');
}

export async function readLteAnalytics(ctx: ServiceContext): Promise<LteRun[]> {
  const runs = await calendar(ctx, ctx.clock.now());
  return Promise.all(runs.map(async run => {
    const [heading, stored] = await Promise.all([
      ctx.content.heading(run.skin),
      ctx.redis.hgetBuffer(snapshotKey(ctx, run), 'snapshot'),
    ]);
    const report: Snapshot = stored ? JSON.parse((await decompress(stored)).toString()) : {
      id: run.id, start: +run.startsAt, end: +run.endsAt, checked: 0, segments: [],
    };
    return { ...report, title: heading.name, finalized: run.state === 'finalized' };
  }));
}

async function currentWindow(ctx: ServiceContext, data: Job) {
  if (data.checked <= data.start || data.checked > +ctx.clock.now()) return null;
  const run = await ctx.calendar.occurrence(data.id);
  if (!run || run.state === 'cancelled' || +run.startsAt !== data.start || +run.endsAt !== data.end) return null;
  return run;
}

async function roster(ctx: ServiceContext, data: z.infer<typeof rosterRequest>) {
  // Registration and experiment reports can associate several devices with one
  // account. Discard shared identities, retaining the participant and their score.
  const { rows } = await ctx.db.query<{
    player_id: string; joined_at: Date; score: string; devices: string[];
  }>(`WITH page AS MATERIALIZED (
      SELECT m.player_id,m.joined_at,m.score,p.installation_id
      FROM bucket_members m JOIN players p ON p.id=m.player_id
      WHERE m.occurrence_id=$1 AND m.joined_at >= $2 AND m.joined_at < $3 AND m.player_id > $4
      ORDER BY m.player_id LIMIT $5
    ), candidates AS (
      SELECT player_id,installation_id AS device FROM page
      UNION SELECT d.player_id,d.user_id FROM page JOIN config_experiment_devices d USING(player_id)
    ), unshared AS (
      SELECT c.* FROM candidates c
      WHERE NOT EXISTS (SELECT 1 FROM players p WHERE p.installation_id=c.device AND p.id<>c.player_id)
        -- The identity index starts with experiment_id. Probe all experiment keys
        -- to detect cross-experiment sharing without hashing the entire device table per page.
        AND NOT EXISTS (SELECT 1 FROM config_experiment_devices d
          WHERE d.experiment_id = ANY(ARRAY(SELECT id FROM config_experiments))
            AND d.user_id=c.device AND d.player_id<>c.player_id)
    )
    SELECT m.player_id,m.joined_at,m.score,
      coalesce(array_agg(u.device::text ORDER BY u.device) FILTER (WHERE u.device IS NOT NULL),'{}') AS devices
    FROM page m LEFT JOIN unshared u USING(player_id)
    GROUP BY m.player_id,m.joined_at,m.score ORDER BY m.player_id`,
    [data.id, new Date(data.start), new Date(Math.min(data.end, data.checked)), data.cursor ?? '', pageSize]);
  return {
    members: rows.map(r => ({
      joined: +r.joined_at, score: r.score,
      devices: r.devices.map(id => digest(id).toString('hex').toUpperCase()),
    })),
    cursor: rows.length === pageSize ? rows.at(-1)!.player_id : null,
  };
}

/** Routes inherit the results bridge's bearer authentication and no-store policy. */
export function registerLteAnalytics(bridge: FastifyInstance, ctx: ServiceContext) {
  bridge.post('/lte-windows', async () => {
    const now = ctx.clock.now();
    const runs = (await calendar(ctx, now)).reverse();
    const last = await Promise.all(runs.map(run => ctx.redis.hget(snapshotKey(ctx, run), 'checked')));
    const due = runs.filter((run, index) => {
      const checked = Number(last[index]);
      if (+run.startsAt >= +now || checked >= +run.endsAt + 24 * hourMs) return false;
      return !checked || checked <= +now - 4 * 60_000;
    });
    return Promise.all(due.slice(0, 8).map(async run => ({
      id: run.id, start: +run.startsAt, end: +run.endsAt, checked: +now,
      minVersion: run.minClientVersion, thresholds: await thresholds(ctx, run),
    })));
  });
  bridge.post('/lte-roster', async (req, reply) => {
    const result = rosterRequest.safeParse(req.body);
    if (!result.success) return reply.code(400).send({ error: 'Invalid roster request' });
    if (!await currentWindow(ctx, result.data)) return reply.code(409).send({ error: 'Event window changed' });
    return roster(ctx, result.data);
  });
  bridge.post('/lte-analytics', { bodyLimit: 16 * 1024 * 1024 }, async (req, reply) => {
    const result = snapshot.safeParse(req.body);
    if (!result.success) return reply.code(400).send({ error: 'Invalid LTE analytics snapshot' });
    const data = result.data;
    const run = await currentWindow(ctx, data);
    if (!run) return reply.code(409).send({ error: 'Event window changed' });
    const { rows: [members] } = await ctx.db.query(
      'SELECT count(*)::int AS n FROM bucket_members WHERE occurrence_id=$1 AND joined_at >= $2 AND joined_at < $3',
      [data.id, run.startsAt, new Date(Math.min(data.end, data.checked))]);
    if (!validSnapshot(data, (await thresholds(ctx, run)).length, members.n))
      return reply.code(400).send({ error: 'Inconsistent LTE analytics snapshot' });

    // An in-flight refresh cannot replace a newer result. Edited live windows
    // expire automatically; completed runs stay cached for historical comparisons.
    const packed = await compress(JSON.stringify(data));
    await ctx.redis.eval(`
      local old = redis.call('HGET', KEYS[1], 'checked')
      if not old or tonumber(old) < tonumber(ARGV[1]) then
        redis.call('HSET', KEYS[1], 'checked', ARGV[1], 'snapshot', ARGV[2])
        if tonumber(ARGV[1]) < tonumber(ARGV[3]) then
          redis.call('EXPIRE', KEYS[1], 604800)
        else
          redis.call('PERSIST', KEYS[1])
        end
      end
      return 1`, 1, snapshotKey(ctx, run), data.checked, packed, data.end);
    return reply.code(204).send();
  });
}
