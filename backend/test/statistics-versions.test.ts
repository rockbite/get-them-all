import { signInWithGoogle, testClientId } from './googleOperator';
import assert from 'node:assert/strict';
import test from 'node:test';
import { digest } from '../src/admin/auth';
import { createHarness } from './harness';

test('applied statistics exclusions follow the operator across sessions and include new releases', async () => {
  const h = await createHarness();
  try {
    const versions = ['0.1.3', '0.1.4', '0.1.10'];
    const key = h.ctx.config.redisPrefix + 'admin:daily-statistics';
    const publish = () => h.ctx.redis.hset(key, 'snapshot', JSON.stringify({
      versions, checked: +h.clock.now(), days: [{day: '2026-12-01', installs: 7, revenue: 0, dau: 7}],
      forecast: { revenue: null, installs: null, dau: null },
    }));
    await publish();
    for (const name of ['alice', 'bob']) {
      await h.ctx.db.query('INSERT INTO admin_users (username,password_hash,created_at) VALUES ($1,$2,now())', [name, 'unused']);
    }
    for (const [token, name] of [['desktop', 'alice'], ['mobile', 'alice'], ['other', 'bob']]) {
      await h.ctx.db.query("INSERT INTO admin_sessions (token_hash,username,csrf_token,created_at,expires_at) VALUES ($1,$2,$3,now(),'infinity')", [digest(token!), name, 'test-csrf']);
    }
    const get = (token: string) => h.app.inject({ url: '/admin/statistics', cookies: { lte_admin: token } });
    const apply = (fields: Record<string,string>) => h.app.inject({ url: '/admin/statistics/versions', method: 'POST',
      cookies: { lte_admin: 'desktop' }, headers: { 'content-type': 'application/x-www-form-urlencoded' },
      payload: new URLSearchParams({ versions: versions.join(','), csrf: 'test-csrf', ...fields }).toString() });
    const defaults = await get('desktop');
    assert.equal(defaults.statusCode, 200);
    assert.match(defaults.body, /name="version_0\.1\.3" >/);
    assert.match(defaults.body, /name="version_0\.1\.10" checked/);
    assert.equal((await apply({ csrf: 'wrong' })).statusCode, 403);
    assert.equal((await apply({ 'version_0.1.3': 'on' })).statusCode, 303);
    versions.push('0.1.11');
    await publish();
    const mobile = await get('mobile');
    assert.match(mobile.body, /name="version_0\.1\.3" checked/);
    assert.match(mobile.body, /name="version_0\.1\.10" >/);
    assert.match(mobile.body, /name="version_0\.1\.11" checked/);
    assert.match(mobile.body, /data-statistics-pending/);
    assert.doesNotMatch(mobile.body, /class="statistics-card"/);
    assert.deepEqual(await h.ctx.redis.smembers(key + ':pending'), [JSON.stringify(['0.1.4', '0.1.10'])]);
    assert.match((await get('other')).body, /name="version_0\.1\.10" checked/);
    const fields = { 'version_0.1.3': 'on' };
    assert.equal((await apply({ ...fields, countries: 'MadeUp' })).statusCode, 400);
    assert.equal((await apply({ ...fields, countries: 'US,CA,US' })).statusCode, 303);
    const pendingGeo = await get('mobile');
    assert.match(pendingGeo.body, /value="US" selected/);
    assert.match(pendingGeo.body, /data-statistics-pending/);
    const job = { excluded: ['0.1.4', '0.1.10', '0.1.11'], countries: ['CA', 'US'] };
    assert.deepEqual(await h.ctx.redis.smembers(key + ':pending-geo'), [JSON.stringify(job)]);
    const worker = 'X'.repeat(43);
    h.ctx.config.experimentWorkerDigest = digest(worker).toString('hex');
    const bridge = (route: string, payload: Record<string, unknown>) => h.app.inject({
      method: 'POST', url: '/internal/experiment-results/' + route, payload,
      headers: {authorization: 'Bearer ' + worker},
    });
    assert.deepEqual((await bridge('daily-statistics-filters', {geo:true})).json().filter((j: unknown) => !Array.isArray(j)), [job]);
    const summary = { ...JSON.parse((await h.ctx.redis.hget(key, 'snapshot'))!), ...job, matureUsers24h: 1234,
      retentionUtc: [{day: 0, users: 1220, retained: 1220}] };
    assert.equal((await bridge('daily-statistics', summary)).statusCode, 204);
    assert.match((await get('mobile')).body, /<strong>1,234<\/strong>/);
    assert.doesNotMatch((await get('other')).body, /<strong>1,234<\/strong>/);
    assert.deepEqual(await h.ctx.redis.smembers(key + ':pending-geo'), []);
    assert.equal((await apply({})).statusCode, 303);
    assert.match((await get('mobile')).body, /Select an app version/);
  } finally {
    await h.close();
  }
});

test('Viewer filters travel in the URL and never read or change saved preferences', async t => {
  const h = await createHarness(undefined, { googleClientId: testClientId });
  t.after(h.close);
  const { app, ctx, clock } = h;
  const cookies: Record<string, string> = {};
  await signInWithGoogle(app, cookies, clock.now());
  await ctx.db.query(`UPDATE admin_users SET role='viewer';
    INSERT INTO admin_statistics_preferences (username,excluded_versions,countries)
    SELECT username,ARRAY['0.1.4'],ARRAY['AM'] FROM admin_users`);
  const login = await signInWithGoogle(app, cookies, clock.now());
  assert.equal(login.headers.location, '/admin/statistics');
  const key = ctx.config.redisPrefix + 'admin:daily-statistics';
  const snapshot = {
    versions: ['0.1.3', '0.1.4', '0.1.10'], checked: +clock.now(), matureUsers24h: 3456,
    days: [{ day: '2026-12-01', installs: 7, revenue: 0, dau: 7 }],
    forecast: { revenue: null, installs: null, dau: null },
  };
  await ctx.redis.hset(key, 'snapshot', JSON.stringify(snapshot));
  await ctx.redis.expire(key, 300);
  const get = (query = '') => app.inject({ url: '/admin/statistics' + query, cookies });
  const initial = await get();
  assert.match(initial.body, /<strong>3,456<\/strong>/);
  const form = initial.body.match(/<form class="statistics-versions"[\s\S]*?<\/form>/)![0];
  assert.match(form, /method="get" action="\/admin\/statistics"/);
  assert.doesNotMatch(form, /csrf|\/statistics\/versions/);
  assert.match(form, /name="version" value="0.1.4" checked/);
  assert.match(form, /name="version" value="0.1.3" >/);
  assert.match((await get('?version=&countries=')).body, /Select an app version/);
  for (const invalid of ['?countries=invalid', '?countries=CA&countries=US', '?version=0.9.9'])
    assert.equal((await get(invalid)).statusCode, 400, invalid);
  const query = '?version=&version=0.1.10&version=0.1.3&countries=US%2CCA%2CUS';
  const pending = await get(query);
  assert.match(pending.body, /data-statistics-pending/);
  assert.match(pending.body, /value="CA" selected/);
  assert.match(pending.body, /value="US" selected/);
  const selection = { excluded: ['0.1.4'], countries: ['CA', 'US'] };
  assert.deepEqual(await ctx.redis.smembers(key + ':pending-geo'), [JSON.stringify(selection)]);
  const filtered = key + ':geo:CA,US:versions:0.1.4';
  await ctx.redis.hset(filtered, 'snapshot', JSON.stringify({ ...snapshot, ...selection, matureUsers24h: 1234 }));
  await ctx.redis.expire(filtered, 300);
  assert.match((await get(query)).body, /<strong>1,234<\/strong>/);
  assert.match((await get()).body, /<strong>3,456<\/strong>/);
  await ctx.db.query("UPDATE admin_users SET role='editor'");
  assert.match((await get(query)).body, /<strong>1,234<\/strong>/);
  const saved = await get();
  assert.match(saved.body, /value="AM" selected/);
  assert.match(saved.body, /method="post" action="\/admin\/statistics\/versions"/);
  assert.deepEqual((await ctx.db.query('SELECT countries,excluded_versions FROM admin_statistics_preferences')).rows,
    [{ countries: ['AM'], excluded_versions: ['0.1.4'] }]);
});
