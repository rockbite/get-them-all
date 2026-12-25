import test from 'node:test';
import assert from 'node:assert/strict';
import { createHarness } from './harness';
import { currentMonsterSkin } from '../../src/lte/content/currentMonsterSkin';
import { leaderboardKeys, readLeaderboard } from '../src/competition/leaderboardCache';
import { ApiError } from '../src/platform/errors';

const bucket = 'occ-0001/b-0001';
type Harness = Awaited<ReturnType<typeof createHarness>>;
function gate() {
  let release!: () => void;
  const promise = new Promise<void>(resolve => { release = resolve; });
  return { promise, release };
}
async function fixture() {
  const h = await createHarness(), now = h.clock.now();
  await h.ctx.db.query(`INSERT INTO occurrences(id,state,starts_at,ends_at,skin_id,skin_version,balance_id,balance_version,reward_pack_id,reward_pack_version,created_at,updated_at)
    VALUES('occ-0001','active',$1,$2,$3,$4,'tpb-b2',1,'gems-and-boxes-a',1,$1,$1)`,
    [now, new Date(+now + 3600000), currentMonsterSkin.id, currentMonsterSkin.version]);
  await h.ctx.db.query(`INSERT INTO players(id,installation_id,secret_hash,platform,client_version,created_at)
    SELECT 'p-test'||n,gen_random_uuid(),decode(repeat('01',32),'hex'),'web','0.1.10',$1 FROM generate_series(0,3) n`, [now]);
  await h.ctx.db.query(`INSERT INTO buckets(id,occurrence_id,bucket_no,capacity,member_count,revision,created_at)
    SELECT 'occ-0001/b-000'||n,'occ-0001',n,200,2,2,$1 FROM generate_series(1,2) n`, [now]);
  await h.ctx.db.query(`INSERT INTO bucket_members(occurrence_id,player_id,bucket_id,slot_no,display_name,avatar_seed,joined_at,score,score_revision)
    SELECT 'occ-0001','p-test'||n,'occ-0001/b-000'||(n/2+1),n%2+1,'Player',0,$1,((n%2+1)*10)::text,n%2+1
    FROM generate_series(0,3) n`, [now]);
  return h;
}
function observeSnapshots(h: Harness, afterRead: (count: number, id: string) => Promise<void>) {
  let count = 0;
  h.ctx.db.query = new Proxy(h.ctx.db.query, { apply(target, receiver, args) {
    const result = Reflect.apply(target, receiver, args);
    if (typeof args[0] !== 'string' || !args[0].includes('LEFT JOIN bucket_members')) return result;
    const number = ++count;
    return Promise.resolve(result).then(async rows => { await afterRead(number, args[1][0]); return rows; });
  } });
  return () => count;
}
function observeMisses(h: Harness, expected: number) {
  const done = gate(); let count = 0;
  h.ctx.redis.eval = new Proxy(h.ctx.redis.eval, { apply(target, receiver, args) {
    const result = Reflect.apply(target, receiver, args);
    if (typeof args[0] !== 'string' || !args[0].includes('local orders = {}')) return result;
    return Promise.resolve(result).then(value => {
      if (value === null && ++count === expected) done.release();
      return value;
    });
  } });
  return done.promise;
}
async function advance(h: Harness) {
  await h.ctx.db.query("UPDATE bucket_members SET score='30',score_revision=3 WHERE player_id='p-test0'");
  await h.ctx.db.query('UPDATE buckets SET revision=3 WHERE id=$1', [bucket]);
}

test('cold readers share one snapshot but receive their own rank and window', async () => {
  const h = await fixture(), held = gate();
  const count = observeSnapshots(h, () => held.promise), missed = observeMisses(h, 32);
  try {
    const reads = Array.from({ length: 32 }, (_, i) => readLeaderboard(h.ctx, bucket, 'p-test' + i % 2, 2, 0, 0));
    await missed; held.release();
    const views = await Promise.all(reads);
    assert.equal(count(), 1);
    for (const [i, view] of views.entries()) {
      assert.equal(view.member.playerId, 'p-test' + i % 2);
      assert.equal(view.place, i % 2 ? 1 : 2);
      assert.equal(view.bucketSize, 2);
      assert.deepEqual(view.visible.map(e => e.m.playerId), [view.member.playerId]);
    }
    await readLeaderboard(h.ctx, bucket, 'p-test0', 2, 2, 0);
    assert.equal(count(), 1); // Warm reads continue to use Redis.
    await h.ctx.redis.del(leaderboardKeys(h.ctx, bucket)[1]);
    assert.equal((await readLeaderboard(h.ctx, bucket, 'p-test0', 2)).place, 2);
    assert.equal(count(), 2); // Partial eviction still repairs the bucket.
  } finally { held.release(); await h.close(); }
});

test('a reader needing a concurrent commit cannot reuse the older in-flight snapshot', async () => {
  const h = await fixture(), captured = gate(), held = gate();
  const count = observeSnapshots(h, async n => { if (n === 1) { captured.release(); await held.promise; } });
  const missed = observeMisses(h, 2);
  try {
    const old = readLeaderboard(h.ctx, bucket, 'p-test0', 2);
    await captured.promise;
    await advance(h);
    const newer = readLeaderboard(h.ctx, bucket, 'p-test0', 3);
    await missed; held.release();
    assert.equal((await old).revision, 2);
    const view = await newer;
    assert.equal(view.revision, 3);
    assert.equal(view.member.score, '30');
    assert.equal(view.place, 1);
    assert.equal(count(), 2);
    assert.equal((await readLeaderboard(h.ctx, bucket, 'p-test0', 3)).revision, 3);
    assert.equal(count(), 2);
  } finally { held.release(); await h.close(); }
});

test('a failed shared rebuild rejects its waiters and a later request can retry', async () => {
  const h = await fixture(), held = gate(), missed = observeMisses(h, 16);
  const count = observeSnapshots(h, async n => { if (n === 1) { await held.promise; throw Error('injected snapshot failure'); } });
  try {
    const reads = Promise.allSettled(Array.from({ length: 16 }, () => readLeaderboard(h.ctx, bucket, 'p-test0', 2)));
    await missed; held.release();
    for (const result of await reads) {
      assert.equal(result.status, 'rejected');
      if (result.status === 'rejected') assert.match(result.reason.message, /injected snapshot failure/);
    }
    assert.equal(count(), 1);
    assert.equal((await readLeaderboard(h.ctx, bucket, 'p-test0', 2)).member.score, '10');
    assert.equal(count(), 2);
  } finally { held.release(); await h.close(); }
});

test('Redis read/write failure preserves shared database fallback without retaining stale snapshots', async () => {
  const h = await fixture(), captured = gate(), held = gate();
  h.ctx.redis.eval = async () => { throw Error('Redis offline'); };
  const count = observeSnapshots(h, async n => { if (n === 1) { captured.release(); await held.promise; } });
  try {
    const reads = Array.from({ length: 16 }, () => readLeaderboard(h.ctx, bucket, 'p-test0', 2));
    await captured.promise; held.release();
    for (const view of await Promise.all(reads)) assert.equal(view.member.score, '10');
    assert.equal(count(), 1);
    await advance(h);
    assert.equal((await readLeaderboard(h.ctx, bucket, 'p-test0', 3)).member.score, '30');
    assert.equal(count(), 2);
  } finally { held.release(); await h.close(); }
});

test('blocked work does not serialize another bucket or share snapshots across API contexts', async () => {
  const h = await fixture(), other = await fixture(), captured = gate(), held = gate();
  observeSnapshots(h, async (_, id) => { if (id === bucket) { captured.release(); await held.promise; } });
  let deadline: ReturnType<typeof setTimeout> | undefined;
  try {
    const blocked = readLeaderboard(h.ctx, bucket, 'p-test0', 2);
    await captured.promise; await advance(other);
    const independent = Promise.all([
      readLeaderboard(h.ctx, 'occ-0001/b-0002', 'p-test2', 2),
      readLeaderboard(other.ctx, bucket, 'p-test0', 3),
    ]);
    const views = await Promise.race([independent, new Promise<never>((_, reject) => {
      deadline = setTimeout(() => reject(Error('Unrelated readers blocked')), 5000);
    })]);
    assert.equal(views[0].member.playerId, 'p-test2');
    assert.equal(views[1].member.score, '30');
    held.release();
    assert.equal((await blocked).member.score, '10');
  } finally { clearTimeout(deadline); held.release(); await Promise.all([h.close(), other.close()]); }
});

test('an unsatisfied revision fails instead of returning stale data or rebuilding forever', async () => {
  const h = await fixture();
  try {
    await assert.rejects(readLeaderboard(h.ctx, bucket, 'p-test0', 3),
      (error: unknown) => error instanceof ApiError && error.status === 503);
    assert.equal((await readLeaderboard(h.ctx, bucket, 'p-test0', 2)).member.score, '10');
  } finally { await h.close(); }
});
