import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { readConfig } from '../src/config';
import { sweep } from '../src/calendar/sweep';
import { vestingHooks } from '../src/awards/vesting';
import { BUCKETS_PER_SWEEP, processBucketFinalizations, allBucketsFinalized } from '../src/competition/finalizationWorker';
import { rankReward } from '../../src/lte/content/rewards';
import { readRewardPack } from '../../src/lte/content/readRewardPack';
import { gate } from './competitionFixture';
import { finalizationFixture, seedFinalization, occurrenceId, otherOccurrenceId, bucketId, endsAt } from './finalizationFixture';

const readyAt = new Date(+endsAt + 10000);

test('shared bucket finalization is opt-in and rejects invalid settings', () => {
  const env = { ...process.env };
  delete env.LTE_SHARED_BUCKET_FINALIZATION;
  assert.equal(readConfig(env).sharedBucketFinalization, false);
  assert.equal(readConfig({ ...env, LTE_SHARED_BUCKET_FINALIZATION: 'true' }).sharedBucketFinalization, true);
  assert.throws(() => readConfig({ ...env, LTE_SHARED_BUCKET_FINALIZATION: 'yes' }), /LTE_SHARED_BUCKET_FINALIZATION/);
});

test('two pods finish different buckets while a peer is busy, without finalizing early or changing prizes', { timeout: 20000 }, async () => {
  const h = await finalizationFixture(3), entered = gate(), release = gate();
  const hooks = vestingHooks(30, h.ctx.content);
  let active: Promise<void> | undefined;
  try {
    h.clock.set(readyAt);
    h.ctx.calendar.workers.set('competition', id => processBucketFinalizations(h.ctx, {
      ...hooks, async onBucketFinalized(tx, event) {
        await hooks.onBucketFinalized(tx, event);
        assert.equal(event.bucketId, bucketId(1));
        entered.release();
        await release.promise;
      },
    }, id));
    active = sweep(h.ctx, h.ctx.calendar);
    await entered.promise;
    await sweep(h.peer, h.peer.calendar);
    assert.equal(await allBucketsFinalized(h.peer, occurrenceId), false);
    assert.equal((await h.peer.calendar.occurrence(occurrenceId))?.state, 'ended');
    const middle = (await h.peer.db.query('SELECT bucket_no FROM buckets WHERE finalized_at IS NOT NULL ORDER BY bucket_no')).rows;
    assert.deepEqual(middle.map(b => b.bucket_no), [2, 3]);
    assert.equal((await h.peer.db.query("SELECT 1 FROM awards WHERE kind='rank'")).rowCount, 6);
    release.release();
    await active;
    assert.equal((await h.ctx.calendar.occurrence(occurrenceId))?.state, 'finalized');
    const ranks = (await h.ctx.db.query('SELECT slot_no,final_place FROM bucket_members ORDER BY bucket_id,slot_no')).rows;
    assert.ok(ranks.every(r => r.slot_no === r.final_place), 'stable tie order and exact final places');
    const awards = (await h.ctx.db.query("SELECT id,place,items FROM awards WHERE kind='rank' ORDER BY id")).rows;
    assert.equal(awards.length, 9);
    const pack = readRewardPack((await h.ctx.content.load('reward-pack', 'gems-and-boxes-a', 1)).json);
    for (const award of awards) assert.deepEqual(award.items, rankReward(pack, award.place));
    await Promise.all([sweep(h.ctx, h.ctx.calendar), sweep(h.peer, h.peer.calendar)]);
    assert.deepEqual((await h.ctx.db.query("SELECT id,place,items FROM awards WHERE kind='rank' ORDER BY id")).rows, awards);
  } finally { release.release(); await active?.catch(() => {}); await h.close(); }
});

test('a failed reward transaction rolls back, backs off per bucket, and leaves healthy buckets runnable', { timeout: 20000 }, async () => {
  const h = await finalizationFixture(3), hooks = vestingHooks(30, h.ctx.content);
  let fail = true, calls = 0;
  try {
    h.clock.set(readyAt);
    h.ctx.calendar.workers.set('competition', id => processBucketFinalizations(h.ctx, {
      ...hooks, async onBucketFinalized(tx, event) {
        await hooks.onBucketFinalized(tx, event);
        if (event.bucketId === bucketId(1)) {
          calls++;
          if (fail) await tx.query('SELECT 1/0');
        }
      },
    }, id));
    await sweep(h.ctx, h.ctx.calendar);
    const readFailed = async () => (await h.ctx.db.query('SELECT * FROM buckets WHERE id=$1', [bucketId(1)])).rows[0];
    let failed = await readFailed();
    assert.equal(failed.finalized_at, null);
    assert.equal(failed.finalize_attempts, 1);
    assert.match(failed.finalize_error, /division by zero/);
    assert.equal(+failed.finalize_retry_at, +readyAt + 2000);
    assert.equal((await h.ctx.db.query('SELECT 1 FROM bucket_members WHERE bucket_id=$1 AND final_place IS NOT NULL', [bucketId(1)])).rowCount, 0);
    assert.equal((await h.ctx.db.query('SELECT 1 FROM awards a JOIN bucket_members m ON m.player_id=a.player_id AND m.occurrence_id=a.occurrence_id WHERE m.bucket_id=$1', [bucketId(1)])).rowCount, 0);
    assert.equal((await h.ctx.db.query('SELECT 1 FROM buckets WHERE finalized_at IS NOT NULL')).rowCount, 2);
    await sweep(h.ctx, h.ctx.calendar);
    await sweep(h.peer, h.peer.calendar);
    assert.equal(calls, 1);
    assert.equal((await h.ctx.calendar.occurrence(occurrenceId))?.state, 'ended');
    assert.equal((await h.ctx.db.query('SELECT finalize_attempts FROM occurrences WHERE id=$1', [occurrenceId])).rows[0].finalize_attempts, 0);
    fail = false;
    h.clock.set(new Date(+readyAt + 2000));
    await sweep(h.ctx, h.ctx.calendar);
    failed = await readFailed();
    assert.equal(calls, 2);
    assert.ok(failed.finalized_at);
    assert.equal(failed.finalize_error, null);
    assert.equal(failed.finalize_retry_at, null);
    assert.equal(failed.finalize_attempts, 1);
    assert.equal((await h.ctx.calendar.occurrence(occurrenceId))?.state, 'finalized');
    assert.equal((await h.ctx.db.query("SELECT 1 FROM awards WHERE kind='rank'")).rowCount, 9);
  } finally { await h.close(); }
});

test('losing a worker connection rolls back its claim and awards so another pod can recover', { timeout: 20000 }, async () => {
  const h = await finalizationFixture(1), entered = gate(), release = gate(), disconnected = gate();
  const hooks = vestingHooks(30, h.ctx.content);
  let active: Promise<void> | undefined, pid = 0;
  try {
    h.clock.set(readyAt);
    h.ctx.calendar.workers.set('competition', id => processBucketFinalizations(h.ctx, {
      ...hooks, async onBucketFinalized(tx, event) {
        await hooks.onBucketFinalized(tx, event);
        pid = (await tx.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
        tx.once('error', () => disconnected.release());
        entered.release();
        await release.promise;
      },
    }, id));
    active = sweep(h.ctx, h.ctx.calendar);
    await entered.promise;
    await h.peer.db.query('SELECT pg_terminate_backend($1)', [pid]);
    await disconnected.promise;
    const rejected = assert.rejects(active);
    release.release();
    await rejected;
    assert.equal((await h.peer.db.query('SELECT 1 FROM awards')).rowCount, 0);
    assert.equal((await h.peer.db.query('SELECT 1 FROM bucket_members WHERE final_place IS NOT NULL')).rowCount, 0);
    const bucket = (await h.peer.db.query('SELECT finalized_at,finalize_retry_at FROM buckets')).rows[0];
    assert.deepEqual(bucket, { finalized_at: null, finalize_retry_at: null });
    await sweep(h.peer, h.peer.calendar);
    assert.equal((await h.peer.calendar.occurrence(occurrenceId))?.state, 'finalized');
    assert.equal((await h.peer.db.query("SELECT 1 FROM awards WHERE kind='rank'")).rowCount, 3);
  } finally { release.release(); await active?.catch(() => {}); await h.close(); }
});

test('legacy exclusive locks and shared bucket workers exclude each other during rollout', { timeout: 20000 }, async () => {
  const h = await finalizationFixture(2, false), entered = gate(), release = gate();
  const hooks = vestingHooks(30, h.ctx.content), legacy = await h.peer.db.connect();
  let active: Promise<void> | undefined;
  try {
    h.clock.set(readyAt);
    await legacy.query('SELECT pg_advisory_lock(hashtext($1))', [occurrenceId]);
    await sweep(h.ctx, h.ctx.calendar);
    assert.equal((await h.ctx.db.query('SELECT 1 FROM awards')).rowCount, 0);
    await legacy.query('SELECT pg_advisory_unlock(hashtext($1))', [occurrenceId]);
    h.ctx.calendar.workers.set('competition', id => processBucketFinalizations(h.ctx, {
      ...hooks, async onBucketFinalized(tx, event) {
        if (event.bucketId === bucketId(1)) { entered.release(); await release.promise; }
        await hooks.onBucketFinalized(tx, event);
      },
    }, id));
    active = sweep(h.ctx, h.ctx.calendar);
    await entered.promise;
    await sweep(h.peer, h.peer.calendar);
    assert.equal((await h.peer.db.query('SELECT 1 FROM buckets WHERE finalized_at IS NOT NULL')).rowCount, 0);
    release.release();
    await active;
    await sweep(h.peer, h.peer.calendar);
    assert.equal((await h.peer.calendar.occurrence(occurrenceId))?.state, 'finalized');
    assert.equal((await h.peer.db.query("SELECT 1 FROM awards WHERE kind='rank'")).rowCount, 6);
  } finally {
    release.release(); await active?.catch(() => {});
    await legacy.query('SELECT pg_advisory_unlock_all()'); legacy.release(); await h.close();
  }
});

test('large events yield after a bounded batch and do not prevent another event from finishing', { timeout: 20000 }, async () => {
  const h = await finalizationFixture(BUCKETS_PER_SWEEP + 1);
  try {
    await seedFinalization(h.ctx, 1, otherOccurrenceId, new Date(+endsAt + 3600000));
    h.clock.set(new Date(+readyAt + 3600000));
    await sweep(h.ctx, h.ctx.calendar);
    assert.equal((await h.ctx.calendar.occurrence(occurrenceId))?.state, 'ended');
    assert.equal((await h.ctx.calendar.occurrence(otherOccurrenceId))?.state, 'finalized');
    assert.equal((await h.ctx.db.query('SELECT 1 FROM buckets WHERE occurrence_id=$1 AND finalized_at IS NULL', [occurrenceId])).rowCount, 1);
    await sweep(h.peer, h.peer.calendar);
    assert.equal((await h.ctx.calendar.occurrence(occurrenceId))?.state, 'finalized');
    assert.equal((await h.ctx.db.query("SELECT 1 FROM awards WHERE kind='rank'")).rowCount, (BUCKETS_PER_SWEEP + 2) * 3);
  } finally { await h.close(); }
});

test('workers respect the event state and grace boundary, including an empty event', async () => {
  const h = await finalizationFixture(1);
  try {
    await seedFinalization(h.ctx, 0, otherOccurrenceId, h.clock.now());
    await processBucketFinalizations(h.ctx, vestingHooks(30, h.ctx.content), occurrenceId);
    assert.equal((await h.ctx.db.query('SELECT 1 FROM awards')).rowCount, 0);
    h.clock.set(new Date(+readyAt - 1));
    await sweep(h.ctx, h.ctx.calendar);
    await processBucketFinalizations(h.ctx, vestingHooks(30, h.ctx.content), occurrenceId);
    assert.equal((await h.ctx.db.query('SELECT 1 FROM awards')).rowCount, 0);
    h.clock.set(readyAt);
    await sweep(h.ctx, h.ctx.calendar);
    assert.equal((await h.ctx.calendar.occurrence(occurrenceId))?.state, 'finalized');
    assert.equal((await h.ctx.calendar.occurrence(otherOccurrenceId))?.state, 'finalized');
  } finally { await h.close(); }
});

test('migration preserves completed rankings and awards', async () => {
  const h = await finalizationFixture(1);
  try {
    h.clock.set(readyAt);
    await sweep(h.peer, h.peer.calendar);
    const before = (await h.ctx.db.query('SELECT * FROM awards ORDER BY id')).rows;
    const places = (await h.ctx.db.query('SELECT player_id,final_place FROM bucket_members ORDER BY player_id')).rows;
    await h.ctx.db.query(`DROP INDEX buckets_unfinished;
      ALTER TABLE buckets DROP COLUMN finalize_attempts, DROP COLUMN finalize_error, DROP COLUMN finalize_retry_at`);
    const sql = await readFile(new URL('../migrations/0254_bucket_finalization_workers.sql', import.meta.url), 'utf8');
    const tx = await h.ctx.db.connect();
    try { await tx.query('BEGIN'); await tx.query(sql); await tx.query('COMMIT'); }
    catch (error) { await tx.query('ROLLBACK'); throw error; }
    finally { tx.release(); }
    await sweep(h.ctx, h.ctx.calendar);
    assert.deepEqual((await h.ctx.db.query('SELECT * FROM awards ORDER BY id')).rows, before);
    assert.deepEqual((await h.ctx.db.query('SELECT player_id,final_place FROM bucket_members ORDER BY player_id')).rows, places);
  } finally { await h.close(); }
});
