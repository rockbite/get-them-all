import assert from 'node:assert/strict';
import test from 'node:test';
import { PlayerAccount } from '../../src/accounts/PlayerAccount';
import { baseKey, finishRestore, pendingProfileKey, profileKey, publicEditKey } from '../../src/accounts/PlayerBackup';
import { EventSaveStore } from '../../src/lte/save/EventSaveStore';
import { LteHttp } from '../../src/lte/net/LteHttp';
import { credentialKey, SessionVault } from '../../src/lte/net/SessionVault';
import { AccountLogin, type Method, type SignInRequest } from '../../src/platform/native/AccountLogin';
import { WEB_PRIVACY_STATE } from '../../src/platform/privacy/PrivacyGate';
import { SAVE_KEY } from '../../src/storage/PlayerSave';

const token = 'abc.def.ghi';
const gameCredential = { playerId: 'p-original', secret: 'a'.repeat(43) };
const restoredCredential = { playerId: 'p-cloud', secret: 'b'.repeat(43) };
const nativeProof = (r: SignInRequest) => ({
  idToken: token, method: r.method, firebaseUid: 'firebase-user', operation: r.mode === 'add' ? 'link' : 'signIn',
});

function fixture(origin: 'guest' | 'empty' | 'lost' = 'guest', existing?: Storage) {
  const values = new Map<string, string>();
  const storage: Storage = existing ?? { get length() { return values.size; }, key: i => [...values.keys()][i] ?? null,
    getItem: k => values.get(k) ?? null, setItem: (k,v) => { values.set(k,v); },
    removeItem: k => { values.delete(k); }, clear: () => values.clear() };
  if (!existing && origin === 'guest') storage.setItem(credentialKey, JSON.stringify(gameCredential));
  if (!existing && origin === 'lost') storage.setItem(credentialKey, JSON.stringify({ playerId: gameCredential.playerId }));
  const vault = origin === 'lost' ? new SessionVault(storage, {
    get: async () => ({ value: null }), set: async () => {}, remove: async () => {},
  }) : undefined;
  const campaign = { version: 3, location: 2, levelIndex: 3, run: {} };
  if (!existing) storage.setItem(SAVE_KEY, JSON.stringify(campaign));
  const info = { playerId: JSON.parse(storage.getItem(credentialKey) ?? 'null')?.playerId ?? gameCredential.playerId, revision: 0, method: null, savedAt: null, hasKey: false,
    availableMethods: ['google', 'apple'] as Method[] | undefined, linkedMethods: [] as Method[], firebaseUid: null as string | null };
  const remote = { playerId: restoredCredential.playerId, revision: 6, location: 4, levelIndex: 1,
    profile: { name: 'Cloud Player', avatar: 'pilot' } };
  const requests: { path: string; body?: Record<string, unknown>; auth?: string | null }[] = [];
  let onChallenge: (() => void) | undefined;
  let nextResult: ((request: SignInRequest) => unknown) = nativeProof;
  const proofRequests: SignInRequest[] = [];
  let restarted = 0;
  const http = new LteHttp('https://example.test', 'test-device', '0.1.12', storage, async (url, init) => {
    const endpoint = new URL(String(url)).pathname;
    assert.ok(endpoint.startsWith('/v1/account'), 'Recovery must never create a new guest');
    const path = endpoint.slice('/v1/account'.length);
    const body = init?.body && JSON.parse(String(init.body));
    requests.push({ path, body, auth: new Headers(init?.headers).get('authorization') });
    let data: unknown;
    switch (path) {
      case '': data = info; break;
      case '/providers': data = { availableMethods: info.availableMethods ?? [] }; break;
      case '/backup': data = { ...info, revision: ++info.revision }; break;
      case '/link-challenge': case '/recover-challenge':
        onChallenge?.();
        data = { challengeId: 'test-challenge' }; break;
      case '/link': info.linkedMethods.push(body.method); info.firebaseUid = 'firebase-user'; data = {}; break;
      case '/recover':
        data = body.confirmedRevision ? { ...remote, secret: restoredCredential.secret,
          snapshot: { version: 1, profile: remote.profile, campaign: { ...campaign, location: 4 }, events: [] } } : remote;
        break;
      default: assert.fail('Unexpected request: ' + path);
    }
    return Response.json(data);
  }, vault);
  const login = new AccountLogin({ capabilities: async () => ({ methods: ['google', 'facebook', 'apple'] }),
    proof: async request => { proofRequests.push(request); return nextResult(request); } }, async () => WEB_PRIVACY_STATE);
  const account = new PlayerAccount(storage, new EventSaveStore(storage), http, () => {}, () => { restarted++; }, 'install', login);
  return { storage, account, info, remote, requests, proofRequests, restarted: () => restarted,
    onProof(fn: typeof nextResult) { nextResult = fn; }, onChallenge(fn: () => void) { onChallenge = fn; } };
}

test('link saves the existing guest and intersects server methods with bridge capabilities', async () => {
  const f = fixture();
  f.info.availableMethods = ['google'];
  await f.account.refresh();
  assert.deepEqual(f.account.methods, ['google']);
  await assert.rejects(f.account.link('apple'), /unavailable/);
  await f.account.link('google');
  assert.deepEqual(f.proofRequests, [{ method: 'google', mode: 'link' }]);
  assert.deepEqual(f.account.linkedMethods, ['google']);
  const writes = f.requests.filter(r => r.body);
  assert.deepEqual(writes.map(r => r.path), ['/backup', '/link-challenge', '/link']);
  assert.deepEqual(writes[2].body, { ...writes[1].body, challengeId: 'test-challenge' });
  assert.equal(writes[2].body!.playerId, gameCredential.playerId);
  assert.ok(writes.every(r => r.auth === 'Bearer ' + gameCredential.playerId + '.' + gameCredential.secret));
  assert.equal(f.storage.getItem(credentialKey), JSON.stringify(gameCredential));
  f.info.availableMethods = undefined; // Older backend with no challenge support.
  await f.account.refresh();
  assert.deepEqual(f.account.methods, []);
  assert.deepEqual(f.account.linkedMethods, ['google']);
});

test('adding a method requires the linked UID and rejects a different returned Firebase user', async () => {
  const f = fixture();
  f.info.linkedMethods = ['apple'];
  f.info.firebaseUid = 'firebase-user';
  await f.account.refresh();
  f.onProof(r => ({ ...nativeProof(r), firebaseUid: 'wrong' }));
  await assert.rejects(f.account.link('google'), /Sign in with your provider again/);
  assert.deepEqual(f.proofRequests[0], { method: 'google', mode: 'add', expectedFirebaseUid: 'firebase-user' });
  assert.equal(f.requests.some(r => r.path === '/link-challenge'), false);
  f.onProof(nativeProof);
  await f.account.link('google');
  assert.deepEqual(f.account.linkedMethods, ['google', 'apple']);
  await f.account.link('apple');
  assert.equal(f.proofRequests.length, 2);
});

test('provider recovery previews without changing the guest, supports cancellation, and restores only the confirmed revision', async () => {
  const f = fixture();
  await f.account.refresh();
  const preview = await f.account.recoverWith('google');
  assert.deepEqual(f.proofRequests, [{ method: 'google', mode: 'login' }]);
  const calls = f.requests.filter(r => r.path.startsWith('/recover'));
  assert.deepEqual(calls, [
    { path: '/recover-challenge', body: { method: 'google', token }, auth: null },
    { path: '/recover', body: { method: 'google', token, challengeId: 'test-challenge' }, auth: null },
  ]);
  assert.ok(preview);
  assert.equal(preview.head.playerId, restoredCredential.playerId);
  preview.cancel!();
  await assert.rejects(preview.restore(), /account changed/);
  assert.equal(f.storage.getItem(credentialKey), JSON.stringify(gameCredential));
  assert.equal(f.restarted(), 0);
  const confirmed = await f.account.recoverWith('google');
  assert.ok(confirmed);
  await confirmed.restore();
  assert.deepEqual(f.requests.at(-1)?.body, { ...calls[1].body, confirmedRevision: confirmed.head.revision });
  assert.equal(f.restarted(), 1);
  await finishRestore(f.storage);
  assert.equal(f.storage.getItem(credentialKey), JSON.stringify(restoredCredential));
  assert.equal(JSON.parse(f.storage.getItem(SAVE_KEY)!).location, 4);
});

test('public discovery and Google recovery work without a guest or after Android loses its bearer', async () => {
  for (const origin of ['empty', 'lost'] as const) {
    const f = fixture(origin);
    if (origin === 'lost') await assert.rejects(f.account.refresh(), /Invalid player credential/);
    const previousCredential = f.storage.getItem(credentialKey);
    const previousCampaign = f.storage.getItem(SAVE_KEY);
    assert.deepEqual(await f.account.discoverRecoveryMethods(), ['google', 'apple']);
    const preview = await f.account.recoverWith('google');
    assert.ok(preview);
    preview.cancel!();
    await assert.rejects(preview.restore(), /account changed/);
    assert.equal(f.storage.getItem(SAVE_KEY), previousCampaign);
    assert.equal(f.storage.getItem(credentialKey), previousCredential);
    assert.equal(f.restarted(), 0);
    const selected = await f.account.recoverWith('google');
    assert.ok(selected);
    await selected.restore();
    assert.equal(f.restarted(), 1);
    await finishRestore(f.storage);
    assert.equal(f.storage.getItem(credentialKey), JSON.stringify(restoredCredential));
    assert.equal(JSON.parse(f.storage.getItem(SAVE_KEY)!).location, 4);
    assert.ok(f.requests.every(r => !r.auth && ['/providers', '/recover-challenge', '/recover'].includes(r.path)));
  }
});

test('Google reconnect to the bound player renews the bearer and preserves local progress, profile edits, event progress and cloud base', async () => {
  for (const origin of ['guest', 'lost'] as const) {
    const f = fixture(origin);
    f.remote.playerId = gameCredential.playerId;
    const saved = f.storage.getItem(SAVE_KEY);
    const profile = f.storage.getItem(profileKey);
    const edits = JSON.stringify({ name: 'Pending name' });
    f.storage.setItem(baseKey(gameCredential.playerId), '2');
    f.storage.setItem(publicEditKey, edits);
    f.storage.setItem(pendingProfileKey, '1');
    const events = new EventSaveStore(f.storage);
    events.write({ version: 1, playerId: gameCredential.playerId, occurrenceId: 'occ-0001', endsAtMs: 10,
      lifecycle: 'settled', final: { localScore: '9007199254740993', acceptedScore: '9007199254740993' } });
    const localEvent = events.list(gameCredential.playerId);
    assert.equal(await f.account.recoverWith('google'), undefined);
    assert.equal(f.restarted(), 1);
    await finishRestore(f.storage);
    assert.equal(f.storage.getItem(credentialKey), JSON.stringify({ ...gameCredential, secret: restoredCredential.secret }));
    assert.equal(f.storage.getItem(SAVE_KEY), saved);
    assert.equal(f.storage.getItem(profileKey), profile);
    assert.equal(f.storage.getItem(baseKey(gameCredential.playerId)), '2');
    assert.equal(f.storage.getItem(pendingProfileKey), '1');
    assert.equal(f.storage.getItem(publicEditKey), edits);
    assert.deepEqual(events.list(gameCredential.playerId), localEvent);
  }
});

test('Google return offers the saved local player and the verified cloud backup, retaining the outgoing player in either case', async () => {
  for (const useLocal of [true, false]) {
    const first = fixture();
    const original = first.storage.getItem(SAVE_KEY);
    const change = await first.account.recoverWith('google');
    assert.ok(change);
    await change.restore();
    await finishRestore(first.storage);
    const second = fixture('guest', first.storage);
    second.remote.playerId = gameCredential.playerId;
    const choice = await second.account.recoverWith('google');
    assert.ok(choice?.useDevice);
    assert.equal(choice.localAlternative?.location, 2);
    assert.equal(choice.head.location, 4);
    await (useLocal ? choice.useDevice() : choice.restore());
    await finishRestore(second.storage);
    assert.equal(second.account.localPlayers.some(p => p.playerId === restoredCredential.playerId), true);
    assert.equal(JSON.parse(second.storage.getItem(credentialKey)!).playerId, gameCredential.playerId);
    if (useLocal) assert.equal(second.storage.getItem(SAVE_KEY), original);
    else assert.equal(JSON.parse(second.storage.getItem(SAVE_KEY)!).location, 4);
  }
});

test('a bound player with no local campaign can explicitly restore its Google cloud save', async () => {
  const f = fixture('lost');
  f.storage.removeItem(SAVE_KEY);
  f.remote.playerId = gameCredential.playerId;
  const choice = await f.account.recoverWith('google');
  assert.ok(choice);
  assert.equal(f.restarted(), 0);
  await choice.restore();
  await finishRestore(f.storage);
  assert.equal(JSON.parse(f.storage.getItem(SAVE_KEY)!).location, 4);
});

test('a retained guest is selectable without Google and returning it keeps the outgoing player', async () => {
  const first = fixture();
  const original = first.storage.getItem(SAVE_KEY);
  const change = await first.account.recoverWith('google');
  assert.ok(change);
  await change.restore();
  await finishRestore(first.storage);
  const second = fixture('guest', first.storage);
  const archived = second.account.localPlayers.find(player => player.playerId === gameCredential.playerId);
  assert.ok(archived);
  const chosen = await second.account.chooseLocalPlayer(archived);
  assert.equal(chosen.fromDevice, true);
  await chosen.restore();
  await finishRestore(second.storage);
  assert.equal(second.storage.getItem(credentialKey), JSON.stringify(gameCredential));
  assert.equal(second.storage.getItem(SAVE_KEY), original);
  assert.deepEqual(second.account.localPlayers.map(player => player.playerId), [restoredCredential.playerId]);
  assert.deepEqual(second.requests, []);
});

test('transfer-key restore to the bound player still explicitly installs the selected cloud save', async () => {
  const f = fixture();
  f.remote.playerId = gameCredential.playerId;
  const choice = await f.account.recover('TRANSFER-KEY');
  assert.equal(f.restarted(), 0);
  await choice.restore();
  await finishRestore(f.storage);
  assert.equal(JSON.parse(f.storage.getItem(SAVE_KEY)!).location, 4);
});

test('a credential swap while a native proof or server challenge is pending cannot switch accounts', async () => {
  for (const until of ['chooser', 'challenge']) {
    const f = fixture();
    await f.account.refresh();
    const replace = () => f.storage.setItem(credentialKey, JSON.stringify({ ...gameCredential, secret: 'x'.repeat(43) }));
    if (until === 'chooser') f.onProof(r => { replace(); return nativeProof(r); });
    else f.onChallenge(replace);
    await assert.rejects(f.account.recoverWith('google'), /account has changed/);
    assert.equal(f.requests.some(r => r.path === '/recover'), false);
    assert.equal(f.restarted(), 0);
  }
});

test('link rechecks the player’s linked Firebase UID after the chooser before exchanging the token', async () => {
  const f = fixture();
  f.info.linkedMethods = ['apple'];
  f.info.firebaseUid = 'firebase-user';
  await f.account.refresh();
  f.onProof(r => { f.info.firebaseUid = 'changed-on-another-device'; return nativeProof(r); });
  await assert.rejects(f.account.link('google'), /Reopen your profile/);
  assert.equal(f.requests.some(r => r.path === '/link-challenge'), false);
});

test('choosing the cloud save after another account was installed on this device cannot replace it', async () => {
  const f = fixture();
  await f.account.refresh();
  const preview = await f.account.recoverWith('google');
  assert.ok(preview);
  const changed = JSON.stringify({ ...gameCredential, secret: 'x'.repeat(43) });
  f.storage.setItem(credentialKey, changed);
  await assert.rejects(preview.restore(), /account has changed/);
  assert.equal(f.restarted(), 0);
  assert.equal(f.storage.getItem(credentialKey), changed);
  assert.equal(f.requests.some(r => r.body?.confirmedRevision), false);
});

test('a native cancellation never starts recovery or exposes an SDK exception', async () => {
  const f = fixture();
  await f.account.refresh();
  f.onProof(() => { throw { code: 'AUTH_CANCELLED', message: 'private-native-details' }; });
  await assert.rejects(f.account.recoverWith('google'), { message: '' });
  assert.equal(f.requests.some(r => r.path.startsWith('/recover')), false);
});

test('the chooser waits for privacy completion and validates the method, operation and token it returns', async () => {
  const request = { method: 'google', mode: 'login' } as const;
  let allow!: (state: typeof WEB_PRIVACY_STATE) => void;
  const ready = new Promise<typeof WEB_PRIVACY_STATE>(resolve => { allow = resolve; });
  let invoked = 0;
  const bridge = { capabilities: async () => ({ methods: ['google'] }), proof: async () => { invoked++; return nativeProof(request); } };
  const login = new AccountLogin(bridge, () => ready);
  const check = async () => {};
  const pending = login.proof(request, check);
  assert.equal(invoked, 0);
  allow(WEB_PRIVACY_STATE);
  assert.equal(await pending, token);
  for (const invalid of [{ method: 'apple' }, { operation: 'link' }, { idToken: '' }, { firebaseUid: '' }]) {
    const broken = new AccountLogin({ ...bridge, proof: async () => ({ ...nativeProof(request), ...invalid }) }, () => ready);
    await assert.rejects(broken.proof(request, check), /Sign in with your provider again/);
  }
});
