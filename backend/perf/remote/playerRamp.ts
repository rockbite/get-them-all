// Replays aggregate production counts against synthetic accounts in the guarded performance project.
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { mkdir, writeFile } from 'node:fs/promises';
import { Pool } from 'pg';
import { Redis } from 'ioredis';
import { BigNumber } from '../../../src/game-data/BigNumber';
import { Client } from './client';
import { seed, finishEvent, integrity, playerId, type Fixture } from './fixture';
import { assertPerformanceEnvironment, options, target } from './guard';
import { Histogram } from './stats';
import { telemetry } from './telemetry';
import { Workload } from './workload';

assertPerformanceEnvironment(process.env);
const [encoded, scale, duration] = process.argv.slice(2);
const baseline: { activePlayers: number; routes: Record<string, number> } = JSON.parse(
  Buffer.from(encoded, 'base64').toString(),
);
const multiplier = Number(scale),
  minutes = Number(duration),
  players = baseline.activePlayers * multiplier;
const routes = Object.entries(baseline.routes);
if (
  ![1, 2, 5, 10, 20].includes(multiplier) ||
  !Number.isInteger(minutes) ||
  minutes < 1 ||
  minutes > 30 ||
  !Number.isInteger(players) ||
  players < 1 ||
  players > 20000 ||
  routes.some(([, n]) => !Number.isSafeInteger(n) || n <= 0)
)
  throw Error('Invalid ramp plan');
const planned = routes.reduce((sum, [, n]) => sum + n * multiplier, 0);
if (planned < players || planned > 60000) throw Error('Unsupported requests per minute');
const db = new Pool({ connectionString: process.env.DATABASE_URL, max: 3, statement_timeout: 120000 });
const redis = new Redis(process.env.REDIS_URL!);
const lock = await db.connect();
const fixtures: Fixture[] = [];
const clients: Client[] = [];
const opts = { ...options([]), players, scenario: 'scores' as const };
function check(condition: unknown, name: string): asserts condition {
  if (!condition) throw Error(name);
}
try {
  check(
    (await lock.query("SELECT pg_try_advisory_lock(hashtext('et-performance-runner')) AS ok")).rows[0].ok,
    'Run already active',
  );
  await lock.query('BEGIN');
  const joinCount = (baseline.routes['POST /v1/occurrences/:id/join'] ?? 0) * multiplier * minutes;
  const prejoined = players - joinCount;
  check(prejoined > 0, 'Too few distinct returning players');
  const f = await seed(lock, opts, prejoined);
  await lock.query('COMMIT');
  fixtures.push(f);
  const client = new Client(target.apiUrl, f, 512),
    prep = new Client(target.apiUrl, f, 8);
  clients.push(client, prep);
  const work = new Workload(client, f, opts),
    setup = new Workload(prep, f, opts);
  const preflightStarted = Date.now();
  await setup.step(0, 0, 'saves');
  work.revisions.set(0, 1);
  const id = playerId(f, 0);
  const key = (await prep.request('create-key', 0, '/v1/account/key', 'POST', { playerId: id })).key;
  const preview = await prep.request(
    'recovery-preview',
    0,
    '/v1/account/recover',
    'POST',
    { key },
    undefined,
    undefined,
    null,
  );
  const session = await prep.request(
    'recovery-login',
    0,
    '/v1/account/recover',
    'POST',
    { key, confirmedRevision: preview.revision },
    undefined,
    undefined,
    null,
  );
  await prep.request(
    'recovered-account',
    0,
    '/v1/account',
    'GET',
    undefined,
    (a) => check(a.playerId === id, 'wrong_recovered_account'),
    undefined,
    id + '.' + session.secret,
  );
  const loginPreflightMs = Date.now() - preflightStarted;

  // Interleave routes in their measured proportions. Every actor gets a turn before it repeats.
  const cycle = routes
    .flatMap(([route, count]) =>
      Array.from({ length: count * multiplier }, (_, i) => ({
        route,
        position: (i + 0.5) / (count * multiplier),
      })),
    )
    .sort((a, b) => a.position - b.position);
  const awards = new Map<number, string[]>();
  let claimNo = 0;
  for (let m = 0; m < minutes; m++)
    for (const entry of cycle)
      if (entry.route === 'POST /v1/account/award-claims') {
        const actor = claimNo++;
        check(actor < players, 'More claims than distinct eligible actors');
        const score = await prep.request(
          'prepare-award',
          actor,
          '/v1/occurrences/' + f.occurrenceId + '/score',
          'PUT',
          { score: f.threshold },
        );
        const ids = score.vestedAwards.map((a: { id: string }) => a.id);
        check(ids.length, 'Missing synthetic award');
        awards.set(actor, ids);
        work.scores.set(actor, new BigNumber(f.threshold));
      }
  let nextClaim = 0,
    nextJoin = prejoined;
  const sessions: { playerId: string; secret: string }[] = [];
  let authenticatedNewSessions = 0;
  async function send(route: string, actor: number, serial: number) {
    const user = playerId(f, actor);
    switch (route) {
      case 'PUT /v1/occurrences/:id/score':
        return work.step(serial, actor, 'scores');
      case 'GET /v1/occurrences/:id/standings':
        return work.step(serial, actor, 'standings');
      case 'PUT /v1/account/backup':
        return work.step(serial, actor, 'saves');
      case 'PUT /v1/account/campaign-progress':
        return work.step(1, actor, 'campaign');
      case 'GET /v1/account/campaign-leaderboard':
        return work.step(0, actor, 'campaign');
      case 'GET /v1/content/:asset':
        return work.step(serial, actor, 'downloads');
      case 'POST /v1/players': {
        const s = await client.request(
          'registration',
          actor,
          '/v1/players',
          'POST',
          { installationId: randomUUID() },
          undefined,
          undefined,
          null,
        );
        check(s.playerId && s.secret, 'missing_issued_credential');
        sessions.push(s);
        return;
      }
      case 'GET /v1/account': {
        const s = sessions.shift();
        await client.request(
          'account',
          actor,
          '/v1/account',
          'GET',
          undefined,
          (a) => check(a.playerId === (s?.playerId ?? user), 'account_identity'),
          undefined,
          s && s.playerId + '.' + s.secret,
        );
        if (s) authenticatedNewSessions++;
        return;
      }
      case 'POST /v1/legacy-ad-tickets/claim':
        return client.request(
          'purchase-validation',
          actor,
          '/v1/legacy-ad-tickets/claim',
          'POST',
          { purchaseToken: 'et-perf-receipt-' + f.runId + '-' + actor },
          (v) => check(typeof v.receiptId === 'string', 'missing_purchase_wallet'),
        );
      case 'POST /v1/occurrences/:id/join':
        return client.request('lte-join', actor, '/v1/occurrences/' + f.occurrenceId + '/join', 'POST', {}, (v) =>
          check(v.created === true, 'join_not_new'),
        );
      case 'POST /v1/remote-config/exposures':
        return client.request(
          'exposure',
          actor,
          '/v1/remote-config/exposures',
          'POST',
          { playerId: user, userId: randomUUID(), items: [{ key: 'perf_experiment', test: 1, used: true }] },
          (v) => check(v.ok, 'exposure_failed'),
        );
      case 'POST /v1/account/award-claims': {
        const ids = awards.get(actor)!;
        const requestId = randomUUID();
        const r = await client.request(
          'award-claim',
          actor,
          '/v1/account/award-claims',
          'POST',
          { ...work.snapshot(actor, ids), requestId, awardIds: ids },
          (v) => check(v.requestId === requestId, 'claim_receipt'),
        );
        work.revisions.set(actor, r.revision);
        return;
      }
      case 'GET /v1/calendar':
      case 'GET /v1/awards':
      case 'GET /v1/remote-config':
      case 'GET /v1/legacy-ad-tickets':
        return client.request(route, actor, route.slice(4));
      default:
        throw Error('Unsupported observed route: ' + route);
    }
  }
  const startAt = new Date().toISOString(),
    start = performance.now();
  const completedLatency = new Histogram(),
    busy = new Set<number>(),
    pending = new Set<Promise<void>>();
  const errors: Record<string, number> = {},
    actors = new Set<number>(),
    samples = [];
  const collect = await telemetry(db, redis);
  let dropped = 0,
    peakInFlight = 0,
    completed = 0;
  for (let m = 0; m < minutes; m++)
    for (let i = 0; i < cycle.length; i++) {
      const serial = m * planned + i,
        due = start + (serial * 60000) / planned;
      const wait = due - performance.now();
      if (wait > 0) await delay(wait);
      if (i % Math.max(1, Math.floor(planned / 12)) === 0)
        samples.push({ second: (performance.now() - start) / 1000, completed, dropped, inflight: pending.size });
      const route = cycle[i].route;
      let actor = serial % players;
      if (route === 'POST /v1/account/award-claims') actor = nextClaim++;
      if (route === 'POST /v1/occurrences/:id/join') actor = nextJoin++;
      if (actor >= prejoined && (route.endsWith('/score') || route.endsWith('/standings'))) actor %= prejoined;
      actors.add(actor);
      if (busy.has(actor) || pending.size >= 512) {
        dropped++;
        continue;
      }
      busy.add(actor);
      const task = send(route, actor, serial)
        .catch((e) => {
          const msg = String(e.message);
          errors[msg] = (errors[msg] ?? 0) + 1;
        })
        .finally(() => {
          completedLatency.add(performance.now() - due);
          completed++;
          busy.delete(actor);
          pending.delete(task);
        });
      pending.add(task);
      peakInFlight = Math.max(peakInFlight, pending.size);
    }
  await Promise.all(pending);
  const elapsedSeconds = (performance.now() - start) / 1000,
    resources = await collect();
  const stats = Object.fromEntries([...client.routes].map(([k, v]) => [k, v.json()]));
  const failed = Object.values(errors).reduce((a, b) => a + b, 0);
  const checks = await integrity(db, f);
  const worstP95 = Math.max(completedLatency.percentile(0.95), ...Object.values(stats).map((x) => x.p95Ms));
  const result = {
    runId: f.runId,
    runnerDeployment: process.env.RAILWAY_DEPLOYMENT_ID,
    startAt,
    endAt: new Date().toISOString(),
    multiplier,
    minutes,
    players,
    distinctScheduledActors: actors.size,
    planned: planned * minutes,
    completed,
    failed,
    dropped,
    elapsedSeconds,
    peakInFlight,
    worstP95,
    successfulRps: (completed - failed) / elapsedSeconds,
    loginPreflightMs,
    authenticatedNewSessions,
    errors,
    routes: stats,
    samples,
    resources,
    checks,
    passed:
      checks.passed && actors.size === players && dropped === 0 && failed / completed <= 0.01 && worstP95 <= 1000,
  };
  const dir = '/results/player-ramp-' + f.runId;
  await mkdir(dir, { mode: 0o700, recursive: true });
  await writeFile(dir + '/report.json', JSON.stringify(result, null, 2));
  console.log(
    JSON.stringify({
      event: 'result',
      runId: f.runId,
      multiplier,
      players,
      completed,
      dropped,
      failed,
      worstP95,
      passed: result.passed,
    }),
  );
} finally {
  await lock.query('ROLLBACK').catch(() => {});
  for (const f of fixtures) await finishEvent(db, f, false);
  for (const c of clients) c.close();
  lock.release();
  await redis.quit();
  await db.end();
}
