import test from 'node:test';
import assert from 'node:assert/strict';
import { request } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import Fastify from 'fastify';
import { BackendMetrics } from '../src/monitoring/metrics';
import { registerBackupMonitoring } from '../src/monitoring/backups';
import { createHarness } from './harness';
import { gate } from './competitionFixture';

const headers = { 'x-client-version': '0.1.16', 'x-client-platform': 'android', 'content-type': 'application/json' };
function fixture() {
  const metrics = new BackendMetrics({ totalCount: 0, idleCount: 0, waitingCount: 0 }, () => {});
  const logs: { backup?: Record<string, unknown> }[] = [];
  const app = Fastify({ logger: { stream: { write: (line: string) => { logs.push(JSON.parse(line)); } } } });
  registerBackupMonitoring(app, metrics);
  app.put('/v1/account/backup', { bodyLimit: 1024 }, req => req.body);
  return { app, metrics, logs };
}

test('backup monitoring preserves bodies and limits, attributes version/size and detects legacy analytics', async t => {
  const { app, metrics } = fixture();
  t.after(async () => { await app.close(); metrics.close(); });
  const body = { snapshot: { campaign: { analytics: { pending: [{ event: 'private-not-logged' }] } } } };
  const response = await app.inject({ method: 'PUT', url: '/v1/account/backup', headers, payload: body });
  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.json(), body);
  assert.equal((await app.inject({ method: 'PUT', url: '/v1/account/backup', headers, payload: 'invalid json' })).statusCode, 400);
  assert.equal((await app.inject({ method: 'PUT', url: '/v1/account/backup', headers, payload: JSON.stringify({ text: 'a'.repeat(2048) }) })).statusCode, 413);
  await metrics.refresh();
  const text = metrics.read();
  assert.match(text, /et_backup_duration_seconds_count\{client_version="0.1.16",platform="android",outcome="2xx"\} 1/);
  assert.match(text, /et_backup_duration_seconds_count\{client_version="0.1.16",platform="android",outcome="4xx"\} 2/);
  assert.match(text, /et_backup_pending_analytics_events_sum\{client_version="0.1.16",platform="android"\} 1/);
  assert.ok(text.includes(`et_backup_body_bytes_sum{client_version="0.1.16",platform="android",kind="complete"} ${Buffer.byteLength(JSON.stringify(body))}`));
  assert.match(text, /et_backup_in_flight 0/);
  assert.match(text, /et_backup_phase_duration_seconds_count\{client_version="0.1.16",platform="android",phase="body_parse"\} 2/);
  assert.doesNotMatch(text, /private-not-logged/);
  for (let n = 0; n < 100; n++) metrics.backupVersion(`1.0.${n}`);
  assert.equal(metrics.backupVersion('2.0.0'), 'other');
  assert.equal(metrics.backupVersion('private-client'), 'unknown');
  assert.equal(metrics.backupVersion('0.1.16'), '0.1.16');
});

test('a partial upload disconnect is counted exactly once without entering the handler', { timeout: 5000 }, async t => {
  const { app, metrics, logs } = fixture(), received = gate(), aborted = gate();
  let handled = false;
  app.addHook('preHandler', (_req, _reply, done) => { handled = true; done(); });
  app.addHook('preParsing', (_req, _reply, payload, done) => {
    payload.once('data', () => received.release());
    done(null, payload);
  });
  app.addHook('onRequestAbort', (_req, done) => { aborted.release(); done(); });
  const address = await app.listen({ port: 0, host: '127.0.0.1' });
  t.after(async () => { await app.close(); metrics.close(); });
  const upload = request(address + '/v1/account/backup', { method: 'PUT', headers: { ...headers, 'content-length': '100', 'x-railway-request-id': 'test-request_123' } });
  upload.on('error', () => {});
  upload.write('{"snapshot":');
  await received.promise;
  await delay(50);
  upload.destroy();
  await aborted.promise;
  await metrics.refresh();
  assert.equal(handled, false);
  assert.match(metrics.read(), /outcome="aborted"\} 1/);
  assert.match(metrics.read(), /kind="incomplete"\} 12/);
  assert.match(metrics.read(), /et_backup_in_flight 0/);
  assert.match(metrics.read(), /phase="body_first_byte"\} 1/);
  assert.match(metrics.read(), /phase="body_transfer_incomplete"\} 1/);
  assert.match(metrics.read(), /phase="body_max_gap_incomplete"\} 1/);
  const diagnostic = logs.find(line => line.backup)?.backup;
  assert.equal(diagnostic?.declaredBytes, 100);
  assert.equal(diagnostic?.receivedBytes, 12);
  assert.equal(diagnostic?.bytesBeforeMaxGap, 12);
  assert.equal(diagnostic?.chunks, 1);
  assert.equal(diagnostic?.railwayRequestId, 'test-request_123');
  assert.ok(Number((diagnostic?.seconds as Record<string, number>).body_max_gap_incomplete) >= 0.04);
  assert.doesNotMatch(metrics.read(), /phase="body_transfer"/);
  assert.doesNotMatch(metrics.read(), /phase="body_parse"/);
});

test('delayed first byte and chunk delivery are measured separately from parsing', { timeout: 5000 }, async t => {
  const { app, metrics } = fixture(), parsing = gate(), received = gate();
  app.addHook('preParsing', (_req, _reply, payload, done) => {
    payload.once('data', () => received.release());
    parsing.release();
    done(null, payload);
  });
  const address = await app.listen({ port: 0, host: '127.0.0.1' });
  t.after(async () => { await app.close(); metrics.close(); });
  const body = JSON.stringify({ snapshot: { text: 'unchanged' } });
  const upload = request(address + '/v1/account/backup', { method: 'PUT', headers: { ...headers, 'content-length': String(Buffer.byteLength(body)) } });
  t.after(() => upload.destroy());
  const response = new Promise<string>((resolve, reject) => {
    upload.on('error', reject);
    upload.on('response', res => {
      assert.equal(res.statusCode, 200);
      let result = '';
      res.setEncoding('utf8').on('data', chunk => { result += chunk; }).on('end', () => resolve(result));
    });
  });
  upload.flushHeaders();
  await parsing.promise;
  await delay(100);
  upload.write(body.slice(0, 12));
  await received.promise;
  await delay(100);
  upload.end(body.slice(12));
  assert.equal(await response, body);
  await metrics.refresh();
  const text = metrics.read();
  const seconds = (name: string) => Number(text.match(new RegExp(`et_backup_phase_duration_seconds_sum\\{[^\\n]*phase="${name}"\\} ([^\\n]+)`))?.[1]);
  assert.ok(seconds('body_first_byte') >= 0.08);
  assert.ok(seconds('body_transfer') >= 0.08);
  assert.ok(seconds('body_max_gap') >= 0.08);
  assert.ok(seconds('body_max_gap') <= seconds('body_transfer'));
  assert.ok(seconds('body_parse') < seconds('body_first_byte') / 2);
  const parts = seconds('body_first_byte') + seconds('body_transfer') + seconds('body_parse');
  assert.ok(Math.abs(parts - seconds('body_and_parse')) < 0.01);
  assert.doesNotMatch(text, /phase="body_first_byte_incomplete"|phase="body_transfer_incomplete"/);
});

test('disconnect before the first byte records only unfinished waiting', { timeout: 5000 }, async t => {
  const { app, metrics } = fixture(), parsing = gate(), aborted = gate();
  app.addHook('preParsing', (_req, _reply, payload, done) => { parsing.release(); done(null, payload); });
  app.addHook('onRequestAbort', (_req, done) => { aborted.release(); done(); });
  const address = await app.listen({ port: 0, host: '127.0.0.1' });
  t.after(async () => { await app.close(); metrics.close(); });
  const upload = request(address + '/v1/account/backup', { method: 'PUT', headers: { ...headers, 'content-length': '100' } });
  t.after(() => upload.destroy());
  upload.on('error', () => {});
  upload.flushHeaders();
  await parsing.promise;
  upload.destroy();
  await aborted.promise;
  await metrics.refresh();
  assert.match(metrics.read(), /phase="body_first_byte_incomplete"\} 1/);
  assert.doesNotMatch(metrics.read(), /phase="body_first_byte"|phase="body_transfer"|phase="body_parse"/);
  assert.match(metrics.read(), /kind="incomplete"\} 0/);
  assert.match(metrics.read(), /et_backup_in_flight 0/);
});

test('real backup writes expose pool and SQL timing without changing saves or conflicts', async () => {
  const oldToken = process.env.METRICS_TOKEN;
  process.env.METRICS_TOKEN = 'backup-monitoring-integration-token-12345';
  const h = await createHarness();
  try {
    const client = { ...headers, 'x-game-client-id': h.ctx.config.gameClientId };
    const registration = (await h.app.inject({ method: 'POST', url: '/v1/players', headers: client, payload: { installationId: crypto.randomUUID() } })).json();
    const auth = { ...client, authorization: 'Bearer ' + registration.playerId + '.' + registration.secret };
    const snapshot = { version: 1, profile: { name: 'Rider', avatar: 'pilot' }, campaign: { version: 3, location: 0, levelIndex: 0, run: { stations: [1] } }, events: [] };
    const upload = () => h.app.inject({ method: 'PUT', url: '/v1/account/backup', headers: auth,
      payload: { playerId: registration.playerId, revision: 0, sourceRevision: 0, snapshot } });
    assert.equal((await upload()).statusCode, 200);
    const conflict = await upload();
    assert.equal(conflict.statusCode, 409);
    assert.equal(conflict.json().error.code, 'save_conflict');
    assert.deepEqual((await h.ctx.db.query('SELECT backup,backup_revision FROM players WHERE id=$1', [registration.playerId])).rows,
      [{ backup: snapshot, backup_revision: 1 }]);
    await h.ctx.metrics!.refresh();
    assert.match(h.ctx.metrics!.read(), /phase="pool"\} 2/);
    assert.match(h.ctx.metrics!.read(), /phase="write"\} 2/);
    assert.match(h.ctx.metrics!.read(), /et_database_phase_duration_seconds_count\{operation="save",phase="query",outcome="success"\} 2/);
    assert.doesNotMatch(h.ctx.metrics!.read(), new RegExp(registration.playerId));
  } finally {
    await h.close();
    if (oldToken === undefined) delete process.env.METRICS_TOKEN; else process.env.METRICS_TOKEN = oldToken;
  }
});
