import type { Client } from 'pg';

// Call only on a dedicated connection under a session advisory lock, outside a transaction.
// The table, name and index expression come from the deployment code.
export async function ensureIndex(db: Client, table: string, name: string, spec: string) {
  const inspect = () => db.query(`SELECT indisvalid FROM pg_index
    WHERE indexrelid=to_regclass($1) AND indrelid=$2::regclass`, [name, table]);
  const index = await inspect();
  if (index.rows[0]?.indisvalid) return;
  if (spec.includes('gin_trgm_ops')) {
    const extension = await db.query("SELECT 1 FROM pg_available_extensions WHERE name='pg_trgm'");
    if (!extension.rowCount) throw Object.assign(Error('pg_trgm is unavailable'), { code: 'PG_TRGM_UNAVAILABLE' });
    await db.query('CREATE EXTENSION IF NOT EXISTS pg_trgm');
  }
  // Cancellation can leave an invalid index that IF NOT EXISTS would skip.
  if (index.rowCount) await db.query('DROP INDEX CONCURRENTLY ' + name);
  await db.query('CREATE INDEX CONCURRENTLY ' + name + ' ON ' + table + ' ' + spec);
  if (!(await inspect()).rows[0]?.indisvalid) throw Error('Concurrent index unavailable: ' + name);
}
