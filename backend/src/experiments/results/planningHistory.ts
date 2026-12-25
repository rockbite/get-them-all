import type { Queryable } from '../../module';
import type { Experiment } from '../model';
import { describe, GRACE_HOURS, HOUR, LOOK_HOURS } from './goals';
import { ambiguousDevices, rosterDevices } from './roster';
import { combine, type Moment, type Summary } from './statistics';
import { randomUUID } from 'node:crypto';

// Historical groups may have inherited a different default even when both groups have empty overrides.
export const matchingControl = `c.groups->0->'overrides' = $7::jsonb->'overrides'
  AND NOT EXISTS (SELECT 1 FROM jsonb_each(c.baseline || (c.groups->0->'overrides')) setting
    LEFT JOIN remote_config d ON d.key=setting.key
    WHERE setting.value IS DISTINCT FROM coalesce($7::jsonb->'effective'->setting.key, d.value))`;
export function controlConfig(e: Experiment) {
  const overrides = e.groups[0].overrides ?? {};
  return JSON.stringify({ overrides, effective: { ...e.baseline, ...overrides } });
}

export type PlanningBaseline = {
  goal: string; from_hour: number; to_hour: number; source: string; baseline_group: string;
  moment: Moment; players_per_look: number; covered_until: Date;
};

export async function historicalBaseline(db: Queryable, e: Experiment, goal: string, from: number, to: number, now: Date) {
  if (e.id < 1) return {};
  const end = e.stopped_at && e.stopped_at < now ? e.stopped_at : now;
  // A fixed six-hour cutoff lets editors share a replay. The final enrollment gets full follow-up.
  const mature = new Date(Math.floor((+end - (to + GRACE_HOURS) * HOUR) / (LOOK_HOURS * HOUR)) * LOOK_HOURS * HOUR);
  const { rows: [source] } = await db.query(
    `SELECT c.id,c.name,c.groups->0->>'name' AS arm,(c.groups->0->>'percent')::float8 AS share,
      greatest(c.started_at, bounds.cutoff - interval '7 days') AS start,bounds.cutoff AS finish
    FROM config_experiments c CROSS JOIN LATERAL (SELECT least($3::timestamptz,
      c.stopped_at - $4::float8 * interval '1 hour',
      CASE WHEN c.id<>$1 THEN $5::timestamptz - $4::float8 * interval '1 hour' END) AS cutoff) bounds
    WHERE c.started_at < bounds.cutoff AND (c.id=$1 OR
      (c.new_players_only=$2 AND c.min_client_version IS NOT DISTINCT FROM $6 AND ${matchingControl}
       AND bounds.cutoff >= $5::timestamptz - interval '28 days'))
      AND EXISTS (SELECT 1 FROM config_enrollments m WHERE m.experiment_id=c.id AND m.group_name=c.groups->0->>'name'
        AND m.assigned_at >= greatest(c.started_at,bounds.cutoff - interval '7 days') AND m.assigned_at < bounds.cutoff)
    ORDER BY (c.id=$1) DESC,bounds.cutoff DESC,c.id DESC LIMIT 1`,
    [e.id, e.new_players_only, mature, to, e.started_at ?? now, e.min_client_version, controlConfig(e)]);
  if (!source) return {};
  const params = [source.id, goal, from, to, source.finish];
  await db.query(
    `INSERT INTO experiment_planning_baselines(source_id,goal,from_hour,to_hour,cohort_end,cohort_start)
     VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING`, [...params, source.start]);
  // A completed prior replay stays usable while a newer cohort is being measured.
  const { rows: [job] } = await db.query(
    `SELECT * FROM experiment_planning_baselines WHERE source_id=$1 AND goal=$2 AND from_hour=$3 AND to_hour=$4
      AND cohort_end <= $5 AND cohort_end >= $5::timestamptz - interval '7 days'
      ORDER BY complete DESC,cohort_end DESC LIMIT 1`, params);
  if (!job?.complete) return { pending: Boolean(job) };
  const moment = job.moment as Moment;
  const share = e.groups.reduce((n, group) => n + group.percent, 0);
  const baseline: PlanningBaseline = { goal, from_hour: from, to_hour: to, source: source.name, baseline_group: source.arm,
    moment, players_per_look: moment.assigned * share / source.share * LOOK_HOURS * HOUR / (+job.cohort_end - +job.cohort_start),
    covered_until: job.cohort_end };
  return { baseline };
}

// The existing worker already measures arbitrary goals over a supplied roster and returns account moments.
export async function claimPlanningBaseline(db: Queryable, now: Date, pageSize: number) {
  const { rows: [job] } = await db.query(
    `SELECT b.*,c.groups->0->>'name' AS arm FROM experiment_planning_baselines b JOIN config_experiments c ON c.id=b.source_id
     WHERE NOT complete AND (lease_until IS NULL OR lease_until <= $1) ORDER BY b.id LIMIT 1 FOR UPDATE OF b SKIP LOCKED`, [now]);
  if (!job) return;
  const { rows } = await db.query(
    `WITH page AS MATERIALIZED (SELECT m.player_id,m.assigned_at,m.group_name,p.installation_id FROM config_enrollments m
     JOIN players p ON p.id=m.player_id WHERE experiment_id=$1 AND group_name=$2 AND assigned_at >= $3 AND assigned_at < $4
     AND (assigned_at,m.player_id) > (coalesce((SELECT cursor_time FROM experiment_planning_baselines WHERE id=$5),$3::timestamptz),$6)
     ORDER BY assigned_at,m.player_id LIMIT $7) ${rosterDevices} ORDER BY assigned_at,player_id`,
    [job.source_id, job.arm, job.cohort_start, job.cohort_end, job.id, job.cursor_id, pageSize]);
  const lease = randomUUID();
  await db.query(
    `UPDATE experiment_planning_baselines SET lease=$2,lease_until=$3,proposed_time=$4,proposed_id=$5,proposed_count=$6 WHERE id=$1`,
    [job.id, lease, new Date(+now + 10 * 60000), rows.at(-1)?.stamp, rows.at(-1)?.player_id, rows.length]);
  return { lease, goals: [job.goal], from: job.from_hour, to: job.to_hour, groups: 1,
    members: rows.map(r => ({ arm: 0, at: Math.ceil(Number(r.ms)), devices: r.devices, ambiguous: ambiguousDevices(r.devices, r.reported) })) };
}

export async function commitPlanningBaseline(db: Queryable, lease: string, summary: Summary, pageSize: number) {
  const { rows: [job] } = await db.query('SELECT * FROM experiment_planning_baselines WHERE lease=$1 FOR UPDATE', [lease]);
  if (!job) return 409;
  const m = summary[0][0];
  if (summary.length !== 1 || summary[0].length !== 1 || m.assigned !== job.proposed_count || m.n + m.ambiguous > m.assigned
      || m.n > m.y || m.y > 32 * m.n || m.positive > m.n || m.negative > m.n
      || (describe(job.goal).unit === 'rate' && (!Number.isInteger(m.x) || m.x > m.y))) return 400;
  const total = combine(job.moment ? [[job.moment]] : undefined, summary)[0][0];
  await db.query(`UPDATE experiment_planning_baselines SET lease=NULL,lease_until=NULL,cursor_time=proposed_time,
    cursor_id=coalesce(proposed_id,''),moment=$2,complete=proposed_count < $3 WHERE lease=$1`, [lease, JSON.stringify(total), pageSize]);
  return 200;
}
