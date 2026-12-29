import assert from 'node:assert/strict';
import test from 'node:test';
import { BigNumber } from '../../src/game-data/BigNumber';
import { trainQuestCost, trainQuests } from '../../src/game/build/TrainQuests';
import { rescueLayouts, rescueMaximumReward } from '../../src/game/minigame/RescueLayout';
import { RESCUE_SAVE_KEY, RescueSave } from '../../src/storage/RescueSave';

const originalRescueLayouts = rescueLayouts.filter(level => level.id <= 10);

class MemoryStorage implements Storage {
  readonly values = new Map<string, string>();
  writes = 0;
  fail = false;
  get length() { return this.values.size; }
  key(index: number) { return [...this.values.keys()][index] ?? null; }
  getItem(key: string) { return this.values.get(key) ?? null; }
  setItem(key: string, value: string) {
    if (this.fail) throw Error('quota exceeded');
    this.values.set(key, value); this.writes++;
  }
  removeItem(key: string) { this.values.delete(key); }
  clear() { this.values.clear(); }
}

function earnAll(save: RescueSave) {
  for (const level of rescueLayouts) save.settle(level.id, rescueMaximumReward(level), true);
}

test('first-time story introduction persists, while old Rescue saves migrate without repeating onboarding', () => {
  const storage = new MemoryStorage();
  let save = new RescueSave(storage);
  assert.equal(save.needsBuildIntro, true);
  assert.equal(save.buildCompleted, 0);
  assert.equal(save.buildPending, null);
  assert.equal(storage.writes, 0);
  save.recordBuildIntro();
  save = new RescueSave(storage);
  assert.equal(save.needsBuildIntro, false);
  const writes = storage.writes;
  save.recordBuildIntro();
  assert.equal(storage.writes, writes);

  save.setProfileName('Captain');
  save.settle(1, rescueMaximumReward(rescueLayouts[0]), true);
  const legacy = JSON.parse(storage.getItem(RESCUE_SAVE_KEY)!);
  delete legacy.data.build;
  storage.setItem(RESCUE_SAVE_KEY, JSON.stringify(legacy));
  const oldRaw = storage.getItem(RESCUE_SAVE_KEY), beforeLoad = storage.writes;
  save = new RescueSave(storage);
  assert.equal(save.needsBuildIntro, false);
  assert.equal(save.buildCompleted, 0);
  assert.equal(save.buildPending, null);
  assert.equal(save.profileName, 'Captain');
  assert.equal(save.completedCount, 1);
  assert.equal(save.gems.toSaveString(), legacy.data.gems);
  assert.equal(storage.writes, beforeLoad, 'migration is read-only until the next mutation');
  assert.equal(storage.getItem(RESCUE_SAVE_KEY), oldRaw);
  save.setProfileName('Conductor');
  assert.deepEqual(JSON.parse(storage.getItem(RESCUE_SAVE_KEY)!).data.build,
    { completed: 0, pending: null, introSeen: true });
});

test('a quest purchase charges once and resumes its free interaction after reload', () => {
  const storage = new MemoryStorage();
  let save = new RescueSave(storage);
  earnAll(save);
  const initial = new BigNumber().set(save.gems), price = trainQuestCost(1, new BigNumber());
  const expected = initial.sub(price), writes = storage.writes;
  assert.equal(save.beginBuildQuest(1), true);
  assert.equal(storage.writes, writes + 1, 'debit and pending quest share a single durable write');
  assert.equal(save.buildPending, 1);
  assert.equal(save.buildCompleted, 0);
  assert.equal(save.gems.compareTo(expected), 0);
  assert.equal(save.beginBuildQuest(1), false);
  assert.equal(storage.writes, writes + 1);
  save = new RescueSave(storage);
  assert.equal(save.buildPending, 1);
  assert.equal(save.beginBuildQuest(1), false);
  assert.equal(save.gems.compareTo(expected), 0);
  assert.equal(save.completeBuildQuest(1), true);
  assert.equal(save.completeBuildQuest(1), false);
  assert.equal(save.beginBuildQuest(1), false);
  assert.equal(save.gems.compareTo(expected), 0);
  save = new RescueSave(storage);
  assert.equal(save.buildCompleted, 1);
  assert.equal(save.buildPending, null);
  assert.equal(save.completedCount, rescueLayouts.length, 'story state never changes Rescue progression');
});

test('insufficient funds, out-of-order tasks and unpurchased interactions cannot change the save', () => {
  const storage = new MemoryStorage(), save = new RescueSave(storage);
  assert.equal(save.beginBuildQuest(1), false);
  assert.throws(() => save.beginBuildQuest(2), /locked/);
  assert.throws(() => save.completeBuildQuest(1), /not been purchased/);
  for (const id of [0, trainQuests.length + 1, -1, NaN, 1.5]) {
    assert.throws(() => save.beginBuildQuest(id), /Unknown Build quest/);
    assert.throws(() => save.completeBuildQuest(id), /Unknown Build quest/);
  }
  assert.equal(storage.writes, 0);
  assert.equal(save.revision, 0);
  assert.equal(save.buildCompleted, 0);
  assert.equal(save.buildPending, null);
  earnAll(save);
  save.beginBuildQuest(1);
  const raw = storage.getItem(RESCUE_SAVE_KEY);
  assert.throws(() => save.beginBuildQuest(2), /locked/);
  assert.throws(() => save.completeBuildQuest(2), /not been purchased/);
  assert.equal(storage.getItem(RESCUE_SAVE_KEY), raw);
});

test('failed purchases, completions and introduction writes keep money and story progress unchanged', () => {
  const storage = new MemoryStorage(), save = new RescueSave(storage);
  earnAll(save);
  let raw = storage.getItem(RESCUE_SAVE_KEY), revision = save.revision;
  const balance = save.gems.toSaveString(), poolUsed = BigNumber.poolStats().used;
  storage.fail = true;
  assert.throws(() => save.beginBuildQuest(1), /quota/);
  assert.throws(() => save.recordBuildIntro(), /quota/);
  assert.equal(save.needsBuildIntro, true);
  assert.equal(save.buildPending, null);
  assert.equal(save.buildCompleted, 0);
  assert.equal(save.gems.toSaveString(), balance);
  assert.equal(save.revision, revision);
  assert.equal(storage.getItem(RESCUE_SAVE_KEY), raw);
  assert.equal(BigNumber.poolStats().used, poolUsed);
  storage.fail = false;
  save.beginBuildQuest(1);
  raw = storage.getItem(RESCUE_SAVE_KEY); revision = save.revision;
  storage.fail = true;
  assert.throws(() => save.completeBuildQuest(1), /quota/);
  assert.equal(save.buildPending, 1);
  assert.equal(save.buildCompleted, 0);
  assert.equal(save.revision, revision);
  assert.equal(storage.getItem(RESCUE_SAVE_KEY), raw);
  storage.fail = false;
  assert.equal(new RescueSave(storage).completeBuildQuest(1), true);
});

test('the introductory reward funds quest one and the ten existing puzzles fund the whole chapter', () => {
  const available = new BigNumber(), required = new BigNumber();
  for (const level of originalRescueLayouts) available.add(rescueMaximumReward(level));
  for (const quest of trainQuests) required.add(new BigNumber().set(quest.cost));
  assert.ok(required.compareTo(available) <= 0, 'finite puzzle rewards must cover the chapter');
  assert.ok(trainQuestCost(1, new BigNumber()).compareTo(rescueMaximumReward(rescueLayouts[0])) <= 0);
  const storage = new MemoryStorage();
  let save = new RescueSave(storage);
  for (const level of originalRescueLayouts) save.settle(level.id, rescueMaximumReward(level), true);
  for (const quest of trainQuests) {
    assert.equal(save.beginBuildQuest(quest.id), true);
    save = new RescueSave(storage);
    assert.equal(save.buildPending, quest.id);
    assert.equal(save.completeBuildQuest(quest.id), true);
    save = new RescueSave(storage);
    assert.equal(save.buildCompleted, quest.id);
    assert.equal(save.buildPending, null);
  }
  assert.equal(save.gems.compareTo(available.sub(required).round()), 0);
  const balance = save.gems.toSaveString(), writes = storage.writes;
  for (const level of originalRescueLayouts) assert.equal(save.settle(level.id, rescueMaximumReward(level), true), false);
  assert.equal(save.gems.toSaveString(), balance, 'spent gems are not refunded by a completed-puzzle replay');
  assert.equal(storage.writes, writes);
});

test('corrupt story state is rejected without overwriting the original save', () => {
  const storage = new MemoryStorage();
  new RescueSave(storage).recordBuildIntro();
  const good = storage.getItem(RESCUE_SAVE_KEY)!;
  const variants = [null, [], {}, { completed: -1, pending: null, introSeen: true },
    { completed: 0.5, pending: null, introSeen: true },
    { completed: trainQuests.length + 1, pending: null, introSeen: true },
    { completed: 0, pending: 2, introSeen: true },
    { completed: 2, pending: 2, introSeen: true },
    { completed: trainQuests.length, pending: trainQuests.length + 1, introSeen: true },
    { completed: 0, pending: null, introSeen: 'yes' }];
  for (const invalid of variants) {
    const payload = JSON.parse(good); payload.data.build = invalid;
    const raw = JSON.stringify(payload);
    storage.setItem(RESCUE_SAVE_KEY, raw);
    const writes = storage.writes;
    assert.throws(() => new RescueSave(storage), /Invalid/);
    assert.equal(storage.getItem(RESCUE_SAVE_KEY), raw);
    assert.equal(storage.writes, writes);
  }
});

test('another window or reset cannot be overwritten by a stale story action', () => {
  const storage = new MemoryStorage(), save = new RescueSave(storage);
  earnAll(save);
  const stalePurchase = new RescueSave(storage);
  save.beginBuildQuest(1);
  assert.throws(() => stalePurchase.beginBuildQuest(1), /another window/);
  const staleComplete = new RescueSave(storage);
  save.completeBuildQuest(1);
  assert.throws(() => staleComplete.completeBuildQuest(1), /another window/);
  const staleBeforeReset = new RescueSave(storage);
  save.reset();
  assert.equal(save.buildCompleted, 0);
  assert.equal(save.buildPending, null);
  assert.equal(save.needsBuildIntro, true);
  assert.throws(() => staleBeforeReset.beginBuildQuest(2), /account has changed/);
  assert.equal(new RescueSave(storage).gems.compareTo(BigNumber.ZERO), 0);
});

test('cost copies cannot mutate the authored catalog price', () => {
  const original = trainQuests[0].cost.toSaveString();
  trainQuestCost(1, new BigNumber()).add(new BigNumber('1'));
  assert.equal(trainQuests[0].cost.toSaveString(), original);
});

test('Build requires the gem balance, not a rescued-person or completed-level count', () => {
  const storage = new MemoryStorage();
  new RescueSave(storage).recordBuildIntro();
  const payload = JSON.parse(storage.getItem(RESCUE_SAVE_KEY)!);
  payload.data.gems = trainQuestCost(1, new BigNumber()).toSaveString();
  storage.setItem(RESCUE_SAVE_KEY, JSON.stringify(payload));
  const save = new RescueSave(storage);
  assert.equal(save.completedCount, 0);
  assert.equal(save.bestRescued(1), undefined);
  assert.equal(save.beginBuildQuest(1), true);
  assert.equal(save.completeBuildQuest(1), true);
  assert.equal(save.gems.toSaveString(), '0');
  assert.equal(save.status(1), 'available');
  assert.equal(save.status(2), 'locked');
});

test('interleaved original-puzzle earnings fund the legacy story without rounding dust blocking an exact-price purchase', () => {
  const storage = new MemoryStorage();
  let save = new RescueSave(storage);
  for (const level of originalRescueLayouts) {
    save.settle(level.id, rescueMaximumReward(level), true);
    save = new RescueSave(storage);
    while (save.buildCompleted < trainQuests.length) {
      const id = save.buildCompleted + 1;
      if (!save.beginBuildQuest(id)) break;
      save = new RescueSave(storage);
      assert.equal(save.buildPending, id);
      assert.ok(save.gems.compareTo(BigNumber.ZERO) >= 0);
      save.completeBuildQuest(id);
      save = new RescueSave(storage);
    }
  }
  assert.equal(save.buildCompleted, trainQuests.length);
  assert.equal(save.buildPending, null);
  assert.equal(save.gems.toSaveString(), '0', 'the approved chapter spends the finite reward budget exactly');
});
