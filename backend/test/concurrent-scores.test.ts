import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { competitionFixture, gate } from './competitionFixture';
import { reportScore } from '../src/competition/reportScore';
import { finalizeBucket } from '../src/competition/finalize';
import { vestingHooks } from '../src/awards/vesting';
import { buildSnapshot } from '../src/competition/snapshot';
import { standings } from '../src/competition/standings';
import { cacheSnapshot, cacheMember, readMember, readLeaderboard, leaderboardKeys } from '../src/competition/leaderboardCache';
import { transaction } from '../src/platform/db';

const occurrence = 'occ-0001', bucket = occurrence + '/b-0001';

test('different players commit while a peer holds its reward transaction; late commits repair Redis and retain tie order', { timeout: 15000 }, async () => {
  const h = await competitionFixture(), entered = gate(), release = gate();
  const hooks = vestingHooks(30, h.ctx.content), ceilings = new Map<string, number>();
  let first: ReturnType<typeof reportScore> | undefined;
  try {
    const before = await buildSnapshot(h.ctx.db, bucket);
    const structural = (await h.ctx.db.query('SELECT revision FROM buckets WHERE id=$1', [bucket])).rows[0].revision;
    first = reportScore(h.ctx, { ...hooks, async onScoreAccepted(tx, event) {
      entered.release(); await release.promise;
      return hooks.onScoreAccepted(tx, event);
    } }, ceilings, occurrence, 'p-concurrent1', '100');
    await entered.promise;
    // This would time out on the original exclusive bucket lock.
    const second = await reportScore(h.ctx, hooks, ceilings, occurrence, 'p-concurrent2', '100');
    assert.equal(second.score, '100');
    assert.equal(second.place, 1);
    const middle = await buildSnapshot(h.ctx.db, bucket);
    assert.equal(middle.revision, before.revision + 1);
    release.release();
    assert.equal((await first).place, 1);
    const after = await buildSnapshot(h.ctx.db, bucket);
    assert.equal(after.revision, before.revision + 2);
    assert.equal((await h.ctx.db.query('SELECT revision FROM buckets WHERE id=$1', [bucket])).rows[0].revision, structural);
    assert.deepEqual(after.entries.slice(0, 2).map(m => m.playerId), ['p-concurrent1', 'p-concurrent2']);
    await cacheSnapshot(h.ctx, middle);
    assert.equal((await standings(h.ctx, occurrence, 'p-concurrent2', 4, 0)).self.place, 2);
    await h.ctx.redis.del(...leaderboardKeys(h.ctx, bucket));
    await cacheSnapshot(h.ctx, middle); // Simulates a lost Redis write followed by an old snapshot.
    assert.equal((await standings(h.ctx, occurrence, 'p-concurrent2', 4, 0)).self.place, 2);
  } finally { release.release(); await first?.catch(() => {}); await h.close(); }
});

test('same-player retries, reward rollback and finalization remain atomic', { timeout: 15000 }, async () => {
  const h = await competitionFixture(), entered = gate(), release = gate();
  const hooks = vestingHooks(30, h.ctx.content), ceilings = new Map<string, number>();
  const score = (s: string, impl = hooks) => reportScore(h.ctx, impl, ceilings, occurrence, 'p-concurrent1', s);
  let active: ReturnType<typeof score> | undefined, closing: ReturnType<typeof finalizeBucket> | undefined;
  try {
    const initial = await buildSnapshot(h.ctx.db, bucket);
    await assert.rejects(score('1' + '0'.repeat(72), { ...hooks, async onScoreAccepted(tx, e) {
      await hooks.onScoreAccepted(tx, e); throw Error('rollback rewards');
    } }), /rollback rewards/);
    assert.deepEqual(await buildSnapshot(h.ctx.db, bucket), initial);
    assert.equal((await h.ctx.db.query('SELECT * FROM awards')).rowCount, 0);
    await Promise.all([score('100'), score('200'), score('200')]);
    assert.equal((await score('1')).score, '200');
    const before = await buildSnapshot(h.ctx.db, bucket);
    active = score('1' + '0'.repeat(72), { ...hooks, async onScoreAccepted(tx, e) {
      entered.release(); await release.promise; return hooks.onScoreAccepted(tx, e);
    } });
    await entered.promise;
    closing = finalizeBucket(h.ctx, hooks, bucket);
    release.release();
    await active; await closing;
    const after = await buildSnapshot(h.ctx.db, bucket);
    assert.equal(after.final, true);
    assert.equal(after.revision, before.revision + 2);
    assert.equal(after.entries[0].score, '1' + '0'.repeat(72));
    assert.ok((await h.ctx.db.query("SELECT * FROM awards WHERE kind='stage'")).rowCount! > 0);
    assert.equal((await h.ctx.db.query("SELECT * FROM awards WHERE kind='rank'")).rowCount, 1);
    await assert.rejects(score('2' + '0'.repeat(72)), /Bucket finalized/);
    await finalizeBucket(h.ctx, hooks, bucket);
    assert.deepEqual(await buildSnapshot(h.ctx.db, bucket), after);
  } finally { release.release(); await active?.catch(() => {}); await closing?.catch(() => {}); await h.close(); }
});

test('mixed rollout modes and deletion retain monotonically fresh boards', async () => {
  const h = await competitionFixture(), hooks = vestingHooks(30, h.ctx.content), ceilings = new Map<string, number>();
  try {
    const oldMode = { ...h.ctx, config: { ...h.ctx.config, concurrentScores: false } };
    const before = await buildSnapshot(h.ctx.db, bucket);
    await Promise.all([
      reportScore(h.ctx, hooks, ceilings, occurrence, 'p-concurrent1', '100'),
      reportScore(oldMode, hooks, ceilings, occurrence, 'p-concurrent2', '100'),
    ]);
    const advanced = await buildSnapshot(h.ctx.db, bucket);
    assert.equal(advanced.revision, before.revision + 2);
    // Same locking/update sequence as account deletion, including old API versions.
    await transaction(h.ctx.db, async tx => {
      await tx.query('UPDATE buckets SET revision=revision+1 WHERE id=$1', [bucket]);
      await tx.query('DELETE FROM bucket_members WHERE player_id=$1', ['p-concurrent1']);
    });
    const deleted = await buildSnapshot(h.ctx.db, bucket);
    assert.equal(deleted.revision, advanced.revision + 1);
    await cacheSnapshot(h.ctx, advanced);
    const view = await standings(h.ctx, occurrence, 'p-concurrent2', 10, 0);
    assert.equal(view.bucketSize, 3);
    assert.equal(view.self.place, 1);
  } finally { await h.close(); }
});

test('migration preserves existing scores, revisions, final places and rewards and fences future tie values', async () => {
  const h = await competitionFixture();
  try {
    await reportScore(h.ctx, vestingHooks(30, h.ctx.content), new Map(), occurrence, 'p-concurrent1', '1' + '0'.repeat(72));
    const awardsBefore = (await h.ctx.db.query('SELECT * FROM awards ORDER BY id')).rows;
    assert.ok(awardsBefore.length > 0);
    // Reconstruct the pre-migration schema inside this disposable test schema.
    await h.ctx.db.query(`DROP TRIGGER competition_score_order ON bucket_members;
      DROP TRIGGER retain_competition_revision ON bucket_members;
      DROP FUNCTION assign_competition_score_order(); DROP FUNCTION retain_competition_revision();
      DROP FUNCTION competition_revision(buckets); ALTER TABLE bucket_members DROP COLUMN score_updates;
      DROP SEQUENCE competition_score_order;
      UPDATE bucket_members SET score='9007199254740993',score_revision=slot_no+100,final_place=slot_no;
      UPDATE buckets SET revision=200,finalized_at=now();`);
    const before = (await h.ctx.db.query('SELECT * FROM bucket_members ORDER BY player_id')).rows;
    const bucketBefore = (await h.ctx.db.query('SELECT * FROM buckets')).rows;
    await transaction(h.ctx.db, async tx => {
      await tx.query(await readFile(new URL('../migrations/0243_concurrent_scores.sql', import.meta.url), 'utf8'));
    });
    const after = (await h.ctx.db.query('SELECT * FROM bucket_members ORDER BY player_id')).rows;
    assert.deepEqual((await h.ctx.db.query('SELECT * FROM awards ORDER BY id')).rows, awardsBefore);
    assert.deepEqual(after.map(({ score_updates, ...row }) => { assert.equal(score_updates, '0'); return row; }), before);
    assert.deepEqual((await h.ctx.db.query('SELECT * FROM buckets')).rows, bucketBefore);
    const snap = await buildSnapshot(h.ctx.db, bucket);
    assert.equal(snap.revision, 200);
    assert.deepEqual(snap.entries.map(m => m.finalPlace), [1, 2, 3, 4]);
    // The old writer's supplied revision is replaced with a collision-free order.
    const changed = await h.ctx.db.query('UPDATE bucket_members SET score_revision=201 WHERE player_id=$1 RETURNING score_revision', ['p-concurrent1']);
    assert.ok(Number(changed.rows[0].score_revision) > 200);
  } finally { await h.close(); }
});

test('delayed member patches cannot credit unseen peers or serve a non-prefix commit subset', async () => {
  const h = await competitionFixture();
  const keys = leaderboardKeys(h.ctx, bucket);
  const advance = (player: string, score: string) => h.ctx.db.query(
    'UPDATE bucket_members SET score=$2,score_revision=score_revision,score_updates=score_updates+1 WHERE player_id=$1', [player, score]);
  try {
    const initial = await buildSnapshot(h.ctx.db, bucket);
    await cacheSnapshot(h.ctx, initial);
    await advance('p-concurrent1', '10');
    await advance('p-concurrent2', '20');
    // The late A callback observes B's commit, but only carries A's row.
    await cacheMember(h.ctx, await readMember(h.ctx.db, occurrence, 'p-concurrent1'));
    assert.equal(JSON.parse((await h.ctx.redis.get(keys[0]))!).revision, initial.revision + 1);
    const full = await standings(h.ctx, occurrence, 'p-concurrent2', 4, 0);
    assert.equal(full.self.score, '20');
    assert.equal(full.self.place, 1);

    await advance('p-concurrent2', '30'); // Lost cache write for B.
    const beforeA = await readMember(h.ctx.db, occurrence, 'p-concurrent2');
    await advance('p-concurrent1', '40');
    await cacheMember(h.ctx, await readMember(h.ctx.db, occurrence, 'p-concurrent1'));
    // Counts match the earlier SQL watermark, but A's newer update replaced B's
    // missing update. A SQL check *after* the Redis view must detect this hole.
    assert.equal(JSON.parse((await h.ctx.redis.get(keys[0]))!).revision, beforeA.revision);
    const repaired = await readLeaderboard(h.ctx, bucket, 'p-concurrent2', beforeA.revision, 4);
    assert.equal(repaired.member.score, '30');
    assert.equal(repaired.revision, beforeA.revision + 1);

    const live = await buildSnapshot(h.ctx.db, bucket);
    await finalizeBucket(h.ctx, vestingHooks(30, h.ctx.content), bucket);
    const final = await readMember(h.ctx.db, occurrence, 'p-concurrent1');
    await h.ctx.redis.del(...keys);
    await cacheSnapshot(h.ctx, live);
    await cacheMember(h.ctx, final); // A score callback that resumed after finalization.
    assert.equal(JSON.parse((await h.ctx.redis.get(keys[0]))!).final, false);
    const closed = await standings(h.ctx, occurrence, 'p-concurrent1', 4, 0);
    assert.equal(closed.phase, 'final');
    assert.deepEqual(closed.entries.map(e => e.place), [1,2,3,4]);
  } finally { await h.close(); }
});
