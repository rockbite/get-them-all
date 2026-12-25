import assert from 'node:assert/strict';
import test from 'node:test';
import Fastify, { type HTTPMethods } from 'fastify';
import { access, checkAdminRoute } from '../src/admin/permissions';
import { signInWithGoogle, testClientId } from './googleOperator';
import { createHarness } from './harness';

test('dashboard registration rejects routes outside the protected scope, missing policies and public writes', async t => {
  const app = Fastify();
  t.after(() => app.close());
  app.addHook('onRoute', checkAdminRoute);
  const handler = async () => 'ok';
  assert.throws(() => app.get('/admin/outside', access('users.manage'), handler), /Missing dashboard authorization/);
  app.decorateRequest('adminSession', null);
  assert.throws(() => app.get('/admin/new', handler), /Missing dashboard authorization/);
  assert.throws(() => app.post('/admin/save', access('public'), handler), /Invalid dashboard permission/);
  assert.throws(() => app.post('/admin/save', access('config.read'), handler), /Invalid dashboard permission/);
  assert.throws(() => app.post('/admin/save', access('session.logout'), handler), /Invalid dashboard permission/);
});

test('Viewer can only read reports and settings, even with a valid form token on every registered write', async t => {
  const routes: { method: HTTPMethods; url: string }[] = [];
  // A role downgrade must also block operators on the player data allowlist.
  const h = await createHarness(undefined, {
    googleClientId: testClientId, playerDataOperators: ['tester@rockbitegames.com'], moderators: ['tester@rockbitegames.com'],
  }, ({ url, method }) => {
    if (url === '/admin' || url.startsWith('/admin/')) {
      for (const verb of [method].flat()) routes.push({ method: verb, url });
    }
  });
  t.after(h.close);
  const { app, ctx, clock } = h;
  const cookies: Record<string, string> = {};
  await signInWithGoogle(app, cookies, clock.now());
  const { rows: [session] } = await ctx.db.query(`UPDATE admin_sessions SET expires_at=created_at+interval '1 hour'
    RETURNING csrf_token AS csrf,expires_at`);
  await ctx.db.query("UPDATE admin_users SET role='viewer',last_seen_at=NULL");
  const { csrf } = session;
  const reads = new Set([
    '/admin/lte-analytics', '/admin/statistics', '/admin/remote-config', '/admin/experiments',
    '/admin/experiments/:id/results', '/admin/experiments/:id/results/live-progress',
    '/admin/experiments/legacy/:key/:id/results',
  ]);
  const denied = new Set<string>();
  for (const { method, url } of routes) {
    if (url === '/admin/login' || url === '/admin/auth/google' || url === '/admin/auth/google/callback'
      || url === '/admin/logout' || url.startsWith('/admin/assets/')) continue;
    const read = method === 'GET' || method === 'HEAD';
    if (read && (url === '/admin' || reads.has(url))) continue;
    const res = await app.inject({
      method, cookies, url: url.replace(/:\w+/g, '1') + '?check=direct',
      ...(!read && { payload: { csrf } }),
    });
    const label = method + ' ' + url;
    assert.equal(res.statusCode, 403, label);
    assert.equal(res.body, method === 'HEAD' ? '' : 'Access denied.', label);
    assert.equal(res.headers['set-cookie'], undefined, label);
    denied.add(label);
  }
  for (const route of [
    'GET /admin/mutations', 'GET /admin/mutations/base.json', 'GET /admin/mutations/:id',
    'POST /admin/mutations/validate', 'POST /admin/mutations/publish',
    'GET /admin/players/flag/:code', 'GET /admin/players/:player/data', 'GET /admin/players/:player/data/history',
    'POST /admin/players/:player/data/preview', 'POST /admin/players/:player/data/restore/preview',
    'POST /admin/players/:player/data/confirm',
    'GET /admin/players', 'HEAD /admin/users', 'GET /admin/experiments/:id/players.csv',
    'GET /admin/remote-config/:key/:test/players.csv', 'POST /admin/experiments/:id/results',
    'POST /admin/remote-config/save', 'POST /admin/users', 'POST /admin/players', 'POST /admin/players/moderation',
  ]) assert.ok(denied.has(route), route);
  const untouched = await ctx.db.query('SELECT last_seen_at,expires_at FROM admin_users JOIN admin_sessions USING(username)');
  assert.deepEqual(untouched.rows, [{ last_seen_at: null, expires_at: session.expires_at }]);

  const groups = JSON.stringify([{ name: 'A', percent: 50, overrides: {} }, { name: 'B', percent: 50, overrides: {} }]);
  const { rows: [experiment] } = await ctx.db.query(
    "INSERT INTO config_experiments(name,new_players_only,groups,actor) VALUES('Test',false,$1,'tester') RETURNING id", [groups]);
  await ctx.db.query(`INSERT INTO remote_config(key,kind,value,groups,test,description)
    VALUES('fixture_value','number','42',$1,1,'private description')`, [groups]);
  const legacyUrl = '/admin/experiments/legacy/fixture_value/1/results';
  const resultUrl = '/admin/experiments/' + experiment.id + '/results';
  const home = await app.inject({ url: '/admin', cookies });
  assert.equal(home.statusCode, 303);
  assert.equal(home.headers.location, '/admin/statistics');
  for (const template of reads) {
    const url = template.replace(':key', 'fixture_value').replace(':id', template.includes('/legacy/') ? '1' : experiment.id);
    const res = await app.inject({ url, cookies });
    assert.equal(res.statusCode, 200, url);
    if (url.endsWith('/live-progress')) continue;
    const nav = res.body.match(/<nav aria-label="Sections">([\s\S]+?)<\/nav>/)?.[1] ?? '';
    assert.deepEqual([...nav.matchAll(/href="([^"]+)"/g)].map(m => m[1]),
      ['/admin/lte-analytics', '/admin/statistics', '/admin/remote-config', '/admin/experiments'], url);
    assert.doesNotMatch(res.body, /\/admin\/(users|players|content|occurrences)|players\.csv|legacy\/history|private description|data-json-field|data-schema|data-goal-picker|data-open-dialog/, url);
    assert.deepEqual([...res.body.matchAll(/<form [^>]*method="post"[^>]*>/g)].map(m => m[0]),
      ['<form class="sign-out" method="post" action="/admin/logout">'], url);
    if (url === '/admin/remote-config') {
      assert.match(res.body, /Minimum app versions/);
      assert.match(res.body, /<code>42<\/code>/);
      assert.ok(res.body.includes(legacyUrl));
    }
    if (url === '/admin/experiments') {
      assert.ok(res.body.includes(resultUrl) && res.body.includes(legacyUrl));
      assert.doesNotMatch(res.body, /Create experiment|End legacy experiment/);
    }
    if (url.endsWith('/results')) assert.match(res.body, /No results are available yet/);
  }
  const missing = await app.inject({ url: '/admin/experiments/9999/results', cookies });
  assert.equal(missing.statusCode, 404);
  assert.doesNotMatch(missing.body, /Back to calendar|\/admin\/(users|players)/);
  const logout = await app.inject({ method: 'POST', url: '/admin/logout', cookies, payload: { csrf } });
  assert.equal(logout.headers.location, '/admin/login');
  assert.equal((await app.inject({ url: '/admin/statistics', cookies })).statusCode, 303);
  assert.equal((await app.inject({ method: 'POST', url: '/admin/players', cookies, payload: { csrf } })).statusCode, 403);
});

test('denied browser navigations keep the 403 and explain the denial on the role’s home page', async t => {
  const { app, ctx, clock, close } = await createHarness(undefined, { googleClientId: testClientId });
  t.after(close);
  const cookies = {};
  await signInWithGoogle(app, cookies, clock.now());
  const headers = { accept: 'text/html,application/xhtml+xml', 'sec-fetch-dest': 'document' };
  for (const [role, home] of [['editor', '/admin'], ['viewer', '/admin/statistics']]) {
    await ctx.db.query('UPDATE admin_users SET role=$1', [role]);
    for (const method of ['GET', 'POST'] as const) {
      const denied = await app.inject({ method, url: '/admin/users?next=https://example.org', cookies, headers });
      assert.equal(denied.statusCode, 403);
      assert.equal(denied.headers['set-cookie'], undefined);
      assert.match(denied.headers['content-type']!, /text\/html/);
      assert.doesNotMatch(denied.body, /example\.org|csrf|@rockbitegames\.com/);
      const destination = denied.body.match(/data-access-home href="([^"]+)"/)?.[1];
      assert.equal(destination, home + '?denied=' + (method === 'GET' ? 'page' : 'action'));
      const landing = await app.inject({ url: destination!, cookies, headers });
      assert.equal(landing.statusCode, 200);
      assert.match(landing.body, /role="alert"/);
      assert.match(landing.body, method === 'GET' ? /Page unavailable/ : /Nothing was changed/);
      assert.doesNotMatch((await app.inject({ url: home, cookies })).body, /data-access-notice/);
    }
  }
  const fetch = await app.inject({ url: '/admin/players', cookies, headers: { ...headers, 'sec-fetch-dest': 'empty' } });
  assert.equal(fetch.statusCode, 403);
  assert.equal(fetch.body, 'Access denied.');
});

test('one session follows role changes immediately and a denied write leaves the config unchanged', async t => {
  const h = await createHarness(undefined, { googleClientId: testClientId });
  t.after(h.close);
  const { app, ctx, clock } = h;
  const cookies: Record<string, string> = {};
  await signInWithGoogle(app, cookies, clock.now());
  const { csrf_token: csrf } = (await ctx.db.query('SELECT csrf_token FROM admin_sessions')).rows[0];
  const post = (url: string, data: Record<string, string>) =>
    app.inject({ method: 'POST', url, cookies, payload: { csrf, ...data } });
  const users = () => app.inject({ url: '/admin/users', cookies });
  const settings = () => app.inject({ url: '/admin/remote-config', cookies });
  const key = 'permission_test';
  const save = (revision: string, value: string) => post('/admin/remote-config/save', { key, kind: 'number', revision, value });
  const config = async () => (await ctx.db.query('SELECT value,revision FROM remote_config WHERE key=$1', [key])).rows[0];
  assert.equal((await users()).statusCode, 403);
  const editor = await settings();
  assert.doesNotMatch(editor.body, /\/admin\/users/);
  assert.match(editor.body, /Add value/);
  assert.ok(editor.body.includes('href="/admin/mutations"'));
  assert.equal((await app.inject({ url: '/admin/mutations', cookies })).statusCode, 200);
  assert.equal((await post('/admin/users', { action: 'disable', username: 'someone' })).statusCode, 403);
  assert.equal((await save('0', '10')).statusCode, 303);
  const before = await config();
  const experiment = await post('/admin/experiments/create', {
    name: 'Test', audience: 'all', groups: JSON.stringify([
      { name: 'A', percent: 50, overrides: {} }, { name: 'B', percent: 50, overrides: { [key]: 20 } },
    ]),
  });
  assert.equal(experiment.statusCode, 303, experiment.body);

  await ctx.db.query("UPDATE admin_users SET role='admin'");
  assert.equal((await users()).statusCode, 200);
  assert.match((await settings()).body, /href="\/admin\/users"/);
  await ctx.db.query("UPDATE admin_users SET role='viewer'");
  assert.equal((await users()).statusCode, 403);
  assert.doesNotMatch((await settings()).body, /Add value|\/admin\/users/);
  assert.equal((await save(String(before.revision), '20')).statusCode, 403);
  assert.deepEqual(await config(), before);
  assert.equal((await ctx.db.query('SELECT 1 FROM remote_config_history WHERE key=$1', [key])).rowCount, 1);
  await ctx.db.query("UPDATE admin_users SET role='editor'");
  assert.equal((await save(String(before.revision), '20')).statusCode, 303);
  assert.equal((await config()).value, 20);
});
