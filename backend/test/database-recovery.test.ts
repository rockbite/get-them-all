import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { readConfig } from '../src/config';
import { openDatabase, transaction } from '../src/platform/db';

function fixture(t: TestContext) {
  const { databaseUrl } = readConfig(process.env);
  const db = openDatabase(databaseUrl, 1);
  const control = openDatabase(databaseUrl, 1);
  t.after(async () => { await Promise.all([db.end(), control.end()]); });
  async function disconnect(pid: number) {
    const { rows } = await control.query('SELECT pg_terminate_backend($1) AS terminated', [pid]);
    assert.equal(rows[0].terminated, true);
  }
  return { db, disconnect };
}

test('the pool replaces an idle connection dropped by Postgres', { timeout: 10000 }, async t => {
  const { db, disconnect } = fixture(t);
  const { rows: [idle] } = await db.query('SELECT pg_backend_pid() AS pid');
  const removed = new Promise<void>(resolve => db.once('remove', () => resolve()));
  await disconnect(idle.pid);
  await removed;
  const { rows: [replacement] } = await db.query('SELECT pg_backend_pid() AS pid');
  assert.notEqual(replacement.pid, idle.pid);
});

test('a disconnect between statements preserves the failure and never replays work', { timeout: 10000 }, async t => {
  const { db, disconnect } = fixture(t);
  const failure = Error('interrupted work');
  let attempts = 0;
  await assert.rejects(transaction(db, async tx => {
    attempts++;
    const { rows: [active] } = await tx.query('SELECT pg_backend_pid() AS pid');
    const ended = new Promise<void>(resolve => tx.once('end', resolve));
    await disconnect(active.pid);
    await ended;
    throw failure;
  }), err => err === failure);
  assert.equal(attempts, 1);
  assert.equal(await transaction(db, async tx => (await tx.query('SELECT 1 AS value')).rows[0].value), 1);
});
