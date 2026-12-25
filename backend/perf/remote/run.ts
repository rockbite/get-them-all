import { appendFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { performance } from 'node:perf_hooks';
import { setTimeout as delay } from 'node:timers/promises';
import { Pool } from 'pg';
import { Redis } from 'ioredis';
import { assertPerformanceEnvironment, options, target } from './guard';
import { finishEvent, integrity, playerId, seed, type Fixture } from './fixture';
import { Client } from './client';
import { Workload } from './workload';
import { Histogram, verdict } from './stats';
import { telemetry } from './telemetry';

assertPerformanceEnvironment(process.env);
const opts = options(process.argv.slice(2));
const db = new Pool({ connectionString: process.env.DATABASE_URL, max: 3, statement_timeout: 120000, connectionTimeoutMillis: 5000 });
const redis = new Redis(process.env.REDIS_URL!, { maxRetriesPerRequest: 0, commandTimeout: 2000 });
redis.on('error', () => {});
const lock = await db.connect();
let fixture: Fixture | undefined, client: Client | undefined, stopped = false, ownsLock = false;
const phases: unknown[] = []; let reportPath = '', endTriggeredAt: number | undefined;
process.once('SIGTERM', () => { stopped = true; });
process.once('SIGINT', () => { stopped = true; });
const startedAt = new Date().toISOString();
const build = JSON.parse(await readFile(new URL('./build-manifest.json', import.meta.url), 'utf8'));
let dataset: unknown;
async function report(extra = {}) {
  if (!reportPath || !fixture) return;
  await writeFile(reportPath, JSON.stringify({ schemaVersion: 1, startedAt, updatedAt: new Date().toISOString(), target, build, options: opts,
    runId: fixture.runId, occurrenceId: fixture.occurrenceId, phases,
    model: 'Open-loop scheduled operations. Claims issue score + claim + idempotent replay. Dropped work is never hidden.',
    environment: { node: process.version, runnerDeployment: process.env.RAILWAY_DEPLOYMENT_ID }, dataset,
    limitations: ['Synthetic workload; rates are operations/sec, not concurrent players or measured production multiples.',
      'No external identity/store-provider load; no push tokens. Application logging, rate limits, S3 and normal scheduler remain enabled.',
      'Private-network timing by default; --public-edge true includes Railway public TLS/edge.'], ...extra }, null, 2));
}
try {
  const held = await lock.query("SELECT pg_try_advisory_lock(hashtext('et-performance-runner')) AS held");
  if (!held.rows[0].held) throw Error('Another performance run is active; refusing overlapping measurements.');
  ownsLock = true;
  const ready = await fetch(target.apiUrl + '/readyz', { signal: AbortSignal.timeout(5000) });
  if (!ready.ok) throw Error('Performance API is not ready');
  dataset = (await db.query(`SELECT
    (SELECT count(*)::text FROM players) AS existing_players,
    (SELECT count(*)::text FROM occurrences) AS existing_occurrences,
    (SELECT count(*)::text FROM bucket_members) AS existing_members,
    (SELECT count(*)::text FROM awards) AS existing_awards,
    pg_database_size(current_database())::text AS database_bytes,
    version() AS postgres_version,current_setting('max_connections') AS max_connections,
    current_setting('shared_buffers') AS shared_buffers,current_setting('work_mem') AS work_mem`)).rows[0];
  // Atomic setup: an interrupted seed leaves no half-built event blocking the next run.
  const tx = await db.connect();
  try { await tx.query('BEGIN'); fixture = await seed(tx, opts); await tx.query('COMMIT'); }
  catch (e) { await tx.query('ROLLBACK'); fixture = undefined; throw e; }
  finally { tx.release(); }
  const directory = '/results/' + fixture.runId;
  await mkdir(directory, { recursive: true, mode: 0o700 }); reportPath = directory + '/report.json';
  await writeFile(directory + '/fixture.json', JSON.stringify(fixture), { mode: 0o600 });
  await writeFile(directory + '/requests-timeseries.jsonl', '');
  console.log(JSON.stringify({ event: 'seeded', runId: fixture.runId, players: fixture.players, occurrenceId: fixture.occurrenceId, reportPath }));
  client = new Client(opts.publicEdge ? target.publicApiUrl : target.apiUrl, fixture, opts.maxInflight);
  const work = new Workload(client, fixture, opts);
  let serial = 0, allPassed = true;
  for (const rate of opts.rates) {
    if (stopped) break;
    if (opts.scenario === 'cold-standings') {
      let cursor = '0';
      do {
        const [next, keys] = await redis.scan(cursor, 'MATCH', target.redisPrefix + 'lb:*{' + fixture.occurrenceId + '/*', 'COUNT', 1000);
        cursor = next; if (keys.length) await redis.unlink(...keys);
      } while (cursor !== '0');
    }
    client.routes.clear();
    const stopTelemetry = await telemetry(db, redis);
    const started = performance.now(), planned = rate * opts.seconds;
    const active = new Set<Promise<void>>(), busy = new Set<number>(), scheduledLatency = new Histogram();
    let scheduled = 0, dropped = 0, actorBusyDrops = 0, failures = 0, completed = 0, peakInflight = 0;
    const flowErrors: Record<string, number> = {};
    const phaseStartedAt = new Date().toISOString();
    let sampleScheduled = 0, sampleCompleted = 0, sampleDropped = 0, sampleFailures = 0;
    let sampleAt = performance.now(), sampleWrites = Promise.resolve();
    function sample() {
      const now = performance.now(), intervalSeconds = (now - sampleAt) / 1000;
      const row = { schemaVersion: 1, timestamp: new Date().toISOString(), runId: fixture!.runId, scenario: opts.scenario,
        phase: phases.length, offeredOperationsPerSecond: rate, intervalSeconds, inflight: active.size,
        scheduled: scheduled - sampleScheduled, completed: completed - sampleCompleted,
        dropped: dropped - sampleDropped, failed: failures - sampleFailures, routes: client!.interval() };
      sampleAt = now; sampleScheduled = scheduled; sampleCompleted = completed; sampleDropped = dropped; sampleFailures = failures;
      sampleWrites = sampleWrites.then(() => appendFile(directory + '/requests-timeseries.jsonl', JSON.stringify(row) + '\n'));
    }
    const sampleTimer = setInterval(sample, 1000);
    let ended: Promise<void> | undefined;
    console.log(JSON.stringify({ event: 'phase-start', scenario: opts.scenario, rate, seconds: opts.seconds }));
    try {
      while (scheduled < planned && !stopped) {
        const now = performance.now();
        if (opts.scenario === 'finalization' && !endTriggeredAt && now - started >= opts.seconds * 250) {
          endTriggeredAt = Date.now(); ended = finishEvent(db, fixture, true);
          await ended;
        }
        const due = Math.min(planned, Math.floor((now - started) * rate / 1000) + 1);
        while (scheduled < due) {
          const offset = scheduled++, index = serial++, actor = work.actor(index);
          if (active.size >= opts.maxInflight || busy.has(actor)) {
            dropped++; if (busy.has(actor)) actorBusyDrops++; continue;
          }
          busy.add(actor);
          const promise = work.step(index, actor).catch(e => {
            failures++; const code = e instanceof Error ? e.message : 'flow_failed';
            flowErrors[code] = (flowErrors[code] ?? 0) + 1;
          }).finally(() => {
            scheduledLatency.add(performance.now() - (started + offset * 1000 / rate));
            completed++; busy.delete(actor); active.delete(promise);
          });
          active.add(promise); peakInflight = Math.max(peakInflight, active.size);
        }
        await delay(5);
      }
      await Promise.all(active); await ended;
    } finally { await Promise.all(active); clearInterval(sampleTimer); sample(); await sampleWrites; }
    const wallSeconds = (performance.now() - started) / 1000;
    const routes = Object.fromEntries([...client.routes].map(([name, stats]) => [name, stats.json()]));
    const resources = await stopTelemetry();
    const p95Ms = Math.max(scheduledLatency.percentile(.95), ...Object.values(routes).map(r => r.p95Ms));
    const assessment = verdict({ planned, dropped, failures, issued: completed, p95Ms }, opts);
    if (stopped) { assessment.passed = false; assessment.reasons.push('Interrupted'); }
    const phase = { startedAt: phaseStartedAt, endedAt: new Date().toISOString(), rate, seconds: opts.seconds, planned, scheduled, completed, dropped, actorBusyDrops, failures, flowErrors,
      operationsPerSecond: completed / Math.max(opts.seconds, wallSeconds), httpRequests: Object.values(routes).reduce((n, r) => n + r.count, 0),
      wallSeconds, peakInflight, scheduledP95Ms: scheduledLatency.percentile(.95), routes, resources, ...assessment };
    phases.push(phase); await report({ status: 'running' });
    console.log(JSON.stringify({ event: 'phase-complete', rate, completed, dropped, failures, p95Ms, ...assessment }));
    if (!assessment.passed) { allPassed = false; break; }
    // Preserve real limiter windows between stages; never delete limiter keys.
    if (rate !== opts.rates.at(-1)) await delay(15000);
  }
  if (opts.scenario === 'finalization' && endTriggeredAt) {
    const deadline = Date.now() + 120000;
    while (Date.now() < deadline) {
      const state = (await db.query('SELECT state FROM occurrences WHERE id=$1', [fixture.occurrenceId])).rows[0].state;
      if (state === 'finalized') break;
      await delay(1000);
    }
  }
  const checks = await integrity(db, fixture, opts.scenario === 'finalization');
  let incorrectSaves = 0, incorrectScores = 0;
  // Read back every acknowledged write, including clients outside the top standings window.
  for (let start = 0; start < fixture.players; start += 1000) {
    const ns = Array.from({ length: Math.min(1000, fixture.players - start) }, (_, i) => start + i);
    const rows = (await db.query(`SELECT p.id,p.backup_revision,m.score FROM players p LEFT JOIN bucket_members m
      ON m.player_id=p.id AND m.occurrence_id=$2 WHERE p.id=ANY($1)`, [ns.map(n => playerId(fixture!, n)), fixture.occurrenceId])).rows;
    const indexed = new Map(rows.map(row => [row.id, row]));
    for (const n of ns) {
      const row = indexed.get(playerId(fixture, n));
      if (work.revisions.has(n) && row?.backup_revision !== work.revisions.get(n)) incorrectSaves++;
      if (work.scores.has(n) && row?.score !== work.scores.get(n)!.toIntegerString()) incorrectScores++;
    }
  }
  const claimsMatch = checks.claims === work.claimed;
  const joinsMatch = opts.scenario !== 'joins' || checks.members === work.joins;
  const passed = allPassed && !stopped && checks.passed && claimsMatch && joinsMatch && !incorrectSaves && !incorrectScores;
  const integrityResult = { ...checks, claimsMatch, joinsMatch, incorrectSaves, incorrectScores };
  const finalizedAt = checks.event.finalized_at?.getTime();
  await report({ status: passed ? 'passed' : 'failed', integrity: integrityResult,
    finalizationMsIncludingGrace: finalizedAt && endTriggeredAt ? finalizedAt - endTriggeredAt : undefined });
  console.log(JSON.stringify({ event: 'finished', passed, reportPath, integrity: integrityResult }));
  if (!passed) process.exitCode = 2;
} catch (error) {
  // Connection errors can include credentials: retain only the error class in public reports.
  await report({ status: 'failed', fatal: error instanceof Error ? error.name : 'Error' });
  console.error('Performance run failed:', error instanceof Error ? error.message.replace(/(?:postgres(?:ql)?|redis):\/\/[^\s]+/g, '[connection]') : 'Error');
  process.exitCode = 1;
} finally {
  client?.close();
  try { if (fixture) await finishEvent(db, fixture, false); }
  finally {
    if (ownsLock) await lock.query("SELECT pg_advisory_unlock(hashtext('et-performance-runner'))");
    lock.release(); redis.disconnect(); await db.end();
  }
}
