import { ensureIndex } from '../platform/concurrentIndex';
import { setTimeout as wait } from 'node:timers/promises';
import { Client } from 'pg';
import type { ServiceContext } from '../module';

async function backfill(db: Client, cursor: string, signal: AbortSignal) {
  // Never wait for a busy player while holding locks on the rest of a batch.
  // A conflict rolls back the checkpoint and inserts together for retry.
  for (;;) {
    signal.throwIfAborted();
    const { rows } = await db.query(`
      WITH batch AS MATERIALIZED (
        SELECT id, public_profile->>'name' AS name FROM players p
        WHERE id > $1 AND deleted_at IS NULL AND public_profile->>'name' IS NOT NULL
          AND NOT EXISTS (SELECT FROM player_nicknames WHERE player_id=p.id AND valid_to IS NULL)
        ORDER BY id LIMIT 500 FOR UPDATE OF p NOWAIT
      ), inserted AS (
        INSERT INTO player_nicknames(player_id,nickname)
        SELECT id,name FROM batch ON CONFLICT (player_id) WHERE valid_to IS NULL DO NOTHING
      )
      UPDATE nickname_rollout SET last_player_id=last.id
      FROM (SELECT id FROM batch ORDER BY id DESC LIMIT 1) last
      RETURNING last_player_id`, [cursor]);
    if (!rows.length) break;
    cursor = rows[0].last_player_id;
    await wait(50, undefined, { signal });
  }

  // The planner may still see an empty history table after the bulk load.
  await db.query("SET statement_timeout='10min'");
  await db.query('ANALYZE player_nicknames');
  // Verify even the prefix from before a restart. Retry gaps from the start,
  // preserving any conflicting history for investigation.
  const gaps = await db.query(`
    SELECT count(*) AS missing FROM players p LEFT JOIN player_nicknames n ON n.player_id=p.id AND n.valid_to IS NULL
    WHERE (CASE WHEN p.deleted_at IS NULL THEN p.public_profile->>'name' END) IS DISTINCT FROM n.nickname`);
  if (Number(gaps.rows[0].missing)) {
    await db.query("UPDATE nickname_rollout SET last_player_id=''");
    throw Object.assign(Error('Nickname reconciliation failed'), { code: 'NICKNAME_MISMATCH' });
  }
}

export async function runNicknameRollout(databaseUrl: string, signal: AbortSignal) {
  // Pin the session lock and concurrent DDL to one disposable connection
  // outside the gameplay pool. Disconnecting releases the lock on every exit.
  const db = new Client({ connectionString: databaseUrl, connectionTimeoutMillis: 3000,
    application_name: 'nickname-rollout', statement_timeout: 4000 });
  const stop = () => void db.end();
  db.on('error', stop);
  signal.addEventListener('abort', stop, { once: true });
  try {
    signal.throwIfAborted();
    await db.connect();
    const lock = await db.query("SELECT pg_try_advisory_lock(5000193, 'nickname_rollout'::regclass::int) AS acquired");
    if (!lock.rows[0].acquired) return false;
    const { rows: [state] } = await db.query('SELECT last_player_id, ready_at FROM nickname_rollout');
    await db.query("SET lock_timeout='500ms'");
    if (!state.ready_at) await backfill(db, state.last_player_id, signal);

    await db.query("SET lock_timeout='2s'; SET statement_timeout='10min'; SET max_parallel_maintenance_workers=0");
    await ensureIndex(db, 'players', 'players_registered', '(created_at DESC, id DESC) WHERE deleted_at IS NULL');
    await ensureIndex(db, 'player_nicknames', 'player_nicknames_exact', '(normalized_name, player_id)');
    await ensureIndex(db, 'player_nicknames', 'player_nicknames_substring', 'USING gin (normalized_name gin_trgm_ops)');
    if (!state.ready_at) await db.query('UPDATE nickname_rollout SET ready_at=now()');
    return true;
  } finally {
    signal.removeEventListener('abort', stop);
    await db.end();
  }
}

export async function maintainNicknameRollout(ctx: ServiceContext, signal: AbortSignal) {
  let delay = 1000;
  while (!signal.aborted) {
    try {
      if (await runNicknameRollout(ctx.config.databaseUrl, signal)) {
        ctx.log.info('Player lookup backfill and indexes ready');
        return;
      }
    } catch (err) {
      if (signal.aborted) return;
      const code = (err as NodeJS.ErrnoException).code;
      ctx.log.warn({ code, delay }, 'Player lookup rollout failed, retrying');
    }
    await wait(delay, undefined, { signal }).catch(() => {});
    delay = Math.min(60000, delay * 2);
  }
}
