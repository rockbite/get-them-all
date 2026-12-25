// Run in backend/: node --env-file=dev.env --import tsx perf/weeklyLeagues.ts
// Disposable test schema and Redis prefix; no changes to the staging demo.
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { createHarness } from '../test/harness';
import { processLeagueSnapshot, pruneLeagueHistory } from '../src/players/weeklyLeagueMaintenance';

for (const name of ['DATABASE_URL','REDIS_URL']) {
  if (!['localhost','127.0.0.1','[::1]'].includes(new URL(process.env[name]!).hostname)) throw Error('Local services required');
}
const population=100_000;
const {ctx,app,close}=await createHarness();
const db=ctx.db;
const leader='p-perf100000', mover='p-perf100001';
const secret = randomBytes(32);
async function progress() {
  const response = await app.inject({method:'PUT',url:'/v1/account/campaign-progress',
    headers:{'x-game-client-id':ctx.config.gameClientId,'x-client-version':'1.0.0','x-client-platform':'web',
      authorization:'Bearer '+mover+'.'+secret.toString('base64url')},
    payload:{location:2,levelIndex:1,stations:[1,0],revision:0}});
  assert.equal(response.statusCode,200,response.body);
}
async function waitForBlocked(blocker:number) {
  for (let i=0;i<200;i++) {
    const {rows} = await db.query('SELECT pid FROM pg_stat_activity WHERE $1=ANY(pg_blocking_pids(pid))',[blocker]);
    if (rows.length) return rows[0].pid as number;
    await delay(10);
  }
  throw Error('Expected a blocked connection');
}
try {
  const {rows:[period]}=await db.query(`UPDATE campaign_league_calendar SET day=campaign_league_week(day)+6
    RETURNING day::text AS sunday,(day+1)::text AS monday`);
  for (let offset=0;offset<population;offset+=500) {
    await db.query(`INSERT INTO players(id,installation_id,secret_hash,platform,client_version,created_at,public_profile,campaign_score)
      SELECT 'p-perf'||i,gen_random_uuid(),''::bytea,'web','1','2026-01-02T00:00Z',
        '{"name":"Player","introduced":true,"avatar":"pilot"}'::jsonb,150001 FROM generate_series($1::int,$2::int) i`,
      [100000+offset,100000+offset+499]);
  }
  await db.query('UPDATE players SET secret_hash=$2 WHERE id=$1',[mover,createHash('sha256').update(secret).digest()]);
  const writer=await db.connect();
  let sealMs:number;
  try {
    await writer.query('BEGIN');
    await writer.query('UPDATE players SET campaign_score=160001 WHERE id=$1',[leader]);
    const {rows:[{pid}]}=await writer.query('SELECT pg_backend_pid() AS pid');
    const sealing=db.query('SELECT advance_campaign_league($1)',[period.monday]);
    await waitForBlocked(pid);
    const start=performance.now();
    await writer.query('COMMIT');
    await sealing;
    sealMs=performance.now()-start;
  } finally {await writer.query('ROLLBACK');writer.release();}
  const preparing=performance.now();
  assert.equal(await processLeagueSnapshot(ctx),true);
  const prepareMs=performance.now()-preparing;
  // Pause the real INSERT after its first 999 ranked rows. Cancellation must roll
  // back that partial checkpoint while other requests continue accepting progress.
  await db.query(`CREATE FUNCTION pause_perf_snapshot() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN PERFORM pg_advisory_xact_lock(hashtextextended(current_schema()||':perf-snapshot',0)); RETURN NEW; END $$`);
  await db.query(`CREATE TRIGGER pause_perf_snapshot BEFORE INSERT ON campaign_league_snapshots
    FOR EACH ROW WHEN (NEW.final AND NEW.tab='join' AND NEW.place=1000)
    EXECUTE FUNCTION pause_perf_snapshot()`);
  const blocker=await db.connect();
  let progressMs:number;
  try {
    await blocker.query('BEGIN');
    await blocker.query("SELECT pg_advisory_xact_lock(hashtextextended(current_schema()||':perf-snapshot',0))");
    const {rows:[{pid}]}=await blocker.query('SELECT pg_backend_pid() AS pid');
    const interrupted=processLeagueSnapshot(ctx).then(()=>{throw Error('Expected cancellation');},(e:{code:string})=>e.code);
    const worker=await waitForBlocked(pid);
    const start=performance.now();
    await progress();
    progressMs=performance.now()-start;
    await progress();
    assert.ok((await db.query('SELECT pg_cancel_backend($1) AS cancelled',[worker])).rows[0].cancelled);
    assert.equal(await interrupted,'57014');
  } finally {await blocker.query('ROLLBACK');blocker.release();}
  assert.equal((await db.query('SELECT count(*)::int AS n FROM campaign_league_snapshots WHERE day=$1',[period.monday])).rows[0].n,0);
  await db.query('DROP TRIGGER pause_perf_snapshot ON campaign_league_snapshots');
  const drainStarted=performance.now();
  while ((await db.query('SELECT 1 FROM campaign_league_jobs LIMIT 1')).rowCount) {
    if (!await processLeagueSnapshot(ctx)) await delay(100);
    assert.ok(performance.now()-drainStarted<180000,'Worker did not finish retry');
  }
  await db.query('SELECT advance_campaign_league($1)',[period.monday]);
  assert.equal(await processLeagueSnapshot(ctx),false);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM campaign_league_snapshots WHERE day=$1',[period.monday])).rows[0].n,4*population);
  for(const tab of ['join','location']) {
    const {rows:[final]}=await db.query("SELECT id,campaign_score FROM campaign_league_snapshots WHERE final AND day=$1 AND tab=$2 AND place=1",[period.monday,tab]);
    assert.deepEqual(final,{id:leader,campaign_score:'160001'});
    const {rows:[baseline]}=await db.query("SELECT campaign_score FROM campaign_league_snapshots WHERE NOT final AND day=$1 AND tab=$2 AND id=$3",[period.monday,tab,mover]);
    assert.equal(baseline.campaign_score,'150001');
    const {rows:[live]}=await db.query("SELECT campaign_score,place FROM campaign_league_ranks WHERE tab=$1 AND id=$2",[tab,mover]);
    assert.deepEqual(live,{campaign_score:'160001',place:'1'});
  }
  await db.query(`INSERT INTO campaign_league_snapshots SELECT day-65,final,tab,cohort,id,place,points
    FROM campaign_league_snapshots WHERE day=$1 AND final AND tab='join' LIMIT 4100`,[period.monday]);
  await pruneLeagueHistory(ctx);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM campaign_league_snapshots WHERE day<$1',[period.monday])).rows[0].n,4);
  await pruneLeagueHistory(ctx);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM campaign_league_snapshots WHERE day<$1',[period.monday])).rows[0].n,0);
  console.log(JSON.stringify({eligible:population,sealAfterBlockingWriterMs:Math.round(sealMs),prepareCutoffMs:Math.round(prepareMs),
    progressDuringBlockedSnapshotMs:Math.round(progressMs),verifiedSnapshotRows:4*population}));
} finally {await close();}
