import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHarness } from './harness';

const token = 'local-integration-monitoring-token-000000';
test('real app scrapes add zero SQL or Redis commands, including refresh and bad auth', async () => {
  const previous = process.env.METRICS_TOKEN;
  process.env.METRICS_TOKEN = token;
  const h = await createHarness();
  const query = h.ctx.db.query;
  const sendCommand = h.ctx.redis.sendCommand;
  let dbCalls = 0, redisCalls = 0;
  try {
    h.ctx.db.query = (() => { dbCalls++; throw Error('Scrape attempted SQL'); }) as typeof query;
    h.ctx.redis.sendCommand = (() => { redisCalls++; throw Error('Scrape attempted Redis'); }) as typeof sendCommand;
    assert.equal((await h.app.inject('/metrics')).statusCode, 401);
    for (let i = 0; i < 100; i++) {
      const response = await h.app.inject({ url: '/metrics', headers: { authorization: `Bearer ${token}` } });
      assert.equal(response.statusCode, 200);
      assert.match(response.body, /et_metrics_snapshot_timestamp_seconds/);
    }
    await h.ctx.metrics!.refresh();
    assert.equal(dbCalls, 0);
    assert.equal(redisCalls, 0);
    assert.deepEqual((await h.app.inject('/healthz')).json(), { ok: true });
  } finally {
    h.ctx.db.query = query;
    h.ctx.redis.sendCommand = sendCommand;
    await h.close();
    if (previous === undefined) delete process.env.METRICS_TOKEN;
    else process.env.METRICS_TOKEN = previous;
  }
});

test('no token leaves instrumentation and its endpoint disabled', async () => {
  const previous = process.env.METRICS_TOKEN;
  delete process.env.METRICS_TOKEN;
  const h = await createHarness();
  try {
    assert.equal(h.ctx.metrics, undefined);
    assert.equal((await h.app.inject('/metrics')).statusCode, 404);
    assert.deepEqual((await h.app.inject('/readyz')).json(), { ok: true });
  } finally {
    await h.close();
    if (previous !== undefined) process.env.METRICS_TOKEN = previous;
  }
});
