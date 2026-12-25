import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { presentPlan } from '../src/admin/views/samplePlan';
import { createHarness } from './harness';
import { digest } from '../src/admin/auth';
import { HOUR } from '../src/experiments/results/goals';
import { requiredPlayers } from '../src/experiments/results/planning';
import { empty, twoSidedNormal } from '../src/experiments/results/statistics';

const groups = [{ name: 'A', percent: 50, overrides: {} }, { name: 'B', percent: 50, overrides: {} }];
const binary = (assigned: number, n: number, x: number) => ({
  ...empty(), assigned, n, x, y: n, xx: x, xy: x, yy: n, positive: x, negative: n - x,
});

test('enrollment sizing incorporates conditional reach, traffic split and the scheduled threshold', () => {
  const control = binary(1000, 1000, 400);
  const count = requiredPlayers(control, true, 0.43, groups, 2, 800).players!;
  // Independently check power at the returned attendance, including the actual look number.
  const powerZ = (n: number) => 0.03 / Math.sqrt((0.4 * 0.6 + 0.43 * 0.57) * (1000 / 999) * 2 / n) - 0.84162123357;
  const look = Math.ceil(count / 800);
  assert.ok(twoSidedNormal(powerZ(count)) <= 0.05 / (2 * look * (look + 1)));
  assert.ok(twoSidedNormal(powerZ(count - 1)) > 0.05 / (2 * look * (look + 1)));
  assert.ok(requiredPlayers(binary(2000, 1000, 400), true, 0.43, groups, 2, 800).players! > count * 2);
  assert.ok(requiredPlayers(control, true, 0.43, [{ ...groups[0], percent: 90 }, { ...groups[1], percent: 10 }], 2, 800).players! > count);
  assert.ok(requiredPlayers(control, true, 0.43, groups, 8, 800).players! > count);
  assert.ok(requiredPlayers(control, false, 0.5, groups, 2, 800).players);
  assert.ok(requiredPlayers(control, true, 0.4, groups, 2, 800).reason);
  assert.ok(requiredPlayers(binary(30, 20, 2), true, 0.25, groups, 2, 800).reason);
});

test('blank target rows leave the total for filled targets visible and preserve metric units', () => {
  const rows = [
    { key: 'rpu', value: 0.0048, players: 2180 },
    { key: 'rewarded_count', value: 1.25 },
  ];
  const result = presentPlan(rows, { rpu: 0.006 });
  assert.equal(result.items[0].baseline, '$0.0048');
  assert.equal(result.items[1].baseline, '1.25');
  assert.equal(result.summary, '≈ 2,180 enrolled players');
  assert.equal(presentPlan(rows, { rpu: 0.006, rewarded_count: 1.5 }).summary, '');
});

test('draft planner uses matching real controls, backfills unmeasured goals, and saves targets independently', async () => {
  const h = await createHarness();
  try {
    const { ctx, app, clock } = h;
    const cookie = randomUUID(), csrf = randomUUID(), cookies = { lte_admin: cookie };
    const now = clock.now(), start = new Date(+now - 7 * 24 * HOUR), stop = new Date(+now - 24 * HOUR);
    await ctx.db.query("INSERT INTO admin_users VALUES('planner','unused',false,$1)", [now]);
    await ctx.db.query("INSERT INTO admin_sessions(token_hash,username,csrf_token,created_at,expires_at) VALUES($1,'planner',$2,$3,'infinity')",
      [digest(cookie), csrf, now]);
    const experiment = async (name: string, start: Date | null, stop: Date | null, min = '1.0.0') =>
      (await ctx.db.query(`INSERT INTO config_experiments(name,groups,new_players_only,min_client_version,started_at,stopped_at,actor)
       VALUES($1,$2,true,$3,$4,$5,'planner') RETURNING id`, [name, JSON.stringify(groups), min, start, stop])).rows[0].id;
    const prior = await experiment('Previous baseline', start, stop);
    const draft = await experiment('Draft', null, null);
    const url = '/admin/experiments/' + draft + '/results';
    const payload = { csrf, revision: '0', hours: '24', previous: '2, 3', target_level_2_previous: '43' };
    const post = (path: string, data: Record<string,string>) => app.inject({ method: 'POST', url: path, cookies, payload: data });
    await ctx.db.query(`INSERT INTO experiment_result_plans(experiment_id,revision,goals,hours,configured_at,actor)
     VALUES($1,1,'{level_2_previous}',24,$2,'planner')`, [prior, start]);
    await ctx.db.query(`INSERT INTO experiment_result_windows(experiment_id,from_hour,to_hour,goals,look,published,covered_until,finished)
     VALUES($1,0,24,'{level_2_previous}',2,$2,$3,true)`, [prior, JSON.stringify([[binary(1000,1000,400)], [binary(1000,1000,700)]]), new Date(+stop-24*HOUR)]);
    const preview = await post(url + '/sample-plan', payload);
    assert.equal(preview.statusCode, 200, preview.body);
    assert.equal(preview.json().items[0].baseline, '40%');
    assert.match(preview.json().items[0].source, /Previous baseline/);
    assert.match(preview.json().summary, /enrolled players/);
    await ctx.db.query(`UPDATE config_experiments SET baseline='{"planner_balance":100}' WHERE id=$1`, [prior]);
    await ctx.db.query(`INSERT INTO remote_config(key,kind,value,groups,test) VALUES('planner_balance','number','200','[]',0)`);
    assert.equal((await post(url + '/sample-plan', payload)).json().summary, '');
    await ctx.db.query(`UPDATE remote_config SET value='100' WHERE key='planner_balance'`);
    assert.match((await post(url + '/sample-plan', payload)).json().summary, /enrolled players/);
    assert.equal((await post(url + '/sample-plan', { ...payload, hours: '6' })).json().items[0].baseline, '—');
    const different = await experiment('Different build', null, null, '1.1.0');
    assert.equal((await post('/admin/experiments/' + different + '/results/sample-plan', payload)).json().summary, '');
    assert.equal((await post(url, payload)).statusCode, 303);
    const original = (await ctx.db.query('SELECT * FROM experiment_result_plans WHERE experiment_id=$1',[draft])).rows[0];
    assert.deepEqual(original.targets, { level_2_previous: 43 });
    await ctx.db.query('UPDATE experiment_result_windows SET worked_at=now() WHERE experiment_id=$1',[draft]);
    clock.set(new Date(+now + HOUR));
    assert.equal((await post(url, { ...payload, revision: '1', target_level_2_previous: '47' })).statusCode, 303);
    const updated = (await ctx.db.query('SELECT * FROM experiment_result_plans WHERE experiment_id=$1',[draft])).rows[0];
    assert.equal(+updated.configured_at, +original.configured_at);
    assert.deepEqual(updated.targets, { level_2_previous: 47 });
    assert.equal((await ctx.db.query('SELECT bool_and(worked_at IS NOT NULL) AS intact FROM experiment_result_windows WHERE experiment_id=$1',[draft])).rows[0].intact, true);
    assert.equal((await post(url, { ...payload, revision: '1' })).statusCode, 409);
    assert.equal((await post(url, { ...payload, revision: '2', target_level_2_previous: '120' })).statusCode, 400);
    assert.match((await app.inject({ url, cookies })).body, /Estimated total/);
    assert.equal((await post(url, { ...payload, revision: '2', target_level_2_previous: '' })).statusCode, 303);
    const after = (await ctx.db.query('SELECT targets FROM experiment_result_plans WHERE experiment_id=$1',[draft])).rows[0];
    assert.deepEqual(after.targets, {});

    // Historical replay uses the actual control roster, even for a goal that was never in a result plan.
    await ctx.db.query(`INSERT INTO players(id,installation_id,secret_hash,platform,client_version,created_at)
      SELECT 'p-qa'||i,gen_random_uuid(),decode('00','hex'),'web','1.0.0',$1 FROM generate_series(1,520) i`,[start]);
    await ctx.db.query(`INSERT INTO config_enrollments(experiment_id,player_id,group_name,assigned_at)
      SELECT $1,id,CASE WHEN id='p-qa1' THEN 'B' ELSE 'A' END,$2 FROM players`,[prior, new Date(+start + HOUR)]);
    const second = { ...payload, target_level_3_previous: '65' };
    const pending = await post(url + '/sample-plan', second);
    assert.equal(pending.statusCode, 200, pending.body);
    assert.equal(pending.json().pending, true);
    assert.equal(pending.json().summary, '');
    // Repeated edits share the same work.
    await post(url + '/sample-plan', second);
    assert.equal((await ctx.db.query('SELECT count(*) FROM experiment_planning_baselines')).rows[0].count, '1');
    const worker = 'Q'.repeat(43);
    ctx.config.experimentWorkerDigest = digest(worker).toString('hex');
    const call = (route: string, payload = {}) => app.inject({ method: 'POST', url: '/internal/experiment-results/' + route,
      headers: { authorization: 'Bearer ' + worker }, payload });
    for (const [n, eligible, reached] of [[512, 300, 180], [7, 5, 3]]) {
      const claim = await call('claim');
      assert.equal(claim.statusCode, 200, claim.body);
      const job = claim.json();
      assert.deepEqual(job.goals, ['level_3_previous']);
      assert.equal(job.members.length, n);
      const data = { lease: job.lease, summary: [[binary(n,eligible,reached)]] };
      assert.equal((await call('commit', data)).statusCode, 200);
      assert.equal((await call('commit', data)).statusCode, 409);
    }
    const sized = (await post(url + '/sample-plan', second)).json();
    assert.equal(sized.items[1].baseline, '60%');
    assert.match(sized.items[1].source, /305 eligible/);
    assert.match(sized.summary, /enrolled players/);
  } finally { await h.close(); }
});
