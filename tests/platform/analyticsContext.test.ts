import assert from 'node:assert/strict';
import test from 'node:test';
import { gameContext } from '../../src/analytics/GameContext';
import { AnalyticsSessions } from '../../src/analytics/AnalyticsSessions';
import { GameAnalyticsActiveTime } from '../../src/analytics/GameplayTime';
import { RockbiteAnalytics, type AnalyticsParams, type RecordedAnalyticsEvent } from '../../src/analytics/RockbiteAnalytics';
import type { AnalyticsEvents } from '../../src/analytics/AnalyticsEvents';
import { readAnalyticsConfig } from '../../src/platform/runtimeConfig';
import { BigNumber } from '../../src/game-data/BigNumber';

class MemoryStorage {
  readonly rows = new Map<string, string>();
  readonly writes: { key: string; value: string }[] = [];
  fail = false;
  getItem(key: string) { return this.rows.get(key) ?? null; }
  setItem(key: string, value: string) {
    if (this.fail) throw Error('storage unavailable');
    this.rows.set(key, value); this.writes.push({ key, value });
  }
}

function player(rings = 60, gems = 2, levelIndex = 1, location = 0) {
  return { data: { levelIndex, location, gems: new BigNumber().set(gems), adTickets: new BigNumber() },
    wallet: { rings: new BigNumber().set(rings) } };
}

function eventHarness() {
  let now = new Date(2026, 10, 24, 12).getTime(), seq = 0, blocked = false;
  let context: AnalyticsParams = { user_id: 'player', rings: 60, level: 2, session_id: 'original-session' };
  const captured: RecordedAnalyticsEvent[] = [], delivered = new Map<string, RecordedAnalyticsEvent>();
  const events: AnalyticsEvents = {
    capture(name, params = {}, id = 'event-' + ++seq, time = now) {
      const record = { eventClientId: id, name, time, params: { ...context, ...params } };
      captured.push(record); return record;
    },
    deliver(event) {
      if (blocked) return false;
      if (!delivered.has(event.eventClientId)) delivered.set(event.eventClientId, structuredClone(event));
      return true;
    },
  };
  return { events, captured, delivered, now: () => now,
    time: (value: number) => { now = value; }, advance: (seconds: number) => { now += seconds * 1000; return now; },
    block: (value: boolean) => { blocked = value; }, context: (value: AnalyticsParams) => { context = value; } };
}

const silent = { warn() {} };

function play(clock: GameAnalyticsActiveTime, harness: ReturnType<typeof eventHarness>, seconds: number) {
  while (seconds > 0) {
    const dt = Math.min(5, seconds);
    clock.update(dt, harness.advance(dt)); seconds -= dt;
  }
}

test('game globals distinguish an unavailable wallet from zero holdings and carry rings and gems', () => {
  assert.deepEqual(gameContext(), {});
  assert.deepEqual(gameContext(player(0, 0, 0)), { level: 1, rings: 0, balance: '{}' });
  assert.deepEqual(gameContext(player(1250.5, 0, 3)), { level: 4, rings: 1250.5, balance: '{"rings":"1250.5"}' });
  assert.deepEqual(gameContext(player(0, 12, 1)), { level: 2, rings: 0, balance: '{"gems":"12"}' });
  const ticketHolder = player(0, 0, 0);
  ticketHolder.data.adTickets.set(25);
  assert.equal(gameContext(ticketHolder).balance, '{"ad_tickets":"25"}');
  // Rings are a BigNumber, which holds about twelve digits. Its float noise is rounded away.
  const noisy = player(10, 0, 0);
  noisy.wallet.rings.sub(4);
  assert.equal(gameContext(noisy).rings, 6);
  const large = gameContext(player(6.57e21, 2, 0, 1));
  assert.equal(large.level, 8);
  assert.equal(large.rings, 6.57e21);
  assert.deepEqual(JSON.parse(String(large.balance)), { rings: '6.57e+21', gems: '2' });
});

test('captured context and receipt identity survive later state changes, flushing, and transport recreation', async t => {
  const storage = new MemoryStorage(), sent: RecordedAnalyticsEvent[] = [];
  const config = { ...readAnalyticsConfig({ VITE_ANALYTICS_ENABLED: 'true', VITE_ANALYTICS_BASE_URL: 'https://analytics.test',
    VITE_ANALYTICS_CLIENT_SECRET: 'test-key', VITE_ANALYTICS_ENV: 'test' }), flushThreshold: 99, maxBatchSize: 99 };
  let now = 1_000, sequence = 0;
  const make = () => {
    const service = new RockbiteAnalytics(config, { storage, logger: silent, now: () => now, createId: () => 'id-' + ++sequence,
      baseParams: { build_id: 'build-original', geo: 'AM' }, fetch: async (url, init) => {
        if (String(url).endsWith('/token')) return Response.json({ token: 'token' });
        sent.push(...JSON.parse(String(init?.body)).events);
        return Response.json({ failedEvents: [] });
      } });
    service.identify('player'); t.after(() => service.dispose()); return service;
  };
  const service = make(), data = player();
  service.setContextProvider(() => gameContext(data));
  const originalSession = service.sessionId;
  const event = service.capture('upgrade', { upgrade_type: 'Gear', upgrade_level: 3, price: 60, currency: 'rings' }, 'purchase-1');
  data.wallet.rings.set(999); data.data.levelIndex = 4;
  now = 50_000; service.sessionId = 'next-session'; service.addBaseParams({ build_id: 'build-new', geo: 'DE' });
  assert.ok(service.deliver(event));
  await service.flush();
  assert.equal(sent.length, 1);
  assert.equal(sent[0].time, 1_000);
  assert.equal(sent[0].params.session_id, originalSession);
  assert.equal(sent[0].params.level, 2);
  assert.equal(sent[0].params.rings, 60);
  assert.equal(sent[0].params.upgrade_type, 'Gear');
  assert.equal('upgrade' in sent[0].params, false);
  assert.equal(sent[0].params.build_id, 'build-original');
  assert.equal(sent[0].params.geo, 'AM');
  assert.deepEqual(JSON.parse(String(sent[0].params.balance)), { rings: '60', gems: '2' });
  assert.ok(service.deliver(event));
  await service.flush();
  const restored = make();
  assert.ok(restored.deliver(event));
  await restored.flush();
  assert.equal(sent.length, 1);
});

test('returns before five minutes preserve the session and the exact boundary starts a new one', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const h = eventHarness(), storage = new MemoryStorage(), published: string[] = [];
  let ids = 0;
  const sessions = new AnalyticsSessions(h.events, storage, 'sessions', () => 'session-' + ++ids, h.now, silent.warn,
    event => { published.push(String(event.params.session_id)); });
  t.after(() => sessions.dispose());
  sessions.foreground(); sessions.foreground();
  for (const gap of [0, 1, 299.999]) {
    h.advance(2.25); sessions.background(); sessions.background();
    assert.equal(sessions.id, '');
    h.advance(gap); sessions.foreground(); sessions.foreground();
    assert.equal(sessions.id, 'session-1'); assert.equal(sessions.number, 1);
  }
  assert.deepEqual([...h.delivered.values()].map(event => event.name), ['session_start']);
  assert.deepEqual(published, ['session-1']);
  h.context({ user_id: 'player', rings: 90, level: 3 });
  h.advance(2.25); sessions.background();
  const endedAt = h.now();
  h.context({ user_id: 'player', rings: 999, level: 8 });
  h.advance(300); sessions.foreground('remote'); sessions.foreground();
  const starts = [...h.delivered.values()].filter(event => event.name === 'session_start');
  const ends = [...h.delivered.values()].filter(event => event.name === 'session_end');
  assert.deepEqual([...h.delivered.values()].map(event => event.name), ['session_start', 'session_end', 'session_start']);
  assert.equal(starts.length, 2); assert.equal(ends.length, 1);
  assert.deepEqual(starts.map(event => event.params.session_number), [1, 2]);
  assert.deepEqual(published, ['session-1', 'session-2']);
  assert.equal(ends[0].params.session_id, 'session-1');
  assert.equal(ends[0].params.session_duration_sec, 9);
  assert.equal(ends[0].time, endedAt); assert.equal(ends[0].params.ended_at, endedAt);
  assert.equal(ends[0].params.end_number, 1);
  assert.equal(ends[0].params.rings, 90); assert.equal(ends[0].params.level, 3);
  assert.equal(starts[1].params.entry_point, 'notification');
  assert.equal(starts[1].params.entry_notification_kind, 'remote');
});

test('the grace timer emits one end at five minutes using the original background snapshot', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const h = eventHarness(), storage = new MemoryStorage();
  let ids = 0;
  const sessions = new AnalyticsSessions(h.events, storage, 'sessions', () => 'session-' + ++ids, h.now, silent.warn);
  t.after(() => sessions.dispose());
  sessions.foreground(); h.advance(12.5); sessions.background();
  const endedAt = h.now();
  h.context({ user_id: 'player', rings: 900, level: 7 });
  h.advance(299.999); t.mock.timers.tick(299999);
  assert.deepEqual([...h.delivered.values()].map(event => event.name), ['session_start']);
  h.advance(.001); t.mock.timers.tick(1);
  sessions.retry(); sessions.background(); t.mock.timers.tick(300000);
  const rows = [...h.delivered.values()];
  assert.deepEqual(rows.map(event => event.name), ['session_start', 'session_end']);
  assert.equal(rows[1].time, endedAt); assert.equal(rows[1].params.ended_at, endedAt);
  assert.equal(rows[1].params.session_duration_sec, 12);
  assert.equal(rows[1].params.rings, 60); assert.equal(rows[1].params.level, 2);
  sessions.foreground(); assert.equal(sessions.id, 'session-2'); assert.equal(sessions.number, 2);
});

test('sessions retain rejected transport records and original context through restart', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const h = eventHarness(), storage = new MemoryStorage();
  let ids = 0;
  h.block(true);
  const make = () => new AnalyticsSessions(h.events, storage, 'sessions', () => 'session-' + ++ids, h.now, silent.warn);
  const sessions = make();
  sessions.foreground(); h.advance(12); sessions.background();
  const original = structuredClone(h.captured);
  assert.equal(original.length, 2);
  sessions.dispose();
  h.context({ user_id: 'player', level: 7, rings: 900, session_id: 'other' }); h.advance(600); h.block(false);
  const restored = make(); restored.retry(); restored.retry();
  t.after(() => restored.dispose());
  assert.deepEqual([...h.delivered.values()], original);
  assert.equal(JSON.parse(storage.getItem('sessions')!).pending.length, 0);
  restored.foreground(); assert.equal(restored.number, 2);
});

test('dispose and a relaunch within grace preserve identity and accumulated foreground duration', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const h = eventHarness(), storage = new MemoryStorage(), published: string[] = [];
  let ids = 0;
  const make = () => new AnalyticsSessions(h.events, storage, 'sessions', () => 'session-' + ++ids, h.now, silent.warn,
    event => { published.push(String(event.params.session_id)); });
  const previous = make(); previous.foreground(); h.advance(12.5); previous.background(); previous.dispose();
  h.advance(299.999); t.mock.timers.tick(300000);
  assert.deepEqual([...h.delivered.values()].map(event => event.name), ['session_start']);
  const restored = make();
  t.after(() => restored.dispose());
  assert.equal(restored.id, '');
  assert.equal(restored.contextId, 'session-1');
  restored.foreground(); restored.foreground();
  assert.equal(restored.id, 'session-1'); assert.equal(restored.number, 1);
  assert.deepEqual(published, ['session-1']);
  h.context({ user_id: 'player', rings: 42, level: 4 });
  h.advance(7.75); restored.background();
  const endedAt = h.now();
  h.advance(300); restored.retry(); restored.retry();
  assert.equal(restored.id, ''); assert.equal(restored.contextId, 'session-1');
  const rows = [...h.delivered.values()];
  assert.deepEqual(rows.map(event => event.name), ['session_start', 'session_end']);
  assert.equal(rows[1].params.session_id, 'session-1');
  assert.equal(rows[1].params.session_duration_sec, 20);
  assert.equal(rows[1].time, endedAt); assert.equal(rows[1].params.ended_at, endedAt);
  assert.equal(rows[1].params.rings, 42); assert.equal(rows[1].params.level, 4);
});

test('a relaunch at the grace deadline publishes the old end before the next start', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const h = eventHarness(), storage = new MemoryStorage(), published: string[] = [];
  let ids = 0;
  const make = () => new AnalyticsSessions(h.events, storage, 'sessions', () => 'session-' + ++ids, h.now, silent.warn,
    event => { published.push(String(event.params.session_id)); });
  const previous = make(); previous.foreground(); h.advance(8); previous.background();
  const endedAt = h.now();
  // Process death cancels timers; only stored state is available to the next instance.
  t.mock.timers.reset(); t.mock.timers.enable({ apis: ['setTimeout'] });
  h.advance(300); h.context({ user_id: 'player', rings: 999, level: 9 });
  const restored = make(); restored.foreground(); restored.retry();
  t.after(() => restored.dispose());
  assert.equal(restored.id, 'session-2'); assert.equal(restored.number, 2);
  assert.deepEqual(published, ['session-1', 'session-2']);
  const rows = [...h.delivered.values()];
  assert.deepEqual(rows.map(event => event.name), ['session_start', 'session_end', 'session_start']);
  assert.equal(rows[1].params.session_id, 'session-1'); assert.equal(rows[1].params.session_duration_sec, 8);
  assert.equal(rows[1].time, endedAt); assert.equal(rows[1].params.rings, 60);
  assert.equal(rows[2].params.session_id, 'session-2'); assert.equal(rows[2].params.rings, 999);
});

test('legacy session journals retain their count and pending records', () => {
  const h = eventHarness(), storage = new MemoryStorage();
  const old = h.events.capture('session_end', { session_id: 'legacy', session_number: 7,
    ended_at: h.now(), session_duration_sec: 10, end_number: 1 }, 'session-end:legacy');
  storage.setItem('sessions', JSON.stringify({ count: 7, pending: [old] }));
  const sessions = new AnalyticsSessions(h.events, storage, 'sessions', () => 'session-8', h.now, silent.warn);
  sessions.foreground(); sessions.retry();
  assert.equal(sessions.number, 8);
  const rows = [...h.delivered.values()];
  assert.deepEqual(rows.map(event => event.name), ['session_end', 'session_start']);
  assert.deepEqual(rows[0], old); assert.equal(rows[1].params.session_number, 8);
  sessions.dispose();
});

test('session source storage must accept its record before transport delivery', () => {
  const h = eventHarness(), storage = new MemoryStorage(); storage.fail = true;
  const sessions = new AnalyticsSessions(h.events, storage, 'sessions', () => 'session', h.now, silent.warn);
  sessions.foreground();
  assert.equal(h.delivered.size, 0); assert.equal(storage.rows.size, 0);
  storage.fail = false; sessions.retry();
  assert.equal(h.delivered.size, 1);
  const firstWrite = JSON.parse(storage.writes[0].value);
  assert.equal(firstWrite.count, 1); assert.equal(firstWrite.pending.length, 1);
});

test('an unavailable external session consumer cannot block internal publication', () => {
  const h = eventHarness(), storage = new MemoryStorage();
  const sessions = new AnalyticsSessions(h.events, storage, 'sessions', () => 'session', h.now, silent.warn,
    () => { throw Error('external SDK unavailable'); });
  sessions.foreground();
  assert.equal(h.delivered.size, 1);
  assert.equal(JSON.parse(storage.getItem('sessions')!).pending.length, 0);
});

test('start publication waits for native facts while identity, time, wallet and progression are captured immediately', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const h = eventHarness(), storage = new MemoryStorage(), published: RecordedAnalyticsEvent[] = [];
  const started = h.now();
  let metadata: AnalyticsParams = {};
  const sessions = new AnalyticsSessions(h.events, storage, 'sessions', () => 'session-1', h.now, silent.warn,
    event => { published.push(event); }, { startPublicationDelayMs: 500, enrichStart: () => metadata });
  sessions.foreground(); sessions.foreground();
  assert.equal(sessions.id, 'session-1'); assert.equal(sessions.number, 1);
  assert.equal(JSON.parse(storage.getItem('sessions')!).pending.length, 1);
  assert.equal(h.delivered.size, 0); assert.equal(published.length, 0);
  h.advance(.2);
  h.context({ rings: 999, level: 7, session_id: 'wrong-session', gameplay_time: 100 });
  metadata = { geo: 'AM', device_model: 'Pixel 9', build_id: 'live-bundle', rings: 999, level: 7,
    gameplay_time: 100, session_id: 'wrong-session' };
  assert.ok(sessions.notificationOpened('remote'));
  sessions.retry(); t.mock.timers.tick(499);
  assert.equal(h.delivered.size, 0);
  h.advance(.3); t.mock.timers.tick(1);
  const event = [...h.delivered.values()][0];
  assert.equal(event.time, started);
  assert.equal(event.params.session_id, 'session-1');
  assert.equal(event.params.rings, 60); assert.equal(event.params.level, 2);
  assert.equal(event.params.gameplay_time, undefined);
  assert.equal(event.params.geo, 'AM'); assert.equal(event.params.device_model, 'Pixel 9');
  assert.equal(event.params.build_id, 'live-bundle');
  assert.equal(event.params.entry_point, 'notification'); assert.equal(event.params.entry_notification_kind, 'remote');
  assert.equal(published.length, 1);
  assert.equal(sessions.notificationOpened('local'), false);
  sessions.retry(); sessions.dispose(); t.mock.timers.tick(500);
  assert.equal(published.length, 1); assert.equal(h.delivered.size, 1);
});

test('backgrounding during metadata publication keeps short returns in the same session', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const h = eventHarness(), storage = new MemoryStorage(), published: string[] = [];
  let ids = 0;
  const sessions = new AnalyticsSessions(h.events, storage, 'sessions', () => 'session-' + ++ids, h.now, silent.warn,
    event => { published.push(String(event.params.session_id)); }, { startPublicationDelayMs: 500 });
  sessions.foreground(); h.advance(.1); t.mock.timers.tick(100);
  sessions.background(); sessions.background();
  assert.deepEqual([...h.delivered.values()].map(event => event.name), ['session_start']);
  sessions.foreground();
  assert.equal(sessions.id, 'session-1'); assert.equal(sessions.number, 1);
  assert.deepEqual(published, ['session-1']);
  h.advance(.5); t.mock.timers.tick(500);
  assert.deepEqual(published, ['session-1']);
  assert.deepEqual([...h.delivered.values()].map(event => event.params.session_id), ['session-1']);
  sessions.background(); h.advance(300); sessions.foreground();
  assert.equal(sessions.id, 'session-2'); assert.equal(sessions.number, 2);
  assert.deepEqual([...h.delivered.values()].map(event => event.name), ['session_start', 'session_end']);
  h.advance(.5); t.mock.timers.tick(500);
  assert.deepEqual(published, ['session-1', 'session-2']);
  assert.deepEqual([...h.delivered.values()].map(event => event.params.session_id), ['session-1', 'session-1', 'session-2']);
  sessions.dispose(); t.mock.timers.tick(500);
  assert.deepEqual(published, ['session-1', 'session-2']);
});

test('session grace reaches serialized transport without duplicate starts or premature ends', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const storage = new MemoryStorage(), sent: RecordedAnalyticsEvent[] = [], externalStarts: string[] = [];
  const config = { ...readAnalyticsConfig({ VITE_ANALYTICS_ENABLED: 'true', VITE_ANALYTICS_BASE_URL: 'https://analytics.test',
    VITE_ANALYTICS_CLIENT_SECRET: 'test-key', VITE_ANALYTICS_ENV: 'test' }), flushThreshold: 99, maxBatchSize: 99 };
  let now = 1000, ids = 0;
  const data = player();
  const analytics = new RockbiteAnalytics(config, { storage, logger: silent, now: () => now, createId: () => 'id-' + ++ids,
    baseParams: { platform: 'web', build_id: 'test-build' }, fetch: async (url, init) => {
      if (String(url).endsWith('/token')) return Response.json({ token: 'token' });
      sent.push(...JSON.parse(String(init?.body)).events);
      return Response.json({ failedEvents: [] });
    } });
  analytics.identify('player');
  const sessions = new AnalyticsSessions(analytics, storage, 'sessions', () => 'session-' + ++ids, () => now, silent.warn,
    event => { externalStarts.push(String(event.params.session_id)); });
  analytics.setContextProvider(() => ({ ...gameContext(data),
    ...(sessions.contextId ? { session_id: sessions.contextId, session_number: sessions.number } : {}) }));
  t.after(() => { sessions.dispose(); analytics.dispose(); });
  assert.equal(analytics.capture('purchase_intent').params.session_id, analytics.sessionId);
  sessions.foreground();
  const firstId = sessions.id;
  now += 10000; sessions.background(); await analytics.flush();
  const backgroundOutcome = analytics.capture('purchase_intent');
  assert.equal(sessions.id, ''); assert.equal(sessions.contextId, firstId);
  assert.equal(backgroundOutcome.params.session_id, firstId); assert.equal(backgroundOutcome.params.session_number, 1);
  assert.deepEqual(sent.map(event => event.name), ['session_start']);
  now += 299999; sessions.foreground(); await analytics.flush();
  assert.equal(sessions.id, firstId); assert.equal(sent.length, 1); assert.deepEqual(externalStarts, [firstId]);
  now += 2000; data.wallet.rings.set(25); data.data.levelIndex = 2; sessions.background();
  const endedAt = now;
  now += 300000; sessions.retry();
  const endedOutcome = analytics.capture('purchase_intent');
  assert.equal(endedOutcome.params.session_id, firstId); assert.equal(endedOutcome.params.session_number, 1);
  data.wallet.rings.set(999); data.data.location = 1; data.data.levelIndex = 1; sessions.foreground(); await analytics.flush();
  assert.deepEqual(sent.map(event => event.name), ['session_start', 'session_end', 'session_start']);
  const end = sent[1];
  assert.equal(end.time, endedAt); assert.equal(end.params.ended_at, endedAt);
  assert.equal(end.params.session_id, firstId); assert.equal(end.params.session_number, 1);
  assert.equal(end.params.session_duration_sec, 12); assert.equal(end.params.end_number, 1);
  assert.equal(end.params.rings, 25); assert.equal(end.params.level, 3);
  assert.deepEqual(JSON.parse(String(end.params.balance)), { rings: '25', gems: '2' });
  assert.equal(end.params.user_id, 'player');
  assert.equal('analytics_schema_version' in end.params, false); assert.equal('asset_build_id' in end.params, false);
  assert.equal(sent[2].params.session_number, 2); assert.equal(sent[2].params.rings, 999);
  const nextOutcome = analytics.capture('purchase_intent');
  assert.notEqual(nextOutcome.params.session_id, firstId);
  assert.equal(nextOutcome.params.session_id, sessions.id); assert.equal(nextOutcome.params.session_number, 2);
  assert.deepEqual(externalStarts, [firstId, sessions.id]);
});

test('restart recovers an unpublished start without applying the next launch metadata or wallet', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const h = eventHarness(), storage = new MemoryStorage();
  h.context({ rings: 12, level: 1, build_id: 'old-build' });
  const previous = new AnalyticsSessions(h.events, storage, 'sessions', () => 'old-session', h.now, silent.warn,
    undefined, { startPublicationDelayMs: 500, enrichStart: () => ({ build_id: 'old-native' }) });
  previous.foreground();
  const original = JSON.parse(storage.getItem('sessions')!).pending[0];
  t.mock.timers.reset(); // Process death removes timers but leaves the durable pending intent.
  t.mock.timers.enable({ apis: ['setTimeout'] });
  h.advance(1); h.context({ rings: 99, level: 4, build_id: 'new-build' });
  const recovered: string[] = [];
  const next = new AnalyticsSessions(h.events, storage, 'sessions', () => 'new-session', h.now, silent.warn,
    event => { recovered.push(String(event.params.session_id)); },
    { startPublicationDelayMs: 500, enrichStart: () => ({ geo: 'DE', build_id: 'new-native' }) });
  next.foreground();
  assert.deepEqual([...h.delivered.values()], [original]);
  assert.deepEqual(recovered, ['old-session']);
  next.dispose();
  const current = [...h.delivered.values()][1];
  assert.equal(current.params.build_id, 'new-native'); assert.equal(current.params.rings, 99);
  assert.equal(current.params.geo, 'DE');
  assert.deepEqual(recovered, ['old-session', 'new-session']);
});

test('active minutes accumulate across sessions/relaunch and thresholds emit once per day', () => {
  const h = eventHarness(), storage = new MemoryStorage();
  const make = () => new GameAnalyticsActiveTime(silent, 'game', () => 'player', h.events, storage);
  let clock = make();
  play(clock, h, 40); clock.flush();
  h.advance(600); clock = make(); play(clock, h, 20);
  assert.equal(h.delivered.size, 1);
  assert.equal([...h.delivered.values()][0].params.minute, 1);
  assert.equal(clock.totalMinutes(h.now()), 1);
  play(clock, h, 1740); clock.flush();
  assert.deepEqual([...h.delivered.values()].map(event => event.params.minute), [1, 3, 5, 10, 30]);
  clock = make(); play(clock, h, 60);
  assert.equal(h.delivered.size, 5);
  assert.equal(clock.totalMinutes(h.now()), 31);
});

test('a frame crossing local midnight splits days without resetting cumulative gameplay', () => {
  const h = eventHarness(), storage = new MemoryStorage();
  h.time(new Date(2026, 10, 24, 23, 59).getTime());
  const clock = new GameAnalyticsActiveTime(silent, 'game', () => 'player', h.events, storage);
  play(clock, h, 59); clock.update(2, h.advance(2)); play(clock, h, 59);
  const events = [...h.delivered.values()];
  assert.deepEqual(events.map(event => event.params.minute), [1, 1]);
  assert.deepEqual(events.map(event => event.params.gameplay_time), [1, 2]);
  assert.equal(clock.totalMinutes(h.now()), 2);
  assert.equal(events[0].time, new Date(2026, 10, 25).getTime() - 1);
  assert.equal(new Date(events[0].time).getDate(), 24);
  assert.notEqual(events[0].eventClientId, events[1].eventClientId);
});

test('returning to a previously reported local day does not emit its milestones again', () => {
  const h = eventHarness(), storage = new MemoryStorage();
  const clock = new GameAnalyticsActiveTime(silent, 'game', () => 'player', h.events, storage);
  play(clock, h, 60);
  h.time(new Date(2026, 10, 25, 12).getTime()); play(clock, h, 60);
  h.time(new Date(2026, 10, 24, 18).getTime()); play(clock, h, 60);
  assert.deepEqual([...h.delivered.values()].map(event => event.params.minute), [1, 1]);
  assert.equal(clock.totalMinutes(h.now()), 3);
});

test('timezone changes can revisit a calendar day without repeating its threshold', () => {
  const previousZone = process.env.TZ;
  try {
    process.env.TZ = 'UTC';
    const h = eventHarness(), storage = new MemoryStorage();
    h.time(Date.UTC(2026, 10, 25, 0, 30));
    const clock = new GameAnalyticsActiveTime(silent, 'game', () => 'player', h.events, storage);
    play(clock, h, 60);
    process.env.TZ = 'Pacific/Honolulu'; play(clock, h, 60);
    process.env.TZ = 'UTC'; play(clock, h, 60);
    assert.deepEqual([...h.delivered.values()].map(event => event.params.minute), [1, 1]);
    assert.equal(clock.totalMinutes(h.now()), 3);
  } finally {
    if (previousZone === undefined) delete process.env.TZ;
    else process.env.TZ = previousZone;
  }
});

test('active threshold markers and source records persist together and retain capture context when the queue is full', () => {
  const h = eventHarness(), storage = new MemoryStorage(); h.block(true);
  const make = () => new GameAnalyticsActiveTime(silent, 'game', () => 'player', h.events, storage);
  const clock = make(); play(clock, h, 60);
  const saved = JSON.parse(storage.getItem('game:active:player')!);
  assert.equal(saved.pending.length, 1);
  assert.deepEqual(Object.values(saved.days).map((day: any) => day.reached), [[1]]);
  const original = structuredClone(saved.pending[0]);
  h.context({ user_id: 'player', rings: 500, level: 9, session_id: 'later' }); h.block(false);
  const restored = make(); restored.totalMinutes(h.now()); restored.flush(); restored.flush();
  assert.deepEqual([...h.delivered.values()], [original]);
  assert.equal(JSON.parse(storage.getItem('game:active:player')!).pending.length, 0);
});

test('a failed active-time save cannot acknowledge its milestone; retry commits marker and event atomically', () => {
  const h = eventHarness(), storage = new MemoryStorage();
  const clock = new GameAnalyticsActiveTime(silent, 'game', () => 'player', h.events, storage);
  play(clock, h, 55); storage.fail = true; play(clock, h, 5);
  assert.equal(h.delivered.size, 0);
  assert.equal(JSON.parse(storage.getItem('game:active:player')!).pending.length, 0);
  storage.fail = false; clock.flush();
  assert.equal(h.delivered.size, 1);
  const writes = storage.writes.map(row => JSON.parse(row.value));
  const grant = writes.find(row => row.pending.length === 1);
  assert.ok(grant); assert.deepEqual(Object.values(grant.days).map((day: any) => day.reached), [[1]]);
});

test('old active-time saves baseline historical thresholds and suspended frames never count their full wall gap', () => {
  const h = eventHarness(), storage = new MemoryStorage();
  const date = new Date(h.now());
  const dayKey = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  storage.setItem('game:active:player', JSON.stringify({ schemaVersion: 1, dayKey, activeSeconds: 300,
    reachedMinutes: [1], totalActiveSeconds: 1200 }));
  const clock = new GameAnalyticsActiveTime(silent, 'game', () => 'player', h.events, storage);
  clock.update(3600, h.advance(3600));
  assert.equal(h.delivered.size, 0);
  assert.equal(clock.totalMinutes(h.now()), 1205 / 60);
  play(clock, h, 295);
  assert.deepEqual([...h.delivered.values()].map(event => event.params.minute), [10]);
});
