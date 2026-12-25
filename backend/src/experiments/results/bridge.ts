import { claimPlanningBaseline, commitPlanningBaseline } from './planningHistory';
import { registerLiveProgress } from './liveProgress';
import { ambiguousDevices, rosterDevices } from './roster';
import { registerDailyStatisticsPublisher } from '../../admin/dailyStatistics';
import { registerEventSales } from '../../admin/eventSales';
import { registerLteAnalytics } from '../../admin/lteAnalytics';
import { legacyRoster } from './legacy';
import { randomUUID, timingSafeEqual } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { ServiceContext } from '../../module';
import { transaction } from '../../platform/db';
import { digest } from '../../admin/auth';
import { describe, GRACE_HOURS, HOUR, LOOK_HOURS, PREVIEW_HOURS } from './goals';
import { combine, momentSchema, type Summary } from './statistics';

const pageSize = 512;
const batch = z
  .object({ lease: z.uuid(), summary: z.array(z.array(momentSchema).min(1).max(32)).min(1).max(8) })
  .strict();

export function registerResultsBridge(app: FastifyInstance, ctx: ServiceContext) {
  app.register(
    async (bridge) => {
      bridge.addHook('onRequest', async (req, reply) => {
        reply.header('Cache-Control', 'no-store');
        const key = /^Bearer ([A-Za-z0-9_-]{43,128})$/.exec(req.headers.authorization ?? '')?.[1];
        const expected = ctx.config.experimentWorkerDigest;
        if (!expected || !key || !timingSafeEqual(digest(key), Buffer.from(expected, 'hex')))
          return reply.code(401).send({ error: 'Unauthorized' });
      });
      registerDailyStatisticsPublisher(bridge, ctx);
      registerEventSales(bridge, ctx);
      registerLteAnalytics(bridge, ctx);
      registerLiveProgress(bridge, ctx);
      bridge.post('/claim', async (req, reply) => {
        const now = ctx.clock.now();
        const job = await transaction(ctx.db, async (db) => {
          const {
            rows: [w],
          } = await db.query(
            `SELECT w.*,e.groups,e.started_at,e.stopped_at,e.legacy_key
          FROM experiment_result_windows w JOIN experiment_result_sources e ON e.id=w.experiment_id
          WHERE NOT finished AND e.started_at IS NOT NULL AND (lease_until IS NULL OR lease_until <= $1)
          AND (NOT w.preliminary OR $5)
          AND least(e.started_at + ((look+1)*(CASE WHEN w.preliminary THEN $4::int ELSE $2::int END)+to_hour)*interval '1 hour',
            e.stopped_at) <= CASE WHEN w.preliminary THEN date_trunc('hour', $1::timestamptz, 'UTC') - interval '1 hour'
            ELSE $1::timestamptz - $3 * interval '1 hour' END
          ORDER BY preliminary,worked_at NULLS FIRST,experiment_id,from_hour LIMIT 1 FOR UPDATE OF w SKIP LOCKED`,
            [now, LOOK_HOURS, GRACE_HOURS, PREVIEW_HOURS, (req.body as { hourlyPreviews?: boolean } | null)?.hourlyPreviews === true],
          );
          if (!w) return claimPlanningBaseline(db, now, pageSize);
          const start = +w.started_at,
            lower = w.covered_until ? +w.covered_until : start;
          const upper = Math.max(
            start,
            Math.min(
              start + (w.look + 1) * (w.preliminary ? PREVIEW_HOURS : LOOK_HOURS) * HOUR,
              w.stopped_at ? +w.stopped_at - w.to_hour * HOUR : Infinity,
            ),
          );
          // Preserve PostgreSQL's microseconds in the cursor; JS dates round to milliseconds.
          const members = await db.query(
            w.legacy_key
              ? legacyRoster
              : `WITH page AS MATERIALIZED (
          SELECT m.player_id,m.assigned_at,m.group_name,p.installation_id FROM config_enrollments m
          JOIN players p ON p.id=m.player_id WHERE experiment_id=$1 AND assigned_at >= $2 AND assigned_at < $3
          AND (assigned_at,player_id) > (coalesce((SELECT cursor_time FROM experiment_result_windows
            WHERE experiment_id=$1 AND from_hour=$4 AND to_hour=$5 AND preliminary=$8),$2::timestamptz),$6)
          ORDER BY m.assigned_at,m.player_id LIMIT $7)
          ${rosterDevices} ORDER BY assigned_at,player_id`,
            [
              w.experiment_id,
              new Date(lower),
              new Date(upper),
              w.from_hour,
              w.to_hour,
              w.cursor_id,
              pageSize,
              w.preliminary,
              ...(w.legacy_key ? [w.legacy_key] : []),
            ],
          );
          const groups = w.groups.map((g: { name: string }) => g.name);
          const lease = randomUUID();
          // Advance the cursor only on commit. Record the proposed cursor in the lease state.
          const last = members.rows.at(-1);
          const counts = groups.map(() => 0);
          const cohort = members.rows.map((r) => {
            const arm = groups.indexOf(r.group_name);
            if (arm < 0) throw Error('Enrollment refers to an unknown experiment group');
            counts[arm]++;
            return {
              arm,
              at: Math.ceil(Number(r.ms)),
              devices: r.devices,
              ambiguous: ambiguousDevices(r.devices, r.reported),
            };
          });
          await db.query(
            `UPDATE experiment_result_windows SET lease=$4,lease_until=$5,worked_at=$6,
          proposed_id=$7,proposed_time=$8,proposed_end=$9,proposed_complete=$10,proposed_counts=$11
          WHERE experiment_id=$1 AND from_hour=$2 AND to_hour=$3 AND preliminary=$12`,
            [
              w.experiment_id,
              w.from_hour,
              w.to_hour,
              lease,
              new Date(+now + 10 * 60_000),
              now,
              last?.player_id ?? '',
              last?.stamp ?? null,
              new Date(upper),
              members.rows.length < pageSize,
              counts,
              w.preliminary,
            ],
          );
          return {
            lease,
            goals: w.goals,
            from: w.from_hour,
            to: w.to_hour,
            groups: groups.length,
            members: cohort,
          };
        });
        return job ?? reply.code(204).send();
      });
      bridge.post('/commit', { bodyLimit: 262144 }, async (req, reply) => {
        const data = batch.safeParse(req.body);
        if (!data.success) return reply.code(400).send({ error: 'Invalid aggregate' });
        const { lease, summary } = data.data;
        const status = await transaction(ctx.db, async (db) => {
          const {
            rows: [w],
          } = await db.query(
            `SELECT w.*,e.groups,e.stopped_at FROM experiment_result_windows w
          JOIN experiment_result_sources e ON e.id=w.experiment_id WHERE lease=$1 FOR UPDATE OF w`,
            [lease],
          );
          if (!w) return commitPlanningBaseline(db, lease, summary, pageSize);
          if (
            summary.length !== w.groups.length ||
            summary.some(
              (arm, i) =>
                arm.length !== w.goals.length ||
                arm.some(
                  (m, j) =>
                    m.assigned !== w.proposed_counts[i] ||
                    m.n + m.ambiguous > m.assigned ||
                    m.n > m.y ||
                    m.y > 32 * m.n ||
                    m.positive > m.n ||
                    m.negative > m.n ||
                    (describe(w.goals[j]).unit === 'rate' && (!Number.isInteger(m.x) || m.x > m.y)),
                ),
            )
          )
            return 400;
          const pending = combine(w.pending as Summary, summary);
          const done = w.proposed_complete;
          await db.query(
            `UPDATE experiment_result_windows SET lease=NULL,lease_until=NULL,
          pending=$2,published=$3,last_batch=$4,look=look+$5,
          published_at=CASE WHEN $6 THEN $8 ELSE published_at END,
          covered_until=CASE WHEN $6 THEN proposed_end ELSE covered_until END,
          cursor_time=CASE WHEN $6 THEN NULL ELSE proposed_time END,
          cursor_id=CASE WHEN $6 THEN '' ELSE proposed_id END,finished=$7 WHERE lease=$1`,
            [
              lease,
              JSON.stringify(done ? [] : pending),
              JSON.stringify(done ? combine(w.published, pending) : w.published),
              JSON.stringify(done ? pending : w.last_batch),
              done ? 1 : 0,
              done,
              Boolean(done && w.stopped_at && +w.proposed_end >= +w.stopped_at - w.to_hour * HOUR),
              ctx.clock.now(),
            ],
          );
          return 200;
        });
        return reply.code(status).send({ ok: status === 200 });
      });
    },
    { prefix: '/internal/experiment-results' },
  );
}
