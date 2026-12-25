import { setTimeout as wait } from 'node:timers/promises';
import { Client } from 'pg';
import type { ServiceContext } from '../module';
import { ensureIndex } from '../platform/concurrentIndex';

const archives = ['campaign_league_weeks', 'campaign_league_day_history',
  'campaign_league_cutoff_players', 'campaign_league_snapshots'];

// Before 0259, deletion removed backups but could leave a free-text support
// reason. Walk the support log by primary key, never the live player population.
async function scrubOldActions(db: Client) {
  const result = await db.query(`
    WITH batch AS MATERIALIZED (
      SELECT id,player_id FROM player_data_actions
      WHERE id > (SELECT last_action FROM deletion_rollout) ORDER BY id LIMIT 100
    ), erased AS (
      UPDATE player_data_actions a SET player_id=encode(sha256(convert_to(p.id,'UTF8')),'hex'),
        actor='redacted',reason='Deleted account',result_ref='deleted',request_hash='',source_id=NULL
      FROM batch b JOIN players p ON p.id=b.player_id AND p.deleted_at IS NOT NULL
      WHERE a.id=b.id
    )
    UPDATE deletion_rollout SET last_action=coalesce((SELECT max(id) FROM batch),last_action),
      scrubbed=NOT EXISTS(SELECT FROM batch) RETURNING scrubbed`);
  return result.rows[0].scrubbed;
}

async function purgeRanks(db: Client) {
  await db.query('BEGIN');
  try {
    const batch = await db.query(`SELECT player_id FROM deleted_rank_cleanup
      WHERE NOT EXISTS (SELECT FROM campaign_league_jobs)
      ORDER BY player_id LIMIT 25 FOR UPDATE`);
    if (batch.rowCount) {
      const ids = batch.rows.map(row => row.player_id);
      for (const table of archives) await db.query('DELETE FROM ' + table + ' WHERE id=ANY($1::text[])', [ids]);
      await db.query('DELETE FROM deleted_rank_cleanup WHERE player_id=ANY($1::text[])', [ids]);
    }
    await db.query('COMMIT');
    return batch.rowCount;
  } catch (error) {
    await db.query('ROLLBACK');
    throw error;
  }
}

async function maintain(db: Client, signal: AbortSignal) {
  await db.connect();
  const lock = await db.query("SELECT pg_try_advisory_lock(5000193, 'deletion_rollout'::regclass::int) AS acquired");
  if (!lock.rows[0].acquired) return;
  await db.query("SET lock_timeout='500ms'");
  const state = await db.query('SELECT scrubbed FROM deletion_rollout');
  if (!state.rows[0].scrubbed) {
    while (!await scrubOldActions(db)) await wait(50, undefined, { signal });
  }

  // Never execute an owner delete on a large archive without a valid index.
  await db.query("SET lock_timeout='2s'; SET statement_timeout='10min'; SET max_parallel_maintenance_workers=0");
  // FK cascades also cover cleaned deliveries and jobs for a retired device.
  await ensureIndex(db, 'event_poops', 'event_poops_recipient', '(occurrence_id,recipient)');
  await ensureIndex(db, 'sword_push_jobs', 'sword_push_device', '(device)');
  for (const table of archives) await ensureIndex(db, table, table + '_owner', '(id)');
  await db.query("SET lock_timeout='500ms'; SET statement_timeout='4s'");
  while (!signal.aborted) {
    const count = await purgeRanks(db);
    await wait(count ? 100 : 10000, undefined, { signal });
  }
}

export async function maintainDeletionRollout(ctx: ServiceContext, signal: AbortSignal) {
  // A session advisory lock covers both concurrent DDL and bounded cleanup.
  // Connection loss releases it. Another API replica resumes from the queue.
  while (!signal.aborted) {
    const db = new Client({ connectionString: ctx.config.databaseUrl, connectionTimeoutMillis: 3000,
      application_name: 'deletion-rollout', statement_timeout: 4000 });
    const stop = () => void db.end();
    db.on('error', stop);
    signal.addEventListener('abort', stop, { once: true });
    try {
      await maintain(db, signal);
    } catch (error) {
      if (!signal.aborted) ctx.log.warn({ code: (error as NodeJS.ErrnoException).code }, 'Retrying deletion cleanup');
    } finally {
      signal.removeEventListener('abort', stop);
      await db.end();
    }
    if (!signal.aborted) await wait(15000, undefined, { signal }).catch(() => {});
  }
}
