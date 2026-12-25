import type { FastifyRequest } from 'fastify';
import type { Queryable } from '../../module';
import { AdminError, type Form } from '../../admin/occurrences';
import { REMOTE_CONFIG_KEY } from '../../../../src/lte/contract/remoteConfig';
import type { Experiment, Group } from '../model';

// Legacy generations have no config_experiments row. Negative ids isolate their analytics state.
export async function legacyExperiment(db: Queryable, req: FastifyRequest, lock = false): Promise<Experiment> {
  const { key, id } = req.params as Form;
  if (!REMOTE_CONFIG_KEY.test(key) || !/^[1-9]\d{0,9}$/.test(id) || Number(id) > 2147483647)
    throw new AdminError('Unknown legacy experiment.', 404);
  const {
    rows: [current],
  } = await db.query('SELECT test,groups FROM remote_config WHERE key=$1' + (lock ? ' FOR UPDATE' : ''), [key]);
  const active = current?.test === Number(id) && current.groups.length;
  const {
    rows: [history],
  } = await db.query(
    `SELECT
    (array_agg(snapshot->'groups' ORDER BY revision) FILTER (WHERE jsonb_array_length(snapshot->'groups')>0))[1] AS groups,
    min(changed_at) FILTER (WHERE jsonb_array_length(snapshot->'groups')>0) AS start,
    min(changed_at) FILTER (WHERE snapshot->'groups'='[]') AS stop
    FROM remote_config_history WHERE key=$1 AND snapshot->>'test'=$2`,
    [key, id],
  );
  const {
    rows: [roster],
  } = await db.query(`SELECT min(first_seen_at) AS start FROM remote_config_members WHERE key=$1 AND test=$2`, [
    key,
    id,
  ]);
  let groups: Group[] = active ? current.groups : history?.groups;
  if (!groups?.length && roster.start) {
    const observed = await db.query(
      'SELECT DISTINCT group_name FROM remote_config_members WHERE key=$1 AND test=$2 ORDER BY group_name',
      [key, id],
    );
    groups = observed.rows.map((r) => ({ name: r.group_name, percent: 0, overrides: {} }));
  }
  if (!groups?.length) throw new AdminError('Unknown legacy experiment.', 404);
  const start = history?.start ?? roster.start;
  // Cached clients can report after stop, so the last receipt cannot establish an end time.
  const stop = active ? null : history?.stop;
  if (!active && !stop) throw new AdminError('The legacy stop timestamp is unavailable for this generation.', 422);
  return {
    id: -Number(id),
    name: key + '#' + id,
    groups,
    started_at: start,
    stopped_at: stop,
    paused_at: null,
    learning_note: '',
    new_players_only: false,
    min_client_version: null,
    baseline: {},
    revision: 0,
  };
}
export const legacyRoster = `WITH page AS MATERIALIZED (
  SELECT m.player_id,m.group_name,m.first_seen_at AS assigned_at FROM remote_config_members m
  WHERE m.test=-$1::integer AND m.key=$9 AND first_seen_at >= $2 AND first_seen_at < $3
  AND (first_seen_at,player_id) > (coalesce((SELECT cursor_time FROM experiment_result_windows WHERE
    experiment_id=$1 AND from_hour=$4 AND to_hour=$5 AND preliminary=$8),$2::timestamptz),$6)
  AND NOT EXISTS (SELECT 1 FROM remote_config_members prior WHERE prior.key=m.key AND prior.test=m.test
    AND prior.player_id=m.player_id AND (prior.first_seen_at,prior.user_id)<(m.first_seen_at,m.user_id))
  ORDER BY first_seen_at,player_id LIMIT $7)
  SELECT player_id,group_name,assigned_at::text AS stamp,extract(epoch FROM assigned_at)*1000 AS ms,
    array(SELECT d.user_id::text FROM remote_config_members d WHERE d.key=$9 AND d.test=-$1::integer AND d.player_id=p.player_id
      AND NOT EXISTS (SELECT 1 FROM remote_config_members other WHERE other.key=d.key AND other.test=d.test
        AND other.user_id=d.user_id AND other.player_id<>d.player_id) LIMIT 33) AS devices,
    (SELECT count(*) FROM (SELECT 1 FROM remote_config_members d WHERE d.key=$9 AND d.test=-$1::integer
      AND d.player_id=p.player_id LIMIT 33) counted) AS reported
  FROM page p ORDER BY assigned_at,player_id`;
