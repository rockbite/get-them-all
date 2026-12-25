import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';
import { readConfig } from '../src/config';
import { createContext } from '../src/context';
import { buildApp } from '../src/app';
import { exactSql, partialSql, profileSql, searchNames } from '../src/admin/playerLookup';
import { signInWithGoogle, testClientId } from '../test/googleOperator';

const config = readConfig(process.env);
const database = new URL(config.databaseUrl);
if (config.env !== 'local' || database.hostname !== '127.0.0.1' || database.pathname !== '/et4801'
    || new URL(config.redisUrl).hostname !== '127.0.0.1') throw Error('Use the isolated local et4801 fixture');

const ctx = await createContext({ ...config, googleClientId: testClientId });
ctx.log.level = 'silent';
const app = buildApp(ctx);
const cookies: Record<string, string> = {};
const accounts: { playerId: string; authorization: string; revision: number }[] = [];
const headers = {
  'x-game-client-id': config.gameClientId, 'x-client-version': '0.1.3', 'x-client-platform': 'web',
};

async function verifyFixture() {
  const search = (term: string, cursor = '') => searchNames(ctx.db, term, cursor);
  const first = await search('LuNa');
  assert.deepEqual(first.players.slice(0, 2).map(p => p.name), ['Luna', 'Luna']);
  assert.equal(first.players.length, 25);
  const ids = first.players.map(p => p.id);
  let cursor = first.next;
  while (cursor) {
    const page = await search('LuNa', cursor);
    ids.push(...page.players.map(p => p.id));
    assert.ok(ids.length <= 59);
    cursor = page.next;
  }
  assert.equal(new Set(ids).size, 59);
  const middle = await search('LuNa', first.next);
  const last = await search('LuNa', middle.next);
  assert.deepEqual([first.pages, middle.pages, last.pages], [
    { current: 1, total: 3 }, { current: 2, total: 3 }, { current: 3, total: 3 },
  ]);
  assert.ok(last.previous && middle.previous);
  assert.deepEqual(await search('LuNa', last.previous), middle);
  assert.deepEqual(await search('LuNa', middle.previous), first);
  const exact = await search('Brave Otter');
  const exactNext = await search('Brave Otter', exact.next);
  assert.deepEqual(exactNext.pages, { current: 2, total: 400 });
  assert.ok(exactNext.previous);
  assert.deepEqual(await search('Brave Otter', exactNext.previous), exact);
  assert.deepEqual((await search('iver_')).players.map(p => p.former), ['River_Fox']);
  assert.equal((await search('Li')).players[0].name, 'Li');
  for (const term of ['Lu', 'River%', 'fictional4801', 'Vanished4801']) {
    assert.deepEqual((await search(term)).players, []);
  }
  assert.match((await search('sky')).message!, /Too many/);
  const concurrent = await Promise.all([search('Luna'), search('River'), search('Li')]);
  assert.match(concurrent[2].message!, /Two searches/);
}

async function plans() {
  const cases: [string, string, string[]][] = [
    ['Player ID', profileSql, ['p-qa0000001']],
    ['Exact current', exactSql(), ['Luna', '']],
    ['Exact former', exactSql(), ['River_Fox', '']],
    ['Partial current', partialSql(), ['%una%', '', 'una']],
    ['Partial former', partialSql(), ['%iver!_%', '', 'iver_']],
  ];
  for (const [label, sql, args] of cases) {
    if (process.argv[3] === '--sql') {
      // Only the fixed, fictional literals above are substituted for the psql handout.
      console.log('-- ' + label + '\nEXPLAIN ' + sql.replace(/\$(\d+)/g, (_, i) => "'" + args[Number(i) - 1] + "'") + ';\n');
      continue;
    }
    const plan = await ctx.db.query('EXPLAIN ' + sql, args);
    console.log('\n' + label + ' — ' + args[0]);
    console.log(plan.rows.map(row => row['QUERY PLAN']).join('\n'));
  }
}

async function setup() {
  assert.equal((await signInWithGoogle(app, cookies, ctx.clock.now())).statusCode, 303);
  for (let i = 0; i < 12; i++) {
    const res = await app.inject({ method: 'POST', url: '/v1/players', headers,
      remoteAddress: '127.0.0.' + (i + 2), payload: { installationId: randomUUID() } });
    assert.equal(res.statusCode, 201);
    const { playerId, secret } = res.json();
    accounts.push({ playerId, authorization: 'Bearer ' + playerId + '.' + secret, revision: 0 });
  }
}

async function gameplay(i: number) {
  const account = accounts[i % accounts.length];
  const save = i % 5 === 0;
  const res = await app.inject({
    method: save ? 'PUT' : 'GET', url: save ? '/v1/account/backup' : i % 2 ? '/v1/calendar' : '/v1/account',
    headers: { ...headers, authorization: account.authorization },
    ...(save ? { payload: { playerId: account.playerId, revision: account.revision, snapshot: {
      version: 1, profile: { name: 'A Player', avatar: 'pilot' },
      campaign: { version: 3, run: {}, location: 2, levelIndex: 1, rings: '5e120' }, events: [],
    } } } : {}),
  });
  assert.equal(res.statusCode, 200);
  if (save) account.revision++;
}

const terms = ['Luna', 'iver_', 'Li', 'abc', '000', 'Sailor', 'Brave Otter', 'River_Fox'];
async function lookup(i: number) {
  const res = await app.inject({ url: '/admin/players?q=' + encodeURIComponent(terms[i % terms.length]), cookies });
  assert.equal(res.statusCode, 200);
  assert.match(res.body, /class="player-results"/);
}

function report(label: string, times: number[]) {
  times.sort((a, b) => a - b);
  const percentile = (p: number) => times[Math.ceil(p * times.length) - 1].toFixed(2);
  console.log(label, times.length, 'p50', percentile(.5), 'p95', percentile(.95), 'max', percentile(1), 'ms');
}

async function phase(enabled: boolean) {
  ctx.config.nicknameSearch = enabled;
  const reads: number[] = [], calendars: number[] = [], writes: number[] = [], searches: number[] = [];
  async function lane(count: number, interval: number, search: boolean) {
    const start = performance.now();
    for (let i = 0; i < count; i++) {
      await wait(Math.max(0, start + i * interval - performance.now()));
      const before = performance.now();
      if (search) await lookup(i);
      else await gameplay(i);
      const samples = search ? searches : i % 5 === 0 ? writes : i % 2 ? calendars : reads;
      samples.push(performance.now() - before);
    }
  }
  console.log(enabled ? 'Search on' : 'Search off');
  await Promise.all([lane(600, 20, false), enabled && lane(120, 100, true)]);
  report('Account', reads);
  report('Calendar', calendars);
  report('Backup', writes);
  if (enabled) report('Search', searches);
}

try {
  if (process.argv[2] === 'plans') await plans();
  else {
    await verifyFixture();
    await setup();
    ctx.config.nicknameSearch = true;
    for (let i = 0; i < 48; i++) await Promise.all([gameplay(i), lookup(i)]);
    await phase(false);
    await phase(true);
  }
} finally {
  await app.close();
  if (accounts.length) await ctx.db.query('DELETE FROM players WHERE id=ANY($1::text[])', [accounts.map(a => a.playerId)]);
  await ctx.close();
}
