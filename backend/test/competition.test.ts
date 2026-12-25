import { currentMonsterSkin } from '../../src/lte/content/currentMonsterSkin';
import { sweep } from '../src/calendar/sweep';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { createHarness } from './harness';
import { joinOccurrence } from '../src/competition/joinOccurrence';
import { reportScore } from '../src/competition/reportScore';
import { standings, cacheSnapshot, buildSnapshot } from '../src/competition/standings';
import { leaderboardKeys } from '../src/competition/leaderboardCache';
import { finalizeBucket } from '../src/competition/finalize';
import { vestingHooks } from '../src/awards/vesting';
import { ApiError } from '../src/platform/errors';

test('bucket capacity, exact scores, rollback and frozen final places survive concurrent requests and cache loss', async () => {
  const h = await createHarness();
  const { ctx } = h;
  try {
    const started = new Date('2026-12-04T10:00:00Z'),
      end = new Date('2026-12-07T10:00:00Z');
    h.clock.set(new Date(+started + 60000));
    const id = 'occ-0001';
    await ctx.db.query(
      `INSERT INTO occurrences(id,state,starts_at,ends_at,skin_id,skin_version,balance_id,balance_version,reward_pack_id,reward_pack_version,created_at,updated_at)
      VALUES($1,'active',$2,$3,$4,$5,'tpb-b2',1,'gems-and-boxes-a',1,$2,$2)`,
      [id, started, end, currentMonsterSkin.id, currentMonsterSkin.version]
    );
    await ctx.db.query(
      `INSERT INTO players(id,installation_id,secret_hash,platform,client_version,created_at)
      SELECT 'p-test'||n,gen_random_uuid(),decode(repeat('01',32),'hex'),'web','0.0.0',$1 FROM generate_series(1,205) n`,
      [started]
    );
    const join = (n: number) => joinOccurrence(ctx, id, 'p-test' + n);
    const [a, b] = await Promise.all([join(1), join(1)]);
    assert.deepEqual([a.slot, b.slot], [1, 1]);
    assert.notEqual(a.created, b.created);
    for (let n = 2; n <= 178; n += 8)
      await Promise.all(Array.from({ length: Math.min(8, 179 - n) }, (_, i) => join(n + i)));
    const boundary = await Promise.all([join(179), join(180), join(181), join(182)]);
    assert.equal(boundary.filter((r) => r.bucketId === a.bucketId).length, 2);
    const { rows: buckets } = await ctx.db.query('SELECT member_count FROM buckets ORDER BY bucket_no');
    assert.deepEqual(
      buckets.map((b) => b.member_count),
      [180, 2]
    );
    const hooks = vestingHooks(30, ctx.content),
      ceilings = new Map<string, number>();
    const score = (n: number, s: string, impl = hooks) =>
      reportScore(ctx, impl, ceilings, id, 'p-test' + n, s);
    const first = String(10n ** 72n + 15n),
      second = String(10n ** 72n + 16n);
    await assert.rejects(
      score(1, first, {
        ...hooks,
        async onScoreAccepted(tx, event) {
          await hooks.onScoreAccepted(tx, event);
          throw Error('abort');
        },
      }),
      /abort/
    );
    assert.equal((await score(1, '0')).score, '0');
    assert.equal((await ctx.db.query('SELECT id FROM awards')).rowCount, 0);
    assert.ok((await score(1, first)).vestedAwards.length > 0);
    assert.equal((await score(2, second)).place, 1);
    assert.equal((await score(1, second)).place, 2);
    assert.equal((await score(1, first)).result, 'unchanged');
    await assert.rejects(
      score(1, '9'.repeat(105)),
      (e: unknown) => e instanceof ApiError && e.code === 'implausible_score'
    );
    const keys = leaderboardKeys(ctx, a.bucketId);
    assert.equal(await ctx.redis.type(keys[1]), 'zset');
    assert.equal(await ctx.redis.zcard(keys[1]), 180);
    await ctx.db.query("UPDATE players SET detected_country='AM' WHERE id IN ('p-test1','p-test2')");
    await ctx.db.query('UPDATE players SET public_profile=$1 WHERE id=$2',
      [{ name: 'Pilot', avatar: 'pilot', introduced: true, country: 'world-calm' }, 'p-test2']);
    const beforeLoss = await standings(ctx, id, 'p-test1', 3, 1);
    assert.equal(beforeLoss.self.country, 'AM');
    assert.deepEqual(beforeLoss.entries.slice(0, 3).map(row => row.country), ['world-calm', 'AM', undefined]);
    for (const key of keys) {
      await ctx.redis.del(key);
      assert.deepEqual(await standings(ctx, id, 'p-test1', 3, 1), beforeLoss);
    }
    const stale = await buildSnapshot(ctx.db, a.bucketId);
    await Promise.all([score(3, '91'), score(3, '93')]);
    assert.equal((await score(3, '1')).score, '93');
    await cacheSnapshot(ctx, stale);
    assert.equal((await standings(ctx, id, 'p-test3', 1, 0)).self.score, '93');
    // A committed database update can outlive its failed Redis write. Reads must repair it
    // immediately instead of serving the old board until the TTL expires.
    await ctx.redis.del(...keys);
    await cacheSnapshot(ctx, stale);
    assert.equal((await standings(ctx, id, 'p-test3', 1, 0)).self.score, '93');
    h.clock.set(end);
    await assert.rejects(
      score(1, String(BigInt(second) + 1n)),
      (e: unknown) => e instanceof ApiError && e.code === 'occurrence_closed'
    );
    assert.equal((await join(1)).created, false);
    await assert.rejects(join(203), (e: unknown) => e instanceof ApiError && e.code === 'occurrence_closed');
    assert.equal((await standings(ctx, id, 'p-test1', 10, 3)).phase, 'closing');
    await assert.rejects(
      finalizeBucket(
        ctx,
        {
          ...hooks,
          async onBucketFinalized(tx, event) {
            await hooks.onBucketFinalized(tx, event);
            throw Error('abort');
          },
        },
        a.bucketId
      ),
      /abort/
    );
    assert.equal(
      (await ctx.db.query('SELECT 1 FROM bucket_members WHERE final_place IS NOT NULL')).rowCount,
      0
    );
    await sweep(ctx, ctx.calendar);
    assert.equal((await ctx.calendar.occurrence(id))?.state, 'ended');
    h.clock.set(new Date(end.getTime() + 10000));
    await sweep(ctx, ctx.calendar);
    assert.equal((await ctx.calendar.occurrence(id))?.state, 'finalized');
    await Promise.all([finalizeBucket(ctx, hooks, a.bucketId), finalizeBucket(ctx, hooks, a.bucketId)]);
    const view = await standings(ctx, id, 'p-test1', 1, 0);
    assert.equal(view.phase, 'final');
    assert.equal(view.self.place, 2);
    assert.deepEqual(
      view.entries.map((m) => m.place),
      [1, 2]
    );
    assert.equal(
      (await ctx.db.query("SELECT 1 FROM awards WHERE kind='rank' AND player_id='p-test2'")).rowCount,
      1
    );
    assert.equal(
      (await ctx.db.query("SELECT 1 FROM awards WHERE kind='rank' AND player_id='p-test4'")).rowCount,
      0
    );
    await ctx.redis.del(
      ...leaderboardKeys(ctx, a.bucketId),
      ctx.config.redisPrefix + 'lb:member:' + id + ':p-test1'
    );
    assert.deepEqual(await standings(ctx, id, 'p-test1', 1, 0), view);
    const unavailable = new Proxy(ctx.redis, {
      get() {
        return async () => {
          throw Error('Redis unavailable');
        };
      },
    });
    assert.deepEqual(await standings({ ...ctx, redis: unavailable }, id, 'p-test1', 1, 0), view);
  } finally {
    await h.close();
  }
});

test('production join policy replays Freeze and finalizes an overflow board', async () => {
  const fixture = JSON.parse(await readFile(new URL('../../tools/sim/flash-freeze-joins.json', import.meta.url), 'utf8'));
  const offsets = (fixture.joinOffsetsMsByBucket as number[][]).flat().sort((a, b) => a - b);
  const start = new Date(fixture.startsAt), end = new Date(fixture.endsAt);
  const id = fixture.occurrence;
  const h = await createHarness();
  const { ctx } = h;
  try {
    await ctx.db.query(
      `INSERT INTO occurrences(id,state,starts_at,ends_at,skin_id,skin_version,balance_id,balance_version,reward_pack_id,reward_pack_version,created_at,updated_at)
       VALUES($1,'active',$2,$3,$4,$5,'tpb-b2',1,'gems-and-boxes-a',1,$2,$2)`,
      [id, start, end, currentMonsterSkin.id, currentMonsterSkin.version]);
    const total = offsets.length + 147;
    await ctx.db.query(
      `INSERT INTO players(id,installation_id,secret_hash,platform,client_version,created_at)
       SELECT 'p-replay'||n,gen_random_uuid(),decode(repeat('01',32),'hex'),'web','0.0.0',$1 FROM generate_series(1,$2::int) n`,
      [start, total]);
    const join = (n: number) => joinOccurrence(ctx, id, 'p-replay' + n);
    for (const [i, offset] of offsets.entries()) {
      h.clock.set(new Date(+start + offset));
      await join(i + 1);
    }
    const sizes = async () => (await ctx.db.query(
      'SELECT member_count FROM buckets WHERE occurrence_id=$1 ORDER BY bucket_no', [id])).rows.map(row => row.member_count);
    assert.deepEqual(await sizes(), [180, 180, 54]);

    // A final burst with one millisecond left must still fit on the newest board.
    h.clock.set(new Date(+end - 1));
    for (let n = offsets.length + 1; n <= total; n++) await join(n);
    assert.deepEqual(await sizes(), [180, 180, 201]);
    const last = await join(total);
    assert.equal(last.created, false);
    assert.equal(last.slot, 201);
    assert.equal(last.capacity, 201);

    // Give everyone the same qualifying score, retaining join order for the tie.
    await ctx.db.query("UPDATE bucket_members SET score=$2 WHERE bucket_id=$1", [last.bucketId, '1' + '0'.repeat(72)]);
    h.clock.set(end);
    await finalizeBucket(ctx, vestingHooks(30, ctx.content), last.bucketId);
    const { rows } = await ctx.db.query(
      "SELECT place,items FROM awards WHERE occurrence_id=$1 AND kind='rank' AND place>=200 ORDER BY place", [id]);
    assert.deepEqual(rows.map(row => row.place), [200, 201]);
    assert.ok(rows[0].items.length > 0);
    assert.deepEqual(rows[0].items, rows[1].items);
    const final = await standings(ctx, id, 'p-replay' + total, 0, 0);
    assert.equal(final.self.place, 201);
    assert.equal(final.capacity, 201);
  } finally { await h.close(); }
});

test('authenticated routes validate scores and limit by player', async () => {
  const h = await createHarness(),
    { app, ctx } = h;
  try {
    const clientHeaders = {
      'x-game-client-id': ctx.config.gameClientId,
      'x-client-version': '1.0.0',
      'x-client-platform': 'web',
    };
    const auth = await app.inject({
      method: 'POST',
      url: '/v1/players',
      headers: clientHeaders,
      payload: { installationId: 'e2ee4eaf-2ce7-4165-886b-a9c477ad08d3' },
    });
    const { playerId, secret } = auth.json();
    const headers = { ...clientHeaders, authorization: 'Bearer ' + playerId + '.' + secret };
    const id = 'occ-0001',
      url = '/v1/occurrences/' + id;
    const join = () => app.inject({ method: 'POST', url: url + '/join', headers });
    const score = (score: unknown) =>
      app.inject({ method: 'PUT', url: url + '/score', headers, payload: { score } });
    assert.equal((await join()).json().error.code, 'occurrence_not_found');
    const now = h.clock.now(),
      start = new Date(+now + 10000),
      end = new Date(+start + 86400000);
    await ctx.db.query(
      `INSERT INTO occurrences(id,state,starts_at,ends_at,skin_id,skin_version,balance_id,balance_version,reward_pack_id,reward_pack_version,created_at,updated_at)
      VALUES($1,'scheduled',$2,$3,$4,$5,'tpb-b2',1,'gems-and-boxes-a',1,$2,$2)`,
      [id, start, end, currentMonsterSkin.id, currentMonsterSkin.version]
    );
    assert.equal((await join()).json().error.code, 'occurrence_not_started');
    h.clock.set(start);
    const missing = await score('3');
    assert.equal(missing.statusCode, 409);
    assert.equal(missing.json().error.code, 'not_joined');
    assert.equal((await join()).json().created, true);
    assert.equal((await join()).json().created, false);
    for (const invalid of [123, '01', '1e72', '9'.repeat(201)])
      assert.equal((await score(invalid)).statusCode, 400);
    assert.equal((await score('4')).json().result, 'accepted');
    assert.equal((await score('4')).json().result, 'unchanged');
    assert.equal((await score('2')).json().score, '4');
    const limited = await score('5');
    assert.equal(limited.statusCode, 429);
    assert.ok(Number(limited.headers['retry-after']) > 0);
    assert.equal(
      (await app.inject({ method: 'GET', url: url + '/standings?top=0&around=0', headers })).json().self
        .score,
      '4'
    );
    assert.equal(
      (await app.inject({ method: 'GET', url: url + '/standings?around=101', headers })).statusCode,
      400
    );
  } finally {
    await h.close();
  }
});

test('one public profile follows a player across events and edits appear in another player’s cached standings', async () => {
  const { app, ctx, clock, close } = await createHarness();
  try {
    const headers = { 'x-game-client-id': ctx.config.gameClientId, 'x-client-version': '1.0.0', 'x-client-platform': 'web' };
    const guest = async () => (await app.inject({ method: 'POST', url: '/v1/players', headers,
      payload: { installationId: crypto.randomUUID() } })).json();
    const player = await guest(), viewer = await guest();
    const auth = { ...headers, authorization: 'Bearer ' + player.playerId + '.' + player.secret };
    const getProfile = async () => (await app.inject({ method: 'GET', url: '/v1/account', headers: auth })).json().profile;
    const initial = await getProfile();
    for (const [index, id] of ['occ-0001','occ-0002'].entries()) {
      const start = new Date(Date.UTC(2026, 11, 1 + index));
      clock.set(start);
      await ctx.db.query(
        `INSERT INTO occurrences(id,state,starts_at,ends_at,skin_id,skin_version,balance_id,balance_version,reward_pack_id,reward_pack_version,created_at,updated_at)
         VALUES($1,'active',$2,$3,$4,$5,'tpb-b2',1,'gems-and-boxes-a',1,$2,$2)`,
        [id,start,new Date(+start + 3600000),currentMonsterSkin.id,currentMonsterSkin.version]);
      const joined = await joinOccurrence(ctx,id,player.playerId);
      assert.equal(joined.displayName, initial.name);
      assert.equal(joined.avatar, initial.avatar);
      await joinOccurrence(ctx,id,viewer.playerId);
      assert.equal((await standings(ctx,id,player.playerId,10,3)).self.introduced, false);
    }
    const edit = (payload: object) => app.inject({ method: 'PUT', url: '/v1/account/profile', headers: auth, payload });
    assert.equal((await edit({ introduced: true })).json().name, initial.name);
    await Promise.all([edit({ name: 'River', introduced: true }), edit({ avatar: 'pilot', introduced: true })]);
    assert.deepEqual(await getProfile(), { name:'River', avatar:'pilot', introduced:true });
    const oldDevice = await edit({ name: 'Old Backup', avatar: 'medic', introduced: true, importOnly: true });
    assert.equal(oldDevice.json().name, 'River');
    for (const id of ['occ-0001','occ-0002']) {
      const view = await standings(ctx,id,viewer.playerId,10,3);
      const row = view.entries.find(row => !row.self)!;
      assert.equal(row.displayName,'River');
      assert.equal(row.avatar,'pilot');
      assert.equal((await standings(ctx,id,player.playerId,10,3)).self.introduced,true);
      assert.equal((await joinOccurrence(ctx,id,player.playerId)).displayName,'River');
    }
  } finally { await close(); }
});
