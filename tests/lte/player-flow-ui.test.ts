import test from 'node:test';
import assert from 'node:assert/strict';
import { BigNumber } from '../../src/game-data/BigNumber';
import type { Award } from '../../src/lte/contract/awards';
import { eventEntryState, rewardQueue } from '../../src/lte/eventEntry';
import { formatEventTime } from '../../src/lte/formatEventTime';
import { stageFraction } from '../../src/lte/stageFraction';
import type { CalendarResponse } from '../../src/lte/contract/calendar';
import type { Renderer } from 'pixi.js';
import type { EventContentLoader } from '../../src/lte/content/EventContentLoader';
import type { EventContent } from '../../src/lte/content/types';
import { EventPresentationContent } from '../../src/lte/EventPresentationContent';

const ref = { id: 'x', version: 1, sha256: 'b'.repeat(64), bytes: 1 };
const occ = {
  id: 'occ-0001',
  revision: 1,
  startsAt: '2026-12-04T10:00:00.000Z',
  endsAt: '2026-12-07T10:00:00.000Z',
  skin: ref,
  balance: ref,
  rewardPack: ref,
  minClientVersion: null,
};
const slot = { occurrence: occ, joined: false, eligibility: { eligible: true, reason: null } as const };
const calendar: CalendarResponse = {
  serverTime: occ.startsAt,
  refreshAfterSeconds: 60,
  active: null,
  next: slot,
  previous: null,
  awards: { outstanding: 0 },
};
const input = { unlocked: true, nowMs: Date.parse(occ.startsAt), calendar, hasSave: () => false, claimable: [] };

test('campaign details count accepted stages between prizes when the balance finishes loading', t => {
  const loader = { loadCard: () => new Promise(() => {}) } as unknown as EventContentLoader;
  const cards = new EventPresentationContent(loader, { canvas: new EventTarget() } as Renderer);
  t.after(() => cards.destroy());
  const card = cards.remember({ ...occ, heading: { name: 'Outbreak', description: 'Event' } });
  const stages = Array.from({ length: 15 }, (_, index) => ({
    stage: index + 1,
    threshold: '1' + '0'.repeat(74) + String(index + 1).padStart(2, '0'),
    items: index === 9 || index === 14 ? [{ kind: 'gems' as const, amount: '15' }] : [],
  }));
  const reached = (award = 10) => cards.details(occ.id, input.nowMs, award)?.stagesReached;
  cards.rememberScore(occ.id, stages[13].threshold);
  assert.equal(reached(), 10);
  card.content = { stages } as EventContent;
  assert.equal(reached(), 14);
  cards.rememberScore(occ.id, stages[12].threshold);
  assert.equal(reached(), 14);
  assert.equal(reached(15), 15);
  cards.rememberScore(occ.id, stages[14].threshold);
  assert.equal(reached(), 15);
});

test('entry follows server calendar boundaries, older prizes and unlock', () => {
  assert.equal(eventEntryState({ ...input, unlocked: false }).kind, 'hidden');
  assert.equal(eventEntryState({ ...input, calendar: null }).kind, 'hidden');
  assert.equal(eventEntryState({ ...input, nowMs: input.nowMs - 25 * 3600000 }).kind, 'hidden');
  assert.deepEqual(eventEntryState({ ...input, nowMs: input.nowMs - 18720000 }), {
    kind: 'upcoming',
    occurrence: occ,
    seconds: 18720,
  });
  assert.deepEqual(eventEntryState(input), { kind: 'upcoming', occurrence: occ, seconds: 0 });
  const active = { ...calendar, active: slot, next: null };
  const claims = [{ occurrenceId: 'occ-old', count: 2 }];
  assert.deepEqual(eventEntryState({ ...input, unlocked: false, calendar: active, claimable: claims }), {
    kind: 'results', occurrenceId: 'occ-old', unclaimed: 2, finalized: true,
  });
  assert.equal(eventEntryState({ ...input, unlocked: false, calendar: active }).kind, 'hidden');
  assert.deepEqual(eventEntryState({ ...input, calendar: active, claimable: claims, hasSave: () => true }), {
    kind: 'results', occurrenceId: 'occ-old', unclaimed: 2, finalized: true,
  });
  assert.deepEqual(eventEntryState({ ...input, calendar: active, claimable: [{ occurrenceId: occ.id, count: 2 }], hasSave: () => true }), {
    kind: 'active',
    occurrence: occ,
    seconds: 259200,
    joined: true,
    updateRequired: false,
  });
  assert.deepEqual(eventEntryState({ ...input, nowMs: Date.parse(occ.endsAt), calendar: active, claimable: claims }), {
    kind: 'results',
    occurrenceId: 'occ-old',
    unclaimed: 2,
    finalized: true,
  });
  assert.deepEqual(
    eventEntryState({ ...input, calendar: { ...calendar, previous: { occurrence: occ, finalized: false } } }),
    { kind: 'results', occurrenceId: occ.id, unclaimed: 0, finalized: false }
  );
});
test('cutoff, calculating and finalized without a prize keep participation separate from entitlement', () => {
  const next = { ...slot, occurrence: { ...occ, id: 'occ-0002' } };
  const atEnd = { ...input, nowMs: Date.parse(occ.endsAt), calendar: { ...calendar, active: { ...slot, joined: true } } };
  assert.deepEqual(eventEntryState(atEnd), { kind: 'results', occurrenceId: occ.id, unclaimed: 0, finalized: false });
  assert.notEqual(eventEntryState({ ...atEnd, calendar: { ...calendar, active: slot } }).kind, 'results');
  const rollover = { ...input, calendar: { ...calendar, active: next, previous: { occurrence: occ, finalized: false } } };
  assert.equal(eventEntryState(rollover).kind, 'results');
  rollover.calendar.previous.finalized = true;
  assert.equal(eventEntryState(rollover).kind, 'active');
  assert.equal(eventEntryState({ ...rollover, checkingAwards: true }).kind, 'results');
});

test('returning after five events handles cold start, partial delivery, retries, expiry and update-only prizes', () => {
  const events = Array.from({ length: 5 }, (_, i) => ({
    occurrenceId: 'occ-000' + (i + 1), id: 'award-' + i, expiresAt: new Date(1000 + i).toISOString(),
  }));
  const last = events[4];
  const rows = [
    { ...events[1], state: 'delivered' }, { ...events[2], state: 'vested' }, { ...last, state: 'vested' },
  ] as Award[];
  const states = (a: Award) => a.state === 'delivered' ? 'claimed' : a.id === last.id ? 'needs-update' : 'pending';
  assert.deepEqual(rewardQueue(events, [], states, 999).map(r => r.occurrenceId), events.map(a => a.occurrenceId));
  assert.deepEqual(rewardQueue([...events, { ...events[2], id: 'rank' }], rows, states, 1000), [
    { occurrenceId: events[2].occurrenceId, count: 2 }, { occurrenceId: events[3].occurrenceId, count: 1 },
  ]);
  assert.deepEqual(rewardQueue(events, rows, states, 1004), []);
});

test('stage rail spans huge thresholds and starts at zero', () => {
  const n = (s: string) => BigNumber.fromSaveString(s);
  assert.ok(Math.abs(stageFraction(n('1.2e36'), n('1e36'), n('1e45')) - 0.008798) < 0.00001);
  assert.equal(stageFraction(n('0'), undefined, n('1e4')), 0);
  assert.equal(stageFraction(n('1e2'), undefined, n('1e4')), 0.5);
  assert.equal(stageFraction(n('1e45'), n('1e45')), 1);
});
test('event countdown uses two units and a padded minute clock', () => {
  assert.deepEqual([259198, 18720, 754, 0].map(formatEventTime), ['2d 23h', '5h 12m', '12:34', '00:00']);
});
