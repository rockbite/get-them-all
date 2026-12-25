import test from 'node:test';
import assert from 'node:assert/strict';
import { PlayerAccount } from '../../src/accounts/PlayerAccount';
import { finishRestore, stageRestore, type BackupHead, type Snapshot } from '../../src/accounts/PlayerBackup';
import { EventSaveStore } from '../../src/lte/save/EventSaveStore';
import { LteError, type LteHttp } from '../../src/lte/net/LteHttp';
import { credentialKey } from '../../src/lte/net/PlayerCredential';
import { PlayerSave, SAVE_KEY } from '../../src/storage/PlayerSave';

const settle = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };
function fixture(stamp = false) {
  const values = new Map<string, string>();
  const storage: Storage = {
    get length() { return values.size; }, key: i => [...values.keys()][i] ?? null,
    getItem: key => values.get(key) ?? null, setItem: (key, value) => { values.set(key, value); },
    removeItem: key => { values.delete(key); }, clear: () => values.clear(),
  };
  const campaign = { version: 3, location: 0, levelIndex: 0, run: {}, gems: '0', savedAt: Date.now() };
  const head: BackupHead = { playerId: 'p-test', revision: 0, savedAt: null, hasKey: true, method: null };
  const writes: { revision: number; sourceRevision: number; snapshot: Snapshot }[] = [];
  let intercept: (() => Promise<void>) | undefined;
  const http = { currentPlayerId: head.playerId, async account(_method: string, path: string, body: unknown) {
    if (path === '') return { ...head };
    assert.equal(path, '/backup');
    const payload = structuredClone(body) as (typeof writes)[number];
    writes.push(payload);
    await intercept?.();
    if (payload.revision !== head.revision) throw new LteError(409, 'save_conflict', 'Conflict');
    return { ...head, revision: ++head.revision };
  } } as unknown as LteHttp;
  const events = new EventSaveStore(storage);
  const account = new PlayerAccount(storage, events, http, () => {
    if (stamp) campaign.savedAt = Date.now();
    storage.setItem(SAVE_KEY, JSON.stringify(campaign));
  }, () => {}, 'installation-test');
  account.head = { ...head };
  return { storage, account, campaign, events, writes, head, intercept: (fn?: () => Promise<void>) => { intercept = fn; } };
}

test('cloud saves coalesce concurrent requests, retain later edits and skip identical snapshots', async () => {
  const f = fixture();
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  f.intercept(() => gate);
  const first = f.account.save();
  await settle();
  assert.equal(f.writes.length, 1);
  f.campaign.gems = '1e2';
  const queued = Array.from({ length: 20 }, () => f.account.save());
  release();
  await Promise.all([first, ...queued]);
  assert.equal(f.writes.length, 2);
  assert.deepEqual(f.writes.map(w => [w.revision, w.sourceRevision]), [[0, 0], [1, 1]]);
  assert.equal((f.writes[1].snapshot.campaign as typeof f.campaign).gems, '1e2');
  await f.account.save();
  assert.equal(f.writes.length, 2);
  f.events.write({ version: 1, playerId: 'p-test', occurrenceId: 'occ-0001', endsAtMs: 10,
    lifecycle: 'settled', final: { localScore: '9007199254740993', acceptedScore: '9007199254740993' } });
  await f.account.save();
  assert.equal(f.writes.length, 3);
});

function analyticsEvent(eventClientId: string) {
  return { eventClientId, name: 'upgrade', time: 123, params: { user_id: 'original-device' } };
}

test('cloud save omits the local analytics backlog from uploads and progress comparison', async () => {
  const f = fixture();
  const analytics = {
    version: 1, trackingStarted: true, highestLevel: 12, pending: [analyticsEvent('first')],
    tutorial: {}, features: ['wheel'], nextTutorialStep: 1,
  };
  Object.assign(f.campaign, { analytics });
  await f.account.save();
  assert.deepEqual(f.writes[0].snapshot.campaign.analytics, { ...analytics, pending: [] });
  analytics.pending.push(analyticsEvent('next'));
  await f.account.save();
  assert.equal(f.writes.length, 1);
  assert.deepEqual(JSON.parse(f.storage.getItem(SAVE_KEY)!).analytics.pending, analytics.pending);
  analytics.highestLevel++;
  await f.account.save();
  assert.equal(f.writes[1].snapshot.campaign.analytics?.highestLevel, 13);
});

test('restore keeps device telemetry with its account and merges legacy events once across interrupted writes', async () => {
  const { storage, head } = fixture();
  const secret = 's'.repeat(43);
  const source = new PlayerSave(storage).load();
  const campaign = JSON.parse(storage.getItem(SAVE_KEY)!);
  const local = analyticsEvent('local'), legacy = analyticsEvent('legacy'), other = analyticsEvent('other');
  source.analytics.pending = [local];
  new PlayerSave(storage).write(source);
  storage.setItem(credentialKey, JSON.stringify({ playerId: 'p-first', secret }));
  async function restore(playerId: string, pending: ReturnType<typeof analyticsEvent>[] | undefined) {
    const analytics = pending && { ...campaign.analytics, pending };
    await stageRestore(storage, { ...head, playerId, secret, revision: 2, snapshot: {
      version: 1, profile: { name: 'Player', avatar: 'pilot' }, events: [], campaign: { ...campaign, analytics },
    } });
    await finishRestore(storage);
  }
  await restore('p-second', [other]);
  assert.deepEqual(new PlayerSave(storage).load().analytics.pending, [other]);
  await restore('p-first', [local, legacy]);
  const write = storage.setItem;
  storage.setItem = (k, v) => { if (k === SAVE_KEY) throw Error('quota'); write(k, v); };
  assert.throws(() => new PlayerSave(storage).load(), /quota/);
  storage.setItem = write;
  assert.deepEqual(new PlayerSave(storage).load().analytics.pending, [local, legacy]);
  await restore('p-first', undefined); // Older backups and start-over snapshots may lack analytics.
  assert.deepEqual(new PlayerSave(storage).load().analytics.pending, [local, legacy]);
  await restore('p-second', []);
  assert.deepEqual(new PlayerSave(storage).load().analytics.pending, [other]);
});

function storageUsed(storage: Storage) {
  let bytes = 0;
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i)!;
    bytes += key.length + storage.getItem(key)!.length;
  }
  return bytes;
}
function limitStorage(storage: Storage, limit: number) {
  const write = storage.setItem;
  storage.setItem = (key, value) => {
    const previous = storage.getItem(key);
    const change = value.length - (previous?.length ?? 0) + (previous === null ? key.length : 0);
    if (change > 0 && storageUsed(storage) + change > limit) throw new DOMException('Storage full', 'QuotaExceededError');
    write(key, value);
  };
  return () => { storage.setItem = write; };
}

for (const pressure of ['before staging', 'after staging'] as const) {
  test('restore and reboot on a nearly full device ' + pressure, async () => {
    const { storage, head } = fixture();
    const secret = 's'.repeat(43);
    storage.setItem(credentialKey, JSON.stringify({ playerId: head.playerId, secret }));
    const save = new PlayerSave(storage);
    const player = save.load();
    const event = analyticsEvent('a'.repeat(64_000));
    player.analytics.pending.push(event);
    save.write(player);
    const campaign = JSON.parse(storage.getItem(SAVE_KEY)!);
    const restored = { ...campaign, gems: '4.2e1', analytics: { ...campaign.analytics, pending: [] } };
    const backup = { ...head, secret, revision: 2, snapshot: {
      version: 1 as const, profile: { name: 'Player', avatar: 'pilot' as const }, events: [], campaign: restored,
    } };
    if (pressure === 'before staging') limitStorage(storage, storageUsed(storage) + 100);
    await stageRestore(storage, backup);
    if (pressure === 'after staging') limitStorage(storage, storageUsed(storage) + 100);
    await finishRestore(storage);
    const recovered = new PlayerSave(storage).load();
    assert.equal(recovered.gems.compareToNumber(42), 0);
    assert.equal(storage.getItem(credentialKey), JSON.stringify({ playerId: head.playerId, secret }));
    // When only the temporary second copy is too large, retain the event through boot.
    // If even the journal and queue cannot coexist, the confirmed restore takes priority.
    const expected = pressure === 'after staging' ? [event] : [];
    assert.deepEqual(recovered.analytics.pending, expected);
    await finishRestore(storage);
    assert.deepEqual(new PlayerSave(storage).load().analytics.pending, expected);
  });
}

test('interrupted low-storage account switch keeps pending analytics with its original owner', async () => {
  const { storage, head } = fixture();
  const secret = 's'.repeat(43);
  const first = 'p-first', second = 'p-second';
  storage.setItem(credentialKey, JSON.stringify({ playerId: first, secret }));
  const save = new PlayerSave(storage);
  const player = save.load();
  const campaign = JSON.parse(storage.getItem(SAVE_KEY)!);
  const event = analyticsEvent('local'.repeat(12_000));
  player.analytics.pending = [event];
  save.write(player);
  const snapshot: Snapshot = { version: 1, profile: { name: 'Player', avatar: 'pilot' }, campaign, events: [] };
  await stageRestore(storage, { ...head, playerId: second, secret, revision: 1, snapshot });
  const free = limitStorage(storage, storageUsed(storage) + 500);
  const write = storage.setItem;
  storage.setItem = (key, value) => {
    if (key === credentialKey) throw Error('interrupted');
    write(key, value);
  };
  await assert.rejects(finishRestore(storage), /interrupted/);
  free();
  await finishRestore(storage);
  assert.deepEqual(new PlayerSave(storage).load().analytics.pending, []);
  await stageRestore(storage, { ...head, playerId: first, secret, revision: 2, snapshot });
  await finishRestore(storage);
  assert.deepEqual(new PlayerSave(storage).load().analytics.pending, [event]);
});

test('legacy cloud telemetry can exceed the quota without blocking gameplay restore', async () => {
  const { storage, head } = fixture();
  new PlayerSave(storage).load();
  const campaign = JSON.parse(storage.getItem(SAVE_KEY)!);
  const analytics = { ...campaign.analytics, pending: [analyticsEvent('legacy'.repeat(20_000))] };
  limitStorage(storage, storageUsed(storage) + 20_000);
  await stageRestore(storage, { ...head, secret: 's'.repeat(43), revision: 2, snapshot: {
    version: 1, profile: { name: 'Player', avatar: 'pilot' }, events: [],
    campaign: { ...campaign, gems: '4.2e1', analytics },
  } });
  await finishRestore(storage);
  const recovered = new PlayerSave(storage).load();
  assert.equal(recovered.gems.compareToNumber(42), 0);
  assert.deepEqual(recovered.analytics.pending, []);
  assert.deepEqual(recovered.analytics.tutorial, analytics.tutorial);
});

test('a required restore write still fails visibly and replays after freeing space', async () => {
  const { storage, head } = fixture();
  new PlayerSave(storage).load();
  const campaign = JSON.parse(storage.getItem(SAVE_KEY)!);
  const { playerId } = head;
  await stageRestore(storage, { ...head, secret: 's'.repeat(43), revision: 2, snapshot: {
    version: 1, profile: { name: 'Player', avatar: 'pilot' }, events: [],
    campaign: { ...campaign, gems: '4.2e1', lteAwardsApplied: ['award'.repeat(10_000)] },
  } });
  const freeSpace = limitStorage(storage, storageUsed(storage) + 500);
  await assert.rejects(finishRestore(storage), { name: 'QuotaExceededError' });
  freeSpace();
  await finishRestore(storage);
  assert.equal(JSON.parse(storage.getItem(SAVE_KEY)!).gems, '4.2e1');
  assert.equal(JSON.parse(storage.getItem(credentialKey)!).playerId, playerId);
});

test('failed uploads remain dirty and explicit revision decisions are never skipped', async () => {
  const f = fixture();
  f.intercept(async () => { throw Error('offline'); });
  await assert.rejects(f.account.save(), /offline/);
  f.intercept();
  await f.account.save();
  assert.equal(f.writes.length, 2);
  // Another device changed the cloud revision; the user explicitly chooses this device.
  f.head.revision++;
  await f.account.save(f.head.revision);
  assert.equal(f.writes.length, 3);
  assert.equal(f.writes[2].sourceRevision, 1);
});

test('autosave jitters, limits reconnect bursts, skips timestamp-only edits and checkpoints time', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_800_000_000_000 });
  t.mock.method(Math, 'random', () => .5);
  const oldWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const oldDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
  const window = new EventTarget();
  const document = { hidden: false };
  Object.defineProperty(globalThis, 'window', { configurable: true, value: window });
  Object.defineProperty(globalThis, 'document', { configurable: true, value: document });
  const f = fixture(true);
  t.after(() => {
    f.account.stop();
    for (const [key, descriptor] of [['window', oldWindow], ['document', oldDocument]] as const) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
  });
  await f.account.save();
  f.account.startAuto(() => true);
  const advance = async (ms: number) => { t.mock.timers.tick(ms); await settle(); };
  f.campaign.gems = '2e1';
  await advance(60_000);
  window.dispatchEvent(new Event('online'));
  await settle();
  assert.equal(f.writes.length, 1); // 7.5 seconds of jitter remain.
  await advance(7_500);
  assert.equal(f.writes.length, 2);
  for (let i = 0; i < 4; i++) {
    await advance(67_500);
    window.dispatchEvent(new Event('online'));
    await settle();
    assert.equal(f.writes.length, 2); // Changing only savedAt does not upload every minute.
  }
  await advance(67_500);
  assert.equal(f.writes.length, 3); // Refresh the offline-earnings timestamp after five minutes.
  f.campaign.gems = '3e1';
  window.dispatchEvent(new Event('online'));
  await settle();
  assert.equal(f.writes.length, 3);
  await f.account.save();
  assert.equal(f.writes.length, 4); // Manual save remains immediate.
  document.hidden = true;
  f.campaign.gems = '4e1';
  await advance(67_500);
  assert.equal(f.writes.length, 4);
  document.hidden = false;
  await advance(67_500);
  assert.equal(f.writes.length, 5);
  f.account.stop();
  f.campaign.gems = '5e1';
  await advance(300_000);
  window.dispatchEvent(new Event('online'));
  await settle();
  assert.equal(f.writes.length, 5);
});
