import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { digest, newToken } from '../src/admin/auth';
import { bootstrapAdmin } from '../src/admin/bootstrap';
import { googleIdToken, signInWithGoogle, testClientId } from './googleOperator';
import { createHarness } from './harness';

const domain = 'rockbitegames.com';
const admin = 'tester@rockbitegames.com';
const config = { googleClientId: testClientId, googleDomain: domain };

async function setup(t: TestContext) {
  const { app, ctx: { db }, clock, close } = await createHarness(undefined, config);
  t.after(close);
  const now = clock.now();
  const cookies = {};
  assert.equal((await signInWithGoogle(app, cookies, now)).statusCode, 303);
  await bootstrapAdmin(db, domain, admin);
  const csrf = (await db.query('SELECT csrf_token FROM admin_sessions WHERE username=$1', [admin])).rows[0].csrf_token;
  const invite = (email: string, role = 'viewer', proof = newToken()) => db.query(
    'INSERT INTO admin_invitations(email,invited_by,role,email_proof_hash) VALUES ($1,$2,$3,$4)',
    [email, admin, role, digest(proof)]
  );
  const manage = async (username: string, action: string) => {
    const revision = String((await db.query('SELECT access_revision FROM admin_users WHERE username=$1', [username])).rows[0].access_revision);
    const response = await app.inject({ method: 'POST', url: '/admin/users', cookies, payload: { csrf, username, action, revision } });
    assert.equal(response.statusCode, 303, response.body);
  };
  return { app, db, now, invite, manage };
}

test('only the exact invited Google account can accept, and returning users keep their identity and current role', async t => {
  const { app, db, now, invite } = await setup(t);
  const email = 'guest@gmail.com';
  const guest = { email, sub: 'original', hd: undefined };
  await invite(email);
  for (const claims of [
    { email: 'guest+other@gmail.com' }, { email: 'other@example.org', hd: domain },
    { email: 'new@rockbitegames.com' }, { email: 'new@rockbitegames.com', hd: 'example.org' },
    { email_verified: false }, { sub: undefined }, { sub: '' }, { sub: 42 },
  ]) {
    const res = await signInWithGoogle(app, {}, now, { ...guest, ...claims });
    assert.equal(res.statusCode, 403, JSON.stringify(claims));
  }
  assert.equal((await db.query('SELECT * FROM admin_users WHERE username<>$1', [admin])).rowCount, 0);
  assert.equal((await db.query('SELECT accepted_at FROM admin_invitations')).rows[0].accepted_at, null);

  const first = await signInWithGoogle(app, {}, now, { ...guest, email: email.toUpperCase() });
  assert.equal(first.headers.location, '/admin/statistics');
  assert.deepEqual((await db.query('SELECT accepted_at,invited_by,email_proof_hash FROM admin_invitations')).rows,
    [{ accepted_at: now, invited_by: admin, email_proof_hash: null }]);
  await db.query("UPDATE admin_users SET role='editor' WHERE email=$1", [email]);
  assert.equal((await signInWithGoogle(app, {}, now, guest)).headers.location, '/admin');
  assert.equal((await signInWithGoogle(app, {}, now, { ...guest, sub: 'replacement' })).statusCode, 403);
  const renamed = 'renamed@gmail.com';
  await invite(renamed);
  assert.equal((await signInWithGoogle(app, {}, now, { ...guest, email: renamed })).statusCode, 403);
  assert.equal((await db.query('SELECT accepted_at FROM admin_invitations WHERE email=$1', [renamed])).rows[0].accepted_at, null);
  assert.deepEqual((await db.query('SELECT email,role,google_sub,sign_ins FROM admin_users WHERE email<>$1', [admin])).rows,
    [{ email, role: 'editor', google_sub: guest.sub, sign_ins: 2 }]);
});

test('a third-party mailbox requires proof from the latest invitation on first sign-in only', async t => {
  const { app, db, now, invite } = await setup(t);
  const email = 'reviewer@example.org', proof = newToken();
  const login = (address: string, value = '') =>
    signInWithGoogle(app, {}, now, { email: address, hd: undefined }, '', value);
  await invite(email, 'editor', proof);
  await invite('another@example.org');
  assert.equal((await login('another@example.org', proof)).statusCode, 403);
  assert.equal((await login(email, newToken())).statusCode, 403);
  assert.equal((await login(email)).statusCode, 403);
  assert.equal((await login(email, proof)).headers.location, '/admin');
  assert.equal((await db.query('SELECT email_proof_hash FROM admin_invitations WHERE email=$1', [email])).rows[0].email_proof_hash, null);
  assert.equal((await login(email)).statusCode, 303);
  await db.query('UPDATE admin_invitations SET revoked_at=$1 WHERE email=$2', [now, 'another@example.org']);
  assert.equal((await signInWithGoogle(app, {}, now, { email: 'another@example.org', hd: 'example.org' })).statusCode, 403);
});

test('concurrent Workspace sign-ins accept once and removal revokes every device until restored', async t => {
  const { app, db, now, invite, manage } = await setup(t);
  const email = 'partner@example.org';
  const login = (cookies: Record<string, string>) => signInWithGoogle(app, cookies, now, { email, hd: 'example.org' });
  await invite(email);
  const devices = [{}, {}];
  const responses = await Promise.all(devices.map(login));
  for (const res of responses) assert.equal(res.headers.location, '/admin/statistics');
  const sessions = async () => (await db.query('SELECT 1 FROM admin_sessions WHERE username=$1', [email])).rowCount;
  assert.equal(await sessions(), 2);
  await manage(email, 'disable');
  assert.equal(await sessions(), 0);
  assert.equal((await login({})).statusCode, 403);
  await manage(email, 'enable');
  for (const cookies of devices) {
    const page = await app.inject({ url: '/admin/statistics', cookies });
    assert.match(page.headers.location!, /^\/admin\/login/);
  }
  assert.equal((await login({})).headers.location, '/admin/statistics');
  await manage(email, 'signout');
  assert.equal(await sessions(), 0);
  assert.equal((await login({})).statusCode, 303);
  const log = await db.query('SELECT actor,action,new_role,occurred_at FROM admin_access_log WHERE target=$1 ORDER BY id', [email]);
  assert.deepEqual(log.rows, [
    { actor: email, action: 'accept', new_role: 'viewer', occurred_at: now },
    ...['remove', 'restore', 'signout'].map(action => ({ actor: admin, action, new_role: null, occurred_at: now })),
  ]);
});

test('callback state is bound to the initiating browser and consumed once even if the cookie is replayed', async t => {
  const { app, clock, close } = await createHarness(undefined, config);
  t.after(close);
  const start = await app.inject({ url: '/admin/auth/google' });
  const params = new URL(start.headers.location!).searchParams;
  const browser = start.cookies.find(c => c.name === 'lte_admin_login')!.value;
  const token = googleIdToken({ sub: 'employee', email: admin, nonce: params.get('nonce') }, clock.now());
  const callback = (cookie: string, state = params.get('state')!) => app.inject({
    method: 'POST', url: '/admin/auth/google/callback', cookies: { lte_admin_login: cookie },
    payload: { id_token: token, state },
  });
  assert.equal((await callback(newToken())).statusCode, 401);
  assert.equal((await callback(browser, newToken())).statusCode, 401);
  assert.equal((await callback(browser)).statusCode, 303);
  assert.equal((await callback(browser)).statusCode, 401);
});

test('login keeps shared report links but sends Viewers with restricted bookmarks to Statistics', async t => {
  const { app, now, invite } = await setup(t);
  const guest = { email: 'guest@gmail.com', hd: undefined };
  await invite(guest.email);
  assert.equal(app.hasRoute({ method: 'GET', url: '/admin/qa' }), false);
  assert.equal(app.hasRoute({ method: 'POST', url: '/admin/qa/mail' }), false);
  const qa = await signInWithGoogle(app, {}, now, guest, '?next=/admin/qa');
  assert.equal(qa.headers.location, '/admin/statistics?denied=page');
  const fromBookmark = async (url: string) => {
    const start = await app.inject({ url });
    assert.equal(start.statusCode, 303, url);
    const login = await app.inject({ url: start.headers.location! });
    const link = login.body.match(/href="\/admin\/auth\/google([^"]*)"/)![1];
    return (await signInWithGoogle(app, {}, now, guest, link)).headers.location;
  };
  for (const url of ['/admin/players', '/admin/users', '/admin/experiments/1/edit', '/admin/experiments/1/players.csv'])
    assert.equal(await fromBookmark(url), '/admin/statistics?denied=page', url);
  assert.equal(await fromBookmark('/admin'), '/admin/statistics');
  const usersBookmark = async (email: string) =>
    (await signInWithGoogle(app, {}, now, { email }, '?next=/admin/users')).headers.location;
  assert.equal(await usersBookmark('editor@rockbitegames.com'), '/admin?denied=page');
  assert.equal(await usersBookmark(admin), '/admin/users');
  for (const url of ['/admin/statistics?version=0.1.4&countries=CA,US', '/admin/statistics?version=0.1.4&countries=CA%2CUS',
    '/admin/remote-config', '/admin/experiments', '/admin/experiments/12/results', '/admin/experiments/legacy/qa_config/1/results'])
    assert.equal(await fromBookmark(url), url);
  for (const next of ['https://example.org/', '//example.org', '/admin/../outside', '/admin/login', '/admin/auth/google'])
    assert.equal((await signInWithGoogle(app, {}, now, {}, '?next=' + encodeURIComponent(next))).headers.location, '/admin');
});
