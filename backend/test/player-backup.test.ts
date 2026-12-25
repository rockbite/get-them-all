import { currentMonsterSkin } from '../../src/lte/content/currentMonsterSkin';
import { joinOccurrence } from '../src/competition/joinOccurrence';
import { buildSnapshot } from '../src/competition/standings';
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createHarness } from './harness';

test('transfer key restores an independent session and cloud writes are revision conditioned', async () => {
  const { app, close, ctx } = await createHarness();
  try {
    const headers = {
      'x-game-client-id': ctx.config.gameClientId,
      'x-client-version': '0.1.3',
      'x-client-platform': 'web',
    };
    const register = async () =>
      (
        await app.inject({
          method: 'POST',
          url: '/v1/players',
          headers,
          payload: { installationId: randomUUID() },
        })
      ).json();
    const a = await register(),
      b = await register();
    function request(as: typeof a, method: 'GET' | 'POST' | 'PUT', path: string, payload?: object) {
      return app.inject({
        method,
        url: '/v1/account' + path,
        headers: { ...headers, authorization: 'Bearer ' + as.playerId + '.' + as.secret },
        payload,
      });
    }
    const snapshot = {
      version: 1,
      profile: { name: 'A Player', avatar: 'pilot' },
      campaign: { version: 3, run: {}, location: 2, levelIndex: 1, rings: '5e120' },
      events: [],
    };
    const write = { playerId: a.playerId, revision: 0, snapshot };
    assert.equal((await request(a, 'POST', '/key', { playerId: a.playerId })).statusCode, 409);
    assert.equal((await request(b, 'PUT', '/backup', write)).statusCode, 409);
    const results = await Promise.all([
      request(a, 'PUT', '/backup', write),
      request(a, 'PUT', '/backup', write),
    ]);
    assert.deepEqual(results.map((r) => r.statusCode).sort(), [200, 409]);
    const generate = async () => (await request(a, 'POST', '/key', { playerId: a.playerId })).json().key;
    const expired = await generate(),
      key = await generate();
    assert.equal((await request(b, 'POST', '/recover', { key: expired })).statusCode, 403);
    const preview = await request(b, 'POST', '/recover', { key: key.toLowerCase().replaceAll('-', '') });
    assert.equal(preview.json().secret, undefined);
    assert.equal(preview.json().profile.name, 'A Player');
    assert.equal((await request(b, 'POST', '/recover', { key, confirmedRevision: 2 })).statusCode, 409);
    const result = await request(b, 'POST', '/recover', { key, confirmedRevision: preview.json().revision });
    assert.equal(result.statusCode, 200);
    const recovered = result.json();
    assert.notEqual(recovered.secret, a.secret);
    assert.equal(recovered.playerId, a.playerId);
    assert.deepEqual(recovered.snapshot, snapshot);
    assert.equal((await request(recovered, 'PUT', '/backup', { ...write, revision: 1 })).statusCode, 200);
    assert.equal((await request(a, 'GET', '')).json().revision, 2);
    await ctx.db.query('UPDATE players SET blocked=true WHERE id=$1', [a.playerId]);
    assert.equal((await request(b, 'POST', '/recover', { key })).statusCode, 403);
    assert.equal((await request(recovered, 'GET', '')).statusCode, 403);
  } finally {
    await close();
  }
});

test('campaign restart preserves identity and purchases, fences old devices, and deletion revokes a recovered session', async () => {
  const { app, close, ctx } = await createHarness();
  try {
    const headers = {
      'x-game-client-id': ctx.config.gameClientId,
      'x-client-version': '0.1.3',
      'x-client-platform': 'web',
    };
    const player = (
      await app.inject({
        method: 'POST',
        url: '/v1/players',
        headers,
        payload: { installationId: randomUUID() },
      })
    ).json();
    const id = player.playerId;
    const req = (method: 'GET' | 'PUT' | 'POST', path: string, payload?: object, secret = player.secret) =>
      app.inject({
        method,
        url: '/v1/account' + path,
        headers: { ...headers, authorization: 'Bearer ' + id + '.' + secret },
        payload,
      });
    const snapshot = {
      version: 1,
      profile: { name: 'River', avatar: 'pilot' },
      events: [],
      campaign: {
        version: 3,
        run: {},
        levelIndex: 4,
        location: 5,
        gems: '5e120',
        adTickets: '9e1',
        premiumStarterReceipt: 'paid-a',
        goldenDoorEnabled: false,
        managers: { nasser: { level: 2, cards: 0 }, medic: { level: 1, cards: 0 } },
        managerGiftBoxes: [0, Array(6).fill('medic')],
        createdAt: 123,
        legacyCatchUpIndex: 3,
        adBreaks: { purchaseProtectedUntil: 850000000 },
        rings: '3e99',
        gemPurchaseReceipts: ['paid-a'],
        lteAwardsApplied: ['award-a'],
      },
    };
    assert.equal((await req('PUT', '/backup', { playerId: id, revision: 0, snapshot })).statusCode, 200);
    const key = (await req('POST', '/key', { playerId: id })).json().key;
    const reset = {
      playerId: id,
      revision: 1,
      confirm: 'START_OVER',
      requestId: randomUUID(),
      run: { stations: [1], upgrades: [], door: {} },
    };
    assert.equal((await req('POST', '/start-over', { ...reset, confirm: 'no' })).statusCode, 400);
    assert.equal((await req('POST', '/start-over', reset)).statusCode, 200);
    assert.equal((await req('POST', '/start-over', reset)).statusCode, 200);
    const fresh = (await req('GET', '/backup')).json();
    assert.equal(fresh.revision, 2);
    assert.deepEqual(fresh.snapshot.profile, snapshot.profile);
    assert.equal(fresh.snapshot.campaign.levelIndex, 0);
    assert.equal(fresh.snapshot.campaign.createdAt, 123);
    assert.equal(fresh.snapshot.campaign.legacyGateMigration, 1);
    assert.equal(fresh.snapshot.campaign.legacyCatchUpIndex, undefined);
    assert.equal(fresh.snapshot.campaign.gems, '5e120');
    assert.equal(fresh.snapshot.campaign.adTickets, '9e1');
    assert.equal(fresh.snapshot.campaign.premiumStarterReceipt, 'paid-a');
    assert.equal(fresh.snapshot.campaign.goldenDoorEnabled, false);
    assert.deepEqual(fresh.snapshot.campaign.managers, { nasser: { level: 2, cards: 0 } });
    assert.deepEqual(fresh.snapshot.campaign.managerGiftBoxes, [Array(6).fill('medic')]);
    assert.equal(fresh.snapshot.campaign.adBreaks.purchaseProtectedUntil, 850000000);
    assert.deepEqual(fresh.snapshot.campaign.gemPurchaseReceipts, ['paid-a']);
    assert.deepEqual(fresh.snapshot.campaign.lteAwardsApplied, ['award-a']);
    assert.equal(
      (await req('PUT', '/backup', { playerId: id, revision: 2, sourceRevision: 1, snapshot })).json().error
        .code,
      'progress_reset',
    );
    assert.equal(
      (await req('PUT', '/backup', { playerId: id, revision: 2, snapshot })).json().error.code,
      'progress_reset',
    );
    // A client predating migration saves the reset campaign without the decision marker.
    const { legacyGateMigration, ...oldClientCampaign } = fresh.snapshot.campaign;
    const older = { ...fresh.snapshot, campaign: oldClientCampaign };
    assert.equal((await req('PUT', '/backup', { playerId: id, revision: 2, sourceRevision: 2, snapshot: older })).statusCode, 200);
    assert.equal((await req('GET', '/backup')).json().snapshot.campaign.legacyGateMigration, 1);
    const other = (await req('POST', '/recover', { key, confirmedRevision: 3 })).json();
    assert.equal(other.snapshot.campaign.legacyGateMigration, 1);
    assert.ok(other.secret);
    await ctx.db.query(
      `INSERT INTO occurrences(id,state,starts_at,ends_at,skin_id,skin_version,balance_id,balance_version,reward_pack_id,reward_pack_version,created_at,updated_at)
      VALUES('occ-0001','active',$1,$2,$3,$4,'tpb-b2',1,'gems-and-boxes-a',1,$1,$1)`,
      [
        ctx.clock.now(),
        new Date(ctx.clock.now().getTime() + 3600000),
        currentMonsterSkin.id,
        currentMonsterSkin.version,
      ],
    );
    const joined = await joinOccurrence(ctx, 'occ-0001', id);
    const deletion = { playerId: id, revision: 3, requestId: randomUUID(), confirm: 'DELETE_ACCOUNT' };
    assert.equal((await req('POST', '/delete', { ...deletion, revision: 1 })).statusCode, 409);
    assert.equal((await req('POST', '/delete', deletion, other.secret)).statusCode, 200);
    assert.equal((await req('GET', '')).json().error.code, 'account_deleted');
    assert.equal((await req('GET', '/backup', undefined, other.secret)).statusCode, 410);
    assert.equal((await req('POST', '/recover', { key })).statusCode, 403);
    assert.deepEqual((await buildSnapshot(ctx.db, joined.bucketId)).entries, []);
    await assert.rejects(joinOccurrence(ctx, 'occ-0001', id), /deleted/);
    const row = (
      await ctx.db.query('SELECT backup,recovery_hash,firebase_subject FROM players WHERE id=$1', [id])
    ).rows[0];
    assert.deepEqual(row, { backup: null, recovery_hash: null, firebase_subject: null });
    assert.equal((await ctx.db.query('SELECT 1 FROM player_sessions WHERE player_id=$1', [id])).rowCount, 0);
  } finally {
    await close();
  }
});
