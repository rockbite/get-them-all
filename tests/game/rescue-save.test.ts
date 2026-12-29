import assert from 'node:assert/strict';
import test from 'node:test';
import { BigNumber } from '../../src/game-data/BigNumber';
import { rescueLayouts, rescueMaximumReward, rescueSurvivorCount } from '../../src/game/minigame/RescueLayout';
import { RescuePuzzle } from '../../src/game/minigame/RescuePuzzle';
import { accountEpochKey } from '../../src/storage/accountEpoch';
import { RESCUE_SAVE_KEY, RescueSave } from '../../src/storage/RescueSave';
import { playerSaveKey, SAVE_KEY } from '../../src/storage/playerSaveScope';

class MemoryStorage implements Storage {
  readonly values = new Map<string, string>();
  fail = false;
  writes = 0;
  get length() { return this.values.size; }
  key(index: number) { return [...this.values.keys()][index] ?? null; }
  getItem(key: string) { return this.values.get(key) ?? null; }
  setItem(key: string, value: string) {
    if (this.fail) throw Error('quota exceeded');
    this.writes++;
    this.values.set(key, value);
  }
  removeItem(key: string) { this.values.delete(key); }
  clear() { this.values.clear(); }
}

test('first run exposes only level one and all full rescues persist their sequential unlocks', () => {
  const storage = new MemoryStorage(), total = new BigNumber();
  let save = new RescueSave(storage);
  assert.equal(storage.length, 0, 'reading first run does not write or adopt campaign data');
  assert.equal(save.completedCount, 0);
  assert.equal(save.gems.compareTo(BigNumber.ZERO), 0);
  for (const level of rescueLayouts) {
    assert.equal(save.status(level.id), 'available');
    for (const next of rescueLayouts) if (next.id > level.id) assert.equal(save.status(next.id), 'locked');
    const maximum = rescueMaximumReward(level);
    assert.equal(save.settle(level.id, maximum, true), true);
    total.add(maximum);
    assert.equal(save.status(level.id), 'completed');
    assert.equal(save.completedCount, level.id);
    save = new RescueSave(storage);
    assert.equal(save.status(level.id), 'completed');
    assert.equal(save.completedCount, level.id);
    assert.equal(save.gems.compareTo(total), 0);
  }
  assert.equal(save.completedCount, rescueLayouts.length);
  assert.equal(save.gems.compareTo(total), 0);
  assert.equal(storage.writes, rescueLayouts.length, 'one atomic write per result');
  const originalTotal = rescueLayouts.slice(0, 10).reduce((sum, level) => sum.add(rescueMaximumReward(level)), new BigNumber());
  assert.equal(originalTotal.compareTo(new BigNumber('124')), 0, 'the original ten rewards stay unchanged');
});

test('debug unlock persists access without changing results, wallets, population or tutorials', () => {
  const storage = new MemoryStorage();
  let save = new RescueSave(storage);
  save.settle(1, rescueMaximumReward(rescueLayouts[0]), true);
  save.settle(2, new BigNumber('3'), false);
  const before = JSON.parse(storage.getItem(RESCUE_SAVE_KEY)!).data;
  const population = save.parkPopulation, revision = save.revision, writes = storage.writes;
  save.unlockAllDebugPuzzles();
  assert.equal(save.revision, revision + 1);
  assert.equal(storage.writes, writes + 1);
  const after = JSON.parse(storage.getItem(RESCUE_SAVE_KEY)!).data;
  assert.deepEqual(after, { ...before, debugAllPuzzlesUnlocked: true });
  save.unlockAllDebugPuzzles();
  assert.equal(storage.writes, writes + 1, 'repeating the command is a no-op');
  save = new RescueSave(storage);
  assert.equal(save.completedCount, 1);
  assert.equal(save.parkPopulation, population);
  for (const level of rescueLayouts) assert.equal(save.status(level.id), level.id === 1 ? 'completed' : 'available');

  const last = rescueLayouts.at(-1)!, maximum = rescueMaximumReward(last);
  assert.equal(save.consumeRescueTicket(last.id), true);
  assert.equal(save.tickets.compareTo(new BigNumber('4')), 0, 'unlocked attempts still cost a ticket');
  assert.equal(save.settle(last.id, new BigNumber('1'), false), true);
  save = new RescueSave(storage);
  assert.equal(save.status(last.id), 'available');
  assert.equal(save.settle(last.id, maximum, true), true);
  save = new RescueSave(storage);
  assert.equal(save.status(last.id), 'completed');
  assert.equal(save.completedCount, 2);
  assert.equal(save.gems.compareTo(BigNumber.fromSaveString(before.gems).add(maximum)), 0);
  assert.equal(save.settle(last.id, maximum, true), false, 'out-of-order replays cannot pay twice');
  save.reset();
  save = new RescueSave(storage);
  assert.equal(save.status(2), 'locked', 'reset removes the override');
});

test('debug unlock is atomic on failed writes and rejects stale saves', () => {
  const storage = new MemoryStorage(), save = new RescueSave(storage);
  storage.fail = true;
  assert.throws(() => save.unlockAllDebugPuzzles(), /quota/);
  assert.equal(save.status(2), 'locked');
  assert.equal(save.revision, 0);
  assert.equal(storage.getItem(RESCUE_SAVE_KEY), null);
  storage.fail = false;
  const stale = new RescueSave(storage);
  save.unlockAllDebugPuzzles();
  assert.throws(() => stale.unlockAllDebugPuzzles(), /changed in another window/);
  assert.equal(stale.status(2), 'locked');
});

test('legacy saves default to sequential unlocks and malformed debug flags are rejected', () => {
  const storage = new MemoryStorage(), save = new RescueSave(storage);
  save.addDebugGems();
  const payload = JSON.parse(storage.getItem(RESCUE_SAVE_KEY)!);
  delete payload.data.debugAllPuzzlesUnlocked;
  storage.setItem(RESCUE_SAVE_KEY, JSON.stringify(payload));
  assert.equal(new RescueSave(storage).status(2), 'locked');
  payload.data.debugAllPuzzlesUnlocked = 'true';
  storage.setItem(RESCUE_SAVE_KEY, JSON.stringify(payload));
  assert.throws(() => new RescueSave(storage), /Invalid saved Rescue debug unlock/);
  payload.data.debugAllPuzzlesUnlocked = false;
  payload.data.puzzles[3] = { best: '0', completed: false };
  storage.setItem(RESCUE_SAVE_KEY, JSON.stringify(payload));
  assert.throws(() => new RescueSave(storage), /Invalid saved Rescue unlock sequence/);
});

test('partial exits and replays grant only the improvement and never unlock the next level', () => {
  const storage = new MemoryStorage();
  let save = new RescueSave(storage);
  assert.equal(save.settle(1, new BigNumber('5'), false), true);
  assert.equal(save.status(2), 'locked');
  assert.equal(save.settle(1, new BigNumber('3'), false), false);
  assert.equal(save.settle(1, new BigNumber('5'), false), false);
  assert.equal(save.settle(1, new BigNumber('8'), false), true);
  save = new RescueSave(storage);
  assert.equal(save.best(1, new BigNumber()).compareTo(new BigNumber('8')), 0);
  assert.equal(save.gems.compareTo(new BigNumber('8')), 0);
  assert.equal(save.settle(1, new BigNumber('12'), true), true);
  assert.equal(save.status(2), 'available');
  const revision = save.revision, writes = storage.writes;
  assert.equal(save.settle(1, new BigNumber('12'), true), false);
  assert.equal(save.settle(1, new BigNumber('3'), false), false);
  assert.equal(save.status(1), 'completed');
  assert.equal(save.revision, revision);
  assert.equal(storage.writes, writes);
  assert.equal(save.gems.compareTo(new BigNumber('12')), 0);
});

test('a completed original campaign opens Seal & Handoff and its rewards remain improvement-only', () => {
  const storage = new MemoryStorage();
  let save = new RescueSave(storage);
  for (const level of rescueLayouts.slice(0, 10)) save.settle(level.id, rescueMaximumReward(level), true);
  const original = JSON.parse(storage.getItem(RESCUE_SAVE_KEY)!).data.puzzles;
  const priorGems = new BigNumber().set(save.gems), priorPopulation = save.parkPopulation;
  save = new RescueSave(storage);
  assert.equal(save.completedCount, 10);
  assert.equal(save.status(11), 'available');
  const level = rescueLayouts.find(layout => layout.id === 11)!;
  const partialCount = Math.floor(rescueSurvivorCount(level) / 2);
  const partial = new BigNumber(level.rewardPerSurvivor).mul(new BigNumber().set(partialCount));
  const maximum = rescueMaximumReward(level);
  save.settle(11, partial, false);
  assert.equal(save.status(11), 'available');
  assert.equal(save.parkPopulation, priorPopulation + partialCount);
  assert.equal(save.settle(11, new BigNumber(), false), false);
  const beforeCompletion = storage.getItem(RESCUE_SAVE_KEY);
  storage.fail = true;
  assert.throws(() => save.settle(11, maximum, true), /quota/);
  assert.equal(save.status(11), 'available');
  assert.equal(storage.getItem(RESCUE_SAVE_KEY), beforeCompletion);
  storage.fail = false;
  assert.equal(save.settle(11, maximum, true), true);
  save = new RescueSave(storage);
  assert.equal(save.status(11), 'completed');
  assert.equal(save.gems.compareTo(priorGems.add(maximum)), 0);
  assert.equal(save.parkPopulation, priorPopulation + rescueSurvivorCount(level));
  assert.equal(save.settle(11, maximum, true), false);
  const restored = JSON.parse(storage.getItem(RESCUE_SAVE_KEY)!).data.puzzles;
  for (const id of Object.keys(original)) assert.deepEqual(restored[id], original[id]);
});

test('the five-wheel challenge opens without invalidating completed four-survivor Seal & Handoff saves', () => {
  const storage = new MemoryStorage();
  let save = new RescueSave(storage);
  for (const level of rescueLayouts.filter(level => level.id <= 11))
    save.settle(level.id, rescueMaximumReward(level), true);
  const original = storage.getItem(RESCUE_SAVE_KEY)!;
  const priorPuzzles = JSON.parse(original).data.puzzles;
  const writes = storage.writes;
  save = new RescueSave(storage);
  assert.equal(save.status(11), 'completed');
  assert.equal(save.bestRescued(11), 4);
  assert.equal(save.parkPopulation, 128);
  assert.equal(save.gems.compareTo(new BigNumber('128')), 0);
  assert.equal(save.status(12), 'available');
  assert.equal(storage.getItem(RESCUE_SAVE_KEY), original);
  assert.equal(storage.writes, writes, 'loading existing progress does not need a migration write');

  const challenge = rescueLayouts.find(level => level.id === 12)!;
  const reward = rescueMaximumReward(challenge);
  save.settle(12, new BigNumber('4'), false);
  save.settle(12, reward, true);
  save = new RescueSave(storage);
  assert.equal(save.status(12), 'completed');
  assert.equal(save.parkPopulation, 128 + rescueSurvivorCount(challenge));
  assert.equal(save.gems.compareTo(new BigNumber('128').add(reward)), 0);
  assert.equal(save.settle(12, reward, true), false);
  const after = JSON.parse(storage.getItem(RESCUE_SAVE_KEY)!).data.puzzles;
  for (const [id, progress] of Object.entries(priorPuzzles)) assert.deepEqual(after[id], progress);
});

test('existing progress through any of puzzles 1–12 loads without rewriting the save or unlocking Counter-Rotation early', () => {
  for (let completed = 0; completed <= 12; completed++) {
    const storage = new MemoryStorage(), original = new RescueSave(storage);
    for (const level of rescueLayouts.filter(level => level.id <= completed))
      original.settle(level.id, rescueMaximumReward(level), true);
    const raw = storage.getItem(RESCUE_SAVE_KEY), writes = storage.writes;
    const restored = new RescueSave(storage);
    assert.equal(restored.completedCount, completed);
    assert.equal(restored.status(13), completed === 12 ? 'available' : 'locked');
    assert.equal(restored.bestRescued(13), undefined);
    assert.equal(restored.gems.compareTo(original.gems), 0);
    assert.equal(restored.parkPopulation, original.parkPopulation);
    assert.equal(storage.getItem(RESCUE_SAVE_KEY), raw);
    assert.equal(storage.writes, writes, 'the appended level needs no migration write');
  }
});

test('Counter-Rotation unlocks after Puzzle 12 and atomically pays only improvements without changing earlier results', () => {
  const storage = new MemoryStorage();
  let save = new RescueSave(storage);
  for (const level of rescueLayouts.filter(level => level.id <= 11))
    save.settle(level.id, rescueMaximumReward(level), true);
  save.settle(12, new BigNumber('4'), false);
  assert.equal(save.status(13), 'locked');
  save.settle(12, rescueMaximumReward(rescueLayouts[11]), true);
  assert.equal(save.status(13), 'available');
  assert.equal(save.gems.compareTo(new BigNumber('140')), 0);
  const priorPuzzles = JSON.parse(storage.getItem(RESCUE_SAVE_KEY)!).data.puzzles;
  const maximum = rescueMaximumReward(rescueLayouts[12]);
  assert.equal(maximum.compareTo(new BigNumber('12')), 0);

  assert.equal(save.settle(13, new BigNumber('4'), false), true);
  assert.equal(save.settle(13, new BigNumber('2'), false), false);
  assert.equal(save.gems.compareTo(new BigNumber('144')), 0);
  assert.equal(save.parkPopulation, 144);
  save = new RescueSave(storage);
  assert.equal(save.bestRescued(13), 4);
  const raw = storage.getItem(RESCUE_SAVE_KEY), writes = storage.writes, revision = save.revision;
  storage.fail = true;
  assert.throws(() => save.settle(13, maximum, true), /quota/);
  assert.equal(storage.getItem(RESCUE_SAVE_KEY), raw);
  assert.equal(save.revision, revision);
  assert.equal(save.status(13), 'available');
  assert.equal(save.bestRescued(13), 4);
  assert.equal(save.gems.compareTo(new BigNumber('144')), 0);
  assert.equal(save.parkPopulation, 144);
  storage.fail = false;
  assert.equal(save.settle(13, maximum, true), true);
  assert.equal(storage.writes, writes + 1, 'reward and completion share one successful write');
  save = new RescueSave(storage);
  assert.equal(save.status(13), 'completed');
  assert.equal(save.bestRescued(13), 12);
  assert.equal(save.gems.compareTo(new BigNumber('152')), 0);
  assert.equal(save.parkPopulation, 152);
  const completedRaw = storage.getItem(RESCUE_SAVE_KEY), completedWrites = storage.writes;
  assert.equal(save.settle(13, maximum, true), false);
  assert.equal(save.settle(13, new BigNumber('4'), false), false);
  assert.equal(storage.getItem(RESCUE_SAVE_KEY), completedRaw);
  assert.equal(storage.writes, completedWrites);
  const after = JSON.parse(completedRaw!).data.puzzles;
  for (const [id, progress] of Object.entries(priorPuzzles)) assert.deepEqual(after[id], progress);
});

test('best rescued distinguishes unplayed and zero-rescue attempts, survives reload, and never drops on replay', () => {
  const storage = new MemoryStorage();
  let save = new RescueSave(storage);
  assert.equal(save.bestRescued(1), undefined);
  assert.equal(save.settle(1, new BigNumber(), false), false);
  save = new RescueSave(storage);
  assert.equal(save.bestRescued(1), 0);
  assert.equal(save.bestRescued(2), undefined);
  assert.equal(save.status(2), 'locked');
  save.settle(1, new BigNumber('10'), false);
  assert.equal(save.bestRescued(1), 10);
  save.settle(1, new BigNumber('3'), false);
  assert.equal(new RescueSave(storage).bestRescued(1), 10);
  for (const level of rescueLayouts) {
    save.settle(level.id, rescueMaximumReward(level), true);
    assert.equal(save.bestRescued(level.id), rescueSurvivorCount(level));
  }
  const maximum = rescueLayouts.reduce((sum, level) => sum.add(rescueMaximumReward(level)), new BigNumber());
  assert.equal(save.gems.compareTo(maximum), 0);
});

test('completion is an explicit full-rescue result, independent of whether more gems are paid', () => {
  const storage = new MemoryStorage(), save = new RescueSave(storage);
  save.settle(1, new BigNumber('12'), false);
  assert.equal(save.status(1), 'available');
  assert.equal(save.status(2), 'locked');
  assert.equal(save.settle(1, new BigNumber('12'), true), false);
  assert.equal(save.status(1), 'completed');
  assert.equal(new RescueSave(storage).status(2), 'available');
  assert.equal(save.gems.compareTo(new BigNumber('12')), 0);
});

test('failed critical writes leave reward, completion, profile, tutorial and revision unchanged', () => {
  const storage = new MemoryStorage(), save = new RescueSave(storage);
  save.settle(1, new BigNumber('5'), false);
  const raw = storage.getItem(RESCUE_SAVE_KEY), revision = save.revision, balance = save.gems;
  storage.fail = true;
  assert.throws(() => save.settle(1, new BigNumber('12'), true), /quota/);
  assert.throws(() => save.setProfileName('Rescuer'), /quota/);
  assert.throws(() => save.recordRescueIntro(), /quota/);
  assert.equal(save.gems, balance);
  assert.equal(save.gems.compareTo(new BigNumber('5')), 0);
  assert.equal(save.best(1, new BigNumber()).compareTo(new BigNumber('5')), 0);
  assert.equal(save.status(1), 'available');
  assert.equal(save.status(2), 'locked');
  assert.equal(save.profileName, '');
  assert.equal(save.needsRescueIntro, true);
  assert.equal(save.revision, revision);
  assert.equal(storage.getItem(RESCUE_SAVE_KEY), raw);
  storage.fail = false;
  assert.equal(save.settle(1, new BigNumber('12'), true), true);
  assert.equal(new RescueSave(storage).status(2), 'available');
});

test('profile and the original two introduction views survive reload', () => {
  const storage = new MemoryStorage();
  let save = new RescueSave(storage);
  save.setProfileName('  Rescue Captain  ');
  save.recordRescueIntro();
  save = new RescueSave(storage);
  assert.equal(save.profileName, 'Rescue Captain');
  assert.equal(save.needsRescueIntro, true);
  save.recordRescueIntro();
  save = new RescueSave(storage);
  assert.equal(save.needsRescueIntro, false);
  const writes = storage.writes;
  save.recordRescueIntro();
  save.setProfileName('Rescue Captain');
  assert.equal(storage.writes, writes);
  for (const name of ['', '  ', 'x'.repeat(21), '<script>']) assert.throws(() => save.setProfileName(name));
});

test('invalid results, unknown levels and locked levels cannot affect persistence', () => {
  const storage = new MemoryStorage(), save = new RescueSave(storage);
  for (const id of [0, 20, NaN, 1.5]) {
    assert.throws(() => save.status(id));
    assert.throws(() => save.settle(id, new BigNumber('1'), false));
  }
  assert.throws(() => save.settle(2, new BigNumber('12'), true), /locked/);
  assert.throws(() => save.settle(1, new BigNumber('13'), true), /Invalid Rescue result/);
  assert.throws(() => save.settle(1, new BigNumber('11'), true), /Invalid Rescue result/);
  assert.throws(() => save.settle(1, BigNumber.fromSaveString('-1e0'), false));
  assert.equal(storage.writes, 0);
  assert.equal(save.revision, 0);
});

test('corrupt and future saves surface an error without replacing the saved evidence', () => {
  const storage = new MemoryStorage();
  new RescueSave(storage).setProfileName('Rescuer');
  const good = storage.getItem(RESCUE_SAVE_KEY)!;
  const variants: ((saved: any) => void)[] = [
    saved => { saved.version = 3; },
    saved => { delete saved.data; },
    saved => { saved.updatedAtMs = -1; },
    saved => { saved.data.gems = 'lots'; },
    saved => { saved.data.gems = '-1e0'; },
    saved => { saved.data.puzzles = []; },
    saved => { saved.data.puzzles[12] = { best: '1e0', completed: false }; },
    saved => { saved.data.puzzles[1] = { best: '1.3e1', completed: false }; },
    saved => { saved.data.puzzles[1] = { best: '1e0', completed: true }; },
    saved => { saved.data.puzzles[2] = { best: '1.2e1', completed: true }; },
    saved => { saved.data.tutorials.rescueIntroViews = 3; },
    saved => { saved.data.profile.name = '<bad>'; },
  ];
  for (const raw of ['{broken', 'null', ...variants.map(mutate => {
    const saved = JSON.parse(good); mutate(saved); return JSON.stringify(saved);
  })]) {
    storage.setItem(RESCUE_SAVE_KEY, raw);
    const writes = storage.writes;
    assert.throws(() => new RescueSave(storage));
    assert.equal(storage.getItem(RESCUE_SAVE_KEY), raw);
    assert.equal(storage.writes, writes);
  }
});

test('reset clears only Get Them Out player data and invalidates stale sessions', () => {
  const storage = new MemoryStorage();
  assert.ok(SAVE_KEY.startsWith('get-them-out:'));
  assert.equal(RESCUE_SAVE_KEY, playerSaveKey('rescue'));
  const unrelated = ['everybody-through:player', 'everybody-through:player:rescue',
    'everybody-through:account-epoch', 'get-them-out:device-settings'];
  for (const key of unrelated) storage.setItem(key, 'keep');
  const save = new RescueSave(storage);
  save.settle(1, new BigNumber('12'), true);
  save.setProfileName('Captain');
  save.recordRescueIntro();
  storage.setItem(playerSaveKey('future-feature'), 'clear');
  const stale = new RescueSave(storage);
  save.reset();
  for (const key of unrelated) assert.equal(storage.getItem(key), 'keep');
  assert.equal(storage.getItem(RESCUE_SAVE_KEY), null);
  assert.equal(storage.getItem(playerSaveKey('future-feature')), null);
  assert.ok(storage.getItem(accountEpochKey));
  assert.equal(save.status(1), 'available');
  assert.equal(save.status(2), 'locked');
  assert.equal(save.completedCount, 0);
  assert.equal(save.gems.compareTo(BigNumber.ZERO), 0);
  assert.equal(save.profileName, '');
  assert.equal(save.needsRescueIntro, true);
  assert.throws(() => stale.settle(1, new BigNumber('12'), true), /account has changed/);
  save.setProfileName('New Captain');
  assert.equal(new RescueSave(storage).profileName, 'New Captain');
});

test('another open window cannot overwrite newly persisted progress', () => {
  const storage = new MemoryStorage(), first = new RescueSave(storage), second = new RescueSave(storage);
  first.settle(1, new BigNumber('12'), true);
  assert.throws(() => second.recordRescueIntro(), /another window/);
  assert.equal(new RescueSave(storage).status(2), 'available');
});

test('currency save text remains lossless when unrelated profile data is updated', () => {
  const storage = new MemoryStorage();
  new RescueSave(storage).setProfileName('Captain');
  const saved = JSON.parse(storage.getItem(RESCUE_SAVE_KEY)!);
  saved.data.gems = '1.2345678901234567e40';
  storage.setItem(RESCUE_SAVE_KEY, JSON.stringify(saved));
  const save = new RescueSave(storage);
  save.setProfileName('Second Captain');
  assert.equal(save.gems.toSaveString(), saved.data.gems);
  assert.equal(JSON.parse(storage.getItem(RESCUE_SAVE_KEY)!).data.gems, saved.data.gems);
});

test('settlement returns pooled scratch amounts after success, no-op and storage failure', () => {
  const storage = new MemoryStorage(), save = new RescueSave(storage), used = BigNumber.poolStats().used;
  save.settle(1, new BigNumber('5'), false);
  save.settle(1, new BigNumber('5'), false);
  storage.fail = true;
  assert.throws(() => save.settle(1, new BigNumber('12'), true));
  assert.equal(BigNumber.poolStats().used, used);
});

test('debug gem grants add exactly 50 per press and persist across reload', () => {
  const storage = new MemoryStorage(), save = new RescueSave(storage), used = BigNumber.poolStats().used;
  save.addDebugGems();
  assert.equal(save.gems.compareTo(new BigNumber('50')), 0);
  save.addDebugGems();
  assert.equal(save.gems.compareTo(new BigNumber('100')), 0);
  assert.equal(storage.writes, 2);
  assert.equal(save.revision, 2);
  assert.equal(new RescueSave(storage).gems.compareTo(new BigNumber('100')), 0);
  assert.equal(BigNumber.poolStats().used, used);
});

test('debug gem grants preserve puzzle bests, profile, tutorials and pending Build interactions', () => {
  const storage = new MemoryStorage(), save = new RescueSave(storage);
  save.setProfileName('Captain');
  save.recordRescueIntro();
  save.settle(1, rescueMaximumReward(rescueLayouts[0]), true);
  save.beginBuildQuest(1);
  const before = JSON.parse(storage.getItem(RESCUE_SAVE_KEY)!).data;
  const expected = structuredClone(before);
  expected.gems = BigNumber.fromSaveString(before.gems).add(new BigNumber('50')).toSaveString();
  const revision = save.revision;
  save.addDebugGems();
  assert.deepEqual(JSON.parse(storage.getItem(RESCUE_SAVE_KEY)!).data, expected);
  const restored = new RescueSave(storage);
  assert.equal(restored.buildCompleted, 0);
  assert.equal(restored.buildPending, 1);
  assert.equal(restored.status(1), 'completed');
  assert.equal(restored.status(2), 'available');
  assert.equal(save.revision, revision + 1);
});

test('failed debug gem writes do not change memory, persistence or pooled amount ownership', () => {
  const storage = new MemoryStorage(), save = new RescueSave(storage);
  save.addDebugGems();
  const raw = storage.getItem(RESCUE_SAVE_KEY), balance = save.gems, revision = save.revision;
  const writes = storage.writes, used = BigNumber.poolStats().used;
  storage.fail = true;
  assert.throws(() => save.addDebugGems(), /quota/);
  assert.equal(save.gems, balance);
  assert.equal(save.gems.compareTo(new BigNumber('50')), 0);
  assert.equal(save.revision, revision);
  assert.equal(storage.writes, writes);
  assert.equal(storage.getItem(RESCUE_SAVE_KEY), raw);
  assert.equal(BigNumber.poolStats().used, used);
});

test('stale windows and reset sessions cannot grant debug gems over newer state', () => {
  const storage = new MemoryStorage(), current = new RescueSave(storage), stale = new RescueSave(storage);
  current.addDebugGems();
  const raw = storage.getItem(RESCUE_SAVE_KEY), writes = storage.writes;
  assert.throws(() => stale.addDebugGems(), /another window/);
  assert.equal(storage.writes, writes);
  assert.equal(storage.getItem(RESCUE_SAVE_KEY), raw);
  const beforeReset = new RescueSave(storage);
  current.reset();
  assert.throws(() => beforeReset.addDebugGems(), /account has changed/);
  assert.equal(storage.getItem(RESCUE_SAVE_KEY), null);
  assert.equal(new RescueSave(storage).gems.compareTo(BigNumber.ZERO), 0);
});

test('the developer win settles every board as an ordinary full rescue', () => {
  const save = new RescueSave(new MemoryStorage());
  for (const level of rescueLayouts) {
    const puzzle = new RescuePuzzle(level);
    puzzle.debugRescueAll();
    assert.equal(puzzle.finished, true);
    assert.equal(puzzle.lost, 0);
    assert.equal(save.settle(level.id, puzzle.reward, true), true);
    assert.equal(save.status(level.id), 'completed');
  }
  const maximum = rescueLayouts.reduce((sum, level) => sum.add(rescueMaximumReward(level)), new BigNumber());
  assert.equal(save.gems.compareTo(maximum), 0);
});
