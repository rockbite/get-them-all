import test from 'node:test';
import assert from 'node:assert/strict';
import { AwardClaimJournal, awardClaimKey, type BackupWrite } from '../../src/accounts/AwardClaimJournal';
import { PlayerAccount } from '../../src/accounts/PlayerAccount';
import { EventSaveStore } from '../../src/lte/save/EventSaveStore';
import { SAVE_KEY } from '../../src/storage/PlayerSave';
import { baseKey, finishRestore, type BackupHead } from '../../src/accounts/PlayerBackup';
import { credentialKey } from '../../src/lte/net/PlayerCredential';
import { LteError, type LteHttp } from '../../src/lte/net/LteHttp';
import { AwardInbox } from '../../src/lte/awards/AwardInbox';
import type { Award } from '../../src/lte/contract/awards';
import { analyticsFixture } from '../game/analyticsFixture';

function storage(map = new Map<string, string>()): Storage {
  return { get length() { return map.size; }, key: i => [...map.keys()][i] ?? null,
    getItem: k => map.get(k) ?? null, setItem: (k,v) => { map.set(k,v); }, removeItem: k => { map.delete(k); }, clear: () => map.clear() };
}
const write: BackupWrite = { playerId: 'p-test', revision: 0, sourceRevision: 0,
  snapshot: { version: 1, profile: { name: 'Player', avatar: 'pilot' }, events: [],
    campaign: { version: 3, location: 0, levelIndex: 3, run: {}, lteAwardsApplied: ['award-1'], gems: '2e1' } as BackupWrite['snapshot']['campaign'] } };
const head: BackupHead = { playerId: 'p-test', revision: 1, savedAt: '2026-12-01T00:00:00.000Z', hasKey: false, method: null };

test('claim journal persists the exact request before sending and replays after restart', async () => {
  const local = storage();
  let sent = '', calls = 0;
  const send = async (request: BackupWrite & { requestId: string; awardIds: string[] }) => {
    calls++;
    assert.equal(local.getItem(awardClaimKey), JSON.stringify(request));
    if (!sent) { sent = JSON.stringify(request); throw Error('response lost after commit'); }
    assert.equal(JSON.stringify(request), sent);
    return { ...head, requestId: request.requestId, awardIds: request.awardIds };
  };
  await assert.rejects(new AwardClaimJournal(local, send).write(write), /response lost/);
  const restored = new AwardClaimJournal(local, send);
  await assert.rejects(restored.recover('p-another'), /account changed/);
  assert.equal(calls, 1);
  assert.equal((await restored.recover('p-test'))!.revision, 1);
  assert.equal(restored.pending, true); // Local base must be saved before clearing the outbox.
  restored.complete();
  assert.equal(restored.pending, false);
});

test('journal storage failure prevents sending an unrepeatable claim', async () => {
  const local = storage();
  local.setItem = () => { throw Error('quota'); };
  const journal = new AwardClaimJournal(local, async () => { throw Error('must not send'); });
  await assert.rejects(journal.write(write), /quota/);
});

for (const [status, code] of [[409, 'award_expired'], [404, 'award_not_found'],
  [409, 'claim_changed'], [400, 'bad_request'], [413, 'unavailable']] as const) {
  test(`${code} stops claim retries across restarts without discarding the local grant journal`, async () => {
    const local = storage();
    let calls = 0;
    const send = async () => { calls++; throw new LteError(status, code, 'Rejected'); };
    const isRejected = (error: unknown) => error instanceof LteError && error.code === 'claim_rejected';
    await assert.rejects(new AwardClaimJournal(local, send).write(write), isRejected);
    const retained = local.getItem(awardClaimKey);
    assert.deepEqual(JSON.parse(retained!).snapshot, write.snapshot);
    const restarted = new AwardClaimJournal(local, send);
    await assert.rejects(restarted.recover('p-another'), /account changed/);
    await assert.rejects(restarted.recover('p-test'), isRejected);
    assert.equal(calls, 1);
    assert.equal(local.getItem(awardClaimKey), retained);
  });
}

for (const [status, code] of [[429, 'rate_limited'], [500, 'internal'],
  [401, 'unauthorized'], [404, 'not_found']] as const) {
  test(`${status} ${code} remains retryable with the original claim body`, async () => {
    const local = storage();
    let original = '';
    await assert.rejects(new AwardClaimJournal(local, async request => {
      original = JSON.stringify(request);
      throw new LteError(status, code, 'Unavailable');
    }).write(write), error => error instanceof LteError && error.code === code);
    assert.equal(local.getItem(awardClaimKey), original);
    const restarted = new AwardClaimJournal(local, async request => {
      assert.equal(JSON.stringify(request), original);
      return { ...head, requestId: request.requestId, awardIds: request.awardIds };
    });
    assert.equal((await restarted.recover('p-test'))!.revision, 1);
  });
}

test('expired claims offer explicit restore, survive an interrupted restore, and then allow ordinary saves', async () => {
  const local = storage();
  const snapshot = { ...write.snapshot, campaign: { ...write.snapshot.campaign, gems: '1e1', lteAwardsApplied: [] } };
  const backup = { ...head, snapshot };
  local.setItem(credentialKey, JSON.stringify({ playerId: head.playerId, secret: 's'.repeat(43) }));
  local.setItem(baseKey(head.playerId), '1');
  local.setItem(SAVE_KEY, JSON.stringify(write.snapshot.campaign));
  let claims = 0, puts = 0, failRead = true;
  const http = { currentPlayerId: head.playerId, async account(method: string, path: string, body: any) {
    if (method === 'GET') {
      assert.equal(path, '/backup');
      if (failRead) throw Error('offline fetching backup');
      return backup;
    }
    if (method === 'POST') {
      assert.equal(path, '/award-claims');
      claims++;
      throw new LteError(409, 'award_expired', 'Award expired.');
    }
    assert.equal(method, 'PUT'); assert.equal(path, '/backup');
    assert.equal(body.revision, 1); assert.equal(body.sourceRevision, 1);
    assert.deepEqual(body.snapshot.campaign, snapshot.campaign);
    puts++;
    return { ...head, revision: 2 };
  } } as unknown as LteHttp;
  const account = () => {
    const value = new PlayerAccount(local, new EventSaveStore(local), http,
      () => {}, () => finishRestore(local), 'installation-test');
    value.head = head;
    return value;
  };
  await assert.rejects(account().save(), /offline fetching backup/);
  const pending = local.getItem(awardClaimKey);
  failRead = false;
  const restarted = account();
  await assert.rejects(restarted.save(), error => error instanceof LteError && error.code === 'claim_rejected');
  assert.equal(claims, 1);
  assert.equal(puts, 0);
  const choice = restarted.conflictChoice()!;
  assert.ok(choice);
  assert.equal(choice.useDevice, undefined);
  // Waiting/cancelling the choice never silently rewrites progress or drops the journal.
  assert.equal(local.getItem(awardClaimKey), pending);
  assert.equal(JSON.parse(local.getItem(SAVE_KEY)!).gems, '2e1');
  const set = local.setItem;
  local.setItem = (key, value) => {
    if (key === baseKey(head.playerId)) throw Error('restore interrupted');
    set(key, value);
  };
  await assert.rejects(choice.restore(), /restore interrupted/);
  assert.equal(local.getItem(awardClaimKey), pending);
  local.setItem = set;
  await finishRestore(local);
  assert.equal(local.getItem(awardClaimKey), null);
  assert.deepEqual(JSON.parse(local.getItem(SAVE_KEY)!), snapshot.campaign);
  await account().save();
  assert.equal(puts, 1);
  assert.equal(claims, 1);
  assert.equal(local.getItem(baseKey(head.playerId)), '2');
});

test('a first-time claimant can restore the pre-grant checkpoint when the server rejects the award', async () => {
  const fixture = analyticsFixture({ levelIndex: 3, gems: '1e1' });
  const local = storage(fixture.store);
  local.setItem(credentialKey, JSON.stringify({ playerId: head.playerId, secret: 's'.repeat(43) }));
  const award: Award = { id: 'occ-0001.p-test.s1', occurrenceId: 'occ-0001', kind: 'stage', stage: 1,
    rewardPack: 'main-managers-a@1', items: [{ kind: 'gems', amount: '20' }], state: 'vested',
    vestedAt: '2026-12-01T00:00:00Z', expiresAt: '2027-01-01T00:00:00Z' };
  const requests: string[] = [];
  let checkpoint: BackupWrite['snapshot'] | undefined;
  const http = { currentPlayerId: head.playerId, async account(method: string, path: string, body: any) {
    requests.push(method + ' ' + path);
    if (method === 'PUT') {
      assert.equal(path, '/backup');
      assert.equal(body.revision, 0);
      checkpoint = structuredClone(body.snapshot);
      assert.equal(body.snapshot.campaign.gems, '1e1');
      assert.deepEqual(body.snapshot.campaign.lteAwardsApplied, []);
      return head;
    }
    if (method === 'POST') {
      assert.equal(path, '/award-claims');
      assert.ok(checkpoint);
      assert.equal(body.revision, 1);
      assert.equal(body.snapshot.campaign.gems, '3e1');
      throw new LteError(409, 'award_expired', 'Award expired.');
    }
    assert.equal(method, 'GET'); assert.equal(path, '/backup');
    return { ...head, snapshot: checkpoint };
  } } as unknown as LteHttp;
  const account = new PlayerAccount(local, new EventSaveStore(local), http,
    () => fixture.game.flush(), () => finishRestore(local), 'installation-test');
  account.head = { ...head, revision: 0 };
  const inbox = new AwardInbox({ list: async () => ({ awards: [award], occurrences: {} }) },
    fixture.game.inventory, () => Date.parse('2026-12-02T00:00:00Z'), () => account.save(), () => account.save());
  inbox.accept([award]);
  await assert.rejects(inbox.claim([award.id]), error => error instanceof LteError && error.code === 'claim_rejected');
  assert.deepEqual(requests, ['PUT /backup', 'POST /award-claims', 'GET /backup']);
  assert.equal(fixture.persisted().gems, '3e1');
  await account.conflictChoice()!.restore();
  assert.equal(fixture.reload().data.gems.toSaveString(), '1e1');
  assert.deepEqual(fixture.game.data.lteAwardsApplied, []);
  assert.equal(local.getItem(awardClaimKey), null);
});

test('PlayerAccount resolves a lost claim response before saving later local edits with its new revision', async () => {
  const local = storage();
  const pending = [{ eventClientId: 'retry-id', name: 'upgrade', time: 123, params: {} }];
  const campaign = { ...write.snapshot.campaign, gems: '2e1', analytics: { pending } };
  const requests: Record<string, any>[] = [];
  let lost = true;
  const receipts = new Map<string, any>();
  let revision = 0;
  const http = { currentPlayerId: 'p-test', async account(method: string, path: string, body: any) {
    assert.equal(method, 'POST'); assert.equal(path, '/award-claims');
    requests.push(structuredClone(body));
    if (receipts.has(body.requestId)) return receipts.get(body.requestId);
    assert.equal(body.revision, revision);
    const result = { ...head, revision: ++revision, requestId: body.requestId, awardIds: body.awardIds };
    receipts.set(body.requestId, result);
    if (lost) { lost = false; throw Error('response lost'); }
    return result;
  } } as unknown as LteHttp;
  const account = () => {
    const value = new PlayerAccount(local, new EventSaveStore(local), http,
      () => local.setItem(SAVE_KEY, JSON.stringify(campaign)), () => {}, 'installation-test');
    value.head = { ...head, revision };
    return value;
  };
  await assert.rejects(account().save(), /response lost/);
  campaign.gems = '3e1';
  await account().save();
  assert.deepEqual(requests[0], requests[1]);
  assert.deepEqual(requests[0].snapshot.campaign.analytics.pending, []);
  assert.deepEqual(JSON.parse(local.getItem(SAVE_KEY)!).analytics.pending, pending);
  assert.equal(requests[2].revision, 1);
  assert.equal(requests[2].sourceRevision, 1);
  assert.equal(requests[2].snapshot.campaign.gems, '3e1');
  assert.equal(local.getItem(baseKey('p-test')), '2');
  assert.equal(local.getItem(awardClaimKey), null);
});

test('reward conflicts require restoring the authoritative backup instead of force-overwriting it', async () => {
  const local = storage();
  const backup = { ...head, snapshot: write.snapshot };
  const http = { currentPlayerId: 'p-test', async account(method: string) {
    if (method === 'GET') return backup;
    throw new LteError(409, 'reward_conflict', 'Another device saved rewards.');
  } } as unknown as LteHttp;
  const account = new PlayerAccount(local, new EventSaveStore(local), http,
    () => local.setItem(SAVE_KEY, JSON.stringify(write.snapshot.campaign)), () => {}, 'installation-test');
  account.head = { ...head, revision: 0 };
  await assert.rejects(account.save(), /Another device/);
  assert.equal(account.conflictChoice()!.useDevice, undefined);
  assert.equal(local.getItem(awardClaimKey) !== null, true);
});

test('ordinary save conflicts use the additive reward revision to require cloud restore', async () => {
  const local = storage();
  const snapshot = { ...write.snapshot, campaign: { ...write.snapshot.campaign, lteAwardsApplied: [] } };
  const backup = { ...head, snapshot, rewardRevision: 1 };
  const http = { currentPlayerId: 'p-test', async account(method: string) {
    if (method === 'GET') return backup;
    throw new LteError(409, 'save_conflict', 'Another device saved progress.');
  } } as unknown as LteHttp;
  const account = new PlayerAccount(local, new EventSaveStore(local), http,
    () => local.setItem(SAVE_KEY, JSON.stringify(snapshot.campaign)), () => {}, 'installation-test');
  account.head = { ...head, revision: 0 };
  await assert.rejects(account.save(), /Another device/);
  assert.equal(local.getItem(awardClaimKey), null);
  assert.equal(account.conflictChoice()!.useDevice, undefined);
});
