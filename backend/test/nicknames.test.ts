import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { maintainNicknameRollout, runNicknameRollout } from '../src/players/nicknameRollout';
import { createHarness } from './harness';
import { signInWithGoogle, testClientId } from './googleOperator';

test('empty lookup pages newest first across ties, new registrations and a deleted cursor', async () => {
  const { app, ctx, clock, close } = await createHarness(undefined, { googleClientId: testClientId });
  try {
    const cookies = {};
    const url = '/admin/players';
    const get = async (path: string) => (await app.inject({ url: path, cookies })).body;
    const ids = (body: string) => Array.from(body.matchAll(/class="id mono" href="[^"]+">([^<]+)/g), m => m[1]);
    assert.equal((await app.inject({ url })).statusCode, 303);
    await signInWithGoogle(app, cookies, clock.now());
    assert.match(await get(url), /Player list unavailable/);
    await ctx.db.query('CREATE INDEX players_registered ON players(created_at DESC, id DESC) WHERE deleted_at IS NULL');
    assert.match(await get(url), /No players to show/);
    await ctx.db.query(`INSERT INTO players(id, installation_id, secret_hash, platform, client_version, created_at, blocked)
      SELECT 'p-test'||i, gen_random_uuid(), '', 'web', '0.2.1',
        '2026-01-01 00:00:00.000123 UTC'::timestamptz + CASE WHEN i=10 THEN interval '1 microsecond' ELSE interval '0' END,
        i=11 FROM generate_series(10,36) i`);
    const first = await get(url);
    const firstIds = ids(first);
    assert.match(first, /Page 1 of 2/);
    assert.equal(firstIds.length, 25);
    assert.deepEqual(firstIds.slice(0, 2), ['p-test10', 'p-test36']);
    assert.deepEqual(ids(await get(url + '?q=+++')), firstIds);
    assert.doesNotMatch(first, /rel="prev"/);
    const next = first.match(/rel="next" href="([^"]+)"/)![1];
    const previous = (await get(next)).match(/rel="prev" href="([^"]+)"/)![1];
    const back = await get(previous);
    assert.match(back, /Page 1 of 2/);
    assert.deepEqual(ids(back), firstIds);
    assert.doesNotMatch(back, /rel="prev"/);
    assert.equal(back.match(/rel="next" href="([^"]+)"/)![1], next);
    await ctx.db.query('UPDATE players SET deleted_at=now() WHERE id=$1', [firstIds.at(-1)]);
    await ctx.db.query(`INSERT INTO players(id, installation_id, secret_hash, platform, client_version, created_at)
      VALUES ('p-newest', gen_random_uuid(), '', 'web', '0.2.1', now())`);
    const second = await get(next);
    assert.match(second, /Page 2 of 2/);
    assert.deepEqual(ids(second), ['p-test12', 'p-test11']);
    assert.doesNotMatch(second, /rel="next"/);
    assert.equal(ids(await get(url))[0], 'p-newest');
  } finally {
    await close();
  }
});

test('page numbers count each player once across exact, partial and former names', async () => {
  const { app, ctx, clock, close } = await createHarness(undefined, {
    googleClientId: testClientId, nicknameSearch: true,
  });
  try {
    // The harness uses a private schema. A small fixture needs no pg_trgm extension.
    await ctx.db.query(`CREATE INDEX player_nicknames_exact ON player_nicknames(normalized_name, player_id);
      CREATE INDEX player_nicknames_substring ON player_nicknames(normalized_name text_pattern_ops);
      INSERT INTO players(id, installation_id, secret_hash, platform, client_version, created_at, public_profile)
      SELECT 'p-name'||i, gen_random_uuid(), '', 'web', '0.2.1', now(),
        jsonb_build_object('name', CASE WHEN i<=27 THEN 'Moon' ELSE 'Moon '||i END)
      FROM generate_series(1,51) i;
      UPDATE players SET public_profile='{"name":"Moon Rise"}';
      UPDATE players SET public_profile='{"name":"Solo"}' WHERE id='p-name51';
      UPDATE players SET deleted_at=now() WHERE id='p-name50'`);
    const cookies = {};
    await signInWithGoogle(app, cookies, clock.now());
    const get = async (url: string) => (await app.inject({ url, cookies })).body;
    const follow = (body: string, rel: string) =>
      get(body.match(new RegExp('rel="' + rel + '" href="([^"]+)"'))![1].replaceAll('&amp;', '&'));
    assert.match(await get('/admin/players?q=MoOn'), /Nickname search is unavailable/);
    await maintainNicknameRollout(ctx, AbortSignal.timeout(20000));
    const first = await get('/admin/players?q=MoOn');
    assert.match(first, /Page 1 of 2/);
    const second = await follow(first, 'next');
    assert.match(second, /Page 2 of 2/);
    assert.doesNotMatch(second, /rel="next"/);
    assert.match(await follow(second, 'prev'), /Page 1 of 2/);
    assert.match(await get('/admin/players?q=Solo'), /Page 1 of 1/);
    assert.doesNotMatch(await get('/admin/players?q=Nothing'), /aria-current="page"/);
  } finally {
    await close();
  }
});

test('released requests maintain history with nickname lookup off and before backfill', async () => {
  const { app, ctx, clock, close } = await createHarness(undefined, {
    googleClientId: testClientId, nicknameSearch: false,
  });
  try {
    const headers = { 'x-game-client-id': ctx.config.gameClientId, 'x-client-platform': 'android',
      'x-client-version': '0.1.11' };
    const registration = await app.inject({ method: 'POST', url: '/v1/players', headers,
      payload: { installationId: randomUUID() } });
    assert.equal(registration.statusCode, 201);
    assert.deepEqual(Object.keys(registration.json()).sort(), ['playerId', 'secret', 'serverTime']);
    const { playerId, secret } = registration.json();
    const auth = { ...headers, authorization: 'Bearer ' + playerId + '.' + secret };
    const history = async () => (await ctx.db.query(
      'SELECT nickname,valid_from,valid_to FROM player_nicknames WHERE player_id=$1 ORDER BY history_id', [playerId])).rows;
    const first = await history();
    assert.equal(first.length, 1);
    assert.deepEqual(first[0].valid_from, clock.now());
    await ctx.db.query('DELETE FROM player_nicknames WHERE player_id=$1', [playerId]);
    const snapshot = { version: 1, profile: { name: 'River_Fox', avatar: 'pilot' },
      campaign: { version: 3, run: {}, location: 2, levelIndex: 1, rings: '5e120' }, events: [] };
    const backup = await app.inject({ method: 'PUT', url: '/v1/account/backup', headers: auth,
      payload: { playerId, revision: 0, snapshot } });
    assert.equal(backup.statusCode, 200);
    assert.deepEqual((await app.inject({ url: '/v1/account/backup', headers: auth })).json().snapshot, snapshot);
    async function edit(patch: object) {
      const response = await app.inject({ method: 'PUT', url: '/v1/account/profile', headers: auth,
        payload: { introduced: true, ...patch } });
      assert.equal(response.statusCode, 200);
      return response.json();
    }
    assert.deepEqual(await edit({ country: 'AM' }), { ...snapshot.profile, introduced: true, country: 'AM' });
    await edit({ name: 'Ignored', importOnly: true });
    await edit({ name: 'River_Fox' });
    await edit({ name: 'river_fox' });
    await edit({ name: 'River_Fox' });
    const rows = await history();
    assert.deepEqual(rows.map(r => r.nickname), [first[0].nickname, 'River_Fox', 'river_fox', 'River_Fox']);
    assert.equal(rows[0].valid_from, null);
    assert.equal(rows.at(-1).valid_to, null);
    for (let i = 1; i < rows.length; i++) assert.deepEqual(rows[i - 1].valid_to, rows[i].valid_from);
    const cookies = {};
    const url = '/admin/players?id=' + playerId;
    assert.equal((await app.inject({ url })).statusCode, 303);
    await signInWithGoogle(app, cookies, clock.now());
    assert.match((await app.inject({ url: '/admin/players?q=River', cookies })).body, /search is off/);
    assert.match((await app.inject({ url, cookies })).body, /City 3 · Venue 2/);
    const paddedId = encodeURIComponent('  ' + playerId + '\t');
    const direct = await app.inject({ url: '/admin/players?q=' + paddedId, cookies });
    assert.equal(direct.headers.location, url);
    const shared = await app.inject({ url: '/admin/players?id=' + paddedId, cookies });
    assert.match(shared.body, /City 3 · Venue 2/);
    assert.match(shared.body, /Previous names \(3\)/);
    const paddedName = await app.inject({ url: '/admin/players?q=++River+Fox++', cookies });
    assert.match(paddedName.body, /value="River Fox"/);
    const deletion = await app.inject({ method: 'POST', url: '/v1/account/delete', headers: auth,
      payload: { playerId, revision: 1, requestId: randomUUID(), confirm: 'DELETE_ACCOUNT' } });
    assert.equal(deletion.statusCode, 200);
    assert.deepEqual(await history(), []);
    assert.match((await app.inject({ url, cookies })).body, /Player not found/);
  } finally {
    await close();
  }
});

test('nickname rollout retries a busy batch, preserves concurrent edits and only runs once across replicas', async () => {
  const { app, ctx, close } = await createHarness();
  const writer = await ctx.db.connect();
  const controller = new AbortController();
  const run = () => runNicknameRollout(ctx.config.databaseUrl, controller.signal);
  const state = async () => (await ctx.db.query('SELECT last_player_id,ready_at FROM nickname_rollout')).rows[0];
  try {
    // Stand in for the database-wide pg_trgm extension in this private test schema.
    await ctx.db.query(`CREATE INDEX player_nicknames_substring ON player_nicknames(normalized_name text_pattern_ops);
      INSERT INTO players(id,installation_id,secret_hash,platform,client_version,created_at,public_profile)
      SELECT 'p-roll'||i, gen_random_uuid(), '', 'ios', '0.2.1', now(), jsonb_build_object('name','Sky'||i)
      FROM generate_series(1000,1501) i;
      DELETE FROM player_nicknames`);
    await writer.query('BEGIN');
    await writer.query("UPDATE players SET public_profile='{\"name\":\"Edited\"}' WHERE id='p-roll1501'");
    await assert.rejects(run(), { code: '55P03' });
    assert.deepEqual(await state(), { last_player_id: 'p-roll1499', ready_at: null });
    assert.equal((await ctx.db.query('SELECT FROM player_nicknames')).rowCount, 500);
    assert.equal((await app.inject('/readyz')).statusCode, 200);
    const registration = await app.inject({
      method: 'POST', url: '/v1/players', payload: { installationId: randomUUID() },
      headers: { 'x-game-client-id': ctx.config.gameClientId, 'x-client-version': '0.2.1', 'x-client-platform': 'ios' },
    });
    assert.equal(registration.statusCode, 201);
    await writer.query("SELECT pg_advisory_xact_lock(5000193, 'nickname_rollout'::regclass::int)");
    assert.equal(await run(), false);
    await writer.query('COMMIT');
    await maintainNicknameRollout(ctx, AbortSignal.timeout(20000));
    const finished = await state();
    assert.ok(finished.ready_at);
    assert.equal(finished.last_player_id, 'p-roll1500');
    const names = await ctx.db.query("SELECT nickname FROM player_nicknames WHERE player_id='p-roll1501' ORDER BY history_id");
    assert.deepEqual(names.rows, [{ nickname: 'Sky1501' }, { nickname: 'Edited' }]);
    await ctx.db.query('DROP INDEX player_nicknames_exact');
    await maintainNicknameRollout(ctx, AbortSignal.timeout(20000));
    assert.deepEqual(await state(), finished);
    assert.equal((await ctx.db.query(`SELECT FROM pg_index WHERE indisvalid AND indexrelid IN
      ('players_registered'::regclass,'player_nicknames_exact'::regclass,'player_nicknames_substring'::regclass)`)).rowCount, 3);
  } finally {
    controller.abort();
    await writer.query('ROLLBACK');
    writer.release();
    await close();
  }
});
