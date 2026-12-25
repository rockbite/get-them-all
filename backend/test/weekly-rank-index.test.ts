import assert from 'node:assert/strict';
import test from 'node:test';
import { weeklyCampaignRanks } from '../src/players/weeklyCampaignRanks';
import { createHarness } from './harness';

test('weekly indexes keep independent groups, exact ties and only committed changes across Redis loss', async () => {
  const {ctx,close} = await createHarness();
  try {
    await ctx.db.query(`INSERT INTO players(id,installation_id,secret_hash,platform,client_version,created_at,public_profile,campaign_score)
      SELECT id,gen_random_uuid(),''::bytea,'web','1',joined::timestamp AT TIME ZONE 'UTC',
        jsonb_build_object('name',id,'avatar','pilot','introduced',true),score
      FROM (VALUES ('p-river','2026-12-07',150000),('p-maple','2026-11-30',160000),
                   ('p-alder','2026-11-30',160000),('p-sage','2026-12-07',230000)) p(id,joined,score)`);
    const location = () => weeklyCampaignRanks(ctx,'p-river','location');
    const join = () => weeklyCampaignRanks(ctx,'p-river','join');
    const ids = async (rows: ReturnType<typeof location>) => (await rows).entries.map(p => p.id);
    const ordered = ['p-maple','p-alder','p-river'];
    assert.deepEqual(await ids(location()),ordered);
    assert.deepEqual(await ids(join()),['p-sage','p-river']);

    const week = (await ctx.db.query('SELECT campaign_league_week(campaign_league_day())::text AS week')).rows[0].week;
    const cityKey = ctx.config.redisPrefix+'campaign:weekly:progress:'+week+':location:2';
    const joinKey = ctx.config.redisPrefix+'campaign:weekly:progress:'+week+':join:2026-12-07';
    assert.equal(await ctx.redis.type(cityKey),'zset');
    assert.equal(await ctx.redis.type(joinKey),'zset');
    const staleOrder = (await ctx.redis.dumpBuffer(cityKey))!;
    const staleMembers = (await ctx.redis.dumpBuffer(cityKey+':members'))!;
    const writer = await ctx.db.connect();
    try {
      await writer.query('BEGIN');
      await writer.query("UPDATE players SET campaign_score=campaign_score+1 WHERE id='p-alder'");
      assert.deepEqual(await ids(location()),ordered);
      await writer.query('COMMIT');
    } finally { await writer.query('ROLLBACK'); writer.release(); }

    const changed = await location();
    assert.deepEqual(changed.entries.map(p=>p.id),['p-alder','p-maple','p-river']);
    assert.equal(changed.entries[0].level,16);
    assert.equal(changed.entries[0].stationRanks,1);
    const offlineRedis = Object.create(ctx.redis);
    offlineRedis.eval = async () => { throw Error('Redis unavailable'); };
    const sql = await weeklyCampaignRanks({ ...ctx, redis: offlineRedis },'p-river','location');
    assert.deepEqual(sql.entries,changed.entries);
    assert.equal((await join()).self?.place,2);
    await ctx.redis.restore(cityKey,0,staleOrder,'REPLACE');
    assert.deepEqual((await location()).entries,changed.entries);
    await ctx.redis.restore(cityKey+':members',0,staleMembers,'REPLACE');
    assert.deepEqual((await location()).entries,changed.entries);
    await ctx.redis.multi().restore(cityKey,0,staleOrder,'REPLACE')
      .restore(cityKey+':members',0,staleMembers,'REPLACE').exec();
    assert.deepEqual((await location()).entries,changed.entries);
    await ctx.redis.del(cityKey); // order evicted independently of metadata
    assert.deepEqual((await location()).entries,changed.entries);
    await ctx.redis.del(cityKey+':members');
    assert.deepEqual((await location()).entries,changed.entries);
    await ctx.redis.del(cityKey,cityKey+':members',joinKey,joinKey+':members');
    assert.deepEqual((await location()).entries,changed.entries);
    assert.deepEqual(await ids(join()),['p-sage','p-river']);
    await ctx.db.query("UPDATE players SET blocked=true WHERE id='p-maple'");
    assert.deepEqual(await ids(location()),['p-alder','p-river']);
    // A delayed location baseline prompts only its group to poll again.
    await ctx.db.query('INSERT INTO campaign_league_jobs(day,prepared) VALUES (campaign_league_day(),true)');
    await ctx.db.query("INSERT INTO campaign_league_group_jobs(day,final,tab,cohort) VALUES(campaign_league_day(),false,'location','2')");
    assert.equal((await location()).refreshAfterMs,5000);
    assert.ok((await join()).refreshAfterMs>5000);
    await ctx.db.query('SELECT advance_campaign_league(campaign_league_week(campaign_league_day())+7)');
    assert.deepEqual(await ids(location()),['p-alder','p-river']);
    // Alder never played in the new week; deleting the account still removes its
    // implicit Monday membership from the already-warm location index.
    await ctx.db.query("DELETE FROM players WHERE id='p-alder'");
    assert.deepEqual(await ids(location()),['p-river']);
    assert.equal((await location()).self?.place,1);
  } finally { await close(); }
});
