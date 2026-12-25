import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import test from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import type { Pool } from 'pg';
import { digest, newToken } from '../src/admin/auth';
import { vestingHooks } from '../src/awards/vesting';
import { processBucketFinalizations } from '../src/competition/finalizationWorker';
import { joinOccurrence } from '../src/competition/joinOccurrence';
import { sweepBans } from '../src/players/bans';
import { competitionFixture, gate } from './competitionFixture';

const id = 'p-concurrent1';
const endpoint = '/admin/players/moderation';
const fields = (markup: string) =>
  Object.fromEntries([...markup.matchAll(/type="hidden" name="(\w+)" value="([^"]*)"/g)].map((m) => [m[1], m[2]]));
const proposal = (scope = 'online') => ({
  id,
  action: 'ban',
  scope,
  duration: '1h',
  reason: 'Event rules',
  request: randomUUID(),
});

async function fixture() {
  const h = await competitionFixture();
  const { app, ctx, clock } = h;
  const secret = newToken(),
    session = newToken(),
    csrf = newToken();
  ctx.config.moderators = ['support'];
  ctx.config.playerDataOperators = ['support'];
  const cookies = { lte_admin: session };
  await ctx.db.query("INSERT INTO admin_users(username,created_at) VALUES('support',now())");
  await ctx.db.query(
    "INSERT INTO admin_sessions(token_hash,username,csrf_token,created_at,expires_at) VALUES($1,'support',$2,now(),'infinity')",
    [digest(session), csrf]
  );
  await ctx.db.query('UPDATE players SET secret_hash=$1,campaign_score=170045 WHERE id=$2', [
    createHash('sha256').update(Buffer.from(secret, 'base64url')).digest(),
    id,
  ]);
  const headers = {
    'x-game-client-id': ctx.config.gameClientId,
    'x-client-version': '0.1.10',
    'x-client-platform': 'web',
    authorization: 'Bearer ' + id + '.' + secret,
  };
  const get = (path = '') => app.inject({ url: '/v1/account' + path, headers });
  const post = (data: Record<string, string>, url = endpoint) =>
    app.inject({ url, method: 'POST', cookies, payload: { csrf, ...data } });
  const profile = async () => (await app.inject({ url: '/admin/players?id=' + id, cookies })).body;
  const preview = async (data: Record<string, string>) => {
    const response = await post(data);
    assert.equal(response.statusCode, 200);
    const form = fields(response.body);
    assert.ok(form.token);
    return form;
  };
  const change = async (action: string, duration = 'Permanent') => {
    const form = fields(await profile());
    return preview({
      id,
      target: form.target,
      scope: form.scope,
      request: form.request,
      reason: 'Review',
      action,
      duration,
    });
  };
  const confirm = async (data: Record<string, string>) => {
    const res = await post(data);
    assert.equal(res.statusCode, 303);
    assert.equal(res.headers.location, '/admin/players?id=' + id);
  };
  const award = (stage: number) =>
    ctx.db.query(
      `INSERT INTO awards
    (id,occurrence_id,player_id,kind,stage,reward_pack,items,state,vested_at,expires_at)
    VALUES($1,'occ-0001',$2,'stage',$3,'gems-and-boxes-a@1','[{"kind":"gems","amount":"20"}]','vested',$4,$5)`,
      ['award-' + stage, id, stage, clock.now(), new Date(+clock.now() + 86400000)]
    );
  const actions = async () =>
    (await ctx.db.query('SELECT * FROM player_moderation_actions WHERE player_id=$1 ORDER BY id', [id])).rows;
  return { ...h, post, get, headers, profile, preview, confirm, change, award, actions };
}

test('retired forms cannot write, moderation checks permissions and binds edits to one revision of one ban', async (t) => {
  const h = await fixture();
  t.after(h.close);
  const page = await h.profile();
  assert.match(page, /Nickname history/);
  assert.match(page, /Data Management/);
  assert.doesNotMatch(page, /value="(?:un)?block"/);
  assert.equal((await h.post({ ...proposal(), reason: ' ' })).statusCode, 400);
  assert.equal((await h.post({ ...proposal(), duration: 'Custom', custom: '2020-01-01T00:00' })).statusCode, 400);
  const first = await h.preview(proposal('gameplay'));
  h.ctx.config.moderators = [];
  for (const [url, form] of [
    [endpoint, first],
    [endpoint, proposal()],
    ['/admin/players', { id, action: 'block' }],
  ] as const)
    assert.equal((await h.post(form, url)).statusCode, 403);
  assert.doesNotMatch(await h.profile(), /Preview action/);
  h.ctx.config.moderators = ['support'];
  assert.equal((await h.post({ ...first, reason: 'Changed' })).statusCode, 409);
  assert.equal((await h.get()).statusCode, 200);
  await h.confirm(first);
  const old = await h.post({ id, action: 'unblock' }, '/admin/players');
  assert.equal(old.statusCode, 409);
  assert.match(old.body, /Refresh/);
  const release = await h.change('release');
  await h.confirm(await h.change('adjust', '7d'));
  assert.match((await h.post(release)).headers.location!, /changed=1/);
  await h.confirm(await h.change('adjust', '24h'));
  await h.confirm(await h.change('release'));
  await h.confirm(await h.preview(proposal('gameplay')));
  assert.match((await h.post(release)).headers.location!, /changed=1/);
  assert.equal((await h.get('/restriction')).json().restriction.scope, 'gameplay');
  assert.deepEqual(
    (await h.actions()).map((a) => a.action),
    ['ban', 'extend', 'shorten', 'release', 'ban']
  );
});

test('legacy unblock before reconciliation preserves progress, but old writes cannot reverse newer decisions', async (t) => {
  const h = await fixture();
  t.after(h.close);
  const legacy = (blocked: boolean) => h.ctx.db.query('UPDATE players SET blocked=$1 WHERE id=$2', [blocked, id]);
  await h.award(1);
  await legacy(true);
  await legacy(false);
  await sweepBans(h.ctx);
  assert.equal((await h.get('/restriction')).json().restriction, null);
  assert.equal((await h.get()).statusCode, 200);
  assert.equal((await h.ctx.db.query('SELECT 1 FROM players WHERE id=$1 AND campaign_score=170045', [id])).rowCount, 1);
  assert.equal((await h.ctx.db.query('SELECT 1 FROM bucket_members WHERE player_id=$1', [id])).rowCount, 1);
  assert.equal((await h.ctx.db.query('SELECT 1 FROM awards WHERE cancelled_at IS NULL')).rowCount, 1);
  await h.confirm(await h.preview({ ...proposal('gameplay'), duration: 'Permanent' }));
  await legacy(false);
  assert.equal((await h.get()).statusCode, 403);
  assert.equal((await h.get('/restriction')).json().restriction.scope, 'gameplay');
  await h.confirm(await h.change('release'));
  await legacy(true);
  assert.equal((await h.get()).statusCode, 200);
  assert.equal((await h.get('/restriction')).json().restriction, null);
});

test('preview survives score changes and delivery, audit records actual impact, expiry never restores standings', async (t) => {
  const h = await fixture();
  t.after(h.close);
  await h.award(1);
  await h.award(2);
  await h.ctx.db.query("UPDATE occurrences SET ends_at=ends_at+interval '1 day'");
  const form = await h.preview(proposal());
  await h.ctx.db.query(
    "UPDATE bucket_members SET score='200',score_updates=score_updates+1 WHERE player_id='p-concurrent2'"
  );
  const ack = await h.app.inject({ method: 'POST', url: '/v1/awards/award-1/ack', headers: h.headers });
  assert.equal(ack.statusCode, 200);
  await Promise.all([h.confirm(form), h.confirm(form)]);
  const [ban] = await h.actions();
  assert.equal(ban.affected.events[0].place, 2);
  assert.deepEqual(
    ban.affected.rewards.map((a: { id: string }) => a.id),
    ['award-2']
  );
  assert.equal((await h.get('/restriction')).json().restriction.scope, 'online');
  assert.equal((await h.get()).json().error.code, 'player_blocked');
  h.clock.set(new Date(+h.clock.now() + 3600001));
  await Promise.all([sweepBans(h.ctx), sweepBans(h.ctx)]);
  assert.equal((await h.get()).statusCode, 200);
  assert.deepEqual(
    (await h.actions()).map((a) => a.action),
    ['ban', 'expiry']
  );
  await assert.rejects(joinOccurrence(h.ctx, 'occ-0001', id), { code: 'occurrence_closed' });
  const retry = await h.app.inject({ method: 'POST', url: '/v1/awards/award-2/ack', headers: h.headers });
  assert.equal(retry.statusCode, 404);
  const report = async (score: number) =>
    (await h.ctx.db.query('UPDATE players SET campaign_score=$2 WHERE id=$1 RETURNING campaign_score', [id, score]))
      .rows[0].campaign_score;
  assert.equal(await report(170045), null);
  assert.equal(Number(await report(170046)), 170046);
});

// Observe real lock contention without matching query text or relying on timer order.
async function waiter(db: Pool, blocker: number) {
  for (let i = 0; i < 120; i++) {
    const { rows } = await db.query('SELECT pid FROM pg_stat_activity WHERE $1=ANY(pg_blocking_pids(pid))', [blocker]);
    if (rows.length) return Number(rows[0].pid);
    await wait(10);
  }
  assert.fail('Expected a concurrent transaction to wait for the lock');
}

test('confirmation waits for an in-flight claim and never cancels its delivered reward', async (t) => {
  const h = await fixture();
  t.after(h.close);
  await h.award(1);
  const form = await h.preview(proposal());
  const payload = {
    playerId: id,
    revision: 0,
    sourceRevision: 0,
    requestId: randomUUID(),
    awardIds: ['award-1'],
    snapshot: {
      version: 1,
      profile: { name: 'Player', avatar: 'pilot' },
      events: [],
      campaign: { version: 3, location: 0, levelIndex: 3, run: {}, gems: '2e1', lteAwardsApplied: ['award-1'] },
    },
  };
  // Hold the award until the claim owns the player and moderation waits behind it.
  const holder = await h.ctx.db.connect();
  try {
    await holder.query('BEGIN');
    const {
      rows: [locked],
    } = await holder.query('SELECT pg_backend_pid() AS pid FROM awards FOR UPDATE');
    const claim = h.app
      .inject({ method: 'POST', url: '/v1/account/award-claims', headers: h.headers, payload })
      .then((r) => r);
    const claiming = await waiter(h.ctx.db, locked.pid);
    const confirming = h.confirm(form);
    await waiter(h.ctx.db, claiming);
    await holder.query('COMMIT');
    const [response] = await Promise.all([claim, confirming]);
    assert.equal(response.statusCode, 200);
  } finally {
    holder.release(true);
  }
  const row = (await h.ctx.db.query('SELECT state,cancelled_at FROM awards')).rows[0];
  assert.equal(row.state, 'delivered');
  assert.equal(row.cancelled_at, null);
  assert.deepEqual((await h.actions())[0].affected.rewards, []);
  assert.equal((await h.ctx.db.query('SELECT 1 FROM award_claim_receipts')).rowCount, 1);
  await h.confirm(await h.change('release'));
  await assert.rejects(joinOccurrence(h.ctx, 'occ-0001', id), { code: 'occurrence_closed' });
});

test('confirmation racing locked finalization preserves final results and rank rewards', async (t) => {
  const h = await fixture();
  t.after(h.close);
  // Rank awards require a score above the first milestone.
  await h.ctx.db.query('UPDATE bucket_members SET score=$1 WHERE player_id=$2', ['1' + '0'.repeat(72), id]);
  const form = await h.preview({ ...proposal(), duration: '7d' });
  h.clock.set(new Date(+h.clock.now() + 3660000));
  await h.ctx.db.query("UPDATE occurrences SET state='ended'");
  const hooks = vestingHooks(30, h.ctx.content),
    entered = gate(),
    finish = gate();
  let finalizer = 0;
  const finalizing = processBucketFinalizations(
    h.ctx,
    {
      ...hooks,
      async onBucketFinalized(tx, event) {
        await hooks.onBucketFinalized(tx, event);
        finalizer = (await tx.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
        entered.release();
        await finish.promise;
      },
    },
    'occ-0001'
  );
  await Promise.race([entered.promise, finalizing.then(() => assert.fail('Bucket did not finalize'))]);
  const confirming = h.confirm(form);
  try {
    await waiter(h.ctx.db, finalizer);
  } finally {
    finish.release();
  }
  await Promise.all([confirming, finalizing]);
  const [action] = await h.actions();
  assert.deepEqual(action.affected.events, []);
  assert.deepEqual(action.affected.rewards, []);
  assert.equal(
    (await h.ctx.db.query('SELECT 1 FROM bucket_members WHERE player_id=$1 AND final_place IS NOT NULL', [id]))
      .rowCount,
    1
  );
  assert.equal(
    (await h.ctx.db.query("SELECT 1 FROM awards WHERE player_id=$1 AND kind='rank' AND cancelled_at IS NULL", [id]))
      .rowCount,
    1
  );
});

test('a newer decision or deletion invalidates an open preview and expiry works without a worker', async (t) => {
  const h = await fixture();
  t.after(h.close);
  const stale = await h.preview({ ...proposal(), duration: '7d' });
  const accepted = await h.preview(proposal());
  await h.confirm(accepted);
  h.clock.set(new Date(+h.clock.now() + 3600000));
  assert.equal((await h.get()).statusCode, 200);
  // A delayed retry of the original POST must succeed without reopening it.
  await h.confirm(accepted);
  assert.deepEqual(
    (await h.actions()).map((a) => a.action),
    ['ban', 'expiry']
  );
  assert.equal((await h.post(stale)).statusCode, 409);
  assert.equal((await h.get('/restriction')).json().restriction, null);
  const pending = await h.preview(proposal());
  await h.ctx.db.query('UPDATE players SET deleted_at=now(),blocked=true WHERE id=$1', [id]);
  assert.equal((await h.post(pending)).statusCode, 410);
  assert.equal((await h.get()).statusCode, 410);
});

test('legacy purchase recovery stays idempotent under both scopes without granting game access', async (t) => {
  const h = await fixture();
  t.after(h.close);
  const original = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = original;
  });
  h.ctx.config.purchaseValidatorUrl = 'https://validator.invalid';
  globalThis.fetch = async (url) => {
    assert.equal(String(url), 'https://validator.invalid/api/v1/verify');
    return Response.json({ success: true, transactionId: 'fictional-order' });
  };
  const claim = () =>
    h.app.inject({
      method: 'POST',
      url: '/v1/legacy-ad-tickets/claim',
      headers: h.headers,
      payload: { purchaseToken: 'fictional-purchase' },
    });
  for (const scope of ['online', 'gameplay']) {
    await h.confirm(await h.preview(proposal(scope)));
    const first = await claim();
    assert.equal(first.statusCode, 200);
    assert.equal(first.json().remaining, '1000');
    assert.deepEqual((await claim()).json(), first.json());
    assert.equal((await h.get()).statusCode, 403);
    assert.equal((await h.get('/restriction')).json().restriction.scope, scope);
    await h.confirm(await h.change('release'));
  }
  assert.equal((await h.ctx.db.query('SELECT 1 FROM legacy_ticket_wallets')).rowCount, 1);
});
