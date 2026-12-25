import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { digest } from '../src/admin/auth';
import { createHarness } from './harness';
import { empty, mean, compare, forecast, twoSidedNormal, combine } from '../src/experiments/results/statistics';
import { HOUR, windows, readGoals } from '../src/experiments/results/goals';

const binary = (n: number, x: number) => ({
  ...empty(),
  assigned: n,
  n,
  x,
  y: n,
  xx: x,
  yy: n,
  xy: x,
  positive: x,
  negative: n - x,
});
test('clustered variance, simultaneous comparisons and conditional forecast', () => {
  assert.ok(Math.abs(twoSidedNormal(1.95996398454) - 0.05) < 1e-7);
  assert.deepEqual(
    windows(['rpu', 'iap_conversion', 'retention_3'], 24).map((w) => [w.from, w.to]),
    [
      [0, 24],
      [0, 1],
      [72, 96],
      [72, 73],
    ],
  );
  assert.throws(() => readGoals({ hours: '24', previous: '1' }));
  const a = binary(2000, 400),
    b = binary(2000, 450);
  const result = compare(a, b, true, 3, 2);
  assert.ok(!('reason' in result));
  const variance = (0.2 * 0.8 + 0.225 * 0.775) / 1999;
  assert.ok(Math.abs(result.va + result.vb - variance) < 1e-12);
  assert.ok(Math.abs(result.adjusted - Math.min(1, 18 * result.p)) < 1e-12);
  assert.ok(result.low < 0 && result.high > 0.025);
  const eta = forecast(result, 3, 2, 0, a, b, a, b);
  assert.ok(eta && +eta >= 6 * HOUR && +eta % (6 * HOUR) === 0);
  assert.equal(forecast(result, 3, 2, 0, a, b, empty(), b), undefined);
  const sparse = compare(binary(12, 1), binary(12, 9), true, 1, 1);
  assert.ok(!('reason' in sparse) && sparse.sparse);
  assert.ok(Math.abs(sparse.p - 0.0027594561852200836) < 1e-12);
  assert.equal(forecast(sparse, 1, 1, 0, a, b, a, b), undefined);
  assert.equal(combine([[a]], [[b]])[0][0].n, 4000);
});

test('unpriced events leave recorded revenue per install and its comparison visible', () => {
  const a = binary(267, 32), b = binary(272, 44);
  const partialA = { ...a, missing: 3 }, partialB = { ...b, missing: 1 };
  assert.equal(mean(partialA), 32 / 267);
  assert.equal(mean(partialB), 44 / 272);
  const result = compare(partialA, partialB, false, 1, 1);
  assert.ok(!('reason' in result));
  assert.deepEqual(result, compare(a, b, false, 1, 1));
  assert.equal(mean(empty()), null);
});

test('a few players with conflicting installs do not stop the comparison', () => {
  // The worker leaves these players out of n, so assigned exceeds n by their count.
  const withExcluded = (n: number, x: number, excluded: number) => ({ ...binary(n, x), assigned: n + excluded, ambiguous: excluded });
  const few = compare(binary(400, 120), withExcluded(399, 150, 1), true, 1, 1);
  assert.ok(!('reason' in few) && few.p < 0.05);
  const many = compare(binary(400, 120), withExcluded(390, 150, 10), true, 1, 1);
  assert.deepEqual(many, { reason: 'Too many conflicting installs' });
});

test('configured results use authenticated leases, atomic publication and a frozen cutoff', async () => {
  const h = await createHarness();
  try {
    const { app, ctx, clock } = h,
      csrf = randomUUID(),
      cookie = randomUUID();
    const base = +clock.now(),
      day = (hours: number) => new Date(base + hours * HOUR);
    await ctx.db.query("INSERT INTO admin_users VALUES('tester','unused',false,$1)", [clock.now()]);
    await ctx.db.query(
      "INSERT INTO admin_sessions(token_hash,username,csrf_token,created_at,expires_at) VALUES($1,'tester',$2,now(),$3)",
      [digest(cookie), csrf, day(100)],
    );
    const cookies = { lte_admin: cookie };
    const groups = [
      { name: 'A', percent: 50, overrides: {} },
      { name: 'B', percent: 50, overrides: {} },
    ];
    const id = (
      await ctx.db.query(
        "INSERT INTO config_experiments(name,new_players_only,groups,actor) VALUES('Sample',true,$1,'tester') RETURNING id",
        [JSON.stringify(groups)],
      )
    ).rows[0].id;
    const url = '/admin/experiments/' + id + '/results';
    const save = (revision: string, token: string = csrf) =>
      app.inject({
        method: 'POST',
        url,
        cookies,
        payload: { csrf: token, revision, hours: '1', iap_conversion: 'on', retention_1: 'on' },
      });
    const key = 'Q'.repeat(43);
    const call = (route: string, payload: Record<string, unknown> = {}, auth = key) =>
      app.inject({
        method: 'POST',
        url: '/internal/experiment-results/' + route,
        payload,
        headers: { authorization: 'Bearer ' + auth },
      });
    assert.equal((await app.inject({ url })).statusCode, 303);
    assert.match((await app.inject({ url, cookies })).body, /Set up results/);
    assert.equal((await save('0', 'wrong')).statusCode, 403);
    assert.equal((await save('0')).statusCode, 303);
    assert.equal((await save('0')).statusCode, 409);
    assert.equal((await call('claim')).statusCode, 401);
    ctx.config.experimentWorkerDigest = digest(key).toString('hex');
    assert.equal((await call('claim', {}, 'Z'.repeat(43))).statusCode, 401);
    await ctx.db.query('UPDATE config_experiments SET started_at=$2 WHERE id=$1', [id, day(0.1)]);
    const stamp = day(1).toISOString().replace('000Z', '000123Z');
    await ctx.db.query(
      `INSERT INTO players(id,installation_id,secret_hash,platform,client_version,created_at)
      SELECT 'p-qa'||i,gen_random_uuid(),decode('00','hex'),'web','1.0.0',$1 FROM generate_series(1,513) i`,
      [day(0)],
    );
    await ctx.db.query(
      `INSERT INTO config_enrollments(experiment_id,player_id,group_name,assigned_at)
      SELECT $1,id,CASE WHEN id='p-qa99' THEN 'B' ELSE 'A' END,$2 FROM players`,
      [id, stamp],
    );
    assert.equal((await call('claim')).statusCode, 204);
    const outcomes = (members: { arm: number }[], hits: number) =>
      groups.map((_, i) => {
        const count = members.filter(m => m.arm === i).length;
        return [binary(count, i ? count : hits)];
      });
    const previewClaim = () => call('claim', { hourlyPreviews: true });
    clock.set(new Date(+day(4) - 1));
    assert.equal((await previewClaim()).statusCode, 204);
    clock.set(day(4));
    const pause = await app.inject({ method: 'POST', url: '/admin/experiments/' + id + '/pause',
      cookies, payload: { csrf, revision: '1' } });
    assert.equal(pause.statusCode, 303, pause.body);
    const checked = +clock.now();
    assert.equal((await call('live-experiments')).json()[0].id, id);
    const first = (await call('live-roster', { id, checked, after: '' })).json();
    assert.equal(first.members.length, 512);
    assert.equal(first.members[0].devices.length, 1);
    assert.equal((await call('live-roster', { id, checked, after: first.next })).json().members.length, 1);
    const live = { id, checked, groups: [
      { name: 'A', enrolled: 512, started: 410, reached: 350 },
      { name: 'B', enrolled: 1, started: 0, reached: 1 },
    ] };
    assert.equal((await call('live-progress', live)).statusCode, 204);
    assert.equal((await call('live-progress', { ...live, checked: checked-1000,
      groups: live.groups.map(g => ({ ...g, started: 0 })) })).statusCode, 204);
    const panel = await app.inject({ url: url + '/live-progress', cookies });
    assert.match(panel.body, /Started level 1/);
    assert.match(panel.body, />410</);
    assert.match(panel.body, />350</);
    await ctx.db.query("UPDATE admin_users SET role='viewer'");
    const liveReport = await app.inject({ url: url + '/live-progress', cookies });
    assert.equal(liveReport.body, panel.body);
    assert.doesNotMatch(liveReport.body, /p-qa|player_id|user_id/);
    assert.ok(!liveReport.body.includes(first.members[0].devices[0]));
    await ctx.db.query("UPDATE admin_users SET role='editor'");
    assert.match((await app.inject({ url, cookies })).body, /Level progress so far/);
    const preview = (await previewClaim()).json();
    assert.equal(preview.members.length, 512);
    assert.equal((await call('commit', { lease: preview.lease, summary: outcomes(preview.members, 128) })).statusCode, 200);
    const previewRest = (await previewClaim()).json();
    assert.equal(previewRest.members.length, 1);
    assert.equal((await call('commit', { lease: previewRest.lease, summary: outcomes(previewRest.members, 0) })).statusCode, 200);
    const early = (await app.inject({ url, cookies })).body;
    assert.match(early, /Preliminary results/);
    assert.match(early, /Baseline · 512 players in/);
    assert.match(early, /25.00%/);
    assert.match(early, /Nominal p for this one comparison, without correction: 0.251/);
    assert.match(early, /95% interval −119% to \+321%/);
    assert.doesNotMatch(early, /adjusted p =/);
    assert.match(early, /Corrected verdicts for 2 goals appear here/);
    clock.set(day(10));
    const claim = await call('claim');
    assert.equal(claim.statusCode, 200, claim.body);
    assert.equal(claim.json().members.length, 512);
    assert.equal((await call('claim')).statusCode, 204);
    clock.set(day(11)); // reclaim after a worker failure
    const retry = (await call('claim')).json();
    assert.deepEqual(retry.members, claim.json().members);
    const partial = outcomes(retry.members, 128);
    assert.equal((await call('commit', { lease: claim.json().lease, summary: partial })).statusCode, 409);
    assert.equal((await call('commit', { lease: retry.lease, summary: partial })).statusCode, 200);
    assert.equal((await call('commit', { lease: retry.lease, summary: partial })).statusCode, 409);
    const before = await app.inject({ url, cookies });
    assert.match(before.body, /Corrected verdicts for 2 goals appear here/);
    const rest = (await call('claim')).json();
    assert.equal(rest.members.length, 1);
    assert.equal(
      (await call('commit', { lease: rest.lease, summary: outcomes(rest.members, 0) })).statusCode,
      200,
    );
    const after = await app.inject({ url, cookies });
    assert.equal(after.statusCode, 200, after.body);
    assert.match(after.body, /512 players/);
    assert.match(after.body, /Adjusted p, corrected for every goal and every look/);
    assert.match(after.body, /25.00%/);
    assert.doesNotMatch(after.body, /goals were configured after/);
    await ctx.db.query('UPDATE config_experiments SET paused_at=NULL,stopped_at=$2 WHERE id=$1', [id, day(12)]);
    clock.set(day(60));
    for (let i = 0; i < 2; i++) {
      const next = (await call('claim')).json();
      assert.equal(next.members.length, 0);
      assert.equal((await call('commit', { lease: next.lease, summary: [[empty()], [empty()]] })).statusCode, 200);
    }
    assert.equal((await call('claim')).statusCode, 204);
    assert.match((await app.inject({ url, cookies })).body, /Final/);

    const legacyId = 77,
      legacyUrl = '/admin/experiments/legacy/fixture_value/77/results';
    await ctx.db.query(
      `INSERT INTO remote_config(key,kind,value,groups,test) VALUES('fixture_value','number','0',$1,$2)`,
      [JSON.stringify(groups), legacyId],
    );
    await ctx.db.query(
      `INSERT INTO remote_config_members(key,test,player_id,user_id,group_name,first_seen_at)
      SELECT 'fixture_value',$1,id,installation_id,'A',$2 FROM players LIMIT 2`,
      [legacyId, day(0)],
    );
    const legacySave = await app.inject({
      method: 'POST',
      url: legacyUrl,
      cookies,
      payload: { csrf, revision: '0', hours: '1', iap_conversion: 'on' },
    });
    assert.equal(legacySave.statusCode, 303, legacySave.body);
    const legacy = await call('claim');
    assert.equal(legacy.statusCode, 200, legacy.body);
    assert.equal(legacy.json().members.length, 2);
    assert.equal(
      (await call('commit', { lease: legacy.json().lease, summary: [[binary(2, 1)], [empty()]] })).statusCode,
      200,
    );
    assert.match((await app.inject({ url: legacyUrl, cookies })).body, /Exploratory results/);
    // Render both reports for a Viewer against the same populated snapshots.
    await ctx.db.query(`UPDATE admin_users SET role='viewer';
      UPDATE config_experiments SET learning_note='Internal note about p-qa99';
      UPDATE experiment_result_plans SET actor='internal@example.org'`);
    for (const report of [url, legacyUrl]) {
      const res = await app.inject({ url: report, cookies });
      assert.equal(res.statusCode, 200);
      assert.match(res.body, /Scheduled results/);
      assert.match(res.body, report === url ? /25.00%/ : /Exploratory results/);
      assert.doesNotMatch(res.body, /p-qa|internal@example|Internal note|data-goal-picker|Edit goals|data-open-targets|Overview|players\.csv|legacy\/history/);
      assert.ok(!res.body.includes(first.members[0].devices[0]));
    }
  } finally {
    await h.close();
  }
});
