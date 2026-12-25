import test from 'node:test';
import assert from 'node:assert/strict';
import { createHarness } from './harness';
import { cacheMember, cacheSnapshot, leaderboardKeys, readLeaderboard } from '../src/competition/leaderboardCache';
import type { Snapshot, Member } from '../src/competition/snapshot';

const member = (playerId: string, score: string, scoreRevision: number, finalPlace: number | null = null): Member =>
  ({ playerId, score, scoreRevision, scoreUpdates: 0, slot: scoreRevision, finalPlace, scoreAcceptedAt: null });

test('sorted sets preserve 200-digit precision, numeric boundaries, ties, stale writes and frozen gaps', async () => {
  const h = await createHarness();
  try {
    // This test supplies synthetic 200-digit members; model only the durable
    // watermark lookup while exercising the real Redis scripts and ordering.
    let durableRevision = 10;
    const query = h.ctx.db.query.bind(h.ctx.db);
    h.ctx.db.query = new Proxy(query, { apply(target, receiver, args) {
      if (args[0] === 'SELECT competition_revision(b) AS revision FROM buckets b WHERE id=$1')
        return Promise.resolve({ rows: [{ revision: durableRevision }] });
      return Reflect.apply(target, receiver, args);
    } });
    const snap: Snapshot = { bucketId: 'precision', revision: 10, baseRevision: 10, final: false, capacity: 200, entries: [
      member('p-small', '9', 1), member('p-ten', '10', 2),
      member('p-low', '9007199254740992', 3), member('p-high', '9007199254740993', 4),
      member('p-earlier', '9'.repeat(200), 5), member('p-later', '9'.repeat(200), 6),
      member('p-near', '9'.repeat(199) + '8', 7),
    ] };
    await cacheSnapshot(h.ctx, snap);
    const read = (revision = 10) => readLeaderboard(h.ctx, snap.bucketId, 'p-low', revision, 200, 0);
    assert.deepEqual((await read()).visible.map(e => e.m.playerId),
      ['p-earlier', 'p-later', 'p-near', 'p-high', 'p-low', 'p-ten', 'p-small']);
    const { entries: _, ...meta } = snap;
    const updated = { ...meta, revision: 11, member: { ...snap.entries[0], score: '11', scoreRevision: 11, scoreUpdates: 1 } };
    durableRevision = 11;
    await cacheMember(h.ctx, updated);
    assert.equal((await read(11)).visible.at(-2)!.m.playerId, 'p-small');
    await cacheSnapshot(h.ctx, snap);
    await cacheMember(h.ctx, { ...updated, revision: 10, member: snap.entries[0] });
    assert.equal((await read(11)).visible.at(-2)!.m.score, '11');
    // A gap cannot claim that the skipped revision has been incorporated.
    await cacheMember(h.ctx, { ...updated, revision: 13 });
    assert.equal((await read(11)).revision, 11);
    assert.equal(await h.ctx.redis.zcard(leaderboardKeys(h.ctx, snap.bucketId)[1]), 7);
    // A delayed score callback cannot mark an entire board final.
    await cacheMember(h.ctx, { ...updated, revision: 12, final: true, member: { ...updated.member, finalPlace: 1 } });
    assert.equal((await read(11)).final, false);
    durableRevision = 14;
    await cacheSnapshot(h.ctx, { ...snap, revision: 14, final: true, entries: [
      member('p-earlier', '99', 1, 1), member('p-low', '97', 2, 3), member('p-ten', '90', 3, 7),
    ] });
    const frozen = await readLeaderboard(h.ctx, snap.bucketId, 'p-low', 14, 1, 1);
    assert.equal(frozen.place, 3);
    assert.deepEqual(frozen.visible.map(e => e.place), [1, 3]);
  } finally { await h.close(); }
});
