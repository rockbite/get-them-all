// Run from repository root: DATABASE_URL=postgres://.../lte_perf REDIS_URL=redis://127.0.0.1:...
// node --import ./backend/node_modules/tsx/dist/loader.mjs backend/perf/local.ts /tmp/lte-perf.json
import { fork, execFileSync } from 'node:child_process';
import { Agent, request } from 'node:http';
import { randomBytes, randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { cpus, totalmem, platform, arch } from 'node:os';
import { performance } from 'node:perf_hooks';

const mode = process.argv[3] ?? 'full';
if (!['full', 'followup'].includes(mode)) throw Error('Expected full or followup benchmark mode');
const sourceCommit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: fileURLToPath(new URL('../..', import.meta.url)), encoding: 'utf8' }).trim();
const child = fork(fileURLToPath(new URL('./server.ts', import.meta.url)), [], {
  execArgv: ['--import', fileURLToPath(new URL('../node_modules/tsx/dist/loader.mjs', import.meta.url))],
  stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
});
const pending = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void }>();
let serial = 0;
const ready = new Promise<any>((resolve, reject) => {
  child.on('message', (m: any) => {
    if (m.ready) resolve(m);
    else {
      const p = pending.get(m.id); pending.delete(m.id);
      if (m.error) p?.reject(Error(m.error)); else p?.resolve(m.result);
    }
  });
  child.on('exit', code => {
    const error = Error('Server exited: ' + code);
    reject(error); for (const p of pending.values()) p.reject(error); pending.clear();
  });
});
function rpc(action: string, extra = {}) {
  return new Promise<any>((resolve, reject) => {
    const id = ++serial; pending.set(id, { resolve, reject }); child.send({ id, action, ...extra });
  });
}
const agent = new Agent({ keepAlive: true, maxSockets: 128 });
const results: any[] = [];
const output = process.argv[2] ?? '/tmp/get-them-out-perf.json';
const headers = { 'x-game-client-id': 'com.rockbite.getthemout', 'x-client-version': '0.1.10', 'x-client-platform': 'web' };
const revisions = new Map<number, number>(), scores = new Map<number, bigint>();
const padding = new Map<number, string>();
for (const size of [8192, 262144, 1048576]) padding.set(size, randomBytes(Math.ceil(size * 3 / 4)).toString('base64').slice(0, size));
type Work = { tag: string; player: number; method?: string; path: string; body?: unknown; headers?: Record<string, string> };
type Sample = { ms: number; scheduledMs: number; status: number; bytes: number; code?: string; tag: string; result?: string };
let setup: any;
function score(player: number, target?: string): Work {
  const value = target ? BigInt(target) : (scores.get(player) ?? 0n) + 1n;
  scores.set(player, value);
  return { tag: 'score', player, method: 'PUT', path: '/v1/occurrences/occ-0001/score', body: { score: String(value) } };
}
function board(player: number): Work { return { tag: 'standings', player, path: '/v1/occurrences/occ-0001/standings?top=10&around=3' }; }
function backup(player: number, size: number, claim = false): Work {
  const revision = revisions.get(player) ?? 0;
  return { tag: claim ? 'claim' : 'backup', player, method: claim ? 'POST' : 'PUT',
    path: '/v1/account/' + (claim ? 'award-claims' : 'backup'),
    body: { playerId: 'p-perf' + player, revision, sourceRevision: revision,
      ...(claim ? { requestId: randomUUID(), awardIds: ['perf-award-' + player] } : {}),
      snapshot: { version: 1, profile: { name: 'Player', avatar: 'pilot' }, events: [],
        campaign: { version: 3, location: 0, levelIndex: 3, run: {}, gems: '2e1',
          lteAwardsApplied: claim ? ['perf-award-' + player] : [], benchmarkPadding: padding.get(size) } } } };
}
function http(work: Work, due = performance.now()): Promise<Sample> {
  const body = work.body === undefined ? undefined : JSON.stringify(work.body);
  const started = performance.now();
  return new Promise(resolve => {
    const req = request(new URL(work.path, setup.url), {
      agent, method: work.method ?? 'GET', headers: { ...headers,
        authorization: `Bearer p-perf${work.player}.${setup.secret}`, ...work.headers,
        ...(body ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) } : {}) },
    }, res => {
      const buffers: Buffer[] = [];
      res.on('data', chunk => buffers.push(chunk));
      res.on('end', () => {
        const bytes = Buffer.concat(buffers); let json: any;
        try { json = JSON.parse(bytes.toString()); } catch { /* Asset bytes. */ }
        if (res.statusCode === 200 && (work.tag === 'backup' || work.tag === 'claim')) revisions.set(work.player, json.revision);
        resolve({ ms: performance.now() - started, scheduledMs: performance.now() - due,
          status: res.statusCode ?? 0, bytes: bytes.length, code: json?.error?.code, tag: work.tag, result: json?.result });
      });
    });
    req.setTimeout(10000, () => req.destroy(Error('request timeout')));
    req.on('error', error => resolve({ ms: performance.now() - started, scheduledMs: performance.now() - due,
      status: 0, bytes: 0, code: error.message, tag: work.tag }));
    req.end(body);
  });
}
function summary(samples: Sample[]) {
  const times = samples.map(s => s.ms).sort((a, b) => a - b), schedules = samples.map(s => s.scheduledMs).sort((a, b) => a - b);
  const pct = (a: number[], p: number) => +(a[Math.min(a.length - 1, Math.floor(a.length * p))] ?? 0).toFixed(2);
  const statuses: Record<string, number> = {}, errors: Record<string, number> = {}, outcomes: Record<string, number> = {};
  for (const s of samples) {
    statuses[s.status] = (statuses[s.status] ?? 0) + 1;
    if (s.code) errors[s.code] = (errors[s.code] ?? 0) + 1;
    if (s.result) outcomes[s.result] = (outcomes[s.result] ?? 0) + 1;
  }
  return { count: samples.length, p50Ms: pct(times, .5), p95Ms: pct(times, .95), p99Ms: pct(times, .99),
    maxMs: pct(times, 1), scheduledP95Ms: pct(schedules, .95), statuses, errors, outcomes,
    responseMiB: samples.reduce((n, s) => n + s.bytes, 0) / 1048576 };
}
async function record(name: string, samples: Sample[], wallMs: number, workload: object) {
  const metrics = await rpc('finish');
  const result = { name, ...workload, wallMs, rps: samples.length / (wallMs / 1000), ...summary(samples),
    byRoute: Object.fromEntries([...new Set(samples.map(s => s.tag))].map(tag => [tag, summary(samples.filter(s => s.tag === tag))])), metrics };
  results.push(result);
  console.log(JSON.stringify({ name, rps: +result.rps.toFixed(1), p95Ms: result.p95Ms, statuses: result.statuses,
    poolQueue: metrics.pool.maxWaiting, rebuilds: metrics.snapshotRebuilds, cpu: +metrics.cpuPercent.toFixed(1) }));
  await save();
}
async function save(extra = {}) {
  const { secret: _secret, ...safeSetup } = setup;
  await writeFile(output, JSON.stringify({ recordedAt: new Date().toISOString(), sourceCommit, mode,
    host: { platform: platform(), arch: arch(), cpu: cpus()[0].model, logicalCpus: cpus().length, ramGiB: totalmem() / 1073741824 },
    setup: safeSetup, notes: ['Recommended DB limits: perf/compose.yaml (PG17: 2 CPU/1GiB, Redis7: 1 CPU/256MiB); the runner does not enforce external container limits.',
      'API and generator are separate host Node processes. API logs disabled; no production scheduler except explicit finalization.',
      'Real loopback HTTP with authentication and rate limits. Each scenario resets only its own limiter keys.',
      'Assets use local PostgreSQL fallback, not production object storage. Snapshot padding is incompressible synthetic text.',
      'Short burst/stepped-load tests, not a production capacity or long-duration memory assessment.'], results, ...extra }, null, 2));
}
async function burst(name: string, count: number, concurrency: number, task: (i: number) => Work, cold = false) {
  await rpc('begin', { cold }); const started = performance.now(), samples: Sample[] = [];
  let next = 0;
  await Promise.all(Array.from({ length: concurrency }, async () => {
    for (;;) { const i = next++; if (i >= count) break; samples.push(await http(task(i))); }
  }));
  await record(name, samples, performance.now() - started, { model: 'closed-loop burst', concurrency });
}
const spread = (i: number) => (i % 20) * 200 + Math.floor(i / 20) % 200;
async function mixed(rate: number, seconds: number, heavy = false, label = '') {
  await rpc('begin'); const started = performance.now(), samples: Sample[] = [], active = new Set<Promise<void>>();
  let issued = 0, dropped = 0, maxActive = 0;
  const count = rate * seconds;
  const task = (i: number) => {
    const player = (i * 73) % 4000, kind = i % 10;
    if (kind < 4) return score(player);
    if (kind < 6) return board(player);
    if (kind === 7 && heavy) return { tag: 'asset', player, path: setup.assetPath, headers: { range: 'bytes=0-65535' } };
    if (kind < 8) return { tag: 'account', player, path: '/v1/account' };
    if (kind === 8) return { tag: 'calendar', player, path: '/v1/calendar' };
    return backup(player, heavy ? 262144 : 8192);
  };
  while (issued < count) {
    const dueCount = Math.min(count, Math.floor((performance.now() - started) * rate / 1000) + 1);
    while (issued < dueCount) {
      const i = issued++;
      if (active.size >= 128) { dropped++; continue; }
      const promise = http(task(i), started + i * 1000 / rate).then(s => { samples.push(s); }).finally(() => active.delete(promise));
      active.add(promise); maxActive = Math.max(maxActive, active.size);
    }
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  await Promise.all(active);
  await record(label + (heavy ? 'mixed-heavy-' : 'mixed-') + rate + 'rps', samples, performance.now() - started,
    { model: 'open-loop', offeredRps: rate, seconds, dropped, maxActive,
      mix: heavy ? '40% score,20% standings,10% account,10% asset,10% calendar,10% 256KiB backup'
        : '40% score,20% standings,20% account,10% calendar,10% 8KiB backup' });
}
try {
  setup = await ready;
  console.log('Seeded 6000 players, 20 full LTE buckets; starting local HTTP tests.');
  if (mode === 'followup') {
    await burst('score-hot-c32', 600, 32, i => score(i % 200));
    await burst('score-spread-c32', 600, 32, i => score(spread(i)));
    await burst('standings-warm-c32', 1200, 32, i => board(spread(i)));
    await burst('standings-cold-hot-c64', 200, 64, i => board(i), true);
    for (const rate of [600, 1000, 1500, 2000]) await mixed(rate, 8);
    await mixed(600, 8, true);
  } else {
    for (const c of [8, 32, 64]) await burst('join-c' + c, 200, c, i => ({ tag: 'join', player: 4000 + [8, 32, 64].indexOf(c) * 200 + i,
      method: 'POST', path: '/v1/occurrences/occ-0001/join' }));
    for (const c of [8, 32, 64]) {
      await burst('score-hot-c' + c, 600, c, i => score(i % 200));
      await burst('score-spread-c' + c, 600, c, i => score(spread(i)));
    }
    for (const c of [8, 32, 64]) await burst('standings-warm-c' + c, 600, c, i => board(spread(i)));
    await burst('standings-cold-hot-c64', 200, 64, i => board(i), true);
    await burst('account-c32', 600, 32, i => ({ tag: 'account', player: i, path: '/v1/account' }));
    await burst('calendar-c32', 600, 32, i => ({ tag: 'calendar', player: i, path: '/v1/calendar' }));
    await burst('award-list-c32', 600, 32, i => ({ tag: 'awards', player: 5000 + i % 200, path: '/v1/awards' }));
    for (const size of [8192, 262144, 1048576]) await burst('backup-' + size + 'bytes-c16', 128, 16, i => backup(5300 + i, size));
    await burst('asset-64KiB-c32', 400, 32, i => ({ tag: 'asset', player: i, path: setup.assetPath, headers: { range: 'bytes=0-65535' } }));
    for (const rate of [100, 300, 600, 1500, 2000]) await mixed(rate, 8);
    await burst('score-all-milestones-c32', 200, 32, i => score(2000 + i, setup.thresholds.at(-1)));
    await burst('reward-claim-c32', 200, 32, i => backup(5000 + i, 8192, true));
  }
  await rpc('qualify'); await rpc('begin');
  const finalization = await rpc('finalize'), finalizationMetrics = await rpc('finish');
  console.log('Finalization:', JSON.stringify(finalization));
  await save({ finalization, finalizationMetrics });
  if (results.some(r => Object.keys(r.statuses).some(s => +s < 200 || +s >= 300)) ||
      finalization.buckets.inconsistent || finalization.missingPlaces || finalization.cachedBucketSizeMismatches.length ||
      finalization.buckets.members !== (mode === 'full' ? 4600 : 4000) || finalization.claims !== (mode === 'full' ? 200 : 0) ||
      finalization.awards.filter((a: { kind: string }) => a.kind === 'rank').reduce((n: number, a: { count: number }) => n + a.count, 0) !== finalization.buckets.members ||
      finalization.occurrence.some((o: { state: string; finalize_error: string | null }) => o.state !== 'finalized' || o.finalize_error))
    throw Error('HTTP failures or finalization integrity errors; inspect the saved results');
  console.log('Results:', output);
} finally {
  agent.destroy();
  if (child.connected) await rpc('close').catch(() => child.kill('SIGTERM'));
}
