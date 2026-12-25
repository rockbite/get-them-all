import assert from 'node:assert/strict';
import test from 'node:test';
import { bootstrapAdmin } from '../src/admin/bootstrap';
import { migrate } from '../src/platform/migrate';
import { signInWithGoogle, testClientId } from './googleOperator';
import { createHarness } from './harness';

const domain = 'rockbitegames.com';
const config = { googleClientId: testClientId, googleDomain: domain };

test('dashboard migration preserves accounts, removal history and sessions without appointing an Admin', async t => {
  const h = await createHarness(undefined, config);
  t.after(h.close);
  const db = h.ctx.db;
  // Recreate the previous schema in this test's isolated database schema.
  await db.query(`DROP TABLE admin_access_log, admin_invitations;
    ALTER TABLE admin_users DROP COLUMN role, DROP COLUMN access_revision;
    DROP TYPE admin_role;
    DELETE FROM schema_migrations WHERE name IN ('0256_dashboard_access.sql','0257_invitation_email_proof.sql',
      '0258_dashboard_access_revision.sql');
    INSERT INTO admin_users(username,email,google_sub,created_at,sign_ins)
      VALUES ('one@rockbitegames.com','one@rockbitegames.com','one',now(),3),
             ('two@rockbitegames.com','two@rockbitegames.com','two',now(),1);
    UPDATE admin_users SET disabled=true,disabled_at=now(),disabled_by='one@rockbitegames.com' WHERE google_sub='two';
    INSERT INTO admin_users(username,disabled,created_at) VALUES ('retired',true,now());
    INSERT INTO admin_sessions VALUES ('token','one@rockbitegames.com','csrf',now(),'infinity')`);
  const accounts = async () => (await db.query('SELECT * FROM admin_users ORDER BY username')).rows;
  const before = await accounts();
  const sessions = await db.query('SELECT * FROM admin_sessions');
  await migrate(db);
  const expected = before.map(row => ({ ...row, role: 'editor', access_revision: 1 }));
  assert.deepEqual(await accounts(), expected);
  assert.deepEqual((await db.query('SELECT * FROM admin_sessions')).rows, sessions.rows);
  await assert.rejects(bootstrapAdmin(db, domain, 'two@rockbitegames.com'), /active company account/);
  assert.deepEqual(await accounts(), expected);
});

test('only one explicit Admin can be bootstrapped and later sign-ins preserve roles', async t => {
  const h = await createHarness(undefined, config);
  t.after(h.close);
  const db = h.ctx.db;
  const first = 'first@rockbitegames.com', second = 'second@rockbitegames.com';
  const login = async (email: string) => {
    const response = await signInWithGoogle(h.app, {}, h.clock.now(), { email });
    assert.equal(response.statusCode, 303, response.body);
  };
  await login(first);
  await login(second);
  const roles = async () => (await db.query('SELECT email,role FROM admin_users ORDER BY email')).rows;
  assert.deepEqual(await roles(), [{ email: first, role: 'editor' }, { email: second, role: 'editor' }]);
  await assert.rejects(bootstrapAdmin(db, domain, 'unknown@rockbitegames.com'), /active company account/);
  await assert.rejects(bootstrapAdmin(db, domain, 'guest@example.org'), /company Google email/);
  const results = await Promise.allSettled([
    bootstrapAdmin(db, domain, first.toUpperCase()),
    bootstrapAdmin(db, domain, second),
  ]);
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
  const admin = results[0].status === 'fulfilled' ? first : second;
  await assert.rejects(bootstrapAdmin(db, domain, admin), /already exists/);
  await login(first);
  await login(second);
  assert.deepEqual(await roles(), [first, second].map(email => ({ email, role: email === admin ? 'admin' : 'editor' })));
  const log = await db.query('SELECT * FROM admin_access_log');
  assert.equal(log.rowCount, 1);
  const entry = log.rows[0];
  assert.match(entry.actor, /^db:.+/);
  assert.ok(entry.occurred_at);
  assert.equal(entry.target, admin);
  assert.equal(entry.action, 'bootstrap');
  assert.equal(entry.previous_role, 'editor');
  assert.equal(entry.new_role, 'admin');
});

test('an invitation defaults to Viewer, is unique per email and grants no account by itself', async t => {
  const h = await createHarness(undefined, config);
  t.after(h.close);
  const db = h.ctx.db;
  await signInWithGoogle(h.app, {}, h.clock.now());
  await bootstrapAdmin(db, domain, 'tester@rockbitegames.com');
  const invite = (email: string) => db.query(
    "INSERT INTO admin_invitations(email,invited_by) VALUES ($1,'tester@rockbitegames.com') RETURNING role,send_status",
    [email]
  );
  assert.deepEqual((await invite('guest@example.org')).rows, [{ role: 'viewer', send_status: 'pending' }]);
  await assert.rejects(invite('guest@example.org'), { code: '23505' });
  await assert.rejects(invite('Guest@example.org'), { code: '23514' });
  await assert.rejects(db.query("UPDATE admin_invitations SET send_status='delivered'"), { code: '23514' });
  await assert.rejects(db.query('UPDATE admin_invitations SET revoked_at=now(),accepted_at=now()'), { code: '23514' });
  assert.equal((await db.query("SELECT 1 FROM admin_users WHERE email='guest@example.org'")).rowCount, 0);
});
