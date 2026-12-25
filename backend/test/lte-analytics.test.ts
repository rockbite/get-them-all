import assert from 'node:assert/strict';
import test from 'node:test';
import { digest } from '../src/admin/auth';
import { readLteAnalytics } from '../src/admin/lteAnalytics';
import { competitionFixture } from './competitionFixture';
import { signInWithGoogle, testClientId } from './googleOperator';

test('LTE analytics joins the whole roster while keeping ambiguous devices out of attribution', async () => {
  const h = await competitionFixture();
  try {
    const { ctx, clock } = h;
    const key = 'R'.repeat(44);
    ctx.config.experimentWorkerDigest = digest(key).toString('hex');
    const send = (route: string, payload: object = {}, token = key) => h.app.inject({
      method: 'POST', url: '/internal/experiment-results/lte-' + route,
      headers: { authorization: 'Bearer ' + token }, payload,
    });
    assert.equal((await send('windows', {}, '')).statusCode, 401);
    const start = +clock.now(), checked = start + 1_800_000, end = start + 3_600_000;
    const id = 'occ-0001';
    clock.set(new Date(checked));
    const [job] = (await send('windows')).json();
    assert.equal(job.id, id);
    assert.equal(job.start, start);
    assert.equal(job.end, end);
    assert.equal(job.checked, checked);
    assert.equal(job.minVersion, null);
    assert.ok(job.thresholds.length > 0 && job.thresholds.every((t: string) => /^[1-9][0-9]*$/.test(t)));
    assert.equal((await readLteAnalytics(ctx))[0]!.checked, 0);
    await ctx.db.query(`UPDATE players SET installation_id=(SELECT installation_id FROM players WHERE id='p-concurrent1')
      WHERE id='p-concurrent2'`);
    await ctx.db.query(`INSERT INTO config_experiments(id,name,new_players_only,groups,actor)
      VALUES (1,'Analytics',false,'[]','fixture'), (2,'Another experiment',false,'[]','fixture')`);
    await ctx.db.query(`INSERT INTO config_enrollments(player_id,experiment_id,group_name)
      VALUES ('p-concurrent3',1,'A'), ('p-concurrent4',2,'B')`);
    const device = '9f159d38-cb81-47e8-9c45-b1903c36c845';
    await ctx.db.query(`INSERT INTO config_experiment_devices(player_id,experiment_id,user_id)
      VALUES ('p-concurrent3',1,$1), ('p-concurrent3',1,$2), ('p-concurrent4',2,$2)`,
      [device, '870f5e9b-3adf-4684-97da-a0734e063614']);
    await ctx.db.query("UPDATE bucket_members SET joined_at=$1 WHERE player_id='p-concurrent4'", [clock.now()]);
    const window = { id, start, end, checked };
    const roster = await send('roster', window);
    assert.equal(roster.statusCode, 200, roster.body);
    const { members, cursor } = roster.json();
    assert.equal(cursor, null);
    assert.equal(members.length, 3);
    assert.deepEqual(members[0], { joined: start, score: '0', devices: [] });
    assert.deepEqual(members[1], members[0]);
    assert.equal(members[2].devices.length, 2);
    assert.ok(members[2].devices.includes(digest(device).toString('hex').toUpperCase()));
    assert.doesNotMatch(roster.body, /9f159d38|p-concurrent/);
    assert.equal((await send('roster', { ...window, cursor: 'p-concurrent2' })).json().members.length, 1);
    assert.equal((await send('roster', { ...window, start: start + 1 })).statusCode, 409);

    const hour = {
      hour: 1, eligible: 12, participants: 3, matched: 1, viewers: 1, payers: 1,
      ads: [{ key: 'event_balloon', users: 1, count: 3, usd: 0.2, unpriced: 0 }],
      iap: [{ key: 'com.rockbite.getthemout.lte_offer_299', users: 1, count: 1, usd: 2.99, unpriced: 0 }],
    };
    const segment = { geo: 'US', version: '0.2.0', hours: [hour], stages: [] };
    const report = { ...window, segments: [segment] };
    const publish = (payload: object) => send('analytics', payload);
    assert.equal((await publish({ ...report, segments: [] })).statusCode, 400);
    assert.equal((await publish({ ...report, segments: [segment, segment] })).statusCode, 400);
    for (const change of [
      { matched: 4 }, { eligible: 2 }, { hour: 2 }, { ads: [{ ...hour.ads[0], key: 'income_boost' }] },
      { iap: [{ ...hour.iap[0], key: 'gem_pack' }] }, { ads: [...hour.ads, ...hour.ads] },
    ]) {
      const invalid = { ...segment, hours: [{ ...hour, ...change }] };
      assert.equal((await publish({ ...report, segments: [invalid] })).statusCode, 400);
    }
    assert.equal((await publish(report)).statusCode, 204);
    assert.equal((await publish({ ...report, checked: checked - 1 })).statusCode, 204);
    assert.equal((await readLteAnalytics(ctx))[0]!.checked, checked);
    assert.deepEqual((await send('windows')).json(), []);

    clock.set(new Date(end + 86_400_000));
    await ctx.db.query("UPDATE occurrences SET state='finalized' WHERE id=$1", [id]);
    const completed = { ...report, checked: +clock.now(), segments: [
      { ...segment, hours: [{ ...hour, participants: 4 }], stages: [4] },
    ] };
    assert.equal((await publish(completed)).statusCode, 400);
    completed.segments[0]!.stages = [4, ...job.thresholds.map(() => 0)];
    assert.equal((await publish(completed)).statusCode, 204);
    const [run] = await readLteAnalytics(ctx);
    assert.equal(run!.finalized, true);
    assert.deepEqual(run!.segments, completed.segments);
    assert.deepEqual((await send('windows')).json(), []);

    const url = '/admin/lte-analytics';
    const filtered = url + '?version=0.2.0&geo=US';
    assert.equal((await h.app.inject({ url })).statusCode, 303);
    ctx.config.googleClientId = testClientId;
    const cookies: Record<string, string> = {};
    await signInWithGoogle(h.app, cookies, clock.now());
    const page = await h.app.inject({ url: filtered, cookies });
    assert.equal(page.statusCode, 200);
    assert.match(page.body, /LTE Analytics<\/span><\/a><a href="\/admin\/statistics"/);
    const eventLink = /href="\/admin\/occurrences\/occ-0001"/;
    assert.match(page.body, eventLink);
    assert.doesNotMatch(page.body, /p-concurrent|9f159d38/);
    const absent = await h.app.inject({ url: url + '?geo=CA', cookies });
    assert.match(absent.body, /No eligible players match these filters/);

    await ctx.db.query("UPDATE admin_users SET role='viewer'");
    const login = await signInWithGoogle(h.app, cookies, clock.now(), {}, '?next=' + encodeURIComponent(filtered));
    assert.equal(login.headers.location, filtered);
    const viewer = await h.app.inject({ url: filtered, cookies });
    assert.equal(viewer.statusCode, 200);
    assert.match(viewer.body, /data-drill="occ-0001"/);
    assert.doesNotMatch(viewer.body, /\/admin\/occurrences\/|Open event report/);
    await ctx.db.query("UPDATE admin_users SET role='admin'");
    assert.match((await h.app.inject({ url: filtered, cookies })).body, eventLink);

    await ctx.db.query("UPDATE occurrences SET ends_at=ends_at - interval '1 minute' WHERE id=$1", [id]);
    assert.equal((await publish(completed)).statusCode, 409);
    assert.equal((await readLteAnalytics(ctx))[0]!.checked, 0);
    assert.equal((await send('windows')).json()[0].end, end - 60_000);
  } finally {
    await h.close();
  }
});
