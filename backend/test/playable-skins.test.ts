import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID, createHash } from 'node:crypto';
import { createHarness } from './harness';
import { configurePlayableSkin } from '../src/calendar/playableSkinDefaults';
import { materializeWeekly } from '../src/admin/weekly';
import { calendarTransaction, createDraft, mutateOccurrence } from '../src/admin/occurrences';

test('classic and harbor players share the Flood run and prizes, and upgrades retain their bucket and score', async () => {
  const {ctx,clock,app,close} = await createHarness();
  try {
    const draft = await createDraft(ctx,{skin:'the-great-flood@1',balance:'idle-outpost-b3@2',rewardPack:'the-great-flood-managers@4',
      startsAt:'2026-12-03T10:00:00.000Z',endsAt:'2026-12-06T10:00:00.000Z'},'operator');
    await mutateOccurrence(ctx,draft,'schedule',{revision:'1'},'operator');
    const headers = {'x-game-client-id':ctx.config.gameClientId,'x-client-version':'0.1.20','x-client-platform':'android'};
    async function guest() {
      const res = await app.inject({method:'POST',url:'/v1/players',headers,payload:{installationId:randomUUID()}});
      assert.equal(res.statusCode,201,res.body);
      const {playerId, secret}=res.json();
      return {...headers,authorization:'Bearer '+playerId+'.'+secret};
    }
    const a=await guest(), b=await guest();
    const path='/v1/content/skin/the-great-flood/5';
    const get=(url:string, h=a)=>app.inject({url,headers:h});
    const join=(h:typeof a, playedSkin?: unknown)=>app.inject({method:'POST',url:'/v1/occurrences/'+draft+'/join',headers:h,
      ...(playedSkin ? {payload:{playedSkin}} : {})});
    assert.equal((await get(path)).statusCode,404);
    const issues = await ctx.content.validate({id:'the-great-flood',version:5},{id:'idle-outpost-b3',version:2},{id:'the-great-flood-managers',version:4});
    assert.deepEqual(issues,[]);
    await ctx.db.query("INSERT INTO occurrence_playable_skins(occurrence_id,skin_version,skin_id,min_catalog) VALUES ($1,5,'the-great-flood',20)",[draft]);
    clock.set(new Date('2026-12-04T10:00:00Z'));
    const base=(await get('/v1/calendar')).json().active.occurrence;
    const compatible=(await get('/v1/calendar?catalogVersion=20')).json().active.occurrence;
    const {playableSkin,...shared}=compatible;
    assert.deepEqual(shared,base);
    assert.equal(base.skin.version,1);
    assert.equal(playableSkin.version,5);
    assert.deepEqual((await get('/v1/calendar?catalogVersion=19')).json().active.occurrence,base);
    const body=await get(path);
    assert.equal(body.json().venues[0].stations,5);
    for(const asset of Object.values(body.json().assets) as {file:string;sha256:string}[]) {
      const result=await get(path+'/assets/'+asset.file);
      assert.equal(createHash('sha256').update(result.rawPayload).digest('hex'),asset.sha256);
    }
    const old = (await join(a)).json();
    assert.equal(old.created,true);
    const score=await app.inject({method:'PUT',url:'/v1/occurrences/'+draft+'/score',headers:a,payload:{score:'100'}});
    assert.equal(score.statusCode,200,score.body);
    const fresh=(await join(b,playableSkin)).json();
    assert.equal(fresh.created,true);
    assert.equal(fresh.bucketId,old.bucketId);
    const migrated=(await join(a,playableSkin)).json();
    assert.equal(migrated.created,false);
    assert.equal(migrated.bucketId,old.bucketId);
    assert.equal(migrated.score,'100');
    assert.equal(migrated.joinedAt,old.joinedAt);
    assert.equal((await join(a,{...playableSkin,sha256:'0'.repeat(64)})).statusCode,409);
    await ctx.db.query('UPDATE occurrence_playable_skins SET enabled=false WHERE occurrence_id=$1',[draft]);
    assert.equal((await get(path)).statusCode,200);
    const other=await guest();
    assert.equal((await get(path,other)).statusCode,404);
    assert.equal((await get('/v1/calendar?catalogVersion=20',other)).json().active.occurrence.playableSkin,undefined);
    assert.equal((await get('/v1/calendar?catalogVersion=20',a)).json().active.occurrence.playableSkin.version,5);
  } finally { await close(); }
});

test('Flood package defaults apply to already scheduled, new and weekly Flood runs', async () => {
  const {ctx,clock,close} = await createHarness();
  try {
    const form = {skin:'the-great-flood@1',balance:'idle-outpost-b3@2',rewardPack:'the-great-flood-managers@4'};
    async function schedule(day: number, weekly = false) {
      const dates = {startsAt:new Date(Date.UTC(2026,11,day,10)).toISOString(),
        endsAt:new Date(Date.UTC(2026,11,day,18)).toISOString()};
      const id = await createDraft(ctx,{...form,...dates},'operator');
      await mutateOccurrence(ctx,id,'schedule',{revision:'1',repeat:weekly?'weekly':''},'operator');
      return id;
    }
    const first = await schedule(3), second = await schedule(5);
    for (const version of [5,6]) await calendarTransaction(ctx, tx =>
      configurePlayableSkin(tx,ctx.content,first,{id:'the-great-flood',version},true,clock.now()));
    const third = await schedule(8,true);
    clock.set(new Date('2026-12-09T10:00:00Z'));
    await materializeWeekly(ctx);
    const {rows} = await ctx.db.query(`SELECT o.id,o.skin_version,o.weekly_source,
      array_agg(v.skin_version ORDER BY v.min_catalog) AS offers
      FROM occurrences o LEFT JOIN occurrence_playable_skins v ON v.occurrence_id=o.id AND v.enabled
      WHERE o.skin_id='the-great-flood' GROUP BY o.id ORDER BY o.id`);
    assert.deepEqual(rows.slice(0,3).map(row=>row.id), [first,second,third]);
    assert.ok(rows.slice(3).length > 0);
    assert.ok(rows.slice(3).every(row=>row.weekly_source === third));
    for (const row of rows) {
      assert.equal(row.skin_version,1);
      assert.deepEqual(row.offers,[5,6]);
    }
    assert.equal((await ctx.db.query("SELECT 1 FROM playable_skin_defaults WHERE skin_id <> 'the-great-flood'")).rowCount,0);
  } finally { await close(); }
});
