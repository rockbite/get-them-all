import type { Pool, QueryResultRow } from 'pg';
import type { FastifyBaseLogger } from 'fastify';
import type { BackendMetrics } from './metrics';

export type DatabaseOperation = 'save' | 'score' | 'campaign' | 'reward_claim' | 'readiness' | 'transaction'
  | 'league_snapshot' | 'weekly_index' | 'global_index' | 'league_read' | 'event_join'
  | 'finalization' | 'sword' | 'reminder' | 'sword_push';
export type DatabasePhase = 'pool' | 'query' | 'begin' | 'work' | 'commit' | 'rollback';
interface Observer { metrics: BackendMetrics; log: FastifyBaseLogger; window: number; logged: number }
const observers = new WeakMap<Pool, Observer>();

export function monitorDatabase(db: Pool, metrics: BackendMetrics, log: FastifyBaseLogger) {
  observers.set(db, { metrics, log, window: 0, logged: 0 });
}

/** No SQL text, arguments or player identifiers. Observation never changes a query result. */
export function databaseCall<T>(db: Pool, operation: DatabaseOperation, phase: DatabasePhase,
  work: () => Promise<T>, backendPid?: number): Promise<T> {
  const observer = observers.get(db);
  if (!observer) return work();
  return (async () => {
    const started = performance.now();
    let outcome: 'success' | 'error' = 'success';
    try { return await work(); }
    catch (error) { outcome = 'error'; throw error; }
    finally {
      const seconds = (performance.now() - started) / 1000;
      observer.metrics.databasePhase(operation, phase, outcome, seconds);
      // Bound diagnostic output during a wider incident; metrics still count every call.
      if (seconds >= 0.5) {
        const window = Math.floor(Date.now() / 60000);
        if (window !== observer.window) { observer.window = window; observer.logged = 0; }
        if (observer.logged++ < 20) {
          try { observer.log.info({ database: { operation, phase, outcome, seconds, backendPid } }, 'Slow database operation'); }
          catch { /* Logging failure must not change an already completed mutation. */ }
        }
      }
    }
  })();
}

/** Retains one SQL statement and releases its checked-out connection on either outcome. */
export async function databaseQuery<R extends QueryResultRow = QueryResultRow>(db: Pool,
  operation: DatabaseOperation, sql: string, values?: unknown[]) {
  if (!observers.has(db)) return db.query<R>(sql, values);
  const client = await databaseCall(db, operation, 'pool', () => db.connect());
  try {
    return await databaseCall(db, operation, 'query', () => client.query<R>(sql, values),
      (client as typeof client & { processID?: number }).processID);
  } finally { client.release(); }
}
