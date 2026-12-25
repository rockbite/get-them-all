import assert from 'node:assert/strict';
import { randomUUID, generateKeyPairSync } from 'node:crypto';
import test from 'node:test';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { firebaseIdentity, FirebaseVerifier, tokenUserLookup } from '../src/players/firebase';
import { createHarness } from './harness';

const project = 'account-fixture';
function claims() {
  const now = Math.floor(Date.now() / 1000);
  return {
    aud: project, iss: 'https://securetoken.google.com/' + project, uid: 'firebase-owner', sub: 'firebase-owner',
    iat: now, exp: now + 3600, auth_time: now,
    firebase: { sign_in_provider: 'google.com', identities: {} },
  } satisfies DecodedIdToken;
}

test('configured providers require explicit allowed methods and project-scoped lookup configuration', () => {
  // Local fixture only. Initializing an Admin app does not contact Firebase.
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const env = {
    FIREBASE_AUTH_PROJECT_ID: project,
    FIREBASE_AUTH_SERVICE_ACCOUNT_JSON: JSON.stringify({ type: 'service_account', project_id: project,
      private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }), client_email: 'test@example.invalid' }),
  };
  assert.equal(firebaseIdentity(env), undefined);
  assert.equal(firebaseIdentity({ ...env, FIREBASE_AUTH_WEB_METHODS: 'typo' }), undefined);
  assert.equal(firebaseIdentity({ ...env, FIREBASE_AUTH_WEB_METHODS: 'google', FIREBASE_AUTH_EMULATOR_HOST: 'localhost' }), undefined);
  assert.deepEqual(firebaseIdentity({ ...env, FIREBASE_AUTH_WEB_METHODS: 'google' })?.availableMethods, ['google']);
  const tokenScoped = { FIREBASE_AUTH_PROJECT_ID: project, FIREBASE_AUTH_API_KEY: 'AIza' + 'a'.repeat(35),
    FIREBASE_AUTH_WEB_METHODS: 'google' };
  assert.deepEqual(firebaseIdentity(tokenScoped)?.availableMethods, ['google']);
  assert.equal(firebaseIdentity({ ...tokenScoped, FIREBASE_AUTH_EMULATOR_HOST: 'localhost' }), undefined);
  assert.equal(firebaseIdentity({ ...tokenScoped, FIREBASE_AUTH_PROJECT_ID: '' }), undefined);
  assert.equal(firebaseIdentity({ ...env, ...tokenScoped, FIREBASE_AUTH_API_KEY: 'broken' }), undefined);
});

test('token-scoped lookup enforces UID, revocation time, disabled status and live provider data', async () => {
  const user = { localId: 'firebase-owner', validSince: '100', providerUserInfo: [{ providerId: 'google.com' }] };
  let data: unknown = { users: [user] };
  let status = 200;
  const lookup = tokenUserLookup('api-key', async (url, options) => {
    assert.equal(String(url), 'https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=api-key');
    assert.equal(options?.method, 'POST');
    assert.deepEqual(JSON.parse(String(options?.body)), { idToken: 'verified-token' });
    return Response.json(data, { status });
  });
  const read = (time: number) => lookup('firebase-owner', 'verified-token', time);
  assert.deepEqual(await read(100), { disabled: false, providerData: [{ providerId: 'google.com' }] });
  await assert.rejects(read(99), { code: 'invalid_identity' });
  for (const patch of [{ disabled: true }, { localId: 'wrong-user' }]) {
    data = { users: [{ ...user, ...patch }] };
    await assert.rejects(read(101), { code: 'invalid_identity' });
  }
  for (const patch of [{ validSince: undefined }, { validSince: 'invalid' }, { disabled: 'false' },
    { providerUserInfo: undefined }]) {
    data = { users: [{ ...user, ...patch }] };
    await assert.rejects(read(101), { code: 'provider_unavailable' });
  }
  status = 400;
  data = { error: { message: 'USER_DISABLED' } };
  await assert.rejects(read(101), { code: 'invalid_identity' });
  data = { error: { message: 'API_KEY_INVALID' } };
  await assert.rejects(read(101), { code: 'provider_unavailable' });
});

test('Firebase verifier checks revoked tokens, issuing project, tenant and current enabled provider record', async () => {
  let decoded: DecodedIdToken = claims();
  const user = { disabled: false, providerData: [{ providerId: 'google.com' }] };
  const verifier = new FirebaseVerifier(project, ['google'], {
    verifyIdToken: async () => decoded,
    getUser: async uid => { assert.equal(uid, 'firebase-owner'); return user; },
  });
  const token = 'header.body.signature';
  assert.deepEqual((await verifier.verify('google', token)).linkedMethods, ['google']);
  await assert.rejects(verifier.verify('facebook', token), { code: 'provider_unavailable' });
  for (const patch of [{ sub: 'other' }, { aud: 'other' }, { iss: 'other' }, { exp: 0 },
    { iat: claims().iat + 300 }, { firebase: { ...claims().firebase, tenant: 'other' } }]) {
    decoded = { ...claims(), ...patch };
    await assert.rejects(verifier.verify('google', token), { code: 'invalid_identity' });
  }
  decoded = claims();
  user.disabled = true;
  await assert.rejects(verifier.verify('google', token), { code: 'invalid_identity' });
  user.disabled = false;
  user.providerData = [];
  await assert.rejects(verifier.verify('google', token), { code: 'invalid_identity' });
});

test('Firebase links a saved guest, adds a method on the same UID, and confirms a preview exactly once', async () => {
  const user = { disabled: false, providerData: [{ providerId: 'google.com' }] };
  let decoded: DecodedIdToken = claims();
  const verifier = new FirebaseVerifier(project, ['google', 'facebook'], {
    verifyIdToken: async () => decoded, getUser: async () => user,
  });
  const { app, close, ctx } = await createHarness(verifier);
  try {
    const headers = { 'x-game-client-id': ctx.config.gameClientId, 'x-client-version': '0.1.13', 'x-client-platform': 'android' };
    const discovery = await app.inject({ method: 'GET', url: '/v1/account/providers', headers });
    assert.equal(discovery.statusCode, 200);
    assert.deepEqual(discovery.json(), { availableMethods: ['google', 'facebook'] });
    assert.equal((await ctx.db.query('SELECT 1 FROM players')).rowCount, 0);
    const register = async () => (await app.inject({ method: 'POST', url: '/v1/players', headers,
      payload: { installationId: randomUUID() } })).json();
    const player = await register(), other = await register();
    function post(path: string, payload: object, as?: { playerId: string; secret: string }) {
      return app.inject({ method: 'POST', url: '/v1/account/' + path, payload,
        headers: as ? { ...headers, authorization: 'Bearer ' + as.playerId + '.' + as.secret } : headers });
    }
    const auth = { ...headers, authorization: 'Bearer ' + player.playerId + '.' + player.secret };
    const snapshot = { version: 1, profile: { name: 'Pilot', avatar: 'pilot' }, events: [],
      campaign: { version: 3, run: {}, location: 1, levelIndex: 1, rings: '5e120' } };
    const save = async (revision: number) => app.inject({ method: 'PUT', url: '/v1/account/backup', headers: auth,
      payload: { playerId: player.playerId, revision, snapshot } });
    assert.equal((await save(0)).statusCode, 200);
    const otherBackup = await app.inject({ method: 'PUT', url: '/v1/account/backup',
      headers: { ...headers, authorization: 'Bearer ' + other.playerId + '.' + other.secret },
      payload: { playerId: other.playerId, revision: 0, snapshot } });
    assert.equal(otherBackup.statusCode, 200);
    const first = { method: 'google', token: 'one.body.signature', playerId: player.playerId };
    const issue = async (path: string, body: object, as?: typeof player) => {
      const response = await post(path, body, as);
      assert.equal(response.statusCode, 200, response.body);
      return response.json().challengeId as string;
    };
    decoded = { ...decoded, iat: claims().iat - 360, auth_time: claims().iat - 360 };
    assert.equal((await post('link-challenge', first, player)).json().error.code, 'invalid_challenge');
    decoded = claims();
    const link = { ...first, challengeId: await issue('link-challenge', first, player) };
    assert.equal((await post('link-challenge', first)).statusCode, 401);
    assert.equal((await post('link', first, player)).statusCode, 400);
    assert.equal((await post('link', { ...link, playerId: other.playerId }, other)).statusCode, 403);
    assert.equal((await post('recover-challenge', first)).json().error.code, 'invalid_challenge');
    assert.equal((await post('link', { ...link, token: 'other.body.signature' }, player)).statusCode, 403);
    assert.equal((await post('link', { ...link, method: 'facebook' }, player)).statusCode, 403);
    assert.equal((await post('link', link, player)).statusCode, 200);
    assert.equal((await post('link', link, player)).statusCode, 403);

    const inUse = { ...first, token: 'different.body.signature', playerId: other.playerId };
    assert.equal((await post('link', { ...inUse, challengeId: await issue('link-challenge', inUse, other) }, other))
      .json().error.code, 'already_linked');

    user.providerData.push({ providerId: 'facebook.com' });
    const add = { ...first, method: 'facebook' };
    const addId = await issue('link-challenge', add, player);
    assert.notEqual(link.challengeId, addId);
    assert.equal((await post('link', { ...add, challengeId: addId }, player)).statusCode, 200);
    const state = (await app.inject({ method: 'GET', url: '/v1/account', headers: auth })).json();
    assert.equal(state.firebaseUid, decoded.uid);
    assert.equal(state.method, 'google');
    assert.deepEqual(state.linkedMethods, ['google', 'facebook']);
    assert.deepEqual(state.availableMethods, ['google', 'facebook']);
    assert.equal((await post('recover-challenge', { method: 'facebook', token: 'more.body.signature' })).statusCode, 403);

    const expired = { method: 'google', token: 'expired.body.signature' };
    const expiredId = await issue('recover-challenge', expired);
    await ctx.db.query("UPDATE firebase_account_challenges SET expires_at=clock_timestamp() - interval '1 second' WHERE id=$1", [expiredId]);
    assert.equal((await post('recover', { ...expired, challengeId: expiredId })).json().error.code, 'invalid_challenge');

    const proof = { method: 'google', token: 'login.body.signature' };
    const recovery = { ...proof, challengeId: await issue('recover-challenge', proof) };
    assert.equal((await post('recover-challenge', proof)).statusCode, 403);
    assert.equal((await post('link-challenge', { ...proof, playerId: player.playerId }, player)).statusCode, 403);
    assert.equal((await post('recover', { ...recovery, confirmedRevision: 1 })).statusCode, 403);
    const preview = await post('recover', recovery);
    assert.equal(preview.json().revision, 1);
    assert.equal(preview.json().secret, undefined);
    assert.equal(preview.json().snapshot, undefined);
    assert.equal((await save(1)).statusCode, 200);
    assert.equal((await post('recover', { ...recovery, confirmedRevision: 1 })).json().error.code, 'backup_changed');
    assert.equal((await post('recover', { ...recovery, confirmedRevision: 2 })).statusCode, 403);
    assert.equal((await post('recover', recovery)).json().revision, 2);
    user.disabled = true;
    assert.equal((await post('recover', { ...recovery, confirmedRevision: 2 })).json().error.code, 'invalid_identity');
    user.disabled = false;
    const confirm = () => post('recover', { ...recovery, confirmedRevision: 2 });
    const results = await Promise.all([confirm(), confirm()]);
    assert.deepEqual(results.map(r => r.statusCode).sort(), [200, 403]);
    const session = results.find(r => r.statusCode === 200)!.json();
    assert.equal(session.playerId, player.playerId);
    assert.notEqual(session.secret, player.secret);
    assert.deepEqual(session.snapshot, snapshot);
    assert.equal((await ctx.db.query('SELECT 1 FROM player_sessions WHERE player_id=$1', [player.playerId])).rowCount, 1);
  } finally {
    await close();
  }
});
