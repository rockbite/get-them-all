// Disposable local benchmark server. Never loads dev.env or contacts production services.
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
import { monitorEventLoopDelay, performance } from 'node:perf_hooks';
import { Pool } from 'pg';
import { createHarness } from '../test/harness';
import { currentMonsterSkin } from '../../src/lte/content/currentMonsterSkin';
import { canonicalThreshold } from '../../src/lte/content/canonicalThreshold';
import { standings } from '../src/competition/standings';
import { sweep } from '../src/calendar/sweep';

for (const key of ['DATABASE_URL', 'REDIS_URL']) {
  const uri = new URL(process.env[key] ?? '');
  if (uri.hostname !== '127.0.0.1') throw Error('Benchmark requires loopback databases');
  if (key === 'DATABASE_URL' && uri.pathname !== '/lte_perf') throw Error('Use disposable lte_perf database');
}
for (const key of Object.keys(process.env)) {
  if (/^(LTE_BUCKET|FIREBASE|GOOGLE_APPLICATION_CREDENTIALS|VAPID|FCM)/.test(key)) delete process.env[key];
}
Object.assign(process.env, {
  LTE_ENV: 'local', HOST: '127.0.0.1', PORT: '5199', LTE_REDIS_PREFIX: 'local-perf:',
  LTE_GAME_CLIENT_ID: 'com.rockbite.getthemout', LTE_CONTENT_DIR: fileURLToPath(new URL('../lte', import.meta.url)),
  LTE_CORS_ORIGINS: '', LTE_TRUST_PROXY: 'false', LTE_CALENDAR_POLL_S: '60', LTE_NEXT_LOOKAHEAD_DAYS: '7',
  LTE_MIN_LEAD_S: '0', LTE_MIN_DURATION_S: '60', LTE_END_CHANGE_NOTICE_S: '60', LTE_FINALIZE_GRACE_S: '10', LTE_SWEEP_MS: '1000',
});
const monitor = new Pool({ connectionString: process.env.DATABASE_URL, max: 1 });
await monitor.query('CREATE EXTENSION IF NOT EXISTS pg_stat_statements');
const h = await createHarness(), { ctx, app } = h;
const start = h.clock.now(), end = new Date(+start + 3600000);
const secret = Buffer.alloc(32, 7), hash = createHash('sha256').update(secret).digest();
const playerCount = 6000;
await ctx.db.query(`INSERT INTO players(id,installation_id,secret_hash,platform,client_version,created_at)
  SELECT 'p-perf'||n,gen_random_uuid(),$1,'web','0.1.10',$2 FROM generate_series(0,$3::int-1) n`, [hash, start, playerCount]);
await ctx.db.query(`INSERT INTO occurrences(id,state,starts_at,ends_at,skin_id,skin_version,balance_id,balance_version,reward_pack_id,reward_pack_version,created_at,updated_at)
  VALUES('occ-0001','active',$1,$2,$3,$4,'tpb-b2',1,'gems-and-boxes-a',1,$1,$1)`,
  [start, end, currentMonsterSkin.id, currentMonsterSkin.version]);
await ctx.db.query(`INSERT INTO buckets(id,occurrence_id,bucket_no,capacity,member_count,revision,created_at)
  SELECT 'occ-0001/b-'||lpad(n::text,4,'0'),'occ-0001',n,200,200,200,$1 FROM generate_series(1,20) n`, [start]);
await ctx.db.query(`INSERT INTO bucket_members(occurrence_id,player_id,bucket_id,slot_no,display_name,avatar_seed,joined_at,score_revision)
  SELECT 'occ-0001','p-perf'||n,'occ-0001/b-'||lpad((n/200+1)::text,4,'0'),n%200+1,'Player',0,$1,n%200+1
  FROM generate_series(0,3999) n`, [start]);
await ctx.db.query(`INSERT INTO awards(id,occurrence_id,player_id,kind,stage,reward_pack,items,state,vested_at,expires_at)
  SELECT 'perf-award-'||n,'occ-0001','p-perf'||n,'stage',1,'gems-and-boxes-a@1','[{"kind":"gems","amount":"20"}]','vested',$1,$2
  FROM generate_series(5000,5199) n`, [start, new Date(+end + 86400000)]);
await ctx.db.query('ANALYZE');
const balance = await ctx.content.load('balance', 'tpb-b2', 1);
const thresholds = (balance.json as { settings: { milestoneThresholds: string[] } }).settings.milestoneThresholds.map(canonicalThreshold);
const asset = (await ctx.db.query(`SELECT file,bytes FROM content_assets WHERE skin_id=$1 AND skin_version=$2 ORDER BY bytes DESC LIMIT 1`,
  [currentMonsterSkin.id, currentMonsterSkin.version])).rows[0];
const assetPath = asset ? `/v1/content/skin/${currentMonsterSkin.id}/${currentMonsterSkin.version}/assets/${encodeURIComponent(asset.file)}` : '/v1/content/balance/tpb-b2/1';
const url = await app.listen({ host: '127.0.0.1', port: 0 });
const delay = monitorEventLoopDelay({ resolution: 10 });
let phaseTimer: ReturnType<typeof setInterval> | undefined;
let waitTimer: ReturnType<typeof setInterval> | undefined;
let waiting = 0, samples = 0, maxWaiting = 0, maxConnections = 0;
let waits: Record<string, number> = {}, monitorPending = Promise.resolve();
let cpu = process.cpuUsage(), at = 0, memory = 0;
let redisBefore = { calls: 0, usec: 0 };
async function redisStats() {
  const info = await ctx.redis.info('commandstats');
  const entry = /cmdstat_eval:calls=(\d+),usec=(\d+)/.exec(info);
  return { calls: Number(entry?.[1] ?? 0), usec: Number(entry?.[2] ?? 0) };
}
async function clearKeys(pattern: string) {
  let cursor = '0';
  do {
    const [next, keys] = await ctx.redis.scan(cursor, 'MATCH', ctx.config.redisPrefix + pattern, 'COUNT', 1000);
    cursor = next;
    if (keys.length) await ctx.redis.del(...keys);
  } while (cursor !== '0');
}
async function begin(cold = false) {
  await clearKeys('rl:*'); // Independent scenarios; limits remain enabled during each scenario.
  if (cold) await clearKeys('lb:*');
  else for (let n = 0; n < 4000; n += 200) await standings(ctx, 'occ-0001', 'p-perf' + n, 10, 3);
  await monitor.query('SELECT public.pg_stat_statements_reset()');
  redisBefore = await redisStats();
  waiting = samples = maxWaiting = maxConnections = 0; waits = {};
  delay.reset(); delay.enable(); cpu = process.cpuUsage(); at = performance.now(); memory = process.memoryUsage().rss;
  phaseTimer = setInterval(() => {
    waiting += ctx.db.waitingCount; samples++;
    maxWaiting = Math.max(maxWaiting, ctx.db.waitingCount);
    maxConnections = Math.max(maxConnections, ctx.db.totalCount);
  }, 20);
  let polling = false;
  waitTimer = setInterval(() => {
    if (polling) return;
    polling = true;
    monitorPending = monitor.query(`SELECT COALESCE(wait_event_type,'CPU') AS type,count(*)::int AS n FROM pg_stat_activity
      WHERE datname=current_database() AND pid<>pg_backend_pid() AND state='active' GROUP BY 1`).then(({ rows }) => {
      for (const row of rows) waits[row.type] = (waits[row.type] ?? 0) + row.n;
    }).finally(() => { polling = false; });
  }, 100);
}
async function finish() {
  clearInterval(phaseTimer); clearInterval(waitTimer); await monitorPending; delay.disable();
  const elapsedMs = performance.now() - at, usage = process.cpuUsage(cpu);
  const redisAfter = await redisStats();
  const queries = (await monitor.query(`SELECT query,calls::int,total_exec_time,mean_exec_time,rows::int,shared_blks_hit::bigint,
    shared_blks_read::bigint,wal_bytes::text FROM public.pg_stat_statements
    WHERE query NOT ILIKE '%pg_stat%' ORDER BY total_exec_time DESC LIMIT 40`)).rows;
  return { elapsedMs, cpuPercent: (usage.user + usage.system) / (elapsedMs * 10),
    rssMB: process.memoryUsage().rss / 1048576, rssDeltaMB: (process.memoryUsage().rss - memory) / 1048576,
    eventLoopP95Ms: delay.percentile(95) / 1e6, eventLoopMaxMs: delay.max / 1e6,
    pool: { maxConnections, maxWaiting, meanWaiting: waiting / (samples || 1) }, activeWaitSamples: waits,
    redisEval: { calls: redisAfter.calls - redisBefore.calls, executionMs: (redisAfter.usec - redisBefore.usec) / 1000 },
    snapshotRebuilds: queries.filter(q => q.query.includes('LEFT JOIN bucket_members')).reduce((n, q) => n + q.calls, 0), queries };
}
async function integrity() {
  const buckets = (await ctx.db.query('SELECT id,member_count FROM buckets')).rows;
  const cachedSizes = await Promise.all(buckets.map(async b => ({ id: b.id, expected: b.member_count,
    actual: await ctx.redis.zcard(ctx.config.redisPrefix + 'lb:v2:{' + b.id + '}:order') })));
  return {
    cachedBucketSizeMismatches: cachedSizes.filter(b => b.expected !== b.actual),
    buckets: (await ctx.db.query(`SELECT count(*)::int AS count,sum(member_count)::int AS members,max(member_count)::int AS max_size,
      count(*) FILTER(WHERE member_count<> (SELECT count(*) FROM bucket_members m WHERE m.bucket_id=b.id))::int AS inconsistent
      FROM buckets b`)).rows[0],
    awards: (await ctx.db.query('SELECT kind,state,count(*)::int AS count FROM awards GROUP BY 1,2 ORDER BY 1,2')).rows,
    claims: (await ctx.db.query('SELECT count(*)::int AS count FROM award_claim_receipts')).rows[0].count,
    occurrence: (await ctx.db.query('SELECT state,finalize_error FROM occurrences')).rows,
    missingPlaces: (await ctx.db.query('SELECT count(*)::int AS count FROM bucket_members WHERE final_place IS NULL')).rows[0].count,
  };
}
process.on('message', async (message: { id: number; action: string; cold?: boolean }) => {
  try {
    let result: unknown;
    if (message.action === 'begin') await begin(message.cold);
    else if (message.action === 'finish') result = await finish();
    else if (message.action === 'integrity') result = await integrity();
    else if (message.action === 'qualify') {
      // Synthetic end-of-event fixture: all joined players qualify for a rank award.
      await ctx.db.query(`UPDATE bucket_members SET score=$1 WHERE length(score)<length($1)
        OR (length(score)=length($1) AND score<$1)`, [thresholds[0]]);
      await ctx.db.query('UPDATE buckets SET revision=revision+1');
    }
    else if (message.action === 'finalize') {
      h.clock.set(new Date(+end + 11000));
      const started = performance.now();
      await sweep(ctx, ctx.calendar);
      result = { durationMs: performance.now() - started, ...await integrity() };
    } else if (message.action === 'close') {
      clearInterval(phaseTimer); clearInterval(waitTimer); delay.disable();
      await h.close(); await monitor.end();
      process.send?.({ id: message.id, result: true }); process.disconnect?.(); return;
    } else throw Error('Unknown action');
    process.send?.({ id: message.id, result });
  } catch (error) { process.send?.({ id: message.id, error: String(error) }); }
});
process.send?.({ ready: true, url, playerCount, secret: secret.toString('base64url'), thresholds, assetPath,
  leaderboardSourceSha256: createHash('sha256').update(await readFile(new URL('../src/competition/leaderboardCache.ts', import.meta.url))).digest('hex'),
  assetBytes: asset?.bytes, poolMax: ctx.db.options.max, seedBuckets: 20, seedMembers: 4000 });
