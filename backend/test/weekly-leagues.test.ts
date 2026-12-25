import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import test from 'node:test';
import type { CampaignRankPage, CampaignTab } from '../../src/shared/campaignLeaderboard';
import { buildApp } from '../src/app';
import { createContext } from '../src/context';
import { createHarness } from './harness';
import { processLeagueSnapshot } from '../src/players/weeklyLeagueMaintenance';

type Harness = Awaited<ReturnType<typeof createHarness>>;
const secret = randomBytes(32);
const secretHash = createHash('sha256').update(secret).digest();
const river = 'p-river';
function headers(h: Harness, id: string) {
  return { 'x-game-client-id': h.ctx.config.gameClientId, 'x-client-version': '1.0.0', 'x-client-platform': 'web',
    authorization: 'Bearer ' + id + '.' + secret.toString('base64url') };
}

async function board(h: Harness, tab: CampaignTab, id = river) {
  const r = await h.app.inject({ method: 'GET', url: '/v1/account/campaign-leaderboard?tab=' + tab + '&limit=200',
    headers: headers(h, id) });
  assert.equal(r.statusCode, 200, r.body);
  return r.json<CampaignRankPage>();
}

async function report(h: Harness, id: string, location: number, levelIndex: number, stations: number[]) {
  const r = await h.app.inject({ method: 'PUT', url: '/v1/account/campaign-progress', headers: headers(h,id),
    payload: { location, levelIndex, stations, revision: 0 } });
  assert.equal(r.statusCode, 200, r.body);
}

async function drain(h: Harness) {
  for (let step = 0; step < 300; step++) {
    if (!await processLeagueSnapshot(h.ctx)) return;
  }
  assert.fail('Weekly snapshots did not finish');
}

test('group boards rank campaign progress and preserve membership, daily movement and final places', async () => {
  const h = await createHarness();
  try {
    const { rows: [days] } = await h.ctx.db.query(`SELECT (mon+4)::text AS fri, (mon+5)::text AS sat,
      (mon+6)::text AS sun, (mon+7)::text AS next FROM
      (SELECT date_trunc('week',day::timestamp)::date + 7 AS mon FROM campaign_league_calendar) w`);
    async function advance(day: string) {
      await h.ctx.db.query('SELECT advance_campaign_league($1)', [day]);
    }
    await advance(days.fri);
    await drain(h);
    const add = (id: string, joined: string, score: number) => h.ctx.db.query(`INSERT INTO players
      (id,installation_id,secret_hash,platform,client_version,created_at,public_profile,campaign_score)
      VALUES ($1,gen_random_uuid(),$2,'web','1',$3,$4,$5)`, [id, secretHash, joined, {name:id,avatar:'pilot',introduced:true}, score]);
    const maples = ['p-maple1','p-maple2','p-maple3'], sages = ['p-sage1','p-sage2','p-sage3'];
    for (const id of maples) await add(id, '2026-12-06T23:59:59.999Z', 200001);
    await add(river, '2026-12-07T00:00:00Z', 210001);
    for (const id of sages) await add(id, '2026-12-08T04:00:00Z', 220001);
    const both = () => Promise.all([board(h,'location'),board(h,'join')]);
    const members = (pages: CampaignRankPage[]) => pages.map(p => p.entries.map(r => r.id).sort());
    const initial = await both();
    const original = [[...maples,river].sort(),[river,...sages].sort()];
    assert.deepEqual(members(initial), original);
    assert.deepEqual(initial.map(p => [p.self?.place,p.self?.movement]), [[1,undefined],[4,undefined]]);
    await advance(days.sat);
    await drain(h);
    assert.deepEqual((await both()).map(p => p.self?.movement), [0,0]);
    await Promise.all([report(h,river,3,0,[1]),report(h,river,3,0,[1])]);
    await report(h,river,2,6,[1,0,0,0,0,0,0,0,0,0]);
    for (const id of sages) await report(h,id,3,2,[1,0,0]);
    // Station upgrades alone can pass a player on the same level.
    await report(h,maples[0],3,0,[2]);
    const played = await both();
    assert.deepEqual(members(played), original);
    assert.deepEqual(played.map(p => [p.self?.level,p.self?.stationRanks,p.self?.movement]), [[22,1,-1],[22,1,0]]);
    const global = await board(h,'global');
    for (const group of played) {
      const members = new Set(group.entries.map(row => row.id));
      const progress = (row: CampaignRankPage['entries'][number]) => [row.id,row.level,row.stationRanks];
      assert.deepEqual(group.entries.map(progress),global.entries.filter(row => members.has(row.id)).map(progress));
    }
    const freshContext = await createContext(h.ctx.config, h.clock);
    const freshApp = buildApp(freshContext);
    try {
      const restarted = { ...h, ctx: freshContext, app: freshApp };
      const reopened = await Promise.all([board(restarted,'location'),board(restarted,'join')]);
      assert.deepEqual(reopened.map(p => p.entries), played.map(p => p.entries));
    } finally {
      await freshApp.close();
      await freshContext.close();
    }
    await advance(days.sun);
    await drain(h);
    assert.deepEqual((await both()).map(p => p.self?.movement), [0,0]);
    await advance(days.next);
    assert.deepEqual((await both()).map(p => [p.self?.level,p.finalPending]), [[22,true],[22,true]]);
    // This report arrives before the worker runs. Frozen ranks come from Sunday's cutoff.
    await report(h,river,3,1,[1,0]);
    await drain(h);
    await advance(days.next);
    await drain(h);
    const next = await both();
    assert.deepEqual(members(next), [[maples[0],river,...sages].sort(),[river,...sages].sort()]);
    assert.deepEqual(next.map(p => [p.finalRank,p.self?.level,p.self?.stationRanks]), [[2,23,1],[4,23,1]]);
  } finally { await h.close(); }
});

test('Global returns unique and bounded neighbors for ranks 200, 201, 241 and the last player', async () => {
  const h = await createHarness();
  try {
    await h.ctx.db.query(`INSERT INTO players(id,installation_id,secret_hash,platform,client_version,created_at,public_profile,campaign_score)
      SELECT 'p-rank'||n,gen_random_uuid(),$1,'web','1',now(),jsonb_build_object('name','Rider '||n,'avatar','pilot','introduced',true),
        180000+251-n FROM generate_series(1,250) n`,[secretHash]);
    const sequence = (low: number, high: number) => Array.from({length:high-low+1},(_,i)=>low+i);
    const group = await board(h,'location','p-rank250');
    assert.equal(group.self?.place,250);
    assert.deepEqual(group.entries.map(row=>row.id),sequence(1,200).map(n=>'p-rank'+n));
    for (const [place,neighbors] of [[200,[]],[201,sequence(201,206)],[241,sequence(236,246)],[250,sequence(245,250)]] as const) {
      const p = await board(h,'global','p-rank'+place);
      assert.equal(p.self?.place,place);
      assert.deepEqual(p.entries.map(r=>r.id),sequence(1,200).map(n=>'p-rank'+n));
      assert.deepEqual(p.nearby?.map(r=>r.place), neighbors);
      assert.deepEqual(p.nearby?.map(r=>r.id), neighbors.map(n=>'p-rank'+n));
    }
  } finally { await h.close(); }
});
