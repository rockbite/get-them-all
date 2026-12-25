import { setTimeout as wait } from 'node:timers/promises';
import { readdir, readFile } from 'node:fs/promises';
import type { Pool } from 'pg';

const maxAttempts = 10;

export async function migrate(db: Pool) {
  const dir = new URL('../../migrations/', import.meta.url);
  const tx = await db.connect();
  try {
    // A peer may need longer than the pool's statement timeout to finish a retry.
    while (!(await tx.query('SELECT pg_try_advisory_lock(5000192) AS acquired')).rows[0].acquired)
      await wait(100);
    await tx.query(
      'CREATE TABLE IF NOT EXISTS schema_migrations(name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP)'
    );
    for (const name of (await readdir(dir)).filter((f) => /^\d{4}_.+\.sql$/.test(f)).sort()) {
      if ((await tx.query('SELECT 1 FROM schema_migrations WHERE name=$1', [name])).rowCount) continue;
      const sql = await readFile(new URL(name, dir), 'utf8');
      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        await tx.query('BEGIN');
        try {
          await tx.query(sql);
          await tx.query('INSERT INTO schema_migrations(name) VALUES ($1)', [name]);
          await tx.query('COMMIT');
          break;
        } catch (error) {
          await tx.query('ROLLBACK');
          // A busy live table should not abort deployment. Release all table
          // locks before backing off, retaining only the runner's session lock.
          const code = (error as { code?: string }).code;
          if (attempt === maxAttempts || (code !== '55P03' && code !== '40P01')) throw error;
          await wait(Math.min(2000, 100 * 2 ** (attempt - 1)));
        }
      }
    }
  } finally {
    try {
      await tx.query('SELECT pg_advisory_unlock(5000192)');
    } finally {
      tx.release();
    }
  }
}
