import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseScore,
  compareScores,
  parseJoinResponse,
  parseScoreResponse,
  parseStandingsResponse,
} from '../../src/lte/contract/competition';
import { defaultProfile, selectableAvatars } from '../../src/lte/contract/publicProfile';
import { compareStanding } from '../../backend/src/competition/ordering';
import { rankTravel, rememberStanding } from '../../src/lte/competition/standingMotion';
import { standingsLines } from '../../src/lte/competition/standingsLines';
import { ScoreReporter, type LiveScore } from '../../src/lte/competition/ScoreReporter';

test('canonical scores match exact integer order over the entire wire range', () => {
  for (const bad of [null, 12, 3n, '', '00', '01', '-1', ' 1', '1\n', '1.0', '1e72', '9'.repeat(201)])
    assert.throws(() => parseScore(bad));
  let state = 15;
  const next = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state;
  };
  const digits = () =>
    Array.from({ length: 1 + (next() % 200) }, (_, i) => String(i ? next() % 10 : 1 + (next() % 9))).join('');
  for (let i = 0; i < 10000; i++) {
    const a = parseScore(digits()),
      b = parseScore(digits());
    assert.equal(Math.sign(compareScores(a, b)), BigInt(a) < BigInt(b) ? -1 : BigInt(a) > BigInt(b) ? 1 : 0);
  }
  const lower = { playerId: 'a', score: String(10n ** 72n + 15n), scoreRevision: 1 };
  const higher = { playerId: 'b', score: String(10n ** 72n + 16n), scoreRevision: 2 };
  assert.ok(compareStanding(lower, higher) > 0);
  assert.ok(compareStanding({ ...lower, score: higher.score }, higher) < 0);
});
test('default profiles are stable for an installation before registration', () => {
  const profile = defaultProfile('7c944281-6e47-4183-8e60-a8f07ca6aa80');
  assert.deepEqual(defaultProfile('7c944281-6e47-4183-8e60-a8f07ca6aa80'), profile);
  assert.equal(profile.introduced, false);
  assert.match(profile.name, /^[A-Za-z]+ [A-Za-z]+$/);
  assert.ok(selectableAvatars.some(id => id === profile.avatar));
});
const date = '2026-12-04T10:00:00.000Z';
const base = { occurrenceId: 'occ-0001', bucketId: 'occ-0001/b-0001', serverTime: date };
const member = { score: '12', place: 1, avatarSeed: 10, displayName: 'Lucky Otter', slot: 3 };
function response(score: string) {
  return {
    ...base,
    result: 'accepted',
    score,
    place: 1,
    bucketSize: 3,
    scoreAcceptedAt: date,
    vestedAwards: [],
  };
}
test('rank travel displaces only crossed rows, including uneven prize tiers and gaps', () => {
  const rows = [{ place: 1, y: 0, height: 120 }, { place: 2, y: 120, height: 80 },
    { place: 3, y: 200, height: 90 }, { place: 51, y: 314, height: 75 }];
  assert.deepEqual([...rankTravel(rows, rows[0], 3)], [[2, 0], [3, 80], [1, 170]]);
  assert.deepEqual([...rankTravel(rows, rows[2], 1)], [[1, 90], [2, 210], [3, 0]]);
  assert.deepEqual([...rankTravel(rows, rows[0], 51)], [[2, 0], [3, 80], [51, 194], [1, 269]]);
  assert.deepEqual([...rankTravel(rows, rows[3], 51)], [[51, 314]]);
});

test('rank memory compares only two views of the same event member', () => {
  let value: string | null = 'invalid';
  const storage = { getItem: () => value, setItem: (_: string, next: string) => { value = next; } };
  const data = { ...base, self: { ...member, place: 19 }, capacity: 200 };
  assert.equal(rememberStanding(storage, data), 19);
  data.self.place = 4;
  assert.equal(rememberStanding(storage, data), 19);
  assert.equal(rememberStanding(storage, data), 4);
  data.bucketId = 'other-bucket';
  data.self.place = 7;
  assert.equal(rememberStanding(storage, data), 7);
  data.self.slot++;
  data.self.place = 9;
  assert.equal(rememberStanding(storage, data), 9);
  data.occurrenceId = 'next-event';
  data.self.place = 1;
  assert.equal(rememberStanding(storage, data), 1);
});
test('wire views parse and standings identify skipped places', () => {
  const join = {
    ...base,
    ...member,
    created: true,
    joinedAt: date,
    endsAt: date,
    bucketSize: 3,
    capacity: 200,
  };
  assert.deepEqual(parseJoinResponse(join), join);
  assert.deepEqual(parseScoreResponse(response('42')), response('42'));
  const model = {
    ...base,
    phase: 'final',
    revision: 45,
    bucketSize: 3,
    capacity: 200,
    endsAt: date,
    self: { ...member, scoreAcceptedAt: date },
    entries: [
      { ...member, self: true },
      { ...member, place: 3, slot: 1, self: false },
    ],
  };
  const parsed = parseStandingsResponse(model);
  assert.deepEqual(parsed, model);
  assert.deepEqual(
    standingsLines(parsed.entries).map((r) => r.kind),
    ['row', 'gap', 'row']
  );
});
test('one request runs at a time and a captured Home score completes after leaving', async () => {
  let live: LiveScore | null = {
    occurrenceId: 'occ-0001',
    endsAtMs: 1e12,
    score: '3',
    stageThresholds: ['10'],
  };
  const scores: string[] = [],
    accepted: string[] = [];
  const resolvers: Array<() => void> = [];
  const reporter = new ScoreReporter({
    serverNow: () => 0,
    current: () => live,
    onClosed: () => {},
    onVestedAwards: () => {},
    onAccepted: (s) => accepted.push(s),
    http: {
      request: async <T>(_m: string, _p: string, body?: unknown) => {
        const { score } = body as { score: string };
        scores.push(score);
        await new Promise<void>((resolve) => resolvers.push(resolve));
        return response(score) as T;
      },
    },
  });
  try {
    reporter.notify('entered');
    live = { ...live, score: '5' };
    reporter.notify('credited');
    live = { ...live, score: '17' };
    const flushed = reporter.flush();
    reporter.notify('home');
    live = null;
    assert.deepEqual(scores, ['3']);
    resolvers.shift()!();
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(scores, ['3', '17']);
    resolvers.shift()!();
    await flushed;
    assert.deepEqual(accepted, ['3', '17']);
  } finally {
    reporter.dispose();
  }
});

test('routine, stage and both end markers use the server clock', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  let now = 0,
    score = '1';
  const scores: string[] = [];
  const reporter = new ScoreReporter({
    serverNow: () => now,
    current: () => ({ occurrenceId: 'occ-0001', endsAtMs: 120000, score, stageThresholds: ['10'] }),
    onClosed: () => {},
    onVestedAwards: () => {},
    onAccepted: () => {},
    http: {
      request: async <T>(_m: string, _p: string, body?: unknown) => {
        const { score } = body as { score: string };
        scores.push(score);
        return response(score) as T;
      },
    },
  });
  const advance = async (to: number) => {
    now = to;
    t.mock.timers.tick(1000);
    await new Promise((resolve) => setImmediate(resolve));
  };
  try {
    await reporter.flush();
    await new Promise((resolve) => setImmediate(resolve));
    score = '5';
    await advance(29000);
    assert.deepEqual(scores, ['1']);
    await advance(30000);
    assert.deepEqual(scores, ['1', '5']);
    score = '12';
    await advance(31000);
    assert.deepEqual(scores, ['1', '5', '12']);
    score = '13';
    await advance(60000);
    score = '14';
    await advance(110000);
    assert.deepEqual(scores, ['1', '5', '12', '13', '14']);
    reporter.notify('backgrounded');
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(scores.length, 5);
  } finally {
    reporter.dispose();
  }
});

test('network and rate-limit retries retain Home score and stop on closure', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  let now = 0,
    live: LiveScore | null = { occurrenceId: 'occ-0001', endsAtMs: 1e12, score: '42', stageThresholds: [] };
  let requests = 0,
    closed = 0;
  const errors = [
    new Error('offline'),
    Object.assign(new Error(), { status: 429, retryAfter: 7 }),
    Object.assign(new Error(), { status: 409, code: 'occurrence_closed' }),
  ];
  const reporter = new ScoreReporter({
    serverNow: () => now,
    current: () => live,
    onClosed: () => {
      closed++;
    },
    onVestedAwards: () => {},
    onAccepted: () => {},
    http: {
      request: async <T>() => {
        throw errors[requests++] as T;
      },
    },
  });
  const advance = async (to: number) => {
    now = to;
    t.mock.timers.tick(1000);
    await new Promise((resolve) => setImmediate(resolve));
  };
  try {
    await assert.rejects(reporter.flush(), /offline/);
    live = null;
    await advance(1999);
    assert.equal(requests, 1);
    await advance(2000);
    assert.equal(requests, 2);
    await advance(8999);
    assert.equal(requests, 2);
    await advance(9000);
    assert.equal(requests, 3);
    assert.equal(closed, 1);
    await advance(13000);
    assert.equal(requests, 3);
  } finally {
    reporter.dispose();
  }
});

test('lost membership rejoins once, then accepts the higher server score from an unchanged result', async () => {
  const calls: string[] = [],
    accepted: string[] = [];
  const reporter = new ScoreReporter({
    serverNow: () => 0,
    current: () => ({ occurrenceId: 'occ-0001', endsAtMs: 1e12, score: '5', stageThresholds: [] }),
    onClosed: () => {},
    onVestedAwards: () => {},
    onAccepted: (s) => accepted.push(s),
    http: {
      request: async <T>(m: string, p: string) => {
        calls.push(m + ' ' + p);
        if (calls.length === 1) throw Object.assign(new Error(), { status: 409, code: 'not_joined' });
        if (m === 'POST')
          return {
            ...base,
            ...member,
            created: false,
            joinedAt: date,
            endsAt: date,
            bucketSize: 3,
            capacity: 200,
          } as T;
        return { ...response('99'), result: 'unchanged' } as T;
      },
    },
  });
  try {
    await reporter.flush();
    assert.deepEqual(
      calls.map((c) => c.split(' ')[0]),
      ['PUT', 'POST', 'PUT']
    );
    assert.deepEqual(accepted, ['99']);
  } finally {
    reporter.dispose();
  }
});

test('continuous income during slow requests coalesces behind the routine deadline', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  let now = 0, score = '1';
  const sent: { score: string; at: number }[] = [];
  const finish: (() => void)[] = [];
  const reporter = new ScoreReporter({
    serverNow: () => now,
    current: () => ({ occurrenceId: 'occ-0001', endsAtMs: 1e12, score, stageThresholds: [] }),
    onClosed: () => {}, onAccepted: () => {}, onVestedAwards: () => {},
    http: { request: async <T>(_method: string, _path: string, body?: unknown) => {
      const value = (body as { score: string }).score;
      sent.push({ score: value, at: now });
      await new Promise<void>(resolve => finish.push(resolve));
      return response(value) as T;
    } },
  });
  const tick = async (time: number, value: string) => {
    now = time;
    score = value;
    t.mock.timers.tick(1000);
    await new Promise(resolve => setImmediate(resolve));
  };
  try {
    reporter.notify('entered');
    for (const [time, value] of [[1000, '2'], [2000, '3'], [3000, '4']] as const) {
      await tick(time, value);
      reporter.notify('credited');
    }
    finish.shift()!();
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(sent, [{ score: '1', at: 0 }]);
    await tick(32999, '5');
    assert.equal(sent.length, 1);
    await tick(33000, '6');
    assert.deepEqual(sent.at(-1), { score: '6', at: 33000 });
    await tick(34000, '7');
    finish.shift()!();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(sent.length, 2);
    await tick(63999, '8');
    assert.equal(sent.length, 2);
    await tick(64000, '9');
    assert.deepEqual(sent.at(-1), { score: '9', at: 64000 });
    finish.shift()!();
    await new Promise(resolve => setImmediate(resolve));
  } finally { reporter.dispose(); }
});

test('duplicate flushes share an in-flight score and urgent changes honor Retry-After', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  let now = 0, score = '1', attempt = 0;
  const scores: string[] = [];
  let finish!: () => void;
  const limited = Object.assign(new Error('limited'), { status: 429, retryAfter: 7 });
  const reporter = new ScoreReporter({
    serverNow: () => now,
    current: () => ({ occurrenceId: 'occ-0001', endsAtMs: 1e12, score, stageThresholds: ['10'] }),
    onClosed: () => {}, onAccepted: () => {}, onVestedAwards: () => {},
    http: { request: async <T>(_method: string, _path: string, body?: unknown) => {
      const value = (body as { score: string }).score;
      scores.push(value);
      if (++attempt === 1) {
        await new Promise<void>(resolve => { finish = resolve; });
        throw limited;
      }
      return response(value) as T;
    } },
  });
  try {
    const first = assert.rejects(reporter.flush(), /limited/);
    const duplicate = assert.rejects(reporter.flush(), /limited/);
    reporter.notify('home');
    finish();
    await Promise.all([first, duplicate]);
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(scores, ['1']);
    now = 1000;
    score = '11'; // A milestone and several explicit flushes still cannot bypass the server deadline.
    reporter.notify('backgrounded');
    const flush = reporter.flush();
    const again = reporter.flush();
    now = 6999;
    t.mock.timers.tick(1000);
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(scores, ['1']);
    now = 7000;
    t.mock.timers.tick(1000);
    await Promise.all([flush, again]);
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(scores, ['1', '11']);
    // A subsequent explicit flush must also settle after the coalesced waiters resolve.
    await reporter.flush();
    assert.deepEqual(scores, ['1', '11']);
  } finally { reporter.dispose(); }
});

test('urgent score updates share a rolling budget across events and retain the latest pending score', async t => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  let now = 0, score = '1', occurrenceId = 'occ-0001';
  const sent: string[] = [];
  const reporter = new ScoreReporter({
    serverNow: () => now,
    current: () => ({ occurrenceId, score, endsAtMs: 1e12, stageThresholds: [] }),
    onClosed: () => {}, onAccepted: () => {}, onVestedAwards: () => {},
    http: { request: async <T>(_method: string, _path: string, body?: unknown) => {
      const { score } = body as { score: string };
      sent.push(score);
      return response(score) as T;
    } },
  });
  try {
    for (const value of ['1', '2', '3', '4']) {
      score = value;
      await reporter.flush();
    }
    // Repeated Stages opens for the accepted score settle even when the budget is full.
    await reporter.flush();
    occurrenceId = 'occ-0002';
    score = '5';
    const first = reporter.flush();
    score = '6';
    const latest = reporter.flush();
    now = 9999;
    t.mock.timers.tick(1000);
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(sent, ['1', '2', '3', '4']);
    now = 10_000;
    t.mock.timers.tick(1000);
    await Promise.all([first, latest]);
    assert.deepEqual(sent, ['1', '2', '3', '4', '6']);
  } finally { reporter.dispose(); }
});

test('a higher score acknowledged by the server also satisfies a waiting newer local score', async () => {
  let score = '1', requests = 0;
  let finish!: () => void;
  const reporter = new ScoreReporter({
    serverNow: () => 0,
    current: () => ({ occurrenceId: 'occ-0001', score, endsAtMs: 1e12, stageThresholds: [] }),
    onClosed: () => {}, onAccepted: () => {}, onVestedAwards: () => {},
    http: { request: async <T>() => {
      requests++;
      await new Promise<void>(resolve => { finish = resolve; });
      return response('10') as T;
    } },
  });
  try {
    const first = reporter.flush();
    score = '5';
    const next = reporter.flush();
    finish();
    await Promise.all([first, next]);
    assert.equal(requests, 1);
  } finally { reporter.dispose(); }
});

test('a rejoin after the fourth score PUT waits for budget and survives leaving the event', async t => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  let now = 0, score = '1', visible = true;
  const sent: string[] = [];
  const reporter = new ScoreReporter({
    serverNow: () => now,
    current: () => visible ? { occurrenceId: 'occ-0001', score, endsAtMs: 1e12, stageThresholds: [] } : null,
    onClosed: () => {}, onAccepted: () => {}, onVestedAwards: () => {},
    http: { request: async <T>(method: string, _path: string, body?: unknown) => {
      if (method === 'POST') {
        return { ...base, ...member, created: false, joinedAt: date, endsAt: date, bucketSize: 3, capacity: 200 } as T;
      }
      const { score } = body as { score: string };
      sent.push(score);
      if (sent.length === 4) throw Object.assign(new Error(), { status: 409, code: 'not_joined' });
      return response(score) as T;
    } },
  });
  try {
    for (const value of ['1', '2', '3']) {
      score = value;
      await reporter.flush();
    }
    score = '4';
    const retry = reporter.flush();
    await new Promise(resolve => setImmediate(resolve));
    score = '5';
    const latest = reporter.flush();
    visible = false;
    assert.deepEqual(sent, ['1', '2', '3', '4']);
    now = 10_000;
    t.mock.timers.tick(1000);
    await Promise.all([retry, latest]);
    assert.deepEqual(sent, ['1', '2', '3', '4', '5']);
  } finally { reporter.dispose(); }
});
