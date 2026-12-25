import test from 'node:test';
import assert from 'node:assert/strict';
import type { Pool } from 'pg';
import type { FastifyBaseLogger } from 'fastify';
import { BackendMetrics } from '../src/monitoring/metrics';
import { databaseQuery, monitorDatabase } from '../src/monitoring/database';
import { transaction } from '../src/platform/db';

function fixture(failQuery?: string) {
  const calls: string[] = [];
  let releases = 0;
  const failure = Error('original database error');
  const client = { processID: 123, query: async (sql: string) => {
    calls.push(sql);
    if (sql === failQuery) throw failure;
    return { rows: [{ value: 7 }], rowCount: 1 };
  }, release: () => { releases++; } };
  const db = { connect: async () => client } as unknown as Pool;
  const metrics = new BackendMetrics({ totalCount: 0, idleCount: 0, waitingCount: 0 }, () => {});
  monitorDatabase(db, metrics, { info: () => {} } as unknown as FastifyBaseLogger);
  return { db, metrics, calls, failure, releases: () => releases };
}

test('observed queries preserve results, do not add SQL, and release after errors', async t => {
  const f = fixture('fail');
  t.after(() => f.metrics.close());
  assert.deepEqual(await databaseQuery(f.db, 'campaign', 'success', ['private']), { rows: [{ value: 7 }], rowCount: 1 });
  await assert.rejects(databaseQuery(f.db, 'campaign', 'fail'), error => error === f.failure);
  assert.deepEqual(f.calls, ['success', 'fail']);
  assert.equal(f.releases(), 2);
  await f.metrics.refresh();
  const text = f.metrics.read();
  assert.match(text, /et_database_phase_duration_seconds_count\{operation="campaign",phase="query",outcome="success"\} 1/);
  assert.match(text, /et_database_phase_duration_seconds_count\{operation="campaign",phase="query",outcome="error"\} 1/);
  assert.doesNotMatch(text, /private|original database error/);
});

test('transaction monitoring preserves commit/rollback ordering and original failures', async t => {
  const f = fixture('fail');
  t.after(() => f.metrics.close());
  assert.equal(await transaction(f.db, async tx => (await tx.query('success')).rows[0].value, 'score'), 7);
  await assert.rejects(transaction(f.db, async tx => tx.query('fail'), 'reward_claim'), error => error === f.failure);
  assert.deepEqual(f.calls, ['BEGIN', 'success', 'COMMIT', 'BEGIN', 'fail', 'ROLLBACK']);
  assert.equal(f.releases(), 2);
  await f.metrics.refresh();
  assert.match(f.metrics.read(), /phase="commit",outcome="success"\} 1/);
  assert.match(f.metrics.read(), /operation="reward_claim",phase="work",outcome="error"\} 1/);
  assert.match(f.metrics.read(), /phase="rollback",outcome="success"\} 1/);
});
