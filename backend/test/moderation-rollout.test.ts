import assert from 'node:assert/strict';
import { setTimeout as wait } from 'node:timers/promises';
import test from 'node:test';
import { migrate } from '../src/platform/migrate';
import { sweepBans } from '../src/players/bans';
import { competitionFixture } from './competitionFixture';

test(
  'rollout retries a live reader, imports only live accounts and resumes on a single worker',
  { timeout: 30000 },
  async (t) => {
    const h = await competitionFixture();
    t.after(h.close);
    const { db } = h.ctx;
    // Recreate populated pre-moderation storage without disturbing nickname or data management migrations.
    await db.query(`
    DROP TABLE player_moderation_actions, support_disqualifications, player_bans, campaign_moderation_epoch;
    DROP FUNCTION guard_legacy_access() CASCADE;
    DROP FUNCTION suppress_removed_score() CASCADE;
    DROP FUNCTION immutable_moderation_action() CASCADE;
    ALTER TABLE players DROP COLUMN removed_campaign_score;
    ALTER TABLE awards DROP COLUMN cancelled_at;
    DELETE FROM schema_migrations WHERE name IN ('0257_player_moderation.sql','0258_legacy_online_bans.sql');
    UPDATE players SET blocked=true WHERE id LIKE 'p-concurrent%';
    UPDATE players SET deleted_at=now() WHERE id='p-concurrent4';
  `);
    const reader = await db.connect();
    try {
      await reader.query('BEGIN');
      await reader.query('SELECT 1 FROM awards');
      const migration = migrate(db);
      try {
        // Hold a normal reader across a full lock timeout, then allow the retry.
        await Promise.race([wait(1250), migration.then(() => assert.fail('Migration passed a live reader'))]);
      } finally {
        await reader.query('ROLLBACK');
        await migration;
      }
      await migrate(db);
      const indexes = await db.query(`SELECT indexrelid::regclass::text AS name FROM pg_index WHERE indisvalid
      AND indrelid IN ('player_bans'::regclass,'player_moderation_actions'::regclass)`);
      for (const name of ['player_bans_open', 'player_bans_due', 'player_bans_legacy', 'player_moderation_history'])
        assert.ok(
          indexes.rows.some((r) => r.name === name),
          name
        );
      assert.equal((await db.query('SELECT 1 FROM player_bans WHERE NOT reconciled')).rowCount, 3);
      await db.query("UPDATE players SET blocked=false WHERE id='p-concurrent1'");
      await reader.query("SELECT pg_advisory_lock(5000194,'player_bans'::regclass::int)");
      await sweepBans(h.ctx);
      assert.equal((await db.query('SELECT 1 FROM support_disqualifications')).rowCount, 0);
    } finally {
      reader.release(true); // Simulate losing the worker between batches.
    }
    await Promise.all([sweepBans(h.ctx), sweepBans(h.ctx)]);
    await sweepBans(h.ctx);
    const open = await db.query(
      'SELECT player_id,scope,expires_at FROM player_bans WHERE ended_at IS NULL ORDER BY player_id'
    );
    assert.deepEqual(
      open.rows,
      ['p-concurrent2', 'p-concurrent3'].map((player_id) => ({ player_id, scope: 'online', expires_at: null }))
    );
    const removed = await db.query('SELECT player_id FROM support_disqualifications ORDER BY player_id');
    assert.deepEqual(
      removed.rows.map((r) => r.player_id),
      ['p-concurrent2', 'p-concurrent3']
    );
    assert.equal((await db.query("SELECT 1 FROM bucket_members WHERE player_id='p-concurrent1'")).rowCount, 1);
    assert.equal((await db.query("SELECT 1 FROM player_moderation_actions WHERE action='legacy block'")).rowCount, 2);
  }
);
