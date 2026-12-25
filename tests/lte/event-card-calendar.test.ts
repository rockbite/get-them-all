import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import type { Renderer } from 'pixi.js';
import { EventPresentationContent } from '../../src/lte/EventPresentationContent';
import { EventContentLoader } from '../../src/lte/content/EventContentLoader';
import { clientCatalog } from '../../src/lte/content/clientCatalog';
import { EventCalendar } from '../../src/lte/net/EventCalendar';
import { LteHttp } from '../../src/lte/net/LteHttp';

const ref = { id: 'volcano-evacuation', version: 2, sha256: 'a'.repeat(64), bytes: 1 };
const old = {
  id: 'occ-0001', revision: 1, startsAt: '2026-12-18T10:00:00.000Z', endsAt: '2026-12-19T10:00:00.000Z',
  skin: ref, balance: ref, rewardPack: ref, minClientVersion: null,
};
const replacement = { ...old, id: 'occ-0002', skin: { ...ref, version: 5, sha256: 'b'.repeat(64) } };

async function restoredCards(t: TestContext) {
  const saved = new Map<string, string>();
  const storage = {
    getItem: (key: string) => saved.get(key) ?? null,
    setItem: (key: string, value: string) => { saved.set(key, value); },
    removeItem: (key: string) => { saved.delete(key); },
  };
  const server = { occurrence: old, calendars: 0, offline: false, status: 503, downloads: [] as string[] };
  const http = new LteHttp('/api/lte', 'install', '0.1.3', storage, async input => {
    const path = String(input);
    if (path.endsWith('/players')) return Response.json({ playerId: 'p-abc', secret: 'x'.repeat(43) });
    if (path.includes('/v1/calendar?')) {
      server.calendars++;
      if (server.offline) throw Error('offline');
      return Response.json({
        serverTime: new Date().toISOString(), refreshAfterSeconds: 60, active: null, previous: null,
        next: { occurrence: server.occurrence, joined: false, eligibility: { eligible: true, reason: null } },
        awards: { outstanding: 0 },
      });
    }
    server.downloads.push(path);
    return new Response(null, { status: server.status });
  });
  await new EventCalendar(http, storage).refresh('launch');
  server.calendars = 0;
  const calendar = new EventCalendar(http, storage);
  assert.equal(calendar.status, 'fresh');
  const loader = new EventContentLoader({
    doc: (kind, id, version, range) => http.bytes('/v1/content/' + kind + '/' + id + '/' + version, range),
    asset: async () => assert.fail('Unexpected asset request'),
  }, {
    get: async () => undefined, put: async () => {}, delete: async () => {}, keys: async () => [],
  }, clientCatalog, 200);
  const cards = new EventPresentationContent(loader, { canvas: new EventTarget() } as Renderer, calendar);
  const reconcile = () => cards.reconcile([calendar.snapshot!.next!.occurrence], []);
  const remove = calendar.onChange(reconcile);
  t.after(() => { remove(); cards.destroy(); });
  reconcile();
  const draw = (id: string) => cards.details(id, calendar.serverNow(), 0);
  return { server, calendar, cards, draw };
}

const path = '/api/lte/v1/content/skin/volcano-evacuation/';

test('launch replaces a cancelled card before any icon, header or briefing request', async t => {
  const { server, calendar, cards, draw } = await restoredCards(t);
  server.occurrence = replacement;
  const launch = calendar.refresh('launch');
  draw(old.id);
  cards.prepare(old.id);
  await launch;
  draw(replacement.id);
  await setImmediate();
  assert.deepEqual(server.downloads, [path + '5']);
  assert.equal(server.calendars, 1);
});

test('failed calendar refresh still lets the saved card use the content loader', async t => {
  const { server, calendar, draw } = await restoredCards(t);
  server.offline = true;
  const launch = calendar.refresh('launch');
  draw(old.id);
  await assert.rejects(launch, /offline/);
  await setImmediate();
  assert.deepEqual(server.downloads, [path + '2']);
  assert.equal(server.calendars, 1);
});

test('a shared skin 404 refreshes the calendar and the next frame uses the replacement pin', async t => {
  const { server, cards, draw } = await restoredCards(t);
  server.occurrence = replacement;
  server.status = 404;
  draw(old.id);
  cards.prepare(old.id);
  await setImmediate();
  assert.equal(server.calendars, 1);
  server.status = 503;
  draw(old.id);
  draw(replacement.id);
  await setImmediate();
  assert.deepEqual(server.downloads, [path + '2', path + '5']);
  assert.equal(server.calendars, 1);
});

test('a persistent 404 waits for the next scheduled poll without causing a refresh loop', async t => {
  const { server, calendar, draw } = await restoredCards(t);
  let now = 0;
  t.mock.method(performance, 'now', () => now);
  server.status = 404;
  draw(old.id);
  await setImmediate();
  now += 60_000;
  draw(old.id);
  await setImmediate();
  assert.equal(server.calendars, 1);
  assert.deepEqual(server.downloads, [path + '2']);
  await calendar.refresh('poll');
  draw(old.id);
  await setImmediate();
  assert.equal(server.calendars, 2);
  assert.deepEqual(server.downloads, [path + '2', path + '2']);
});
