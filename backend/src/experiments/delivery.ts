import type { Pool } from 'pg';
import type { RemoteConfigEntry } from '../../../src/lte/contract/remoteConfig';
import { groupFor, type Allocation, type Values, type Group } from './model';
import { mutationKey, type BalanceArtifact } from '../../../src/game-data/balance/contracts';

type DeliveryExperiment = Allocation & { baseline: Values; mutation_plans: Record<string, string> };
type Snapshot = { revision: string; entries: RemoteConfigEntry[]; running: DeliveryExperiment[]; artifacts: Record<string, BalanceArtifact> };

async function load(db: Pool): Promise<Snapshot> {
  // One MVCC snapshot for both tables and the generation. The active-only index skips history.
  const {
    rows: [row],
  } = await db.query(`SELECT revision,
    (SELECT coalesce(jsonb_agg(to_jsonb(c) ORDER BY key),'[]') FROM
      (SELECT key,kind,value,groups,test FROM remote_config) c) AS entries,
    (SELECT coalesce(jsonb_agg(e),'[]') FROM
      (SELECT id,groups,baseline,new_players_only,min_client_version,started_at,mutation_plans FROM config_experiments
       WHERE started_at IS NOT NULL AND stopped_at IS NULL) e) AS running
    ,(SELECT coalesce(jsonb_object_agg(hash,artifact),'{}') FROM balance_mutation_artifacts
      WHERE hash IN (SELECT (jsonb_each_text(mutation_plans)).value FROM config_experiments
        WHERE started_at IS NOT NULL AND stopped_at IS NULL)) AS artifacts
    FROM config_catalog_version`);
  for (const exp of row.running) exp.started_at = new Date(exp.started_at);
  return row;
}
export function configDelivery(db: Pool) {
  let cached: Snapshot | undefined;
  let loading: Promise<Snapshot> | undefined;
  async function snapshot() {
    const {
      rows: [version],
    } = await db.query('SELECT revision FROM config_catalog_version');
    if (cached && cached.revision === version.revision) return cached;
    // A request observing a newer revision must not reuse an older in-flight snapshot.
    while (!cached || BigInt(cached.revision) < BigInt(version.revision)) {
      loading ??= load(db).finally(() => { loading = undefined; });
      cached = await loading;
    }
    return cached;
  }
  return async (player: { id: string; createdAt: Date }, clientVersion: string, objects: boolean, strings: boolean, mutationBase?: string) => {
    const doc = await snapshot();
    const entries = doc.entries.filter(
      (e) => (e.kind !== 'object' || objects) && (e.kind !== 'string' || strings) && (e.key !== mutationKey || !!mutationBase),
    );
    const visible = new Set(entries.map((e) => e.key));
    const selected = new Map<string, { experiment: DeliveryExperiment; group: Group }>();
    const candidates = [];
    for (const experiment of doc.running) {
      if (!Object.keys(experiment.baseline).every((key) => visible.has(key))) continue;
      const group = groupFor(experiment, player.id, player.createdAt, clientVersion);
      if (Object.hasOwn(experiment.baseline, mutationKey) && (!group ||
        doc.artifacts[experiment.mutation_plans[group.name]]?.baseHash !== mutationBase)) continue;
      if (group) candidates.push({ id: experiment.id, name: group.name });
    }
    if (candidates.length) {
      // Serialize admission with pause/end/delete. During a pause only a persisted assignment is served.
      const { rows } = await db.query<{ id: number; name: string }>(
        `WITH owner AS (SELECT id FROM players WHERE id=$1 AND deleted_at IS NULL FOR SHARE),
        active AS MATERIALIZED (
          SELECT e.id,e.paused_at,x.name FROM config_experiments e
          JOIN jsonb_to_recordset($2::jsonb) x(id int,name text) USING(id)
          WHERE e.started_at IS NOT NULL AND e.stopped_at IS NULL ORDER BY e.id FOR SHARE OF e),
        assignments AS MATERIALIZED (
          SELECT owner.id AS player_id,a.id,coalesce(m.group_name,a.name) AS name,m.player_id IS NULL AS fresh
          FROM owner CROSS JOIN active a LEFT JOIN config_enrollments m
          ON m.experiment_id=a.id AND m.player_id=$1
          WHERE a.paused_at IS NULL OR m.player_id IS NOT NULL),
        enrolled AS (
          INSERT INTO config_enrollments(player_id,experiment_id,group_name)
          SELECT player_id,id,name FROM assignments WHERE fresh ON CONFLICT DO NOTHING)
        SELECT id,name FROM assignments`,
        [player.id, JSON.stringify(candidates)],
      );
      for (const { id, name } of rows) {
        const experiment = doc.running.find(e => e.id === id)!;
        const group = experiment.groups.find(g => g.name === name)!;
        for (const key of Object.keys(experiment.baseline)) selected.set(key, { experiment, group });
      }
    }
    return {
      playerId: player.id,
      entries: entries.map((entry) => {
        const picked = selected.get(entry.key);
        if (!picked) return entry;
        const { experiment, group } = picked;
        const value = Object.hasOwn(group.overrides, entry.key)
          ? group.overrides[entry.key]
          : experiment.baseline[entry.key];
        // Installed games already understand a single guaranteed group and report key + generation.
        return {
          ...entry,
          test: experiment.id,
          experiment: experiment.id,
          ...(entry.key === mutationKey ? { artifact: doc.artifacts[experiment.mutation_plans[group.name]] } : {}),
          groups: [{ name: group.name, percent: 100, value }],
        };
      }),
    };
  };
}

export async function recordExperimentReports(
  db: Pool,
  playerId: string,
  userId: string,
  items: { key: string; test: number; used: boolean }[],
) {
  // A report must match an issued enrollment and a key in its frozen definition.
  // The enrollment FK and owner lock serialize device reports with account deletion.
  await db.query(
    `WITH owner AS (SELECT id FROM players WHERE id=$1 AND deleted_at IS NULL FOR SHARE),
    issued AS MATERIALIZED (
      SELECT e.id,e.baseline FROM config_experiments e
      WHERE e.id IN (SELECT test FROM jsonb_to_recordset($3::jsonb) x(test int))
      ORDER BY e.id FOR SHARE)
    INSERT INTO config_experiment_devices(player_id,experiment_id,user_id,first_used_at)
    SELECT m.player_id,m.experiment_id,$2,CASE WHEN bool_or(x.used) THEN now() END
    FROM owner JOIN config_enrollments m ON m.player_id=owner.id
    JOIN jsonb_to_recordset($3::jsonb) x(key text,test int,used boolean) ON x.test=m.experiment_id
    JOIN issued e ON e.id=m.experiment_id AND e.baseline ? x.key
    GROUP BY m.player_id,m.experiment_id
    ON CONFLICT (player_id,experiment_id,user_id) DO UPDATE SET first_used_at=excluded.first_used_at
    WHERE config_experiment_devices.first_used_at IS NULL AND excluded.first_used_at IS NOT NULL`,
    [playerId, userId, JSON.stringify(items)],
  );
}
