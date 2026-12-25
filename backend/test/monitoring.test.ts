import assert from 'node:assert/strict';
import { test } from 'node:test';
import Fastify from 'fastify';
import { BackendMetrics } from '../src/monitoring/metrics';
import { registerMetrics } from '../src/monitoring/http';
const token = 'local-test-token-that-is-at-least-32-characters';
function fixture() {
  let unexpected = 0;
  const pool = new Proxy({ totalCount: 3, idleCount: 2, waitingCount: 0 }, {
    get(target, key) {
      if (key in target) return target[key as keyof typeof target];
      unexpected++;
      throw Error('Unexpected pool access: ' + String(key));
    },
  });
  const warnings: unknown[] = [];
  const metrics = new BackendMetrics(pool, error => warnings.push(error));
  const app = Fastify();
  registerMetrics(app, metrics, token);
  app.get('/v1/players/:id', async () => ({ ok: true }));
  app.get('/v1/failure', async () => { throw Error('fixture failure'); });
  return { app, metrics, warnings, unexpected: () => unexpected };
}
test('scrapes are authenticated cached reads without datastore I/O or recursive metrics', async t => {
  const f = fixture();
  t.after(async () => { await f.app.close(); f.metrics.close(); });
  await f.metrics.start();
  assert.equal((await f.app.inject('/metrics')).statusCode, 401);
  assert.equal((await f.app.inject({ url: '/metrics', headers: { authorization: 'Bearer wrong' } })).statusCode, 401);
  const before = f.metrics.read();
  const responses = await Promise.all(Array.from({ length: 100 }, () => f.app.inject({ url: '/metrics', headers: { authorization: `Bearer ${token}` } })));
  for (const response of responses) { assert.equal(response.statusCode, 200); assert.equal(response.body, before); }
  await f.metrics.refresh();
  assert.equal(f.unexpected(), 0);
  assert.equal(f.warnings.length, 0);
  assert.doesNotMatch(f.metrics.read(), /route="\/metrics"/);
  assert.match(f.metrics.read(), /et_db_pool_connections\{state="used"\} 1/);
});
test('bounded routes preserve success, failure and not-found responses', async t => {
  const f = fixture();
  t.after(async () => { await f.app.close(); f.metrics.close(); });
  for (let i = 0; i < 100; i++) {
    const response = await f.app.inject(`/v1/players/private-id-${i}?secret=private-query`);
    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.json(), { ok: true });
    assert.equal((await f.app.inject(`/unknown-${i}`)).statusCode, 404);
  }
  assert.equal((await f.app.inject('/v1/failure')).statusCode, 500);
  await f.metrics.refresh();
  assert.doesNotMatch(f.metrics.read(), /private-id|private-query|unknown-\d/);
  assert.match(f.metrics.read(), /et_http_requests_total\{method="GET",route="\/v1\/players\/:id",status_class="2xx"\} 100/);
  assert.match(f.metrics.read(), /route="__unmatched__",status_class="4xx"\} 100/);
  assert.match(f.metrics.read(), /et_http_in_flight 0/);
  assert.equal(f.unexpected(), 0);
});
test('observation failures do not change player responses and are surfaced', async t => {
  const f = fixture();
  t.after(async () => { await f.app.close(); f.metrics.close(); });
  const counter = f.metrics.registry.getSingleMetric('et_http_requests_total')!;
  counter.labels = () => { throw Error('broken collector fixture'); };
  const response = await f.app.inject('/v1/players/example');
  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.json(), { ok: true });
  await f.metrics.refresh();
  assert.match(f.metrics.read(), /et_metrics_observation_errors_total 1/);
  assert.equal(f.warnings.length, 1);
});
test('failed refresh retains the last snapshot until recovery', async t => {
  const f = fixture();
  t.after(async () => { await f.app.close(); f.metrics.close(); });
  await f.metrics.refresh();
  const before = f.metrics.read();
  const original = f.metrics.registry.metrics.bind(f.metrics.registry);
  f.metrics.registry.metrics = async () => { throw Error('serialization failed'); };
  await f.metrics.refresh();
  assert.equal(f.metrics.read(), before);
  f.metrics.registry.metrics = original;
  await f.metrics.refresh();
  assert.match(f.metrics.read(), /et_metrics_observation_errors_total 1/);
  assert.equal(f.unexpected(), 0);
});

test('concurrent refreshes coalesce and closing stops collection', async t => {
  const f = fixture();
  t.after(async () => { await f.app.close(); f.metrics.close(); });
  const original = f.metrics.registry.metrics.bind(f.metrics.registry);
  let calls = 0;
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  f.metrics.registry.metrics = async () => { calls++; await gate; return original(); };
  const refreshes = Array.from({ length: 50 }, () => f.metrics.refresh());
  assert.equal(calls, 1);
  release();
  await Promise.all(refreshes);
  f.metrics.close();
  await f.metrics.refresh();
  assert.equal(calls, 1);
});
