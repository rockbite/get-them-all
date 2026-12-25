import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assertPerformanceEnvironment, options, target } from './guard';
import { Histogram, verdict } from './stats';

test('performance runner rejects production, wrong services and foreign data connections', () => {
  const env = { RAILWAY_PROJECT_ID: target.projectId, RAILWAY_ENVIRONMENT_ID: target.environmentId,
    RAILWAY_SERVICE_ID: target.runnerServiceId, LTE_ENV: 'staging', LTE_REDIS_PREFIX: target.redisPrefix,
    DATABASE_URL: 'postgres://test:test@postgres.railway.internal/lte_perf', REDIS_URL: 'redis://redis.railway.internal:6379' };
  assert.doesNotThrow(() => assertPerformanceEnvironment(env));
  for (const [key, value] of Object.entries({ RAILWAY_PROJECT_ID: 'production', RAILWAY_ENVIRONMENT_ID: 'production',
    RAILWAY_SERVICE_ID: target.apiServiceId, LTE_ENV: 'production', LTE_REDIS_PREFIX: 'prod:',
    DATABASE_URL: 'postgres://test:test@postgres.railway.internal/railway', REDIS_URL: 'redis://external.example:6379' })) {
    assert.throws(() => assertPerformanceEnvironment({ ...env, [key]: value }));
  }
});
test('one-shot workloads cannot silently recycle accounts or skip load phases', () => {
  assert.throws(() => options(['--scenario', 'joins', '--players', '200', '--rates', '10,20', '--seconds', '10']));
  assert.throws(() => options(['--rates', '10,5']));
  assert.throws(() => options(['--scenario', 'finalization', '--rates', '10,20']));
  assert.throws(() => options(['--url', 'https://production.example']));
  assert.equal(options(['--scenario', 'milestones-claims', '--players', '300', '--rates', '10,20', '--seconds', '10']).players, 300);
});
test('dropped work fails a stage even if every issued request succeeded', () => {
  assert.equal(verdict({ planned: 100, dropped: 1, issued: 99, failures: 0, p95Ms: 10 }, { p95Ms: 1000, maxErrorFraction: .01 }).passed, false);
  assert.equal(verdict({ planned: 100, dropped: 0, issued: 100, failures: 0, p95Ms: 10 }, { p95Ms: 1000, maxErrorFraction: .01 }).passed, true);
});
test('histogram retains tail latency and handles empty samples', () => {
  const h = new Histogram(); assert.equal(h.percentile(.99), 0);
  for (let i = 0; i < 99; i++) h.add(10.1);
  h.add(5000); assert.equal(h.percentile(.95), 11); assert.equal(h.percentile(1), 5000);
});
