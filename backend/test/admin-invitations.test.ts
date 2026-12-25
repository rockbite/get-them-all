import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { digest } from '../src/admin/auth';
import { bootstrapAdmin } from '../src/admin/bootstrap';
import { signInWithGoogle, testClientId } from './googleOperator';
import { createHarness } from './harness';

const admin = 'tester@rockbitegames.com';
const address = 'reviewer@example.org';
const sender = 'Get Them Out <getthemout@mail.rockbitegames.com>';
const secret = 'test-only-secret';
const dashboard = 'https://test.example.org/admin';

async function setup(t: TestContext) {
  const { app, ctx, clock, close } = await createHarness(undefined, {
    googleClientId: testClientId, googleDomain: 'rockbitegames.com', resendApiKey: secret,
    emailFrom: sender, adminDashboardUrl: dashboard,
  });
  t.after(close);
  const db = ctx.db, cookies = {}, now = clock.now();
  await signInWithGoogle(app, cookies, now);
  await bootstrapAdmin(db, ctx.config.googleDomain, admin);
  const csrf = (await db.query('SELECT csrf_token FROM admin_sessions WHERE username=$1', [admin])).rows[0].csrf_token;
  const post = (action: string, fields: Record<string, string> = {}) =>
    app.inject({ method: 'POST', url: '/admin/users', cookies, headers: { host: 'untrusted.example.com' },
      payload: { csrf, action, username: address, ...fields } });
  const users = async () => (await app.inject({ url: '/admin/users', cookies })).body;
  const invitation = async () => (await db.query('SELECT * FROM admin_invitations WHERE email=$1', [address])).rows[0];
  const messages: { from: string; to: string[]; text: string; html: string; headers: Headers; saved: string }[] = [];
  let respond = async () => Response.json({ id: 'provider-' + messages.length });
  const original = globalThis.fetch;
  t.mock.method(globalThis, 'fetch', async (url: string, init?: RequestInit) => {
    if (url === 'https://www.googleapis.com/oauth2/v3/certs') return original(url, init);
    if (url !== 'https://api.resend.com/emails' || init?.method !== 'POST') throw Error('Unexpected request');
    const mail = JSON.parse(String(init.body));
    const saved = await db.query('SELECT send_status FROM admin_invitations WHERE email=$1', [mail.to[0]]);
    messages.push({ ...mail, headers: new Headers(init.headers), saved: saved.rows[0]?.send_status });
    return respond();
  });
  return { app, db, ctx, now, users, post, invitation, messages, replyWith: (fn: typeof respond) => { respond = fn; } };
}

test('failed send leaves a pending invitation, retry rotates proof, and acceptance and role changes update Users', async t => {
  const { app, db, now, users, post, invitation, messages, replyWith } = await setup(t);
  assert.match(await users(), /value="viewer" selected>Viewer/);
  replyWith(async () => new Response('sensitive provider text ' + secret, { status: 403 }));
  assert.equal((await post('invite', { username: '  Reviewer@EXAMPLE.ORG ' })).statusCode, 303);
  const first = await invitation();
  assert.equal(first.send_status, 'failed');
  assert.equal(first.send_error_code, 'http_403');
  assert.equal(first.invited_by, admin);
  assert.equal(first.role, 'viewer');
  assert.equal(messages[0].saved, 'sending');
  const failed = await users();
  assert.match(failed, /Pending invitations/);
  assert.match(failed, /Send failed/);
  assert.match(failed, /Resend invitation/);
  assert.doesNotMatch(failed, /test-only-secret|sensitive provider text|#invite=/);
  assert.equal((await post('invite')).statusCode, 409);
  assert.equal(messages.length, 1);

  replyWith(async () => Response.json({ id: 'mail-2' }));
  const retry = { attempt: first.send_attempt_id, role: 'admin' };
  assert.equal((await post('resend', retry)).statusCode, 303);
  assert.equal((await post('resend', retry)).statusCode, 409);
  const saved = await invitation();
  assert.equal(saved.provider_message_id, 'mail-2');
  assert.equal(saved.send_status, 'accepted');
  assert.equal(saved.send_error_code, null);
  assert.equal(saved.role, 'viewer');
  assert.notEqual(saved.send_attempt_id, first.send_attempt_id);
  assert.equal((await db.query('SELECT * FROM admin_invitations')).rowCount, 1);
  assert.equal(messages.length, 2);
  const mail = messages[1];
  assert.equal(mail.headers.get('Authorization'), 'Bearer ' + secret);
  assert.equal(mail.headers.get('Idempotency-Key'), 'dashboard-invite/' + saved.send_attempt_id);
  assert.equal(mail.from, sender);
  assert.deepEqual(mail.to, [address]);
  for (const body of [mail.text, mail.html]) {
    assert.match(body, /Viewer/);
    assert.match(body, /Continue with Google/);
    assert.ok(body.includes(address) && body.includes(dashboard + '/login#invite='));
    assert.doesNotMatch(body, /untrusted|test-only-secret/);
  }
  const pending = await users();
  assert.match(pending, /Accepted by Resend/);
  assert.match(pending, /Delivery unconfirmed/);
  assert.doesNotMatch(pending, />Delivered</);
  const proof = mail.text.split('#invite=')[1];
  assert.deepEqual(saved.email_proof_hash, digest(proof));
  const guest = {}, login = (value: string) => signInWithGoogle(app, guest, now, { email: address, hd: undefined }, '', value);
  assert.equal((await login(messages[0].text.split('#invite=')[1])).statusCode, 403);
  assert.equal((await login(proof)).headers.location, '/admin/statistics');
  const active = await users();
  assert.doesNotMatch(active, /Pending invitations/);
  assert.match(active, /reviewer@example.org[\s\S]*Viewer[\s\S]*Active[\s\S]*tester@rockbitegames.com[\s\S]*Accepted by Resend/);
  assert.equal((await post('revoke', { attempt: saved.send_attempt_id })).statusCode, 409);
  const players = async () => (await app.inject({ url: '/admin/players', cookies: guest })).statusCode;
  assert.equal(await players(), 403);
  const promote = { role: 'editor', revision: '1' };
  assert.equal((await post('change_role', promote)).statusCode, 303);
  assert.equal(await players(), 200);
  assert.equal((await post('change_role', promote)).statusCode, 409);
  assert.equal((await post('change_role', { role: 'viewer', revision: '2' })).statusCode, 303);
  assert.equal(await players(), 403);
  assert.equal((await post('disable', { revision: '3' })).statusCode, 303);
  assert.equal((await post('invite')).statusCode, 409);
  assert.equal((await login(proof)).statusCode, 403);
  const log = (await db.query('SELECT * FROM admin_access_log WHERE target=$1 ORDER BY id', [address])).rows;
  assert.deepEqual(log.map(row => row.action), ['invite', 'resend', 'accept', 'change_role', 'change_role', 'remove']);
  assert.ok(log.every(row => row.actor === (row.action === 'accept' ? address : admin) && +row.occurred_at === +now));
  assert.equal(log[3].previous_role, 'viewer');
  assert.equal(log[3].new_role, 'editor');
  assert.match(await users(), /Viewer → Editor/);
});

test('stale send responses and forms cannot replace a newer invitation or undo revocation', async t => {
  const { app, now, post, invitation, replyWith, messages } = await setup(t);
  let notify!: () => void, finish!: (response: Response) => void;
  const started = new Promise<void>(resolve => { notify = resolve; });
  const slow = new Promise<Response>(resolve => { finish = resolve; });
  replyWith(async () => { notify(); return slow; });
  const pending = post('invite', { role: 'editor' }).then(r => r.statusCode);
  await Promise.race([started, pending.then(() => assert.fail('Did not send'))]);
  const attempt = (await invitation()).send_attempt_id;
  assert.equal((await post('revoke', { attempt })).statusCode, 303);
  assert.equal((await invitation()).email_proof_hash, null);
  assert.equal((await invitation()).sending_proof_hash, null);
  const login = () => signInWithGoogle(app, {}, now, { email: address, hd: 'example.org' });
  assert.equal((await login()).statusCode, 403);
  replyWith(async () => Response.json({ id: 'new' }));
  assert.equal((await post('invite')).statusCode, 303);
  finish(Response.json({ id: 'old' }));
  assert.equal(await pending, 303);
  assert.equal((await invitation()).provider_message_id, 'new');
  assert.equal((await post('revoke', { attempt })).statusCode, 409);
  assert.equal(messages.length, 2);
  assert.equal((await login()).headers.location, '/admin/statistics');
});

test('only authorized and valid requests send, and production links use the fixed dashboard origin', async t => {
  const { app, db, ctx, now, users, post, messages, invitation, replyWith } = await setup(t);
  assert.equal((await post('invite', { csrf: 'wrong' })).statusCode, 403);
  assert.equal((await post('invite', { username: 'one@example.org,two@example.org' })).statusCode, 400);
  assert.equal((await post('invite', { role: 'owner' })).statusCode, 400);
  assert.equal((await post('change_role', { username: admin, revision: '2', role: 'viewer' })).statusCode, 400);
  const cookies = {}, editor = 'editor@rockbitegames.com';
  await signInWithGoogle(app, cookies, now, { email: editor });
  const csrf = (await db.query('SELECT csrf_token FROM admin_sessions WHERE username=$1', [editor])).rows[0].csrf_token;
  for (const action of ['invite', 'resend', 'revoke', 'change_role']) {
    const res = await app.inject({ method: 'POST', url: '/admin/users', cookies,
      payload: { csrf, action, username: address, role: 'admin' } });
    assert.equal(res.statusCode, 403);
  }
  assert.equal(await invitation(), undefined);
  ctx.config.env = 'staging';
  ctx.config.adminDashboardUrl = undefined;
  assert.equal((await post('invite')).statusCode, 303);
  assert.match(await users(), /Check server mail settings/);
  ctx.config.env = 'production';
  ctx.config.adminDashboardUrl = dashboard;
  ctx.config.resendApiKey = undefined;
  const resend = async () => post('resend', { attempt: (await invitation()).send_attempt_id });
  assert.equal((await resend()).statusCode, 303);
  assert.equal(messages.length, 0);
  ctx.config.resendApiKey = secret;
  assert.equal((await resend()).statusCode, 303);
  assert.ok(messages[0].text.includes('https://get-them-out-api-production.up.railway.app/admin/login#invite='));
  ctx.config.env = 'local';
  ctx.config.adminDashboardUrl = undefined;
  replyWith(async () => { throw Error(secret); });
  assert.equal((await resend()).statusCode, 303);
  assert.ok(messages[1].text.includes('http://127.0.0.1:' + ctx.config.port + '/admin/login#invite='));
  assert.equal((await invitation()).send_error_code, 'unknown');
  assert.match(await users(), /No confirmation from Resend/);
});

test('two Admins cannot remove and demote each other concurrently', async t => {
  const { app, db, now, post } = await setup(t);
  const other = 'other@rockbitegames.com', cookies = {};
  await signInWithGoogle(app, cookies, now, { email: other });
  assert.equal((await post('change_role', { username: other, revision: '1', role: 'admin' })).statusCode, 303);
  const csrf = (await db.query('SELECT csrf_token FROM admin_sessions WHERE username=$1', [other])).rows[0].csrf_token;
  const results = await Promise.all([
    post('change_role', { username: other, revision: '2', role: 'viewer' }),
    app.inject({ method: 'POST', url: '/admin/users', cookies, payload: { csrf, action: 'disable', username: admin, revision: '2' } }),
  ]);
  assert.deepEqual(results.map(r => r.statusCode).sort(), [303, 403]);
  assert.equal((await db.query("SELECT 1 FROM admin_users WHERE role='admin' AND NOT disabled")).rowCount, 1);
});

test('a stale Users form cannot restore a different role or replay an earlier access change', async t => {
  const { app, db, now, users, post } = await setup(t);
  const username = 'teammate@rockbitegames.com';
  await signInWithGoogle(app, {}, now, { email: username });
  const revision = async () => {
    const form = (await users()).split('id="access-' + username + '"')[1].split('</dialog>')[0];
    return form.match(/name="revision" value="(\d+)"/)![1];
  };
  const change = async (action: string, role?: string) => {
    const res = await post(action, { username, revision: await revision(), ...(role && { role }) });
    assert.equal(res.statusCode, 303, res.body);
  };
  await change('change_role', 'viewer');
  await change('disable');
  const stale = { username, revision: await revision() };
  assert.match(await users(), /Restore access as Viewer/);
  await change('enable');
  await change('change_role', 'admin');
  await change('disable');
  assert.equal((await post('enable', stale)).statusCode, 409);
  assert.equal((await post('enable', { username })).statusCode, 409);
  assert.deepEqual((await db.query('SELECT role,disabled FROM admin_users WHERE username=$1', [username])).rows,
    [{ role: 'admin', disabled: true }]);
  await change('enable');
  await change('change_role', 'viewer');
  await change('disable');
  assert.equal((await post('enable', stale)).statusCode, 409);
  await change('enable');
  const current = { username, revision: await revision() };
  await change('signout');
  for (const action of ['disable', 'signout', 'change_role'])
    assert.equal((await post(action, { ...current, role: 'admin' })).statusCode, 409);
});

test('a rejected resend keeps the previous email usable and rejects the failed proof', async t => {
  const { app, now, post, invitation, messages, replyWith } = await setup(t);
  await post('invite');
  const first = await invitation();
  replyWith(async () => new Response('', { status: 422 }));
  assert.equal((await post('resend', { attempt: first.send_attempt_id })).statusCode, 303);
  const failed = await invitation();
  assert.equal(failed.send_status, 'failed');
  assert.deepEqual(failed.email_proof_hash, first.email_proof_hash);
  assert.equal(failed.sending_proof_hash, null);
  const login = (index: number) =>
    signInWithGoogle(app, {}, now, { email: address, hd: undefined }, '', messages[index].text.split('#invite=')[1]);
  assert.equal((await login(1)).statusCode, 403);
  assert.equal((await login(0)).statusCode, 303);
  assert.equal((await invitation()).email_proof_hash, null);
});

test('a timeout preserves both possible links until a confirmed resend replaces them', async t => {
  const { app, now, post, invitation, messages, replyWith } = await setup(t);
  const resend = async () => post('resend', { attempt: (await invitation()).send_attempt_id });
  const proof = (index: number) => messages[index].text.split('#invite=')[1];
  await post('invite');
  replyWith(async () => { throw Error('Timed out'); });
  assert.equal((await resend()).statusCode, 303);
  const unknown = await invitation();
  assert.equal(unknown.send_error_code, 'unknown');
  assert.deepEqual(unknown.email_proof_hash, digest(proof(0)));
  assert.deepEqual(unknown.sending_proof_hash, digest(proof(1)));
  replyWith(async () => Response.json({ id: 'replacement' }));
  assert.equal((await resend()).statusCode, 303);
  const replaced = await invitation();
  assert.deepEqual(replaced.email_proof_hash, digest(proof(2)));
  assert.equal(replaced.sending_proof_hash, null);
  const login = (index: number) => signInWithGoogle(app, {}, now, { email: address, hd: undefined }, '', proof(index));
  assert.equal((await login(0)).statusCode, 403);
  assert.equal((await login(1)).statusCode, 403);
  assert.equal((await login(2)).statusCode, 303);
});

test('acceptance during a resend clears both proofs even when the provider replies later', async t => {
  const { app, now, post, invitation, messages, replyWith } = await setup(t);
  await post('invite');
  const first = await invitation();
  let loginStatus = 0;
  replyWith(async () => {
    const proof = messages[1].text.split('#invite=')[1];
    loginStatus = (await signInWithGoogle(app, {}, now, { email: address, hd: undefined }, '', proof)).statusCode;
    return Response.json({ id: 'second' });
  });
  assert.equal((await post('resend', { attempt: first.send_attempt_id })).statusCode, 303);
  assert.equal(loginStatus, 303);
  const accepted = await invitation();
  assert.ok(accepted.accepted_at);
  assert.equal(accepted.provider_message_id, 'second');
  assert.equal(accepted.email_proof_hash, null);
  assert.equal(accepted.sending_proof_hash, null);
});
