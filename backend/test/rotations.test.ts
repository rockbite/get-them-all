import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { createHarness } from './harness';
import { signInWithGoogle, testClientId } from './googleOperator';
import { calendarTransaction, createDraft, mutateOccurrence } from '../src/admin/occurrences';
import { materializeWeekly } from '../src/admin/weekly';
import {
  createRotation,
  entriesFromOccurrences,
  materializeRotations,
  projectRotation,
  rotationHorizonMs,
  type RotationEntry,
} from '../src/admin/rotations';
import { configurePlayableSkin } from '../src/calendar/playableSkinDefaults';
import { sweep } from '../src/calendar/sweep';
import { parseCalendar } from '../../src/lte/contract/calendar';

const nineEventLineup = [
  { name: 'Flash Freeze', skin: 'flash-freeze@2', balance: 'tpb-b2@2', rewardPack: 'flash-freeze-managers@2' },
  { name: 'Monster Evacuation', skin: 'godzilla-evacuation@23', balance: 'tpb-genericparty@1', rewardPack: 'main-managers-a@3' },
  { name: 'Zombie Outbreak', skin: 'zombie-outbreak@2', balance: 'tpb-mini-leftbehind@1', rewardPack: 'zombie-outbreak-managers@3' },
  { name: 'The Great Flood', skin: 'the-great-flood@2', balance: 'tpb-wobble@1', rewardPack: 'the-great-flood-managers@3' },
  { name: 'Dinosaur Breakout', skin: 'dinosaur-breakout@2', balance: 'tpb-double-trouble@1', rewardPack: 'dinosaur-breakout-managers@3' },
  { name: 'Alien Pickup', skin: 'alien-pickup@2', balance: 'tpb-genericparty@1', rewardPack: 'alien-pickup-managers@2' },
  { name: 'Volcano Evacuation', skin: 'volcano-evacuation@2', balance: 'tpb-mini-firesale@1', rewardPack: 'volcano-evacuation-managers@3' },
  { name: 'Pandemic Evacuation', skin: 'pandemic-evacuation@2', balance: 'tpb-b1@2', rewardPack: 'pandemic-evacuation-managers@3' },
  { name: 'Robot Uprising', skin: 'robot-uprising@2', balance: 'tpb-ladder@1', rewardPack: 'robot-uprising-managers@3' },
] as const;

async function setupAdmin(t: { after(fn: () => Promise<void>): void }) {
  const h = await createHarness();
  t.after(h.close);
  const cookies: Record<string, string> = {};
  let csrf = '';
  async function post(url: string, form: Record<string, string>, expected = 303) {
    const res = await h.app.inject({ method: 'POST', url, cookies, payload: { csrf, ...form } });
    assert.equal(res.statusCode, expected, `${url}: ${res.body}`);
    for (const c of res.cookies) cookies[c.name] = c.value;
    return res;
  }
  const get = (url: string) => h.app.inject({ url, cookies });
  h.ctx.config.googleClientId = testClientId;
  await signInWithGoogle(h.app, cookies, h.clock.now());
  csrf = (await get('/admin')).body.match(/name="csrf" value="([^"]+)"/)![1]!;
  return { ...h, post, get };
}

test('nine-event rotation seeds from existing occurrences (excluding cancelled Moonfall), keeps a 14-day horizon and restarts indefinitely', async (t) => {
  const { app, ctx, clock } = await setupAdmin(t);
  clock.set(new Date('2026-11-28T00:00:00Z'));

  // Schedule the nine production runs (72h back-to-back starting 2026-11-29T18:55:00Z).
  const baseStart = Date.parse('2026-11-29T18:55:00.000Z');
  const threeDays = 72 * 3600 * 1000;
  for (const [i, item] of nineEventLineup.entries()) {
    const start = new Date(baseStart + i * threeDays);
    const end = new Date(baseStart + (i + 1) * threeDays);
    const id = await createDraft(
      ctx,
      {
        skin: item.skin,
        balance: item.balance,
        rewardPack: item.rewardPack,
        startsAt: start.toISOString(),
        endsAt: end.toISOString(),
      },
      'operator',
    );
    await mutateOccurrence(ctx, id, 'schedule', { revision: '1' }, 'operator');
  }
  // Book Moonfall in a later slot and cancel it — seeding must exclude cancelled occurrences.
  const moonfallId = await createDraft(
    ctx,
    {
      skin: 'moonfall@1',
      balance: 'tpb-b3@2',
      rewardPack: 'main-managers-a@2',
      startsAt: new Date(baseStart + 10 * threeDays).toISOString(),
      endsAt: new Date(baseStart + 11 * threeDays).toISOString(),
    },
    'operator',
  );
  await mutateOccurrence(ctx, moonfallId, 'schedule', { revision: '1' }, 'operator');
  await mutateOccurrence(ctx, moonfallId, 'cancel', { revision: '2' }, 'operator');

  const seeded = await entriesFromOccurrences(ctx.db);
  assert.equal(seeded.entries.length, 9);
  assert.deepEqual(
    seeded.entries.map((e) => e.skin),
    nineEventLineup.map((e) => e.skin),
  );
  assert.ok(seeded.entries.every((e) => e.durationSeconds === 72 * 3600 && e.gapSeconds === 0));
  assert.equal(seeded.nextStart?.toISOString(), '2026-12-26T18:55:00.000Z');

  const rotId = await createRotation(ctx, {
    name: 'Main 9-event rotation',
    nextStart: seeded.nextStart!.toISOString(),
    nextIndex: 0,
    entries: seeded.entries,
  });

  // Register a player to check /v1/calendar handoffs across cycles.
  const headers = {
    'x-game-client-id': ctx.config.gameClientId,
    'x-client-version': '1.0.0',
    'x-client-platform': 'web',
  };
  const guest = (
    await app.inject({ method: 'POST', url: '/v1/players', headers, payload: { installationId: randomUUID() } })
  ).json();
  const auth = { ...headers, authorization: 'Bearer ' + guest.playerId + '.' + guest.secret };

  // At Dec 18, horizon is Jan 1 (14 days ahead): only runs starting <= Jan 1 should materialize (Dec 26 & Dec 29).
  clock.set(new Date('2026-12-18T00:00:00Z'));
  await Promise.all([materializeRotations(ctx), materializeRotations(ctx)]);
  const initialRotated = (
    await ctx.db.query('SELECT skin_id, starts_at, ends_at FROM occurrences WHERE rotation_id=$1 ORDER BY starts_at', [
      rotId,
    ])
  ).rows;
  assert.deepEqual(
    initialRotated.map((r) => [r.skin_id, r.starts_at.toISOString()]),
    [
      ['flash-freeze', '2026-12-26T18:55:00.000Z'],
      ['godzilla-evacuation', '2026-12-29T18:55:00.000Z'],
    ],
  );
  // Every materialized run must start within the 14-day horizon.
  assert.ok(initialRotated.every((r) => +r.starts_at <= +clock.now() + rotationHorizonMs));

  // Advance day-by-day across 2 full additional cycles (18 more events = 54 days) and verify seamless wrap-around.
  const expectedSkins = [
    ...nineEventLineup.map((e) => e.skin.split('@')[0]),
    ...nineEventLineup.map((e) => e.skin.split('@')[0]),
    'flash-freeze',
  ];
  const cycle2Start = Date.parse('2026-12-26T18:55:00.000Z');
  for (let i = 0; i < expectedSkins.length; i++) {
    const checkTime = new Date(cycle2Start + i * threeDays + 60_000);
    clock.set(checkTime);
    await sweep(ctx, ctx.calendar);
    await materializeRotations(ctx);
    const cal = parseCalendar((await app.inject({ url: '/v1/calendar', headers: auth })).json());
    assert.equal(cal.active?.occurrence.skin.id, expectedSkins[i], `slot ${i}`);
    const nextExpected = nineEventLineup[(i + 1) % nineEventLineup.length]!.skin.split('@')[0];
    assert.equal(cal.next?.occurrence.skin.id, nextExpected, `next after slot ${i}`);
    assert.equal(cal.next?.occurrence.startsAt, cal.active?.occurrence.endsAt);
  }
});

test('configurable durations and gaps, overlap protection with weekly_series, and playable_skin_defaults', async (t) => {
  const { ctx, clock } = await setupAdmin(t);
  clock.set(new Date('2026-12-01T00:00:00Z'));

  // Register playable skin defaults for the-great-flood before the rotation schedules it.
  const baseFlood = await createDraft(
    ctx,
    {
      skin: 'the-great-flood@1',
      balance: 'idle-outpost-b3@2',
      rewardPack: 'the-great-flood-managers@4',
      startsAt: '2026-12-01T02:00:00.000Z',
      endsAt: '2026-12-01T10:00:00.000Z',
    },
    'operator',
  );
  await mutateOccurrence(ctx, baseFlood, 'schedule', { revision: '1' }, 'operator');
  await calendarTransaction(ctx, (tx) =>
    configurePlayableSkin(tx, ctx.content, baseFlood, { id: 'the-great-flood', version: 5 }, true, clock.now()),
  );

  // Create a weekly_series starting Dec 6 (repeats Dec 13 inside the 14-day horizon).
  const weeklyId = await createDraft(
    ctx,
    {
      skin: 'flash-freeze@2',
      balance: 'tpb-b2@2',
      rewardPack: 'flash-freeze-managers@2',
      startsAt: '2026-12-06T10:00:00.000Z',
      endsAt: '2026-12-07T10:00:00.000Z',
    },
    'operator',
  );
  await mutateOccurrence(ctx, weeklyId, 'schedule', { revision: '1', repeat: 'weekly' }, 'operator');
  await materializeWeekly(ctx);

  // Create a mixed-duration / custom-gap rotation starting Dec 2 that will collide with weeklyId on Dec 6.
  const entries: RotationEntry[] = [
    {
      skin: 'the-great-flood@1',
      balance: 'idle-outpost-b3@2',
      rewardPack: 'the-great-flood-managers@4',
      durationSeconds: 48 * 3600,
      gapSeconds: 12 * 3600,
      minClientVersion: '0.1.20',
      note: 'Flood harbor run',
    },
    {
      skin: 'robot-uprising@2',
      balance: 'tpb-ladder@1',
      rewardPack: 'robot-uprising-managers@3',
      durationSeconds: 24 * 3600,
      gapSeconds: 0,
      minClientVersion: '',
      note: 'Short robot run',
    },
  ];
  const rotId = await createRotation(ctx, {
    name: 'Mixed cadence loop',
    nextStart: '2026-12-02T10:00:00.000Z',
    nextIndex: 0,
    entries,
  });

  await materializeRotations(ctx);
  const rot = (await ctx.db.query('SELECT * FROM event_rotations WHERE id=$1', [rotId])).rows[0];
  assert.equal(rot.paused, true);
  assert.match(rot.issue, new RegExp(`Overlaps ${weeklyId}`));

  // Runs before the Dec 6 conflict were materialized with exact durations, gaps, and playable skin defaults.
  const runs = (
    await ctx.db.query(
      `SELECT o.id, o.skin_id, o.starts_at, o.ends_at,
              array_agg(v.skin_version) FILTER (WHERE v.enabled) AS offers
         FROM occurrences o
         LEFT JOIN occurrence_playable_skins v ON v.occurrence_id=o.id
        WHERE o.rotation_id=$1
        GROUP BY o.id
        ORDER BY o.starts_at`,
      [rotId],
    )
  ).rows;
  assert.equal(runs.length, 2);
  // 1: Dec 2 10:00 -> Dec 4 10:00 (+12h gap -> Dec 4 22:00)
  assert.equal(runs[0].starts_at.toISOString(), '2026-12-02T10:00:00.000Z');
  assert.equal(runs[0].ends_at.toISOString(), '2026-12-04T10:00:00.000Z');
  assert.deepEqual(runs[0].offers, [5]);
  // 2: Dec 4 22:00 -> Dec 5 22:00 (0h gap -> Dec 5 22:00; next run Dec 5 22:00 -> Dec 7 22:00 overlapped weeklyId on Dec 6!)
  assert.equal(runs[1].starts_at.toISOString(), '2026-12-04T22:00:00.000Z');
  assert.equal(runs[1].ends_at.toISOString(), '2026-12-05T22:00:00.000Z');

  // Weekly series stays intact and unaffected (Dec 6 + Dec 13 materialized).
  const weeklyRuns = await ctx.db.query('SELECT id FROM occurrences WHERE weekly_source=$1', [weeklyId]);
  assert.equal(weeklyRuns.rowCount, 2);

  // Resume far in the future (after pausing weekly series): advances without backfilling past runs and preserves UTC time of day.
  await ctx.db.query('UPDATE weekly_series SET paused=true');
  clock.set(new Date('2027-01-15T00:00:00Z'));
  await ctx.db.query("UPDATE event_rotations SET paused=false, issue='' WHERE id=$1", [rotId]);
  await materializeRotations(ctx);
  const resumed = (
    await ctx.db.query(
      "SELECT skin_id, starts_at FROM occurrences WHERE rotation_id=$1 AND starts_at >= '2027-01-01T00:00:00Z' ORDER BY starts_at",
      [rotId],
    )
  ).rows;
  assert.ok(resumed.length >= 4);
  assert.equal(resumed[0].skin_id, 'the-great-flood');
  assert.equal(resumed[0].starts_at.toISOString(), '2027-01-15T22:00:00.000Z');
});

test('dashboard routes create, seed, edit (add/remove/reorder), pause/resume and project wrap-around', async (t) => {
  const { post, get, ctx } = await setupAdmin(t);

  // Seed two occurrences so /admin/rotations/new?seed=all can import them.
  const occ1 = await createDraft(
    ctx,
    {
      skin: 'flash-freeze@2',
      balance: 'tpb-b2@2',
      rewardPack: 'flash-freeze-managers@2',
      startsAt: '2026-12-02T18:55:00.000Z',
      endsAt: '2026-12-05T18:55:00.000Z',
    },
    'operator',
  );
  await mutateOccurrence(ctx, occ1, 'schedule', { revision: '1' }, 'operator');
  const occ2 = await createDraft(
    ctx,
    {
      skin: 'robot-uprising@2',
      balance: 'tpb-ladder@1',
      rewardPack: 'robot-uprising-managers@3',
      startsAt: '2026-12-05T18:55:00.000Z',
      endsAt: '2026-12-08T18:55:00.000Z',
    },
    'operator',
  );
  await mutateOccurrence(ctx, occ2, 'schedule', { revision: '1' }, 'operator');

  const seededPage = await get('/admin/rotations/new?seed=all');
  assert.equal(seededPage.statusCode, 200);
  assert.match(seededPage.body, /flash-freeze@2/);
  assert.match(seededPage.body, /robot-uprising@2/);
  assert.match(seededPage.body, /2026-12-08T18:55:00\.000Z/);

  // Reject invalid content combination.
  const badEntries = [
    {
      skin: 'flash-freeze@2',
      balance: 'tpb-b4@1',
      rewardPack: 'flash-freeze-managers@2',
      durationSeconds: 72 * 3600,
      gapSeconds: 0,
      minClientVersion: '',
      note: '',
    },
  ];
  await post(
    '/admin/rotations',
    {
      name: 'Invalid loop',
      nextStart: '2026-12-08T18:55:00.000Z',
      nextIndex: '1',
      entries: JSON.stringify(badEntries),
    },
    422,
  );

  // Create valid 2-event rotation (starts paused).
  const initialEntries: RotationEntry[] = [
    {
      skin: 'flash-freeze@2',
      balance: 'tpb-b2@2',
      rewardPack: 'flash-freeze-managers@2',
      durationSeconds: 72 * 3600,
      gapSeconds: 0,
      minClientVersion: '',
      note: '',
    },
    {
      skin: 'robot-uprising@2',
      balance: 'tpb-ladder@1',
      rewardPack: 'robot-uprising-managers@3',
      durationSeconds: 72 * 3600,
      gapSeconds: 0,
      minClientVersion: '',
      note: '',
    },
  ];
  const created = await post('/admin/rotations', {
    name: 'Staging loop',
    nextStart: '2026-12-08T18:55:00.000Z',
    nextIndex: '1',
    paused: '1',
    entries: JSON.stringify(initialEntries),
  });
  assert.equal(created.headers.location, '/admin/rotations/rot-0001');

  // Detail page shows Cycle 1 and Cycle 2 wrap-around preview.
  const detail = await get('/admin/rotations/rot-0001');
  assert.equal(detail.statusCode, 200);
  assert.match(detail.body, /Staging loop/);
  assert.match(detail.body, /Projected next runs/);

  // Reorder + add a third event, verify stale revision gives 409.
  const updatedEntries: RotationEntry[] = [
    initialEntries[1]!,
    {
      skin: 'alien-pickup@2',
      balance: 'tpb-genericparty@1',
      rewardPack: 'alien-pickup-managers@2',
      durationSeconds: 48 * 3600,
      gapSeconds: 6 * 3600,
      minClientVersion: '',
      note: 'Added',
    },
    initialEntries[0]!,
  ];
  await post(
    '/admin/rotations/rot-0001/save',
    {
      revision: '99',
      name: 'Staging loop v2',
      nextStart: '2026-12-08T18:55:00.000Z',
      nextIndex: '1',
      entries: JSON.stringify(updatedEntries),
    },
    409,
  );
  await post('/admin/rotations/rot-0001/save', {
    revision: '1',
    name: 'Staging loop v2',
    nextStart: '2026-12-08T18:55:00.000Z',
    nextIndex: '1',
    entries: JSON.stringify(updatedEntries),
  });

  // Resume, materialize, and check /admin calendar shows the panel and occurrence badges.
  await post('/admin/rotations/rot-0001/toggle', { revision: '2', action: 'resume', returnTo: '/admin' });
  await materializeRotations(ctx);
  const calendar = await get('/admin');
  assert.equal(calendar.statusCode, 200);
  assert.match(calendar.body, /Event rotations/);
  assert.match(calendar.body, /Staging loop v2/);
  assert.match(calendar.body, /Rotation <a class="id" href="\/admin\/rotations\/rot-0001">rot-0001<\/a>/);

  // Remove an entry and pause.
  const rotRow = (await ctx.db.query('SELECT revision FROM event_rotations WHERE id=$1', ['rot-0001'])).rows[0];
  await post('/admin/rotations/rot-0001/save', {
    revision: String(rotRow.revision),
    name: 'Staging loop v3',
    nextStart: '2026-12-25T18:55:00.000Z',
    nextIndex: '1',
    entries: JSON.stringify([updatedEntries[0]!, updatedEntries[2]!]),
  });
  await post('/admin/rotations/rot-0001/toggle', {
    revision: String(rotRow.revision + 1),
    action: 'pause',
    returnTo: '/admin/rotations',
  });
  const listPage = await get('/admin/rotations');
  assert.equal(listPage.statusCode, 200);
  assert.match(listPage.body, /Staging loop v3/);
  assert.match(listPage.body, /Paused/);

  // Pure projection check: wraps cleanly across cycles.
  const projected = projectRotation(updatedEntries, new Date('2026-12-08T18:55:00.000Z'), 0, 4);
  assert.deepEqual(
    projected.map((p) => [p.cycle, p.step, p.entry.skin]),
    [
      [1, 0, 'robot-uprising@2'],
      [1, 1, 'alien-pickup@2'],
      [1, 2, 'flash-freeze@2'],
      [2, 0, 'robot-uprising@2'],
    ],
  );
});
