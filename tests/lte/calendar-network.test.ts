import test from 'node:test';
import assert from 'node:assert/strict';
import { LteHttp, LteError } from '../../src/lte/net/LteHttp';
import { EventCalendar } from '../../src/lte/net/EventCalendar';
import { LTE_CATALOG_VERSION } from '../../src/lte/content/catalogVersion';
import { readLteConfig } from '../../src/lte/net/lteConfig';
function storage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
  };
}
test('shared registration, one credential replacement and no replacement after blocking', async () => {
  const store = storage();
  let registrations = 0,
    allowed = true,
    block = false;
  const transport: typeof fetch = async (input, init) => {
    if (String(input).endsWith('/players'))
      return Response.json({ playerId: 'p-abc' + ++registrations, secret: 'z'.repeat(43) }, { status: 201 });
    const h = new Headers(init?.headers);
    assert.equal(h.get('x-client-version'), '0.1.3');
    if (block)
      return Response.json({ error: { code: 'player_blocked', message: 'blocked' } }, { status: 403 });
    if (!allowed && h.get('authorization')!.includes('abc1'))
      return Response.json({ error: { code: 'unauthorized', message: 'unknown' } }, { status: 401 });
    return Response.json({ ok: true });
  };
  const http = new LteHttp('/api/lte', 'install', '0.1.3', store, transport);
  await Promise.all([http.request('GET', '/v1/calendar'), http.request('GET', '/v1/awards')]);
  assert.equal(registrations, 1);
  allowed = false;
  await Promise.all([http.request('GET', '/v1/calendar'), http.request('GET', '/v1/awards')]);
  assert.equal(registrations, 2);
  block = true;
  await assert.rejects(
    http.request('GET', '/v1/calendar'),
    (err) => err instanceof LteError && err.code === 'player_blocked'
  );
  assert.equal(registrations, 2);
});
test('calendar uses server offset, coalesces refreshes, preserves a stale snapshot and restores it for this player', async () => {
  const store = storage();
  let calls = 0,
    fail = false;
  const ref = { id: 'test', version: 1, bytes: 3, sha256: '0'.repeat(64) };
  const now = Date.now() + 7200000;
  const raw = {
    serverTime: new Date(now).toISOString(),
    refreshAfterSeconds: 60,
    active: null,
    next: {
      joined: false,
      eligibility: { eligible: true, reason: null },
      occurrence: {
        id: 'occ-0001',
        revision: 2,
        startsAt: new Date(now + 60000).toISOString(),
        endsAt: new Date(now + 120000).toISOString(),
        skin: ref,
        balance: ref,
        rewardPack: ref,
        minClientVersion: null,
      },
    },
    previous: null,
    awards: { outstanding: 0 },
  };
  const http = new LteHttp('/api/lte', 'install', '0.1.3', store, async (path) => {
    if (String(path).endsWith('/players'))
      return Response.json({ playerId: 'p-abc', secret: 'x'.repeat(43) });
    assert.equal(new URL(String(path), "http://localhost").searchParams.get("catalogVersion"), String(LTE_CATALOG_VERSION));
    calls++;
    if (fail) throw new TypeError('offline');
    return Response.json(raw);
  });
  const calendar = new EventCalendar(http, store);
  await Promise.all([calendar.refresh('launch'), calendar.refresh('poll')]);
  assert.equal(calls, 1);
  assert.ok(Math.abs(calendar.serverNow() - now) < 2000);
  await calendar.refresh('enter');
  assert.equal(calls, 2);
  fail = true;
  await assert.rejects(calendar.refresh('poll'));
  assert.equal(calendar.status, 'stale');
  assert.equal(calendar.snapshot?.active, null);
  assert.equal(calendar.snapshot?.next?.occurrence.id, 'occ-0001');
  assert.deepEqual(new EventCalendar(http, store).snapshot, calendar.snapshot);
  assert.equal(readLteConfig({}).enabled, false);
  await assert.rejects(new EventCalendar(null, store).refresh('launch'));
});
