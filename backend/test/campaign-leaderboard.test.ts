import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { readCampaignRanks } from '../src/players/campaignRankIndex';
import { campaignRankUnlockLevel } from '../../src/shared/campaignLeaderboard';
import { createHarness } from './harness';

test('campaign standings page a stable global top 200, resolve fresh flags and rank the caller below it', async () => {
  const { app, ctx, close } = await createHarness();
  try {
    // Catch balance changes that would make the server reject a legitimate saved venue.
    for (let levelIndex = 0; levelIndex < 7; levelIndex++) {
      const path = new URL('../../src/game/data/levels/level-' + (levelIndex + 1) + '.json', import.meta.url);
      const venue = JSON.parse(await readFile(path, 'utf8'));
      const stations = venue.stations.map(() => venue.maxStationLevel);
      const { rows } = await ctx.db.query('SELECT campaign_rank_score($1::jsonb) AS score',
        [{ location: 2, levelIndex, run: { stations } }]);
      assert.equal(Number(rows[0].score), (15 + levelIndex) * 10000 + stations.length * venue.maxStationLevel);
    }
    const headers = { 'x-game-client-id': ctx.config.gameClientId, 'x-client-version': '0.1.11', 'x-client-platform': 'web' };
    const registration = await app.inject({ method: 'POST', url: '/v1/players', headers, payload: { installationId: randomUUID() } });
    const { playerId, secret } = registration.json();
    const request = (method: 'PUT' | 'GET', path: string, payload?: object) => app.inject({
      method, url: '/v1/account/' + path, headers: { ...headers, authorization: 'Bearer ' + playerId + '.' + secret }, payload,
    });
    const report = (location: number, levelIndex: number, stations: number[]) =>
      request('PUT', 'campaign-progress', { location, levelIndex, stations, revision: 0, country: 'AM' });
    assert.equal((await report(0, 1, [31, 5])).statusCode, 200);
    assert.equal((await report(0, 1, [500, 0])).statusCode, 400);
    assert.equal((await report(0, 1, [51, 0])).statusCode, 409);
    assert.equal((await report(0, 0, [1])).statusCode, 200);
    const standings = async () => (await request('GET','campaign-leaderboard')).json();
    assert.equal((await request('GET','campaign-leaderboard?tab=global')).statusCode, 403);
    assert.equal((await report(2, campaignRankUnlockLevel - 1, [31, 5, 0])).statusCode, 200);
    assert.equal((await standings()).self, undefined); // Level alone does not enroll a generated profile.
    assert.equal((await request('PUT', 'profile', { avatar: 'pilot', introduced: true })).json().country, 'AM');
    assert.equal((await standings()).self.place, 1); // Profile edit alone invalidates the warm Redis order.
    assert.deepEqual((await request('GET','campaign-leaderboard?tab=global')).json().entries, (await standings()).entries);
    await ctx.db.query(`INSERT INTO players(id, installation_id, secret_hash, platform, client_version, created_at, backup)
      SELECT 'p-qa'||lpad(n::text,3,'0'), gen_random_uuid(), ''::bytea, 'web','1',now(),NULL FROM generate_series(1,219) n`);
    await ctx.db.query(`UPDATE players SET public_profile=jsonb_build_object('name',id,'avatar','pilot','introduced',true),
      backup=jsonb_build_object('campaign', jsonb_build_object(
      'location',2,'levelIndex',2,'run',jsonb_build_object('stations',jsonb_build_array(45,1,0)))) WHERE id LIKE 'p-qa%'`);
    const head = (await request('GET','campaign-leaderboard')).json();
    const full = (await request('GET', 'campaign-leaderboard?limit=200')).json();
    assert.equal(full.next, null);
    assert.deepEqual(full.self, head.self);
    assert.equal(head.entries.length, 25);
    assert.equal(head.entries[0].id, 'p-qa219');
    assert.equal(head.entries[0].stationRanks, 46);
    assert.equal(head.self.stationRanks, 36);
    assert.deepEqual([head.self.place, head.self.level, head.self.country], [220, 17, 'AM']);
    assert.ok(await ctx.redis.exists(ctx.config.redisPrefix + 'campaign:top:v3:' + head.snapshot));
    const outage = Object.create(ctx.redis);
    outage.eval = async () => { throw Error('Redis unavailable'); };
    const fallback = await readCampaignRanks({ ...ctx, redis: outage }, playerId);
    assert.equal(fallback.self?.place, head.self.place);
    assert.equal(fallback.self?.stationRanks, head.self.stationRanks);
    assert.equal(fallback.leaders[0].stationRanks, head.entries[0].stationRanks);
    assert.deepEqual(fallback.leaders.slice(0, 25).map(p => p.id), head.entries.map((p: {id: string}) => p.id));
    const orderKey = ctx.config.redisPrefix + 'campaign:order:v2';
    assert.equal(await ctx.redis.zrevrank(orderKey, playerId), 219);
    // Restoring an older Redis image can leave a nonempty, stale order after the queue drained.
    await ctx.redis.zadd(orderKey, -1, '', 900000, playerId);
    assert.equal((await request('GET', 'campaign-leaderboard')).json().self.place, 220);
    await ctx.redis.del(orderKey);
    assert.equal((await request('GET', 'campaign-leaderboard')).json().self.place, 220);
    assert.equal(await ctx.redis.zrevrank(orderKey, playerId), 219);
    assert.equal((await request('PUT','profile',{ country: 'JP', introduced: true })).statusCode, 200);
    assert.equal((await request('PUT','profile',{ country: 'ZZ', introduced: true })).statusCode, 400);
    assert.equal((await request('GET','campaign-leaderboard')).json().self.country, 'JP');
    for (const country of ['world-calm', 'world-fiery', 'world-sunny', 'world-cosmic']) {
      assert.equal((await request('PUT', 'profile', { country, introduced: true })).statusCode, 200);
      assert.equal((await standings()).self.country, country);
    }
    assert.equal((await report(3, 0, [1])).statusCode, 200);
    const promoted = (await request('GET','campaign-leaderboard')).json();
    assert.deepEqual([promoted.entries[0].id,promoted.self.place,promoted.self.level], [playerId,1,22]);
    let ids = head.entries.map((p: { id: string }) => p.id), offset = head.next;
    while (offset !== null) {
      const page = (await request('GET','campaign-leaderboard?offset=' + offset + '&snapshot=' + head.snapshot)).json();
      ids = ids.concat(page.entries.map((p: { id: string }) => p.id));
      offset = page.next;
    }
    assert.deepEqual(full.entries.map((p: { id: string }) => p.id), ids);
    assert.equal(ids.length, 200);
    assert.equal(new Set(ids).size, 200);
    assert.equal((await request('GET','campaign-leaderboard?offset=200')).statusCode, 400);
    await ctx.db.query("UPDATE players SET blocked=true WHERE id='p-qa194'");
    const hidden = (await request('GET','campaign-leaderboard?offset=25&snapshot=' + head.snapshot)).json();
    assert.ok(!hidden.entries.some((p: { id: string }) => p.id === 'p-qa194'));
    await ctx.redis.del(ctx.config.redisPrefix + 'campaign:top:v3:' + head.snapshot);
    assert.equal((await request('GET','campaign-leaderboard?offset=25&snapshot=' + head.snapshot)).statusCode, 409);
    await ctx.db.query("UPDATE players SET reset_revision=1,backup=$2 WHERE id=$1", [playerId,
      {campaign:{location:0,levelIndex:0,run:{stations:[1]}}}]);
    assert.equal((await report(8, 0, [1])).statusCode, 409);
    assert.equal((await request('GET','campaign-leaderboard?tab=global')).statusCode, 403);
    assert.equal((await request('PUT', 'campaign-progress', { location: 0, levelIndex: 1, stations: [50,50], revision: 1 })).statusCode, 200);
    assert.equal((await request('GET','campaign-leaderboard?tab=global')).statusCode, 403);
    // Legacy players in City 1 can still read the worldwide board from level 3.
    assert.equal((await request('PUT', 'campaign-progress', { location: 0, levelIndex: 2, stations: [1,0,0], revision: 1 })).statusCode, 200);
    const legacy = await request('GET','campaign-leaderboard?offset=0&limit=200');
    assert.equal(legacy.statusCode, 200);
    assert.equal(legacy.json().entries[0].level, 17);
    assert.equal(legacy.json().self.level, 3);
    assert.equal((await request('GET','campaign-leaderboard?tab=global')).statusCode, 403);
  } finally { await close(); }
});
