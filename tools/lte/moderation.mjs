// Run from backend with dev.env. Private schema, loopback listeners and synthetic identities only.
import { randomUUID, randomBytes, createHash } from 'node:crypto';
import { createServer as httpServer } from 'node:http';
import { createServer as vite } from 'vite';
import { buildApp } from '../../backend/src/app.ts';
import { readConfig } from '../../backend/src/config.ts';
import { createContext } from '../../backend/src/context.ts';
import { migrate } from '../../backend/src/platform/migrate.ts';
import { syncContent } from '../../backend/src/content/sync.ts';
import { digest,newToken } from '../../backend/src/admin/auth.ts';
import { maintainNicknameRollout } from '../../backend/src/players/nicknameRollout.ts';
import { sweepBans } from '../../backend/src/players/bans.ts';
import { sweep } from '../../backend/src/calendar/sweep.ts';
import { currentMonsterSkin } from '../../src/lte/content/currentMonsterSkin.ts';
import { html } from '../../backend/src/admin/views/html.ts';
import { openDatabase } from '../../backend/src/platform/db.ts';

const host = '127.0.0.1', port = Number(process.env.MODERATION_PORT ?? 54807), base = 'http://' + host + ':' + port;
if (!Number.isInteger(port) || port < 1024 || port > 65529) throw Error('Choose seven consecutive local ports.');
const names = ['maple','birch','maple','cedar','willow','pine'];
const origins = names.map((_,i)=>'http://' + host + ':' + (port+i+1));
const config = readConfig(process.env);
const uri = new URL(config.databaseUrl);
if (config.env !== 'local' || uri.hostname !== host || new URL(config.redisUrl).hostname !== host)
  throw Error('Use dedicated loopback PostgreSQL and Redis.');
const schema = 'moderation_' + randomBytes(6).toString('hex');
const db = openDatabase(uri.href);
await db.query('CREATE SCHEMA ' + schema);
uri.searchParams.set('options','-c search_path='+schema);
// pg_trgm is installed once per database. On later runs the index builder
// needs its operator class even though player data lives in a fresh schema.
const extensions = await db.query("SELECT extnamespace::regnamespace::text AS name FROM pg_extension WHERE extname='pg_trgm'");
await db.end();
let offset = 0;
const clock = {now:()=>new Date(Date.now()+offset)};
const ctx = await createContext({...config, databaseUrl:uri.href,redisPrefix:schema+':',
  moderators:['support'],playerDataOperators:['support'],corsOrigins:origins,purchaseValidatorUrl:base,googleClientId:undefined},clock);
ctx.log.level = 'warn';
await migrate(ctx.db);
await syncContent(ctx.db,config.contentDir,clock.now());
const app = buildApp(ctx);
const sql = (query,args)=>ctx.db.query(query,args).then(r=>r.rows);
const keys = names.map(()=>randomBytes(32));
const hash = bytes=>createHash('sha256').update(bytes).digest();
const players = [...new Set(names)];
for (const [i,name] of players.entries()) {
  await sql(`INSERT INTO players(id,installation_id,secret_hash,platform,client_version,created_at,public_profile,campaign_score)
    VALUES($1,gen_random_uuid(),$2,'web','0.2.1',now(),$3,$4)`,
    ['p-'+name,hash(keys[names.indexOf(name)]),{name,avatar:'pilot',introduced:true},'17004'+(6-i)]);
}
await sql("INSERT INTO player_sessions VALUES('p-maple',$1)",[hash(keys[2])]);
await sql(`INSERT INTO players(id,installation_id,secret_hash,platform,client_version,created_at,blocked,deleted_at)
  VALUES ('p-legacy',gen_random_uuid(),''::bytea,'ios','0.1.10',now(),true,NULL),
    ('p-deleted',gen_random_uuid(),''::bytea,'android','0.1.11',now(),true,now())`);
await sql("INSERT INTO admin_users(username,created_at,display_name) VALUES('support',now(),'Support'),('observer',now(),'Observer')");
for (const [event,state,start,end] of [['occ-0001','finalized',-96,-48],['occ-0002','active',-1,72],['occ-0003','scheduled',73,145]]) {
  await sql(`INSERT INTO occurrences(id,state,starts_at,ends_at,skin_id,skin_version,balance_id,balance_version,reward_pack_id,reward_pack_version,created_at,updated_at)
    VALUES($1,$2,now()+$3*interval '1 hour',now()+$4*interval '1 hour',$5,$6,'tpb-b2',2,'gems-and-boxes-a',1,now(),now())`,
    [event,state,start,end,currentMonsterSkin.id,currentMonsterSkin.version]);
  if (state==='scheduled') continue;
  const bucket = event+'/b-0001', final = state==='finalized' ? clock.now() : null;
  await sql('INSERT INTO buckets(id,occurrence_id,bucket_no,capacity,member_count,revision,created_at,finalized_at) VALUES($1,$2,1,200,$3,10,now(),$4)',[bucket,event,players.length,final]);
  for (const [i,name] of players.entries()) {
    const id = 'p-'+name;
    await sql(`INSERT INTO bucket_members(occurrence_id,player_id,bucket_id,slot_no,display_name,avatar_seed,joined_at,score,score_revision,final_place)
      VALUES($1,$2,$3,$4,$5,1,now(),$6,$4::int,$7)`,[event,id,bucket,i+1,name,['920','840','730','620','510'][i],final?i+1:null]);
    for (const stage of [1,2]) await sql(`INSERT INTO awards(id,occurrence_id,player_id,kind,stage,reward_pack,items,state,vested_at,expires_at,delivered_at)
      VALUES($1,$2,$3,'stage',$4,'gems-and-boxes-a@1','[{"kind":"gems","amount":"20"}]',$5,now(),now()+interval '30 days',$6)`,
      [event+'.'+id+'.s'+stage,event,id,stage,stage===1?'delivered':'vested',stage===1?clock.now():null]);
  }
}

// Representative distribution for the four plain plans. These accounts have no sessions or rank.
await sql(`INSERT INTO players(id,installation_id,secret_hash,platform,client_version,created_at,blocked)
 SELECT 'p-sample'||i,gen_random_uuid(),''::bytea,'web','0.2.1',now(),true FROM generate_series(1,12000) i`);
await sql(`INSERT INTO player_bans(player_id,scope,reason,operator,started_at,expires_at)
 SELECT 'p-sample'||i,'online','Sample','support',now(),now()+i*interval '1 day' FROM generate_series(1,12000) i`);
await sql(`INSERT INTO player_moderation_actions(player_id,ban_id,at,actor,action,reason,after_state,affected)
 SELECT player_id,id,started_at,operator,'ban',reason,to_jsonb(b),'{}' FROM player_bans b`);
await sql('ANALYZE player_bans');
await sql('ANALYZE player_moderation_actions');
const plans = await Promise.all([
  "SELECT * FROM player_bans WHERE player_id='p-maple' AND ended_at IS NULL",
  'SELECT player_id FROM player_bans WHERE ended_at IS NULL AND expires_at<=now() ORDER BY expires_at,id LIMIT 100',
  'SELECT player_id FROM player_bans WHERE ended_at IS NULL AND NOT reconciled ORDER BY id LIMIT 50',
  "SELECT * FROM player_moderation_actions WHERE player_id='p-maple' ORDER BY at DESC,id DESC LIMIT 11"
].map(async query=>query+'\n'+(await sql('EXPLAIN '+query)).map(r=>r['QUERY PLAN']).join('\n')));

app.addHook('onRequest',async (req,reply)=>{
  if (req.hostname !== host || (req.headers.origin && ![...origins,base].includes(req.headers.origin)))
    return reply.code(403).send();
});
app.post('/api/v1/verify',async req=>({success:true,transactionId:hash(req.body.purchaseToken).toString('hex')}));
app.get('/operator/:role',async(req,reply)=>{
  const actor = req.params.role==='support'?'support':'observer',token=newToken();
  await sql("INSERT INTO admin_sessions(token_hash,username,csrf_token,created_at,expires_at) VALUES($1,$2,$3,now(),'infinity')",[digest(token),actor,newToken()]);
  return reply.header('set-cookie','lte_admin='+token+'; Path=/admin; HttpOnly; SameSite=Strict').redirect('/admin/players?id=p-maple');
});
app.post('/moderation-toggle',async(req,reply)=>{
  if (req.headers.origin !== base) return reply.code(403).send();
  ctx.config.moderators = ctx.config.moderators.length ? [] : ['support'];
  return reply.redirect('/');
});
app.post('/advance/:minutes',async(req,reply)=>{
  if (req.headers.origin !== base || !['1','61','1440','4380'].includes(req.params.minutes)) return reply.code(403).send();
  offset += Number(req.params.minutes)*60000;
  await sweepBans(ctx);
  await sweep(ctx,ctx.calendar);
  return reply.redirect('/');
});
app.get('/',async(_,reply)=>{
  const wallets = await sql('SELECT player_id,remaining FROM legacy_ticket_players JOIN legacy_ticket_wallets USING(receipt_id)');
  const campaign = await sql("SELECT id,campaign_score FROM players WHERE campaign_score IS NOT NULL AND NOT blocked ORDER BY campaign_score DESC");
  const boards = await sql("SELECT occurrence_id,player_id,score,final_place FROM bucket_members ORDER BY occurrence_id,length(score) DESC,score DESC");
  const rewards = await sql("SELECT id,CASE WHEN cancelled_at IS NOT NULL THEN 'cancelled' ELSE state END AS status FROM awards ORDER BY id");
  return reply.type('text/html').send(html`<!doctype html><meta charset="utf-8"><title>Local moderation</title>
  <style>body{font:16px/1.6 system-ui;margin:32px auto;width:min(94%,1160px);color:#182c39;background:#faf9f6}
  section{background:white;border:1px solid #e4dfd6;border-radius:12px;padding:18px;margin:16px 0}
  a,button{display:inline-block;margin:4px;padding:6px 12px;background:#075c68;color:white;text-decoration:none;border:0;border-radius:6px;cursor:pointer}
  pre{white-space:pre-wrap;overflow-wrap:anywhere;font-size:14px}form{display:inline}h2{margin:0} .grid{display:grid;grid-template-columns:1fr 1fr;gap:18px}</style>
  <h1>Moderation · fictional players</h1> <a href="/operator/support">Sign in as support</a><a href="/operator/observer">Restricted login</a>
  <form method="post" action="/moderation-toggle"><button>${ctx.config.moderators.length?'Disable moderation':'Enable moderation'}</button></form>
  <section><h2>Player profiles</h2>${[...players,'legacy','deleted'].map(n=>html`<a href="/admin/players?id=p-${n}">p-${n}</a>`)}
  <h2>Game sessions · simulated checkout</h2>${origins.map((url,i)=>html`<a target="_blank" href="${url}">p-${names[i]} · ${i+1}</a>`)}
  <p>Interrupt after delivery, then use Restore purchases</p>${origins.slice(0,2).map((url,i)=>html`<a target="_blank" href="${url}/?interrupt=1">Interrupt · ${names[i]}</a>`)}</section>
  <section><h2>Server clock · ${clock.now().toISOString()}</h2>
  ${[1,61,1440,4380].map(n=>html`<form method="post" action="/advance/${n}"><button>+${n} min</button></form>`)}
  <a href="/">Refresh data</a></section>
  <div class="grid"><section><h2>Campaign</h2>${campaign.map((r,i)=>html`<div>#${i+1} · ${r.id} · ${r.campaign_score}</div>`)}
  <h2>Event boards</h2>${boards.map(r=>html`<div>${r.occurrence_id} · ${r.final_place?'Final':'Live'} #${r.final_place || boards.filter(b=>b.occurrence_id===r.occurrence_id).indexOf(r)+1} · ${r.player_id} · ${r.score}</div>`)}</section>
  <section><h2>Legacy ticket restores</h2>${wallets.map(r=>html`<div>${r.player_id} · ${r.remaining} tickets</div>`)}
  <h2>Rewards</h2>${rewards.map(r=>html`<div>${r.id} · ${r.status}</div>`)}</section></div>
  <section><h2>Plain EXPLAIN · 12,000 synthetic rows</h2>${plans.map(plan=>html`<pre>${plan}</pre>`)}</section>`.value);
});
await app.listen({port,host});
const lookupUrl = new URL(uri);
const extension = extensions.rows[0]?.name;
if (extension && /^[a-zA-Z_][a-zA-Z0-9_]*$/.test(extension))
  lookupUrl.searchParams.set('options','-c search_path='+schema+','+extension);
void maintainNicknameRollout({...ctx,config:{...ctx.config,databaseUrl:lookupUrl.href}},new AbortController().signal);
setInterval(()=>sweepBans(ctx).catch(console.error),1000);
process.chdir('..');
process.env.VITE_LTE_BASE_URL = base;
process.env.VITE_ANALYTICS_ENABLED = 'false';
process.env.VITE_MODERATION_QA = 'true';
const game = await vite({server:{middlewareMode:true,hmr:false},plugins:[{
  name:'fictional-session',transformIndexHtml(){
    const credentials = names.map((n,i)=>({playerId:'p-'+n,secret:keys[i].toString('base64url')}));
    return [{tag:'script',injectTo:'head-prepend',children:
      "localStorage.setItem('get-them-out:lte:player',JSON.stringify("+JSON.stringify(credentials)+"[Number(location.port)-"+(port+1)+"]))"}];
  }
}]});
for (const origin of origins) httpServer((req,res)=>{
  if ('http://'+req.headers.host!==origin) { res.writeHead(403).end(); return; }
  game.middlewares(req,res);
}).listen(Number(new URL(origin).port),host);
console.log('Local moderation',base,schema);
