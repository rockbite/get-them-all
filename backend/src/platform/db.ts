import { Pool, type PoolClient } from 'pg';
import { databaseCall, type DatabaseOperation } from '../monitoring/database';
export function openDatabase(connectionString: string, max = 10, log: Pick<Console, 'warn'> = console) {
  const db = new Pool({
    connectionString,
    max,
    statement_timeout: 4000,
    connectionTimeoutMillis: 1500,
    idle_in_transaction_session_timeout: 5000,
  });
  // pg removes broken idle clients before emitting the pool error. While checked
  // out, the client itself can emit an error even between two statements.
  function disconnected(error: NodeJS.ErrnoException) {
    // Pool errors can carry the entire client, including its connection settings.
    log.warn({ code: error.code }, 'Postgres connection lost');
  }
  db.on('error', disconnected);
  db.on('acquire', client => client.on('error', disconnected));
  db.on('release', (_, client) => client.off('error', disconnected));
  return db;
}
export async function transaction<T>(db: Pool, work: (tx: PoolClient) => Promise<T>, operation: DatabaseOperation = 'transaction'): Promise<T> {
  const tx = await databaseCall(db, operation, 'pool', () => db.connect());
  const pid = (tx as PoolClient & { processID?: number }).processID;
  let discard = false;
  try {
    await databaseCall(db, operation, 'begin', () => tx.query('BEGIN'), pid);
    const result = await databaseCall(db, operation, 'work', () => work(tx), pid);
    await databaseCall(db, operation, 'commit', () => tx.query('COMMIT'), pid);
    return result;
  } catch (error) {
    try {
      await databaseCall(db, operation, 'rollback', () => tx.query('ROLLBACK'), pid);
    } catch {
      // Keep the original failure and never reuse a session with unknown state.
      discard = true;
    }
    throw error;
  } finally {
    tx.release(discard);
  }
}
export function isUniqueViolation(error: unknown, constraint?: string) {
  const e = error as { code?: string; constraint?: string };
  return e?.code === '23505' && (!constraint || e.constraint === constraint);
}
export function isSerializationFailure(error: unknown) {
  return ['40001', '40P01'].includes((error as { code: string })?.code);
}
