import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { campaignRestaurant } from '../../src/game/economy/ReferenceShop';
import { createHarness } from './harness';

test('SQL accepts all current, wrapped and legacy venues without changing the rank scale', async () => {
  const h = await createHarness();
  try {
    const samples: { campaign: object; expected: string }[] = [];
    for (const pass of [0, 1]) for (let city = 1; city <= 60; city++) for (let levelIndex = 0; levelIndex < 7; levelIndex++) {
      for (const layout of ['itinerary', 'previous'] as const) {
        const venue = campaignRestaurant(levelIndex, layout === 'previous' ? 1 : city);
        const location = pass * 60 + city - 1;
        const run = { stations: Array(venue.stationCount).fill(venue.maxLevel) };
        const expected = String((location * 7 + levelIndex + 1) * 10000 + venue.stationCount * venue.maxLevel);
        samples.push({ campaign: { location, levelIndex, run, venueLayout: layout }, expected });
        samples.push({ campaign: { location, levelIndex, run }, expected });
      }
    }
    const { rows } = await h.ctx.db.query(`SELECT campaign, expected, campaign_rank_score(campaign) AS actual
      FROM jsonb_to_recordset($1::jsonb) AS r(campaign jsonb, expected text)`, [JSON.stringify(samples)]);
    for (const row of rows) assert.equal(row.actual, row.expected, JSON.stringify(row.campaign));
    for (const campaign of [
      { location: 1, levelIndex: 4, run: { stations: [151,0,0,0,0,0] } },
      { location: 1, levelIndex: 4, run: { stations: [1,0,0] } },
      { location: 1, levelIndex: 4, venueLayout: 'previous', run: { stations: [1,0,0,0,0,0] } },
      { location: 1, levelIndex: 4, venueLayout: 'itinerary', run: { stations: [1,0,0,0,0] } },
      { location: 1, levelIndex: 4, run: { stations: [1,0,0,0,0,'2'] } },
      { location: 1, levelIndex: 4, run: { stations: [-1,0,0,0,0,0] } },
      { location: 1, levelIndex: 4, run: { stations: [1.5,0,0,0,0,0] } },
      { location: -1, levelIndex: 4, run: { stations: [1,0,0,0,0,0] } },
      { levelIndex: 4, run: { stations: [1,0,0,0,0,0] } },
    ]) assert.equal((await h.ctx.db.query('SELECT campaign_rank_score($1::jsonb) AS score', [campaign])).rows[0].score, null);
  } finally { await h.close(); }
});

test('old checkpoint contract fixes City 2 Venue 5 and still rejects stale reset revisions', async () => {
  const h = await createHarness();
  try {
    const client = { 'x-game-client-id': h.ctx.config.gameClientId, 'x-client-version': '0.1.11', 'x-client-platform': 'android' };
    const registered = (await h.app.inject({ method: 'POST', url: '/v1/players', headers: client,
      payload: { installationId: crypto.randomUUID() } })).json();
    const headers = { ...client, authorization: 'Bearer ' + registered.playerId + '.' + registered.secret };
    const checkpoint = (stations: number[], revision = 0) => h.app.inject({ method: 'PUT', url: '/v1/account/campaign-progress',
      headers, payload: { location: 1, levelIndex: 4, stations, revision } });
    assert.equal((await checkpoint([150,150,150,150,150,150])).statusCode, 200);
    assert.equal((await checkpoint([150,150,150,150,150])).statusCode, 200);
    assert.equal((await h.ctx.db.query('SELECT campaign_score FROM players WHERE id=$1', [registered.playerId])).rows[0].campaign_score, '120900');
    await h.ctx.db.query('UPDATE players SET reset_revision=10,campaign_score=NULL WHERE id=$1', [registered.playerId]);
    assert.equal((await checkpoint([150,150,150,150,150,150])).statusCode, 409);
    assert.equal((await checkpoint([150,150,150,150,150,150], 10)).statusCode, 200);
  } finally { await h.close(); }
});

test('backfill raises affected ranks only and preserves saves, newer checkpoints, revisions and deleted accounts', async () => {
  const h = await createHarness();
  try {
    const backup = { campaign: { location: 1, levelIndex: 4, venueLayout: 'itinerary', run: { stations: [150,1,0,0,0,0] } } };
    await h.ctx.db.query(`INSERT INTO players(id,installation_id,secret_hash,platform,client_version,created_at,backup,campaign_score,backup_revision,reset_revision,public_profile)
      SELECT 'p-repair'||n,gen_random_uuid(),''::bytea,'web','0.1.11',now(),$1,
        CASE WHEN n=1 THEN NULL WHEN n=2 THEN 50000 ELSE 999999 END,7,2,
        '{"name":"Rider","avatar":"pilot","introduced":true}'::jsonb FROM generate_series(1,4) n`, [backup]);
    await h.ctx.db.query("UPDATE players SET deleted_at=now(),campaign_score=NULL WHERE id='p-repair4'");
    const before = (await h.ctx.db.query('SELECT id,backup,backup_revision,reset_revision FROM players ORDER BY id')).rows;
    await h.ctx.db.query(await readFile(new URL('../migrations/0244_campaign_venue_validation.sql', import.meta.url), 'utf8'));
    assert.deepEqual((await h.ctx.db.query('SELECT id,backup,backup_revision,reset_revision FROM players ORDER BY id')).rows, before);
    assert.deepEqual((await h.ctx.db.query('SELECT campaign_score FROM players ORDER BY id')).rows.map(r => r.campaign_score), ['120151','120151','999999',null]);
    const queued = (await h.ctx.db.query('SELECT player_id FROM campaign_rank_changes')).rows.map(r => r.player_id);
    assert.ok(queued.includes('p-repair1') && queued.includes('p-repair2'));
  } finally { await h.close(); }
});
