import { currentMonsterPin } from '../../src/lte/content/currentMonsterSkin';
import assert from 'node:assert/strict';
import test from 'node:test';
import { createHarness } from './harness';
import { digest } from '../src/admin/auth';
import { bootstrapAdmin } from '../src/admin/bootstrap';
import { signInWithGoogle, testClientId } from './googleOperator';
import { createDraft, mutateOccurrence } from '../src/admin/occurrences';
import { sweep } from '../src/calendar/sweep';

test('operator session, immutable content pins and calendar revisions', async () => {
  const h = await createHarness();
  const cookies: Record<string, string> = {};
  let csrf = '';
  const form = {
    skin: currentMonsterPin,
    balance: 'tpb-b2@1',
    rewardPack: 'main-managers-a@1',
    startsAt: '2026-12-04T10:00:00.000Z',
    endsAt: '2026-12-07T10:00:00.000Z',
  };
  async function request(
    method: 'GET' | 'POST',
    url: string,
    status: number,
    data: Record<string, string> = {}
  ) {
    const res = await h.app.inject({
      method,
      url,
      cookies,
      ...(method === 'POST' ? { payload: { csrf, ...data } } : {}),
    });
    assert.equal(res.statusCode, status, method + ' ' + url + ' ' + res.body);
    for (const cookie of res.cookies) cookies[cookie.name] = cookie.value;
    return res;
  }
  async function login() {
    assert.match((await request('GET', '/admin/login', 200)).body, /Continue with Google/);
    const res = await signInWithGoogle(h.app, cookies, h.clock.now());
    assert.equal(res.statusCode, 303, res.body);
    assert.equal(res.cookies.find(c => c.name === 'lte_admin')?.maxAge, 400 * 86400);
    const calendar = await request('GET', '/admin', 200);
    csrf = calendar.body.match(/name="csrf" value="([^"]+)"/)![1]!;
  }
  try {
    h.clock.set(new Date('2026-12-01T00:00:00Z'));
    h.ctx.config.googleClientId = testClientId;
    await request('GET', '/admin', 303);
    await request('GET', '/admin/current-event', 303);
    await login();
    // An already-issued cookie upgrades on its next valid request.
    await h.ctx.db.query("UPDATE admin_sessions SET expires_at=created_at + interval '12 hours'");
    const upgraded = await request('GET', '/admin', 200);
    assert.equal(upgraded.cookies.find(c => c.name === 'lte_admin')?.maxAge, 400 * 86400);
    assert.equal((await h.ctx.db.query("SELECT expires_at='infinity' AS persistent FROM admin_sessions")).rows[0].persistent, true);
    assert.match((await request('GET', '/admin/current-event', 200)).body, /No event is running/);
    await request('POST', '/admin/occurrences', 403, { ...form, csrf: 'wrong' });
    const invalid = await request('POST', '/admin/occurrences', 422, { ...form, balance: 'tpb-b4@1' });
    assert.match(invalid.body, /C\d/);
    const chooser = await request('GET', '/admin/occurrences/new', 200);
    assert.ok(chooser.body.includes('value="' + currentMonsterPin + '"'));
    await request('POST', '/admin/occurrences', 303, form);
    const id = '/admin/occurrences/occ-0001',
      duplicate = '/admin/occurrences/occ-0002';
    assert.match((await request('GET', id, 200)).body, /Player descriptor/);
    await request('POST', id + '/schedule', 303, { revision: '1' });
    await request('POST', id + '/duplicate', 303, { revision: '2' });
    await request('POST', duplicate + '/edit', 303, { ...form, revision: '1' });
    assert.match(
      (await request('POST', duplicate + '/schedule', 422, { revision: '2' })).body,
      /Overlaps occ-0001/
    );
    await request('POST', id + '/edit', 409, { revision: '2', skin: 'flash-freeze@1', reviewed: 'upcoming' });
    const change = { revision: '2', endsAt: '2026-12-08T10:00:00.000Z' };
    assert.match((await request('POST', id + '/edit', 200, change)).body, /24 hours later/);
    await request('POST', id + '/edit', 303, { ...change, reviewed: 'upcoming' });
    await request('POST', id + '/edit', 409, { ...change, reviewed: 'upcoming' });
    h.clock.set(new Date('2026-12-05T10:00:00Z'));
    await request('GET', '/admin', 200);
    const stats = () => request('GET', '/admin/current-event', 200);
    assert.match((await stats()).body, /Waiting for the first sales report/);
    await h.ctx.db.query(`INSERT INTO buckets(id,occurrence_id,bucket_no,capacity,member_count,created_at)
      VALUES('test-bucket','occ-0001',1,205,2,$1)`, [h.clock.now()]);
    await h.ctx.db.query(`INSERT INTO players(id,installation_id,secret_hash,platform,client_version,created_at)
      VALUES('p-testmember',gen_random_uuid(),decode(repeat('01',32),'hex'),'web','1.0.0',$1)`, [h.clock.now()]);
    await h.ctx.db.query(`INSERT INTO bucket_members(occurrence_id,player_id,bucket_id,slot_no,display_name,avatar_seed,joined_at,score_revision)
      VALUES('occ-0001','p-testmember','test-bucket',1,'Member',0,$1,1)`, [h.clock.now()]);
    // A deleted member leaves an allocated slot behind. Report actual membership and stored capacity.
    assert.match((await stats()).body, /1 \/ 205/);
    assert.match((await request('GET', '/admin', 200)).body, /href="\/admin\/occurrences\/occ-0001\/stats"/);
    const key = 'S'.repeat(43);
    h.ctx.config.experimentWorkerDigest = digest(key).toString('hex');
    const publish = (route: string, payload: Record<string, unknown>, token = key) =>
      h.app.inject({ method: 'POST', url: '/internal/experiment-results/' + route,
        headers: { authorization: 'Bearer ' + token }, payload });
    assert.equal((await publish('event-windows', {}, '')).statusCode, 401);
    const jobs = (await publish('event-windows', {})).json();
    assert.deepEqual(jobs.map((j: { id: string }) => j.id), ['occ-0001']);
    const oldReport = { ...jobs[0], checked: jobs[0].checked - 1, products: [] };
    assert.equal((await publish('event-sales', oldReport)).statusCode, 204);
    assert.match((await stats()).body, /Waiting for the first ad report/);
    assert.equal((await publish('event-windows', {})).json().length, 1);
    const report = { ...jobs[0], ads: [{ placement: 'event_balloon', format: 'rewarded', watches: 4, usd: 1.11, unpriced: 1 }], products: [{ sku: 'com.rockbite.getthemout.lte_offer_199', purchases: 2, usd: 4.174, unpriced: 0 }] };
    assert.equal((await publish('event-sales', report)).statusCode, 204);
    assert.equal((await publish('event-sales', { ...report, checked: report.checked - 1, products: [] })).statusCode, 204);
    assert.deepEqual((await publish('event-windows', {})).json(), []);
    const measured = (await stats()).body;
    assert.match(measured, /\$4\.17/);
    assert.match(measured, /Tracked event revenue \(USD\)<\/dt><dd>\$5\.28/);
    assert.match(measured, /Watches missing a USD value: 1/);
    assert.match(measured, /Balloon<\/th>/);
    assert.equal((await publish('event-sales', { ...report, ads: [{ ...report.ads[0], placement: 'income_boost' }] })).statusCode, 400);
    assert.equal((await publish('event-sales', { ...report, ads: [...report.ads, ...report.ads] })).statusCode, 400);
    assert.match((await request('GET', id + '/stats', 200)).body, /lte_offer_199/);
    h.clock.set(new Date(report.checked + 20 * 60_000));
    assert.equal((await publish('event-sales', { ...oldReport, checked: +h.clock.now() })).statusCode, 204);
    assert.match((await stats()).body, /Revenue update delayed/);
    assert.equal((await publish('event-sales', { ...report, checked: +h.clock.now(), products: [], ads: [] })).statusCode, 204);
    assert.match((await stats()).body, /No verified event purchases/);
    assert.match((await stats()).body, /No event ads watched/);
    h.clock.set(new Date(report.checked));
    await request('POST', id + '/cancel', 409, { revision: '3', reviewed: 'active' });
    await request('POST', id + '/edit', 400, {
      revision: '3',
      reviewed: 'active',
      endsAt: '2026-12-05T10:00:01Z',
    });
    await request('POST', id + '/stop', 409, { revision: '3', reviewed: 'active', confirm: 'oops' });
    await request('POST', id + '/stop', 303, { revision: '3', reviewed: 'active', confirm: 'occ-0001' });
    await request('POST', id + '/edit', 303, { revision: '4', note: 'Stopped' });
    const revisions = await h.ctx.db.query(
      "SELECT kind,note FROM occurrence_revisions WHERE occurrence_id='occ-0001' ORDER BY revision"
    );
    assert.deepEqual(
      revisions.rows.map((r) => r.kind),
      ['create', 'schedule', 'edit', 'stop', 'edit']
    );
    assert.equal(revisions.rows[4].note, 'Stopped');
    await request(
      'GET',
      '/admin/content?skin=' + encodeURIComponent(currentMonsterPin) + '&balance=tpb-b2%401&rewardPack=main-managers-a%401',
      200
    );
    await request('GET', '/admin/content/skin/' + currentMonsterPin.replace('@', '/') + '/assets/icon.webp', 200);
    await h.ctx.db.query(
      "INSERT INTO players(id,installation_id,secret_hash,platform,client_version,created_at) VALUES('p-ani',gen_random_uuid(),decode(repeat('01',32),'hex'),'web','1.0.0',$1)",
      [h.clock.now()]
    );
    for (const action of ['block', 'unblock']) {
      await request('POST', '/admin/players', 409, { id: 'p-ani', action });
      const player = await h.ctx.db.query("SELECT blocked FROM players WHERE id='p-ani'");
      assert.equal(player.rows[0].blocked, false);
    }
    // Insert the later run first. The calendar must still show the next start at the top.
    for (const [skin, rewardPack, start, end, id] of [
      [currentMonsterPin, 'main-managers-a@1', '12', '15', 'occ-0003'],
      ['flash-freeze@2', 'flash-freeze-managers@1', '08', '11', 'occ-0004'],
    ]) {
      await request('POST', '/admin/occurrences', 303, {
        ...form, skin, rewardPack,
        startsAt: '2026-12-' + start + 'T10:00:00Z', endsAt: '2026-12-' + end + 'T10:00:00Z',
      });
      await request('POST', '/admin/occurrences/' + id + '/schedule', 303, { revision: '1' });
    }
    const calendar = (await request('GET', '/admin', 200)).body;
    const upcoming = calendar.slice(calendar.indexOf('<h2>Upcoming</h2>'), calendar.indexOf('<summary>Drafts'));
    assert.deepEqual([...upcoming.matchAll(/<h3><a [^>]+>([^<]+)<\/a>/g)].map(m => m[1]),
      ['Flash Freeze', 'Monster Evacuation']);
    for (const label of ['Mini Seesaw', '3 × Field Medic', '600 cash', 'First place', '#e9f1fd'])
      assert.ok(upcoming.includes(label), label);
    await request('GET', '/admin/assets/portraits.webp', 200);
    h.clock.set(new Date('2027-12-05T10:00:00Z'));
    const renewed = await request('GET', '/admin', 200);
    assert.equal(renewed.cookies.find(c => c.name === 'lte_admin')?.maxAge, 400 * 86400);
    h.clock.set(new Date('2028-12-05T10:00:00Z'));
    await request('GET', '/admin', 200);
    const oldToken = cookies.lte_admin!;
    await request('POST', '/admin/logout', 303);
    cookies.lte_admin = oldToken;
    await request('GET', '/admin', 303);
    const now = h.clock.now();
    // Google must verify the account and the sign-in must match this browser and app.
    for (const [claims, message] of [
      [{ email: 'someone@gmail.com', hd: undefined }, /does not have dashboard access/],
      [{ email_verified: false }, /verified email address/],
      [{ nonce: 'replayed' }, /did not match this browser/],
      [{ aud: 'another-app' }, /another app/],
      [{ exp: Math.floor(+now / 1000) - 3600 }, /expired/],
    ] as const) {
      const rejected = await signInWithGoogle(h.app, cookies, now, claims);
      assert.equal(rejected.statusCode, 403, JSON.stringify(claims));
      assert.match(rejected.body, message);
      assert.equal(rejected.cookies.some(c => c.name === 'lte_admin' && c.value), false);
    }
    const forged = await h.app.inject({ method: 'POST', url: '/admin/auth/google/callback', cookies,
      payload: { id_token: 'x.y.z', state: 'guess' } });
    assert.match(forged.body, /attempt expired/);
    // A second teammate joins as Editor and can open Players but not Users.
    const other: Record<string, string> = {};
    const joined = await signInWithGoogle(h.app, other, now, { email: 'Teammate@rockbitegames.com', name: 'Team Mate' }, '?next=' + encodeURIComponent('/admin/players?id=x'));
    assert.equal(joined.headers.location, '/admin/players?id=x');
    assert.equal((await h.app.inject({ url: '/admin/users', cookies: other })).statusCode, 403);
    await bootstrapAdmin(h.ctx.db, h.ctx.config.googleDomain, 'tester@rockbitegames.com');
    await signInWithGoogle(h.app, cookies, now);
    const users = (await request('GET', '/admin/users', 200)).body;
    assert.match(users, /Team Mate/);
    assert.match(users, /tester@rockbitegames.com/);
    assert.match(users, /Test Operator <span class="you">You/);
    // Removing a teammate ends their sessions and blocks their next sign-in.
    csrf = users.match(/name="csrf" value="([^"]+)"/)![1]!;
    await request('POST', '/admin/users', 303, { username: 'teammate@rockbitegames.com', action: 'disable', revision: '1' });
    assert.equal((await h.app.inject({ url: '/admin', cookies: other })).statusCode, 303);
    const removed = await signInWithGoogle(h.app, other, now, { email: 'teammate@rockbitegames.com' });
    assert.equal(removed.statusCode, 403);
    assert.match(removed.body, /does not have dashboard access/);
    assert.doesNotMatch(removed.body, /tester@rockbitegames.com/);
    await request('POST', '/admin/users', 400, { username: 'tester@rockbitegames.com', action: 'disable' });
    await request('POST', '/admin/users', 303, { username: 'teammate@rockbitegames.com', action: 'enable', revision: '2' });
    assert.equal((await signInWithGoogle(h.app, other, now, { email: 'teammate@rockbitegames.com' })).statusCode, 303);
  } finally {
    await h.close();
  }
});

test('event reward previews follow each scheduled package and use catalog defaults only for unscheduled themes', async t => {
  const { app, ctx, clock, close } = await createHarness();
  t.after(close);
  const now = clock.now().getTime(), day = 86400000;
  const instant = (days: number) => new Date(now + day * days);
  const cookie = 'test-rewards-session';
  await ctx.db.query("INSERT INTO admin_users VALUES('tester','unused',false,$1)", [clock.now()]);
  await ctx.db.query(
    "INSERT INTO admin_sessions(token_hash,username,csrf_token,created_at,expires_at) VALUES($1,'tester','test-token',$2,$3)",
    [digest(cookie), clock.now(), instant(30)]);
  const schedule = async (days: number, skin: string, balance: string, rewardPack: string) => {
    const id = await createDraft(ctx, { skin, balance, rewardPack,
      startsAt: instant(days).toISOString(), endsAt: instant(days+1).toISOString() }, 'test');
    await mutateOccurrence(ctx, id, 'schedule', { revision: '1' }, 'test');
  };
  const oldZombie = ['zombie-outbreak@2', 'tpb-mini-leftbehind@1', 'zombie-outbreak-managers@3'] as const;
  const godzilla = ['godzilla-evacuation@23', 'tpb-genericparty@1', 'main-managers-a@3'] as const;
  await schedule(1, ...godzilla);
  await schedule(2, ...oldZombie);
  await schedule(3, ...oldZombie);
  clock.set(instant(1.5));
  await sweep(ctx, ctx.calendar);

  const summarize = t.mock.method(ctx.content, 'summarize');
  const fetchCards = async () => {
    const res = await app.inject({ url: '/admin/event-rewards', cookies: { lte_admin: cookie } });
    assert.equal(res.statusCode, 200, res.body);
    return res.body.split('<section><h2>').slice(1).map(card => card.split('</section>')[0]);
  };
  const cards = await fetchCards();
  assert.equal(cards.length, 9);
  assert.match(cards[0], /^Monster Evacuation<\/h2>/);
  assert.match(cards[1], /^Zombie Outbreak<\/h2>[\s\S]*Final milestone · Stage 10<\/h3>/);
  assert.match(cards[1], /href="\/admin\/content\/reward-pack\/zombie-outbreak-managers\/3"/);
  assert.match(cards[2], /^Flash Freeze<\/h2>/);
  assert.deepEqual(summarize.mock.calls.slice(0, 2).map(call => call.arguments.map(ref => ref.id + '@' + ref.version)), [
    godzilla,
    oldZombie,
  ]);

  await schedule(4, 'zombie-outbreak@10', 'idle-outpost-b3@2', 'zombie-outbreak-managers@5');
  const updated = await fetchCards();
  assert.equal(updated.length, 10);
  assert.match(updated[1], /Final milestone · Stage 10<\/h3>/);
  assert.match(updated[2], /^Zombie Outbreak<\/h2>[\s\S]*Final milestone · Stage 50<\/h3>/);
  assert.match(updated[2], /href="\/admin\/content\/reward-pack\/zombie-outbreak-managers\/5"/);
});
