import test from 'node:test';
import assert from 'node:assert/strict';
import { stageDeletion } from '../../src/accounts/AccountActions';
import { adoptPlayerCredential, baseKey, finishRestore, listLocalPlayers, profileKey, publicEditKey, stageGoogleRestore,
  stageLocalPlayer, stageRestore, type CloudBackup } from '../../src/accounts/PlayerBackup';
import { awardClaimKey } from '../../src/accounts/AwardClaimJournal';
import { EventSaveStore } from '../../src/lte/save/EventSaveStore';
import { credentialKey, PlayerCredential } from '../../src/lte/net/PlayerCredential';
import { restoreKey, SessionVault, SessionVaultError } from '../../src/lte/net/SessionVault';
import { LteHttp, LteError } from '../../src/lte/net/LteHttp';
import { SAVE_KEY } from '../../src/storage/playerSaveScope';

const storeFailed = (error: unknown) => error instanceof SessionVaultError && error.code === 'storage_unavailable';
const credentialLost = (error: unknown) => error instanceof SessionVaultError && error.code === 'credential_unavailable';
const guest = { playerId: 'p-guest', secret: 'a'.repeat(43) };
const recovered = { playerId: 'p-restored', secret: 'b'.repeat(43) };
const backup: CloudBackup = { ...recovered, revision: 6, savedAt: null, hasKey: true, method: 'google',
  snapshot: { version: 1, profile: { name: 'Player', avatar: 'pilot' }, events: [],
    campaign: { version: 3, levelIndex: 3, location: 2, run: {} } } };

function fixture() {
  const local = new Map<string, string>(), encrypted = new Map<string, string>();
  const storage: Storage = { get length() { return local.size; }, clear: () => local.clear(),
    key: index => [...local.keys()][index] ?? null, getItem: key => local.get(key) ?? null,
    setItem: (key, value) => { local.set(key, value); }, removeItem: key => { local.delete(key); } };
  const secure = {
    async get({ key }: { key: string }) { return { value: encrypted.get(key) ?? null }; },
    async set({ key, value }: { key: string; value: string }) { encrypted.set(key, value); },
    async remove({ key }: { key: string }) { encrypted.delete(key); },
  };
  const vault = new SessionVault(storage, secure);
  let registrations = 0;
  const session = () => new PlayerCredential(storage, async () => { registrations++; return guest; }, vault);
  return { local, encrypted, storage, secure, vault, session, registrations: () => registrations };
}

test('Android migrates the existing guest exactly once and resumes a crash before plaintext redaction', async () => {
  const f = fixture();
  f.storage.setItem(credentialKey, JSON.stringify(guest));
  f.storage.setItem(SAVE_KEY, 'campaign');
  f.storage.setItem(baseKey(guest.playerId), '15');
  const set = f.storage.setItem;
  f.storage.setItem = () => { throw Error('storage full'); };
  await assert.rejects(f.session().ensure(), /storage full/);
  assert.ok([...f.encrypted.values()].some(raw => raw.includes(guest.secret)));
  assert.ok(f.storage.getItem(credentialKey)?.includes(guest.secret));
  f.storage.setItem = set;
  assert.deepEqual(await f.session().ensure(), guest);
  assert.deepEqual(JSON.parse(f.storage.getItem(credentialKey)!), { playerId: guest.playerId });
  assert.equal(f.storage.getItem(SAVE_KEY), 'campaign');
  assert.equal(f.storage.getItem(baseKey(guest.playerId)), '15');
  assert.equal(f.registrations(), 0);
});

test('Keystore errors preserve guests, prevent registration and permit retry', async () => {
  for (const existing of [true, false]) {
    const f = fixture();
    if (existing) f.storage.setItem(credentialKey, JSON.stringify(guest));
    const { get, set } = f.secure;
    const session = f.session();
    f.secure.get = async () => { throw Error('unavailable'); };
    await assert.rejects(session.ensure(), storeFailed);
    f.secure.get = get;
    f.secure.set = async () => { throw Error('locked'); };
    await assert.rejects(session.ensure(), storeFailed);
    assert.equal(f.registrations(), 0);
    assert.equal(f.storage.getItem(credentialKey), existing ? JSON.stringify(guest) : null);
    f.secure.set = set;
    assert.deepEqual(await session.ensure(), guest);
    assert.equal(f.registrations(), existing ? 0 : 1);
    f.encrypted.clear();
    await assert.rejects(f.session().ensure(), credentialLost);
    assert.equal(f.registrations(), existing ? 0 : 1);
  }
});

test('Android restore stages the secret privately and replays after the staging slot has already been cleared', async () => {
  const f = fixture();
  f.storage.setItem(credentialKey, JSON.stringify(guest));
  await f.session().ensure();
  f.storage.setItem(SAVE_KEY, 'old save');
  const guard = await f.session().captureScope();
  await guard();
  assert.equal(f.storage.getItem(SAVE_KEY), 'old save');
  assert.equal(f.storage.getItem(restoreKey), null);

  await stageRestore(f.storage, backup, guard, f.vault);
  assert.ok(!JSON.stringify([...f.local.values()]).includes(recovered.secret));
  assert.equal(f.storage.getItem(SAVE_KEY), 'old save');
  await assert.rejects(guard(), /account has changed/);
  const remove = f.storage.removeItem;
  f.storage.removeItem = key => { if (key === restoreKey) throw Error('crash'); remove(key); };
  await assert.rejects(finishRestore(f.storage, f.vault), /crash/);
  f.storage.removeItem = remove;
  await finishRestore(f.storage, f.vault);
  assert.deepEqual(await f.session().ensure(), recovered);
  assert.deepEqual(JSON.parse(f.storage.getItem(SAVE_KEY)!), backup.snapshot.campaign);
  assert.equal(f.storage.getItem(restoreKey), null);
  assert.equal(f.registrations(), 0);
});

test('legacy pending recovery installs into Keystore and committed deletion clears it on replay', async () => {
  const f = fixture();
  f.storage.setItem(credentialKey, JSON.stringify(guest));
  f.storage.setItem(restoreKey, JSON.stringify({ backup, credential: recovered, epoch: 'old-restore' }));
  await finishRestore(f.storage, f.vault);
  assert.deepEqual(await f.session().ensure(), recovered);
  assert.ok(!JSON.stringify([...f.local.values()]).includes(recovered.secret));
  assert.equal(stageDeletion(f.storage, recovered.playerId), true);
  const remove = f.secure.remove;
  f.secure.remove = async () => { throw Error('locked'); };
  await assert.rejects(finishRestore(f.storage, f.vault), storeFailed);
  assert.throws(() => f.session().ensure(), /account has changed/);
  f.secure.remove = remove;
  await finishRestore(f.storage, f.vault);
  assert.equal(f.encrypted.size, 0);
  assert.equal(f.storage.getItem(credentialKey), null);
  assert.equal(f.storage.getItem(SAVE_KEY), null);
  assert.equal(f.registrations(), 0);
});

test('secure scopes catch same-player credential rotation and first registration during a recovery preview', async () => {
  const f = fixture();
  const initiallyEmpty = await f.session().captureScope();
  await initiallyEmpty();
  await f.session().ensure();
  await assert.rejects(initiallyEmpty(), /account has changed/);
  const linked = await f.session().captureScope();
  await f.vault.install({ ...guest, secret: 'c'.repeat(43) });
  await assert.rejects(stageRestore(f.storage, backup, linked, f.vault), /account has changed/);
  assert.equal(f.storage.getItem(restoreKey), null);
});

test('a start-over snapshot keeps the same guest and clears its prior save on confirmation', async () => {
  const f = fixture();
  await f.session().ensure();
  await stageRestore(f.storage, { ...backup, playerId: guest.playerId, secret: undefined }, undefined, f.vault);
  await finishRestore(f.storage, f.vault);
  assert.deepEqual(await f.session().ensure(), guest);
  assert.deepEqual(JSON.parse(f.storage.getItem(SAVE_KEY)!), backup.snapshot.campaign);
  assert.equal(f.registrations(), 1);
});

test('cancelling while the protected restore credential is being staged keeps the old campaign and guest', async () => {
  const f = fixture();
  await f.session().ensure();
  f.storage.setItem(SAVE_KEY, 'old save');
  let cancelled = false;
  const set = f.secure.set;
  f.secure.set = async entry => { await set(entry); cancelled = true; };
  const check = async () => { if (cancelled) throw Error('cancelled'); };
  await assert.rejects(stageRestore(f.storage, backup, check, f.vault), /cancelled/);
  assert.equal(f.storage.getItem(restoreKey), null);
  assert.equal(f.storage.getItem(SAVE_KEY), 'old save');
  assert.deepEqual(await f.session().ensure(), guest);
  assert.ok(!JSON.stringify([...f.encrypted.values()]).includes(recovered.secret));
});

test('an Android LTE 401 retains the original authenticated player without registering or replaying', async () => {
  const f = fixture();
  f.storage.setItem(credentialKey, JSON.stringify(guest));
  const calls: string[] = [];
  const http = new LteHttp('/api/lte', 'install', '0.1.12', f.storage, async (url, init) => {
    calls.push(String(url));
    assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer ' + guest.playerId + '.' + guest.secret);
    return Response.json({ error: { code: 'unauthorized' } }, { status: 401 });
  }, f.vault);
  await assert.rejects(http.request('POST', '/v1/awards'), err => err instanceof LteError && err.status === 401);
  assert.deepEqual(calls, ['/api/lte/v1/awards']);
  assert.deepEqual(await f.session().ensure(), guest);
});

test('a player with a lost protected bearer can explicitly recover without turning into a new guest', async () => {
  const f = fixture();
  f.storage.setItem(credentialKey, JSON.stringify({ playerId: guest.playerId }));
  f.storage.setItem(SAVE_KEY, 'old save');
  const session = f.session();
  await assert.rejects(session.ensure(), credentialLost);
  const guard = await session.captureScope();
  await stageRestore(f.storage, backup, guard, f.vault);
  await finishRestore(f.storage, f.vault);
  assert.equal(f.registrations(), 0);
  assert.deepEqual(await f.session().ensure(), recovered);
  assert.deepEqual(JSON.parse(f.storage.getItem(SAVE_KEY)!), backup.snapshot.campaign);
});

function seedCampaign(f: ReturnType<typeof fixture>) {
  f.storage.setItem(SAVE_KEY, JSON.stringify({ version: 3, location: 9, levelIndex: 5, run: {}, gems: '1e23', savedAt: 123 }));
  f.storage.setItem(profileKey, JSON.stringify({ name: 'Original', avatar: 'pilot' }));
  f.storage.setItem(awardClaimKey, 'pending-claim');
  f.storage.setItem(publicEditKey, 'pending-edit');
}
const event = { version: 1, playerId: guest.playerId, occurrenceId: 'occ-one', endsAtMs: 100, lifecycle: 'settled',
  final: { acceptedScore: '300', localScore: '350' } } as const;

test('same-player authentication repairs a live missing bearer without replacing campaign, events, profile or revision', async () => {
  const f = fixture(), session = f.session();
  await session.ensure();
  seedCampaign(f);
  new EventSaveStore(f.storage).write(event);
  f.storage.setItem(baseKey(guest.playerId), '19');
  const saved = [...f.local];
  f.encrypted.clear();
  const scope = await session.captureScope();
  const next = { ...guest, secret: 'c'.repeat(43) };
  await adoptPlayerCredential(f.storage, next, scope, f.vault);
  const set = f.secure.set;
  f.secure.set = async () => { throw Error('locked'); };
  await assert.rejects(finishRestore(f.storage, f.vault), storeFailed);
  f.secure.set = set;
  await finishRestore(f.storage, f.vault);
  assert.deepEqual(await f.session().ensure(), next);
  for (const [key, value] of saved) assert.equal(f.storage.getItem(key), value);
  assert.deepEqual(new EventSaveStore(f.storage).list(guest.playerId), [event]);
  assert.equal(f.registrations(), 1);
});

test('switching Google players retains the original guest, and offline return restores its exact campaign and credential', async () => {
  const f = fixture(), session = f.session();
  f.storage.setItem(credentialKey, JSON.stringify(guest)); // Can start before legacy bootstrap has run.
  seedCampaign(f);
  new EventSaveStore(f.storage).write(event);
  f.storage.setItem(baseKey(guest.playerId), '8');
  const original = f.storage.getItem(SAVE_KEY);
  const check = await session.captureScope();
  await stageGoogleRestore(f.storage, backup, check, f.vault);
  await finishRestore(f.storage, f.vault);
  assert.deepEqual(await f.session().ensure(), recovered);
  const [archived] = listLocalPlayers(f.storage);
  assert.equal(archived.playerId, guest.playerId);
  assert.equal(archived.levelIndex, 5);
  assert.equal(archived.revision, 8);
  assert.equal(archived.profile.name, 'Original');
  assert.equal(f.storage.getItem(awardClaimKey), null);
  assert.ok(!JSON.stringify([...f.local.values()]).includes(guest.secret));
  assert.ok(!JSON.stringify([...f.local.values()]).includes(recovered.secret));
  const current = await f.session().captureScope();
  await assert.rejects(stageLocalPlayer(f.storage, { ...archived, saveId: 'old-choice' }, current, undefined, f.vault), /Check this backup/);
  await stageLocalPlayer(f.storage, archived, current, undefined, f.vault);
  const remove = f.storage.removeItem;
  f.storage.removeItem = key => { if (key === restoreKey) throw Error('interruption'); remove(key); };
  await assert.rejects(finishRestore(f.storage, f.vault), /interruption/);
  f.storage.removeItem = remove;
  await finishRestore(f.storage, f.vault);
  assert.deepEqual(await f.session().ensure(), guest);
  assert.equal(f.storage.getItem(SAVE_KEY), original);
  assert.equal(f.storage.getItem(baseKey(guest.playerId)), '8');
  assert.equal(f.storage.getItem(publicEditKey), 'pending-edit');
  assert.equal(f.storage.getItem(awardClaimKey), 'pending-claim');
  assert.deepEqual(new EventSaveStore(f.storage).list(guest.playerId), [event]);
  const [other] = listLocalPlayers(f.storage);
  assert.equal(other.playerId, recovered.playerId);
  const renewed = { ...recovered, secret: 'd'.repeat(43) };
  await stageLocalPlayer(f.storage, other, await f.session().captureScope(), renewed, f.vault);
  await finishRestore(f.storage, f.vault);
  assert.deepEqual(await f.session().ensure(), renewed);
  assert.equal(f.registrations(), 0);
  assert.ok(stageDeletion(f.storage, recovered.playerId));
  await finishRestore(f.storage, f.vault);
  assert.equal(listLocalPlayers(f.storage)[0]?.playerId, guest.playerId);
});

for (const bound of [true, false]) {
  test('a Google switch preserves an offline campaign ' + (bound ? 'with a lost bearer' : 'before guest registration'), async () => {
    const f = fixture();
    if (bound) f.storage.setItem(credentialKey, JSON.stringify({ playerId: guest.playerId }));
    seedCampaign(f);
    const original = f.storage.getItem(SAVE_KEY);
    await stageGoogleRestore(f.storage, backup, await f.session().captureScope(), f.vault);
    await finishRestore(f.storage, f.vault);
    const [archive] = listLocalPlayers(f.storage);
    assert.equal(archive.identity, bound ? 'missing' : 'unregistered');
    await stageLocalPlayer(f.storage, archive, await f.session().captureScope(), undefined, f.vault);
    await finishRestore(f.storage, f.vault);
    assert.equal(f.storage.getItem(SAVE_KEY), original);
    assert.equal(f.registrations(), 0);
    const returning = f.session();
    if (bound) {
      assert.equal(returning.playerId, guest.playerId);
      await assert.rejects(returning.ensure(), credentialLost);
      await adoptPlayerCredential(f.storage, guest, await returning.captureScope(), f.vault);
      await finishRestore(f.storage, f.vault);
      assert.deepEqual(await f.session().ensure(), guest);
      assert.equal(f.registrations(), 0);
    } else {
      assert.equal(returning.playerId, null);
      assert.deepEqual(await returning.ensure(), guest);
      assert.equal(f.registrations(), 1);
    }
  });
}

test('a failed switch journal leaves the outgoing guest playable and discards the staged local copy', async () => {
  const f = fixture(), session = f.session();
  seedCampaign(f);
  const original = f.storage.getItem(SAVE_KEY);
  const set = f.storage.setItem;
  f.storage.setItem = (key, value) => {
    if (key === restoreKey) throw Error('storage full');
    set(key, value);
  };
  await assert.rejects(stageGoogleRestore(f.storage, backup, await session.captureScope(), f.vault), /storage full/);
  assert.equal(f.storage.getItem(SAVE_KEY), original);
  assert.equal(f.storage.getItem(credentialKey), null);
  assert.equal(f.storage.getItem(restoreKey), null);
  assert.equal(f.registrations(), 0);
  assert.equal([...f.local.keys()].some(key => key.startsWith('get-them-out:local-player:')), false);
  assert.equal(f.encrypted.size, 0);
});


test('the loading ID is available synchronously from saved credentials without secure-store or network access', () => {
  const f = fixture();
  f.secure.get = async () => { throw Error('secure store must not be read'); };
  for (const record of [guest, { playerId: guest.playerId }]) {
    f.storage.setItem(credentialKey, JSON.stringify(record));
    assert.equal(f.vault.playerId, guest.playerId);
    assert.equal(f.session().playerId, f.vault.playerId);
    assert.equal(f.registrations(), 0);
  }
  f.storage.removeItem(credentialKey);
  assert.equal(f.vault.playerId, null);
  f.storage.setItem(credentialKey, '{invalid');
  assert.equal(f.vault.playerId, null);
});
