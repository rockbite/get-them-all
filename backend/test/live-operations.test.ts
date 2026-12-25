import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { premiumStarterPackKey, premiumStarterPackJsonSchema } from '../../src/lte/contract/premiumStarterPack';
import { currentMonsterPin } from '../../src/lte/content/currentMonsterSkin';
import { createHarness } from './harness';
import { signInWithGoogle, testClientId } from './googleOperator';
import { materializeWeekly } from '../src/admin/weekly';

async function setup(t: { after(fn: () => Promise<void>): void }) {
  const h = await createHarness();
  t.after(h.close);
  const cookies: Record<string, string> = {};
  let csrf = '';
  async function post(url: string, form: Record<string, string>, expected = 303) {
    const res = await h.app.inject({ method: 'POST', url, cookies, payload: { csrf, ...form } });
    assert.equal(res.statusCode, expected, res.body);
    for (const c of res.cookies) cookies[c.name] = c.value;
    return res;
  }
  const get = (url: string) => h.app.inject({ url, cookies });
  h.ctx.config.googleClientId = testClientId;
  await signInWithGoogle(h.app, cookies, h.clock.now());
  csrf = (await get('/admin')).body.match(/name="csrf" value="([^"]+)"/)![1];
  return { ...h, post, get };
}

test('weekly scheduling pins runs, pauses on overlap and resumes without backfilling missed slots', async (t) => {
  const { post, get, ctx, clock } = await setup(t);
  const form = {
    skin: currentMonsterPin,
    balance: 'tpb-b2@1',
    rewardPack: 'main-managers-a@1',
    startsAt: '2026-12-02T10:00:00Z',
    endsAt: '2026-12-03T10:00:00Z',
  };
  const path = '/admin/occurrences';
  await post(path, form);
  assert.match((await get(path + '/occ-0001')).body, /Repeat weekly/);
  await post(path + '/occ-0001/schedule', { revision: '1', repeat: 'weekly' });
  await Promise.all([materializeWeekly(ctx), materializeWeekly(ctx)]);
  const runs = () =>
    ctx.db.query(
      "SELECT id,skin_id,skin_version,starts_at FROM occurrences WHERE weekly_source='occ-0001' ORDER BY starts_at",
    );
  assert.deepEqual(
    (await runs()).rows.map((r) => r.starts_at.getUTCDate()),
    [2, 9],
  );
  const series = async () => (await ctx.db.query('SELECT * FROM weekly_series')).rows[0];
  const toggle = async (action: string) =>
    post('/admin/weekly/occ-0001', { revision: String((await series()).revision), action });
  await toggle('pause');
  await toggle('resume');
  await toggle('pause');
  clock.set(new Date('2026-12-03T12:00:00Z'));
  await materializeWeekly(ctx);
  assert.equal((await runs()).rowCount, 2);
  // Create the conflict directly through the normal writer (the operator session has now expired).
  const { createDraft, mutateOccurrence } = await import('../src/admin/occurrences');
  const other = await createDraft(
    ctx,
    { ...form, startsAt: '2026-12-16T10:00:00Z', endsAt: '2026-12-17T10:00:00Z' },
    'tester',
  );
  await mutateOccurrence(ctx, other, 'schedule', { revision: '1' }, 'tester');
  await ctx.db.query('UPDATE weekly_series SET paused=false');
  await materializeWeekly(ctx);
  assert.equal((await series()).paused, true);
  assert.match((await series()).issue, new RegExp(other));
  await ctx.db.query('UPDATE weekly_series SET paused=false');
  clock.set(new Date('2027-01-10T00:00:00Z'));
  await materializeWeekly(ctx);
  const all = (await runs()).rows;
  assert.deepEqual(
    all.map((r) => r.starts_at.toISOString().slice(0, 10)),
    ['2026-12-02', '2026-12-09', '2027-01-13', '2027-01-20'],
  );
  assert.ok(all.every((r) => r.skin_id + '@' + r.skin_version === currentMonsterPin));
});

test('legacy active tests keep their wire definition, attribution and historical CSV', async (t) => {
  const { post, get, app, ctx } = await setup(t);
  const row = (
    await ctx.db.query(`INSERT INTO remote_config(key,kind,value,groups,test)
    VALUES ('fixture_value','number','0','[{"name":"B","percent":100,"value":2}]',nextval('remote_config_test_seq'))
    RETURNING revision,test`)
  ).rows[0];
  const userId = randomUUID();
  const headers = {
    'x-game-client-id': ctx.config.gameClientId,
    'x-client-version': '1.0.0',
    'x-client-platform': 'web',
  };
  const player = (
    await app.inject({ method: 'POST', url: '/v1/players', headers, payload: { installationId: userId } })
  ).json();
  const auth = { ...headers, authorization: 'Bearer ' + player.playerId + '.' + player.secret };
  const doc = async () => (await app.inject({ url: '/v1/remote-config', headers: auth })).json().entries;
  const fixtureEntry = async () => (await doc()).find((e: { key: string }) => e.key === 'fixture_value');
  assert.deepEqual(await fixtureEntry(), {
    key: 'fixture_value',
    kind: 'number',
    value: 0,
    groups: [{ name: 'B', percent: 100, value: 2 }],
    test: row.test,
  });
  const report = (used: boolean) =>
    app.inject({
      method: 'POST',
      url: '/v1/remote-config/exposures',
      headers: auth,
      payload: { playerId: player.playerId, userId, items: [{ key: 'fixture_value', test: row.test, used }] },
    });
  assert.equal((await report(false)).statusCode, 200);
  const csv = '/admin/remote-config/fixture_value/' + row.test + '/players.csv';
  assert.match((await get(csv)).body, /Z,\n$/);
  await Promise.all([report(true), report(true)]);
  const before = (await get(csv)).body;
  assert.match(before, new RegExp(userId + ',' + player.playerId + ',B,'));
  assert.match(before, /Z,[^,]+Z\n$/);
  assert.match((await get('/admin/experiments')).body, /fixture_value#1/);
  await post(
    '/admin/remote-config/save',
    { key: 'fixture_value', kind: 'number', value: '4', revision: String(row.revision) },
    409,
  );
  await post('/admin/experiments/legacy/stop', { key: 'fixture_value', revision: String(row.revision) });
  assert.deepEqual((await fixtureEntry()).groups, []);
  assert.equal((await get(csv)).body, before);
});

test('premium starter targeting seeds a disabled operator-editable object', async (t) => {
  const { ctx, post, get } = await setup(t);
  const path = '/admin/remote-config';
  const read = async () => (await ctx.db.query('SELECT * FROM remote_config WHERE key=$1', [premiumStarterPackKey])).rows[0];
  const row = await read();
  assert.equal(row.kind, 'object');
  assert.deepEqual(row.groups, []);
  assert.deepEqual(row.value, { enabled: false, countries: ['SA', 'AE', 'QA', 'KW', 'BH', 'OM'] });
  assert.deepEqual(row.schema, premiumStarterPackJsonSchema());
  assert.match((await get(path)).body, /premium_starter_pack/);
  const fields = { revision: String(row.revision), key: row.key, kind: row.kind };
  await post(path + '/save', { ...fields, value: '{"enabled":true,"countries":["ZZ"]}' }, 400);
  const enabled = { enabled: true, countries: ['QA'] };
  await post(path + '/save', { ...fields, value: JSON.stringify(enabled) });
  assert.deepEqual((await read()).value, enabled);
});

test('multi-key enrollments, new accounts, conflict arbitration, installed clients and delayed use', async (t) => {
  const { post, get, app, ctx, clock } = await setup(t);
  const path = '/admin/experiments',
    formula = 'balloon_formula',
    multiplier = 'balloon_reward_multiplier';
  const headers = {
    'x-game-client-id': ctx.config.gameClientId,
    'x-client-version': '1.0.0',
    'x-client-platform': 'web',
  };
  async function player() {
    const userId = randomUUID();
    const r = (
      await app.inject({ method: 'POST', url: '/v1/players', headers, payload: { installationId: userId } })
    ).json();
    const auth = { ...headers, authorization: 'Bearer ' + r.playerId + '.' + r.secret };
    return {
      id: r.playerId,
      userId,
      async doc(suffix = '?objects=1&strings=1', version = headers['x-client-version']) {
        const reply = await app.inject({ url: '/v1/remote-config' + suffix, headers: { ...auth, 'x-client-version': version } });
        assert.equal(reply.statusCode, 200, reply.body);
        return reply.json().entries.filter((e: { key: string }) => [formula, multiplier].includes(e.key));
      },
      report: (id: number, used: boolean, key: string, install = userId) =>
        app.inject({
          method: 'POST',
          url: '/v1/remote-config/exposures',
          headers: auth,
          payload: { playerId: r.playerId, userId: install, items: [{ key, test: id, used }] },
        }),
    };
  }
  const old = await player();
  assert.deepEqual(await old.doc(''), [{ key: multiplier, kind: 'number', value: 1, groups: [], test: 0 }]);
  assert.equal((await get(path + '/new')).statusCode, 200);
  const groups = [
    { name: 'Control', percent: 50, overrides: {} },
    { name: 'Treatment', percent: 50, overrides: { [formula]: 'eatventure', [multiplier]: 2.5 } },
  ];
  const fields = { name: 'Balloon test', groups: JSON.stringify(groups), audience: 'new' };
  const create = async () => String((await post(path + '/create', fields)).headers.location);
  await post(path + '/create', { ...fields, csrf: 'bad' }, 403);
  for (const changes of [
    [{ ...groups[0], percent: 51 }, groups[1]],
    [groups[0], { ...groups[1], overrides: { [multiplier]: 'bad' } }],
    [groups[0], { ...groups[1], overrides: { unknown_key: true } }],
  ])
    await post(path + '/create', { ...fields, groups: JSON.stringify(changes) }, 400);
  const first = await create(),
    second = await create();
  await post(first + '/save', { ...fields, revision: '1', minClientVersion: '0.1' }, 400);
  await post(first + '/save', { ...fields, revision: '1', minClientVersion: '0.1.14' });
  assert.match((await get(first + '/edit')).body, /value="0\.1\.14"/);
  assert.match((await get(first)).body, /Client 0\.1\.14 or later/);
  const preview = first + '?player=sample&version=';
  assert.match((await get(preview + '0.1.9')).body, /Outside the experiment/);
  assert.doesNotMatch((await get(preview + '0.1.14')).body, /Outside the experiment/);
  await post(first + '/start', { revision: '1' }, 409);
  clock.set(new Date(clock.now().getTime() + 1000));
  await post(first + '/start', { revision: '2' });
  await post(second + '/start', { revision: '1' }, 409);
  assert.deepEqual(
    (await old.doc()).map((e: { groups: unknown[] }) => e.groups),
    [[], []],
  );
  const member = await player();
  for (const version of ['0.1.9', '0.1.13']) {
    assert.ok((await member.doc(undefined, version)).every((e: { test: number }) => e.test === 0));
  }
  assert.equal((await ctx.db.query('SELECT count(*) FROM config_enrollments')).rows[0].count, '0');
  const unsupported = await member.doc('');
  assert.deepEqual(
    unsupported.map((e: { key: string; groups: unknown[] }) => [e.key, e.groups]),
    [[multiplier, []]],
  );
  const [one, two] = await Promise.all([member.doc(undefined, '0.1.14'), member.doc(undefined, '0.2.0')]);
  assert.deepEqual(one, two);
  const id = Number(first.split('/').at(-1)),
    arm = one[0].groups[0].name;
  assert.deepEqual(
    one.map((e: (typeof one)[number]) => [e.test, e.experiment, e.groups[0].name, e.groups[0].percent]),
    [
      [id, id, arm, 100],
      [id, id, arm, 100],
    ],
  );
  assert.deepEqual(
    one.map((e: (typeof one)[number]) => e.groups[0].value),
    arm === 'Control' ? ['', 1] : ['eatventure', 2.5],
  );
  assert.equal((await ctx.db.query('SELECT count(*) FROM config_enrollments')).rows[0].count, '1');
  assert.equal((await member.report(id, false, formula)).statusCode, 200);
  const csv = first + '/players.csv';
  assert.match((await get(csv)).body, new RegExp(member.id + ',[^\\n]+Z,$', 'm'));
  await post(first + '/pause', { revision: '3' });
  const newcomer = await player();
  assert.deepEqual(await member.doc(), one);
  assert.ok((await newcomer.doc()).every((e: { test: number }) => e.test === 0));
  assert.equal((await ctx.db.query('SELECT count(*) FROM config_enrollments')).rows[0].count, '1');
  assert.equal((await member.report(id, false, multiplier)).statusCode, 200);
  assert.match((await get(first + '/results')).body, /Enrollment is paused/);
  await post(second + '/start', { revision: '1' }, 409);
  await post(first + '/pause', { revision: '4' }, 409);
  await post(first + '/resume', { revision: '3' }, 409);
  await post(first + '/resume', { revision: '4' });
  assert.deepEqual(await member.doc(), one);
  assert.ok((await newcomer.doc()).every((e: { test: number }) => e.test === id));
  await post(first + '/pause', { revision: '5' });
  await post(first + '/stop', { revision: '6' });
  assert.deepEqual(
    (await member.doc()).map((e: { groups: unknown[] }) => e.groups),
    [[], []],
  );
  assert.equal((await member.report(id, true, 'unrelated')).statusCode, 200);
  assert.match((await get(csv)).body, new RegExp(member.id + ',[^\\n]+Z,$', 'm'));
  const results = await Promise.all([member.report(id, true, formula), member.report(id, true, multiplier)]);
  assert.ok(results.every((r) => r.statusCode === 200));
  assert.match((await get(csv)).body, new RegExp(member.id + ',[^\\n]+Z,[^,\\n]+Z$', 'm'));
  assert.equal((await get(csv)).body.trim().split('\n').length, 3);
  const secondInstall = randomUUID();
  await member.report(id, true, formula, secondInstall);
  assert.match((await get(first)).body, /<td>[12]<\/td>\s*<td>1<\/td>/);
  await post(second + '/start', { revision: '1' });
  const unrestricted = await player();
  assert.ok((await unrestricted.doc(undefined, '0.0.1')).every((e: { test: number }) => e.test > 0));
  await post(first + '/delete', { revision: '7', confirm: 'delete' });
  assert.equal((await member.report(id, true, formula)).statusCode, 200);
  for (const table of ['config_enrollments', 'config_experiment_devices'])
    assert.equal((await ctx.db.query('SELECT 1 FROM ' + table + ' WHERE experiment_id=$1', [id])).rowCount, 0);
});

test('experiment actions copy settings into a clean draft, retain editable learnings and confirm deletion', async t => {
  const { ctx, post, get } = await setup(t);
  const path = '/admin/experiments';
  const groups = [{ name: 'A', percent: 50, overrides: {} },
    { name: 'B', percent: 50, overrides: { balloon_reward_multiplier: 2 } }];
  const source = String((await post(path + '/create', {
    name: 'Test', audience: 'new', groups: JSON.stringify(groups), minClientVersion: '1.0.0',
  })).headers.location);
  const id = Number(source.split('/').at(-1));
  await post(source + '/results', { revision: '0', hours: '24', iap_conversion: 'on', target_iap_conversion: '10' });
  await post(source + '/start', { revision: '1' });
  await post(source + '/rename', { revision: '2', name: 'Renamed' });
  assert.match((await get(source + '/edit')).body, /value="Renamed"/);
  await post(source + '/pause', { revision: '3' });
  await post(source + '/rename', { revision: '4', name: 'Paused test' });
  assert.match((await get(source + '/stop')).body, /Learning note/);
  await post(source + '/stop', { revision: '5', note: 'Follow up on retention' });
  assert.match((await get(source + '/results')).body, /Follow up on retention/);
  await post(source + '/resume', { revision: '6' }, 409);
  await post(source + '/note', { revision: '6', note: '<observed>\nSecond line', returnTo: 'results' });
  await post(source + '/rename', { revision: '7', name: 'Final title' });
  assert.match((await get(source)).body, /&lt;observed&gt;\nSecond line/);
  assert.match((await get(path)).body, /Actions for Final title/);

  await ctx.db.query('UPDATE experiment_result_windows SET look=5,finished=true WHERE experiment_id=$1', [id]);
  const editCopy = String((await post(source + '/duplicate', { revision: '8' })).headers.location);
  const copy = editCopy.replace(/\/edit$/, '');
  const copyId = Number(copy.split('/').at(-1));
  assert.match((await get(editCopy)).body, /Final title \(copy\)/);
  const draft = (await ctx.db.query('SELECT * FROM config_experiments WHERE id=$1', [copyId])).rows[0];
  assert.deepEqual(draft.groups, groups);
  assert.deepEqual([draft.new_players_only, draft.min_client_version, draft.started_at, draft.learning_note],
    [true, '1.0.0', null, '']);
  const plan = (await ctx.db.query('SELECT * FROM experiment_result_plans WHERE experiment_id=$1', [copyId])).rows[0];
  assert.deepEqual([plan.hours, plan.goals, plan.targets], [24, ['iap_conversion'], { iap_conversion: 10 }]);
  const windows = (await ctx.db.query('SELECT look,finished FROM experiment_result_windows WHERE experiment_id=$1', [copyId])).rows;
  assert.deepEqual(windows, [{ look: 0, finished: false }, { look: 0, finished: false }]);
  assert.match((await get(source + '/delete')).body, /Permanently delete/);
  await post(source + '/delete', { revision: '8' }, 400);
  await post(source + '/delete', { revision: '7', confirm: 'delete' }, 409);
  await post(source + '/delete', { revision: '8', confirm: 'delete' });
  assert.equal((await get(source + '/results')).statusCode, 404);
  assert.equal((await ctx.db.query('SELECT 1 FROM experiment_result_plans WHERE experiment_id=$1', [id])).rowCount, 0);
  await post(copy + '/start', { revision: '1' });
  await post(copy + '/delete', { revision: '2', confirm: 'delete' });
  assert.equal((await ctx.db.query('SELECT 1 FROM config_experiment_keys WHERE experiment_id=$1', [copyId])).rowCount, 0);
});
