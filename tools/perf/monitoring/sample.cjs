// Runs on the performance runner via Railway SSH. Emits aggregate metrics only.
const {Pool} = require('pg');
const Redis = require('ioredis');
const target = require('./perf/remote/target.json');
if (process.env.RAILWAY_PROJECT_ID !== target.projectId ||
    process.env.RAILWAY_SERVICE_ID !== target.runnerServiceId ||
    process.env.RAILWAY_ENVIRONMENT_ID !== target.environmentId ||
    new URL(process.env.DATABASE_URL).pathname !== '/lte_perf') throw Error('Wrong performance target');
const db = new Pool({connectionString:process.env.DATABASE_URL,max:1,statement_timeout:1500,application_name:'perf_sampler'});
const redis = new Redis(process.env.REDIS_URL,{commandTimeout:1500,maxRetriesPerRequest:0});
const redisFields = {used_memory:'memory_used_bytes',used_memory_rss:'memory_used_rss_bytes',
 total_commands_processed:'commands_processed_total',connected_clients:'connected_clients',blocked_clients:'blocked_clients',
 evicted_keys:'evicted_keys_total',used_cpu_user:'cpu_user_seconds_total',used_cpu_sys:'cpu_sys_seconds_total'};
async function sample() {
 const pg = [], cache = [];
 try {
  const {rows:[row]} = await db.query("SELECT numbackends,xact_commit,xact_rollback,deadlocks,blks_hit,blks_read,temp_bytes,current_setting('max_connections')::int AS max FROM pg_stat_database WHERE datname=current_database()");
  for(const [k,v] of Object.entries(row)) pg.push(k==='max'?'pg_settings_max_connections '+v:'pg_stat_database_'+k+'{datname="lte_perf"} '+v);
  const {rows:locks}=await db.query('SELECT mode,count(*) n FROM pg_locks WHERE database=(SELECT oid FROM pg_database WHERE datname=current_database()) GROUP BY mode');
  for(const r of locks) pg.push('pg_locks_count{datname="lte_perf",mode="'+r.mode+'"} '+r.n);
  const {rows:waits}=await db.query("SELECT coalesce(wait_event,'running') event,count(*) n FROM pg_stat_activity WHERE datname=current_database() AND state='active' AND pid<>pg_backend_pid() GROUP BY 1");
  for(const event of ['WALWrite','WalSync','WALSync','transactionid','tuple','running']) pg.push('et_perf_pg_active_sessions{event="'+event+'"} '+(waits.find(r=>r.event===event)?.n??0));
  pg.push('pg_up 1');
 }catch{pg.push('pg_up 0')}
 try{
  const info=Object.fromEntries((await redis.info()).split(/\r?\n/).filter(x=>x.includes(':')).map(x=>x.split(':',2)));
  for(const [field,name] of Object.entries(redisFields)) if(Number.isFinite(Number(info[field]))) cache.push('redis_'+name+' '+info[field]);
  cache.push('redis_up 1');
 }catch{cache.push('redis_up 0')}
 console.log(JSON.stringify({postgres:pg,redis:cache}));
}
(async()=>{for(;;){await sample();await new Promise(r=>setTimeout(r,3000))}})();
