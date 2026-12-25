import test from 'node:test';
import assert from 'node:assert/strict';
import { createHarness } from './harness';
import { createDraft, mutateOccurrence } from '../src/admin/occurrences';
import { productionSnapshot, syncStaging } from '../src/calendar/stagingSync';
import { sweep } from '../src/calendar/sweep';

test('staging import previews, validates and copies only live windows with their exact packages', async t => {
  const prod = await createHarness();
  t.after(prod.close);
  const stage = await createHarness();
  t.after(stage.close);
  const form = { skin: 'the-great-flood@1', balance: 'idle-outpost-b3@2', rewardPack: 'the-great-flood-managers@4',
    minClientVersion: '0.1.20', note: 'private operator note' };
  const date = (day: number) => new Date(Date.UTC(2026, 11, day)).toISOString();
  const schedule = async (ctx: typeof prod.ctx, day: number, draft = false) => {
    const id = await createDraft(ctx, { ...form, startsAt: date(day), endsAt: date(day + 2) }, 'operator');
    if (!draft) await mutateOccurrence(ctx, id, 'schedule', { revision: '1' }, 'operator');
    return id;
  };
  await schedule(prod.ctx, 2);
  const active = await schedule(prod.ctx, 4);
  const next = await schedule(prod.ctx, 6);
  await schedule(prod.ctx, 8, true);
  const cancelled = await schedule(prod.ctx, 10);
  await mutateOccurrence(prod.ctx, cancelled, 'cancel', { revision: '2' }, 'operator');
  await prod.ctx.db.query(`INSERT INTO occurrence_playable_skins(occurrence_id,skin_version,skin_id,min_catalog,enabled)
    VALUES ($1,5,'the-great-flood',20,true), ($2,5,'the-great-flood',20,false)`, [active, next]);
  const qa = await schedule(stage.ctx, 12);
  const now = new Date(date(5));
  prod.clock.set(now);
  stage.clock.set(now);
  await sweep(prod.ctx, prod.ctx.calendar);
  const snapshot = await productionSnapshot(prod.ctx.db, now);
  assert.deepEqual(snapshot.events.map(e => e.id), [active, next]);
  assert.doesNotMatch(JSON.stringify(snapshot), /private operator note/);
  const { db, content } = stage.ctx;
  const run = (apply: boolean, source = snapshot) => syncStaging(db, content, source, apply, now);
  const state = async () => (await db.query(
    'SELECT last_value, is_called, (SELECT count(*) FROM occurrences) AS runs FROM occurrence_seq')).rows;
  const initial = await state();
  assert.deepEqual((await run(false)).map(r => r.action), ['create', 'create']);
  assert.deepEqual(await state(), initial);
  const corrupt = structuredClone(snapshot);
  corrupt.hashes['skin the-great-flood@5'] = 'wrong';
  await assert.rejects(run(true, corrupt), /mismatch/);
  const conflict = structuredClone(snapshot);
  conflict.events[1].form.endsAt = date(13);
  await assert.rejects(run(true, conflict), /overlaps staging/);
  assert.deepEqual(await state(), initial);

  // A failure while scheduling the second event must also undo the first event and its history.
  await db.query(`ALTER TABLE occurrences ADD CONSTRAINT reject_second
    CHECK (starts_at <> '2026-12-06T00:00:00Z'::timestamptz)`);
  await assert.rejects(run(true), /reject_second/);
  assert.equal((await db.query('SELECT id FROM occurrences')).rows.length, 1);
  assert.equal((await db.query("SELECT 1 FROM occurrence_revisions WHERE actor='staging-sync'")).rowCount, 0);
  await db.query('ALTER TABLE occurrences DROP CONSTRAINT reject_second');

  const imported = await run(true);
  assert.deepEqual(imported.map(r => r.action), ['create', 'create']);
  assert.deepEqual((await run(true)).map(r => r.action), ['skip', 'skip']);
  const after = await productionSnapshot(db, now);
  assert.equal(after.events.length, 3);
  assert.equal(after.events[2].id, qa);
  assert.deepEqual(after.events.slice(0, 2), snapshot.events.map((e, i) => ({ ...e, id: imported[i].stagingId })));
  assert.equal((await db.query('SELECT count(*)::int AS n FROM players')).rows[0].n, 0);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM weekly_series')).rows[0].n, 0);
  await mutateOccurrence(stage.ctx, imported[1].stagingId!, 'cancel', { revision: '2' }, 'operator');
  await assert.rejects(run(true), /previous staging import/);
  assert.deepEqual(await productionSnapshot(prod.ctx.db, now), snapshot);
});
