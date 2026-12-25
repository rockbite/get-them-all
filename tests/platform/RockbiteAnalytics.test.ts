import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readAnalyticsConfig, type AnalyticsConfig } from '../../src/platform/runtimeConfig';
import { RockbiteAnalytics } from '../../src/analytics/RockbiteAnalytics';

const ENABLED_ENV = {
  VITE_CLIENT_VERSION: '1.2.3', VITE_ANALYTICS_ENABLED: 'true',
  VITE_ANALYTICS_BASE_URL: 'https://analytics.example.test/api/', VITE_ANALYTICS_CLIENT_SECRET: 'real-secret',
};

interface Call { url: string; init: RequestInit; body: { events?: { eventClientId: string; name: string; time: number; params: Record<string, unknown> }[]; userId?: string } }

function harness(overrides: Partial<AnalyticsConfig> = {}, env: Record<string, string> = ENABLED_ENV) {
  const config = { ...readAnalyticsConfig(env), ...overrides };
  const calls: Call[] = [], warnings: string[] = [], store = new Map<string, string>();
  let clock = 1_000, ids = 0, batchStatus = 200, failedEvents: string[] = [], malformed = false;
  const fetchFake = async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = String(input);
    calls.push({ url, init, body: JSON.parse(String(init.body)) });
    if (url.endsWith('/token')) return Response.json({ token: 'tok' });
    return batchStatus === 200 ? Response.json(malformed ? {} : { failedEvents }) : new Response('', { status: batchStatus });
  };
  const service = new RockbiteAnalytics(config, {
    fetch: fetchFake as typeof fetch,
    storage: { getItem: key => store.get(key) ?? null, setItem: (key, value) => { store.set(key, value); } },
    logger: { warn: (message: string) => { warnings.push(message); } },
    now: () => clock,
    createId: () => `id-${++ids}`,
    baseParams: { app_package: config.appId, platform: 'web' },
  });
  const queued = () => (JSON.parse(store.get(config.queueStorageKey) ?? '{"events":[]}').events as { name: string }[]);
  return {
    service, calls, warnings, store, queued, config,
    malformed: () => { malformed = true; },
    advance: (ms: number) => { clock += ms; },
    setBatch: (status: number, failed: string[] = []) => { batchStatus = status; failedEvents = failed; },
  };
}

test('missing or placeholder keys disable analytics with one warning and no traffic', async () => {
  for (const env of [
    { VITE_CLIENT_VERSION: '1.2.3' },
    { ...ENABLED_ENV, VITE_ANALYTICS_CLIENT_SECRET: 'REPLACE_ME' },
    { ...ENABLED_ENV, VITE_ANALYTICS_BASE_URL: '' },
  ]) {
    const h = harness({}, env);
    h.service.identify('user');
    assert.equal(h.service.capture('pending_source').params.user_id, 'user');
    h.service.track('session_start');
    await h.service.flush();
    assert.equal(h.service.enabled, false);
    assert.equal(h.calls.length, 0);
    assert.equal(h.store.size, 0);
    assert.equal(h.warnings.length, 1);
    assert.match(h.warnings[0], /Rockbite analytics disabled: VITE_ANALYTICS_/);
  }
});

test('events queue locally, then flush through /token and /logEventsBatch', async () => {
  const h = harness();
  h.service.identify('user-1');
  h.service.track('piece_started', { clay_id: 'stoneware' });
  assert.equal(h.queued().length, 1);
  await h.service.flush();
  h.service.dispose();
  assert.deepEqual(h.calls.map(c => c.url), ['https://analytics.example.test/api/token', 'https://analytics.example.test/api/logEventsBatch']);
  assert.equal((h.calls[0].init.headers as Record<string, string>)['x-client-secret'], 'real-secret');
  assert.equal(h.calls[0].body.userId, 'user-1');
  assert.equal((h.calls[1].init.headers as Record<string, string>).authorization, 'Bearer tok');
  const [event] = h.calls[1].body.events!;
  assert.equal(event.name, 'piece_started');
  assert.deepEqual(event.params, { app_package: 'com.rockbite.getthemout', platform: 'web', session_id: 'id-1', user_id: 'user-1',
    local_time: new Date(1000 - new Date(1000).getTimezoneOffset() * 60_000).toISOString().slice(0, 19).replace('T', ' '),
    clay_id: 'stoneware' });
  assert.equal(h.queued().length, 0);
});

test('both enqueue paths flush at 20 and drain at most 30 per request', async t => {
  for (const source of ['track', 'receipt'] as const) {
    const h = harness();
    t.after(() => h.service.dispose());
    h.service.identify('user');
    const enqueue = (i: number) => source === 'track'
      ? h.service.track('action-' + i)
      : h.service.trackReceipt('receipt-' + i, 'action-' + i);
    const batches = () => h.calls.filter(call => call.body.events).map(call => call.body.events!);
    for (let i = 1; i <= 19; i++) enqueue(i);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(batches().length, 0);

    // The twentieth event starts a send. Newer events accumulate while it is in flight.
    for (let i = 20; i <= 55; i++) enqueue(i);
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(batches().map(batch => batch.length), [20]);
    await h.service.flush();
    assert.deepEqual(batches().map(batch => batch.length), [20, 30]);
    assert.deepEqual(h.queued().map(e => e.name), ['action-51', 'action-52', 'action-53', 'action-54', 'action-55']);
  }
});

test('failed events keep their identity and survive repeated retries', async () => {
  const h = harness({ flushIntervalMs: 1_000 });
  h.service.identify('user');
  h.service.track('kept');
  h.setBatch(500);
  await h.service.flush();
  assert.deepEqual(h.queued().map(e => e.name), ['kept']);
  const requests = h.calls.length;
  await h.service.flush(); // still inside backoff window
  assert.equal(h.calls.length, requests);
  h.advance(1_000);
  await h.service.flush();
  assert.deepEqual(h.queued().map(e => e.name), ['kept']);
  h.advance(2_000);
  await h.service.flush(); // exhausted old attempt limit: still retained
  h.service.dispose();
  assert.deepEqual(h.queued().map(e => e.name), ['kept']);
  assert.equal(h.warnings.some(w => /dropped/.test(w)), false);
});

test('server-reported failed events stay queued; the rest are removed', async () => {
  const h = harness();
  h.service.identify('user');
  h.service.track('ok'); h.service.track('rejected');
  h.setBatch(200, ['id-3']);
  await h.service.flush();
  h.service.dispose();
  assert.deepEqual(h.queued().map(e => e.name), ['rejected']);
});

test('a full queue refuses new records without evicting earlier events', () => {
  const h = harness({ maxQueuedEvents: 2, flushThreshold: 99, maxBatchSize: 99 });
  h.service.identify('user');
  h.service.track('1'); h.service.track('2'); assert.equal(h.service.track('3'), 'full');
  h.service.dispose();
  assert.deepEqual(h.queued().map(e => e.name), ['1', '2']);
});

test('identify fetches the token up front, so a flush on page hide is one keepalive batch request', async () => {
  const h = harness();
  h.service.identify('user');
  h.service.identify('user');
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.deepEqual(h.calls.map(c => c.url), ['https://analytics.example.test/api/token']);
  h.service.track('session_end');
  await h.service.flush({ keepalive: true });
  h.service.dispose();
  assert.deepEqual(h.calls.slice(1).map(c => [c.url, c.init.keepalive]), [['https://analytics.example.test/api/logEventsBatch', true]]);
  assert.equal(h.queued().length, 0);
});

test('entry receipts atomically deduplicate across retries, flushes and reloads', async () => {
  const h = harness(); h.service.identify('user');
  assert.equal(h.service.trackReceipt('entry-1', 'liveops_event_join', { event_id: 'event', slot: 0 }), 'queued');
  assert.equal(h.service.trackReceipt('entry-1', 'liveops_event_join', { event_id: 'event', slot: 0 }), 'duplicate');
  assert.equal(h.queued().length, 1);
  await h.service.flush();
  assert.equal(h.queued().length, 0);
  h.service.track('unrelated');
  assert.equal(h.service.trackReceipt('entry-1', 'liveops_event_join', { event_id: 'event', slot: 0 }), 'duplicate');
  const next = harness();
  for (const [key, value] of h.store) next.store.set(key, value);
  next.service.identify('user');
  assert.equal(next.service.trackReceipt('entry-1', 'liveops_event_join', { event_id: 'event', slot: 0 }), 'duplicate');
  h.service.dispose(); next.service.dispose();
});


test('malformed acknowledgements and damaged queues never erase records', async () => {
  const h = harness(); h.service.identify('user'); h.service.track('kept'); h.malformed();
  await h.service.flush(); h.service.dispose(); assert.equal(h.queued().length, 1);
  h.store.set(h.config.queueStorageKey, '{broken');
  assert.equal(h.service.track('new'), 'storage-error');
  assert.equal(h.store.get(h.config.queueStorageKey), '{broken');
});

test('retries preserve original IDs, timestamps, payload and environment', async () => {
  const h = harness(); h.service.identify('user');
  h.service.enqueue({ eventClientId: 'original', name: 'accepted', params: { user_id: 'user', balance: '{"coins":"1"}' }, time: 42, env: 'original-env' });
  h.setBatch(500); await h.service.flush(); h.advance(30_000);
  h.setBatch(200); await h.service.flush(); h.service.dispose();
  const batches = h.calls.filter(c => c.url.endsWith('/logEventsBatch'));
  assert.equal(batches.length, 2); assert.deepEqual(batches[0].body.events, batches[1].body.events);
  assert.equal((batches[1].body as unknown as { env: string }).env, 'original-env');
  assert.equal(h.queued().length, 0);
});

test('retired globals are omitted from new captures, retained source records and persisted queue delivery', async t => {
  const h = harness({ flushThreshold: 99, maxBatchSize: 99 });
  t.after(() => h.service.dispose());
  h.service.identify('user');
  h.service.addBaseParams({ analytics_schema_version: 2, asset_build_id: 'old-assets', build_id: 'current-build' });
  h.service.setContextProvider(() => ({ analytics_schema_version: 2, asset_build_id: 'context-assets', rings: 0 }));
  const captured = h.service.capture('upgrade', { upgrade: 'promo', upgrade_type: 'Gear', analytics_schema_version: 2, asset_build_id: 'event-assets' });
  assert.equal('analytics_schema_version' in captured.params, false);
  assert.equal('asset_build_id' in captured.params, false);
  assert.equal('upgrade' in captured.params, false);
  assert.equal(captured.params.upgrade_type, 'Gear');
  assert.equal(h.service.enqueue(captured), 'queued');
  assert.ok(h.service.deliver({ eventClientId: 'retained', name: 'ad_watch', time: 42, env: h.config.env,
    params: { user_id: 'user', analytics_schema_version: 2, asset_build_id: 'retained-assets', build_id: 'retained-build', rings: 10 } }));
  const stored = JSON.parse(h.store.get(h.config.queueStorageKey)!);
  stored.events.push({ eventClientId: 'legacy-queued', name: 'upgrade', time: 43, env: h.config.env, attempts: 0,
    params: { user_id: 'user', upgrade: 'promo', upgrade_level: 3, analytics_schema_version: 2,
      asset_build_id: 'queued-assets', build_id: 'queued-build', rings: 20 } });
  h.store.set(h.config.queueStorageKey, JSON.stringify(stored));
  await h.service.flush();
  const sent = h.calls.filter(c => c.url.endsWith('/logEventsBatch')).flatMap(c => c.body.events!);
  assert.deepEqual(sent.map(event => event.name), ['upgrade', 'ad_watch', 'upgrade']);
  for (const event of sent) {
    assert.equal('analytics_schema_version' in event.params, false);
    assert.equal('asset_build_id' in event.params, false);
    assert.equal(event.params.user_id, 'user');
  }
  const upgrade = sent.find(event => event.eventClientId === captured.eventClientId)!;
  assert.equal(upgrade.params.upgrade_type, 'Gear'); assert.equal(upgrade.params.rings, 0);
  assert.equal(upgrade.params.build_id, 'current-build');
  assert.equal(sent.find(event => event.name === 'ad_watch')!.params.build_id, 'retained-build');
  const legacy = sent.find(event => event.eventClientId === 'legacy-queued')!;
  assert.equal(legacy.name, 'upgrade'); assert.equal(legacy.time, 43);
  assert.equal(legacy.params.upgrade_type, 'Walk-ins'); assert.equal(legacy.params.upgrade_level, 3);
  assert.equal('upgrade' in legacy.params, false);
  assert.equal(legacy.params.rings, 20); assert.equal(legacy.params.build_id, 'queued-build');
});
