import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createHarness } from './harness';
import { migrate } from '../src/platform/migrate';
import { currentMonsterSkin } from '../../src/lte/content/currentMonsterSkin';

async function fixture() {
  const h = await createHarness(), { ctx, app } = h;
  const headers = { 'x-game-client-id': ctx.config.gameClientId, 'x-client-version': '0.1.10', 'x-client-platform': 'web' };
  const guest = async () => (await app.inject({ method: 'POST', url: '/v1/players', headers, payload: { installationId: randomUUID() } })).json();
  const a = await guest(), b = await guest(), now = h.clock.now();
  await ctx.db.query(`INSERT INTO occurrences(id,state,starts_at,ends_at,skin_id,skin_version,balance_id,balance_version,reward_pack_id,reward_pack_version,created_at,updated_at)
    VALUES('occ-0001','active',$1,$2,$3,$4,'tpb-b2',1,'gems-and-boxes-a',1,$1,$1)`,
    [now, new Date(+now + 3600000), currentMonsterSkin.id, currentMonsterSkin.version]);
  for (const [id, player, stage, expires] of [['award-own', a.playerId, 1, new Date(+now + 86400000)],
    ['award-other', b.playerId, 1, new Date(+now + 86400000)], ['award-expired', a.playerId, 2, new Date(+now - 1)]] as const)
    await ctx.db.query(`INSERT INTO awards(id,occurrence_id,player_id,kind,stage,reward_pack,items,state,vested_at,expires_at)
      VALUES($1,'occ-0001',$2,'stage',$3,'gems-and-boxes-a@1','[{"kind":"gems","amount":"20"}]','vested',$4,$5)`, [id, player, stage, now, expires]);
  const body = { playerId: a.playerId, revision: 0, sourceRevision: 0, requestId: randomUUID(), awardIds: ['award-own'],
    snapshot: { version: 1, profile: { name: 'Player', avatar: 'pilot' }, events: [],
      campaign: { version: 3, location: 0, levelIndex: 3, run: {}, gems: '2e1', lteAwardsApplied: ['award-own'] } } };
  const request = (path: string, payload: Record<string, unknown> = body, method: 'POST' | 'PUT' | 'GET' = 'POST') => app.inject({ method, url: path.startsWith('/v1/') ? path : '/v1/account'+path,
    headers: { ...headers, authorization: 'Bearer '+a.playerId+'.'+a.secret }, payload: method === 'GET' ? undefined : payload });
  return { ...h, body, request };
}

test('claim and backup commit once; concurrent claims, retries and old-device overwrites are fenced', async () => {
  const h = await fixture(), { ctx, body, request } = h;
  try {
    const invalid = { ...body, snapshot: { ...body.snapshot, campaign: { ...body.snapshot.campaign, lteAwardsApplied: [] } } };
    assert.equal((await request('/award-claims', invalid)).statusCode, 400);
    for (const [id, status] of [['award-other',404],['award-expired',409]] as const) {
      const response = await request('/award-claims', { ...body, awardIds: [id],
        snapshot: { ...body.snapshot, campaign: { ...body.snapshot.campaign, lteAwardsApplied: [id] } } });
      assert.equal(response.statusCode, status);
    }
    const competing = { ...body, requestId: randomUUID() };
    const results = await Promise.all([request('/award-claims'), request('/award-claims', competing)]);
    assert.deepEqual(results.map(r => r.statusCode).sort(), [200,409]);
    const committed = results[0].statusCode === 200 ? body : competing;
    assert.equal((await ctx.db.query("SELECT state FROM awards WHERE id='award-own'")).rows[0].state, 'delivered');
    let player = (await ctx.db.query('SELECT backup,backup_revision,reward_revision FROM players WHERE id=$1', [body.playerId])).rows[0];
    assert.equal(player.backup.campaign.gems, '2e1');
    assert.equal(player.backup_revision, 1);
    assert.equal(player.reward_revision, 1);
    assert.equal((await ctx.db.query('SELECT count(*)::int AS n FROM award_claim_receipts')).rows[0].n, 1);
    // Knowing the latest revision does not authorize replacing claimed inventory with an old device save.
    const overwrite = await request('/backup', { ...body, revision: 1 }, 'PUT');
    assert.equal(overwrite.json().error.code, 'save_conflict'); // Existing clients recognize this and offer restore.
    const cloud = (await request('/backup', undefined, 'GET')).json();
    assert.equal(cloud.rewardRevision, 1);
    assert.equal((await request('/backup', { ...body, revision: 1, sourceRevision: 1 }, 'PUT')).statusCode, 200);
    const retry = await request('/award-claims', committed);
    assert.equal(retry.statusCode, 200);
    assert.equal(retry.json().revision, 1); // Original receipt, never a newer revision the old snapshot could overwrite.
    player = (await ctx.db.query('SELECT backup_revision FROM players WHERE id=$1', [body.playerId])).rows[0];
    assert.equal(player.backup_revision, 2);
    const changed = await request('/award-claims', { ...committed, snapshot: { ...body.snapshot,
      campaign: { ...body.snapshot.campaign, gems: '4e1' } } });
    assert.equal(changed.json().error.code, 'claim_changed');
  } finally { await h.close(); }
});

test('failure after the backup/award writes rolls back both; claims survive retry and legacy ack remains compatible', async () => {
  const h = await fixture(), { ctx, request, body } = h;
  try {
    await ctx.db.query(`CREATE FUNCTION reject_claim_receipt() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'injected receipt failure'; END $$;
      CREATE TRIGGER reject_receipt BEFORE INSERT ON award_claim_receipts FOR EACH ROW EXECUTE FUNCTION reject_claim_receipt()`);
    assert.equal((await request('/award-claims')).statusCode, 500);
    assert.equal((await ctx.db.query('SELECT backup_revision FROM players WHERE id=$1', [body.playerId])).rows[0].backup_revision, 0);
    assert.equal((await ctx.db.query("SELECT state FROM awards WHERE id='award-own'")).rows[0].state, 'vested');
    await ctx.db.query('DROP TRIGGER reject_receipt ON award_claim_receipts');
    assert.equal((await request('/award-claims')).statusCode, 200);
    const regressed = await request('/award-claims', { ...body, requestId: randomUUID(), revision: 1 });
    assert.equal(regressed.json().error.code, 'reward_conflict');
    // An authenticated older client can still replay its old acknowledgment.
    assert.equal((await request('/v1/awards/award-own/ack')).statusCode, 200);
    assert.equal((await ctx.db.query('SELECT count(*)::int AS n FROM award_claim_receipts')).rows[0].n, 1);
  } finally { await h.close(); }
});

test('upgrading populated pre-0209 storage preserves data and accepts the old backup/ack protocol', async () => {
  const h = await fixture(), { ctx, request, body } = h;
  try {
    // Recreate the deployed schema with existing account and reward data, then run the real migrator.
    await ctx.db.query('UPDATE players SET backup=$2,backup_revision=1,backup_time=$3 WHERE id=$1',
      [body.playerId, body.snapshot, h.clock.now()]);
    await ctx.db.query('DROP TABLE award_claim_receipts; ALTER TABLE players DROP COLUMN reward_revision');
    const indexes = [...(await readFile(new URL('../migrations/0209_query_indexes.sql', import.meta.url), 'utf8'))
      .matchAll(/CREATE INDEX (\w+)/g)].map(m => m[1]);
    for (const name of indexes) await ctx.db.query('DROP INDEX '+name);
    await ctx.db.query("DELETE FROM schema_migrations WHERE name IN ('0209_query_indexes.sql','0210_atomic_award_claims.sql')");
    const before = (await ctx.db.query('SELECT backup,backup_revision,backup_time FROM players WHERE id=$1', [body.playerId])).rows[0];
    const awardsBefore = (await ctx.db.query('SELECT * FROM awards ORDER BY id')).rows;
    await migrate(ctx.db);
    await migrate(ctx.db); // A second startup must not recreate indexes or reset the new fence.
    assert.deepEqual((await ctx.db.query('SELECT backup,backup_revision,backup_time FROM players WHERE id=$1', [body.playerId])).rows[0], before);
    assert.deepEqual((await ctx.db.query('SELECT * FROM awards ORDER BY id')).rows, awardsBefore);
    assert.equal((await ctx.db.query('SELECT reward_revision FROM players WHERE id=$1', [body.playerId])).rows[0].reward_revision, 0);
    assert.equal((await ctx.db.query('SELECT count(*)::int AS n FROM pg_indexes WHERE schemaname=current_schema() AND indexname=ANY($1)', [indexes])).rows[0].n, 9);
    // Even older backups without sourceRevision remain accepted before new-style claims.
    const legacy = { playerId: body.playerId, revision: 1, snapshot: body.snapshot };
    assert.equal((await request('/backup', legacy, 'PUT')).statusCode, 200);
    const ack = await request('/v1/awards/award-own/ack', {});
    assert.equal(ack.statusCode, 200);
    assert.equal(ack.json().state, 'delivered');
    assert.equal((await request('/v1/awards/award-own/ack', {})).statusCode, 200);
    assert.equal((await request('/backup', { ...legacy, revision: 2, sourceRevision: 2 }, 'PUT')).statusCode, 200);
    assert.equal((await ctx.db.query('SELECT count(*)::int AS n FROM award_claim_receipts')).rows[0].n, 0);
    assert.equal((await request('/backup', undefined, 'GET')).json().rewardRevision, 0);
  } finally { await h.close(); }
});
