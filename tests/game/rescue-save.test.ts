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
  assert.equal(save.completedCount, 30);
  assert.equal(save.gems.compareTo(new BigNumber('504')), 0);
  assert.equal(storage.writes, 30, 'one atomic write per result');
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
    save.settle(level.id, rescueMaximumReward(level), true, rescueSurvivorCount(level));
    assert.equal(save.bestRescued(level.id), rescueSurvivorCount(level));
  }
  assert.equal(save.gems.toNativeInt(), 504);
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
  for (const id of [0, 31, NaN, 1.5]) {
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
    saved => { saved.version = 2; },
    saved => { delete saved.data; },
    saved => { saved.updatedAtMs = -1; },
    saved => { saved.data.gems = 'lots'; },
    saved => { saved.data.gems = '-1e0'; },
    saved => { saved.data.puzzles = []; },
    saved => { saved.data.puzzles[16] = { best: '1e0', completed: false }; },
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

test('the wooden door briefing is remembered once and older saves still see it', () => {
  const storage = new MemoryStorage();
  let save = new RescueSave(storage);
  save.recordRescueIntro();
  save = new RescueSave(storage);
  assert.equal(save.needsWoodenDoorIntro, true);
  save.recordWoodenDoorIntro();
  save = new RescueSave(storage);
  assert.equal(save.needsWoodenDoorIntro, false);
  save.settle(1, rescueMaximumReward(rescueLayouts[0]), true);
  const gems = save.gems.toSaveString();
  save.resetWoodenDoorIntro();
  save = new RescueSave(storage);
  assert.equal(save.needsWoodenDoorIntro, true);
  assert.equal(save.needsRescueIntro, true, 'the first introduction keeps its own count');
  assert.equal(save.status(1), 'completed'); assert.equal(save.gems.toSaveString(), gems);
});

test('a result of the removed level 27 does not count for the present one, and its gems stay', () => {
  const storage = new MemoryStorage();
  let save = new RescueSave(storage);
  for (const level of rescueLayouts) if (level.id < 27) save.settle(level.id, rescueMaximumReward(level), true, rescueSurvivorCount(level));
  const saved = JSON.parse(storage.getItem(RESCUE_SAVE_KEY)!);
  saved.data.gems = '4.52e2';
  // A full rescue had twelve people; an unfinished one is recognized by the introduction every player of that level saw.
  for (const [result, tutorials] of [[{ best: '1.2e1', completed: true }, {}], [{ best: '1.2e1', completed: true }, { glassDoorIntroSeen: true }],
    [{ best: '8e0', completed: false }, { glassDoorIntroSeen: true }]] as const) {
    const old = structuredClone(saved);
    old.data.puzzles[27] = result; Object.assign(old.data.tutorials, tutorials);
    storage.setItem(RESCUE_SAVE_KEY, JSON.stringify(old));
    save = new RescueSave(storage);
    assert.equal(save.completedCount, 26); assert.equal(save.gems.compareTo(new BigNumber('452')), 0);
    assert.equal(save.status(27), 'available'); assert.equal(save.bestRescued(27), undefined);
    save.settle(27, new BigNumber('8'), false);
    save = new RescueSave(storage);
    assert.equal(save.bestRescued(27), 8, 'a new result stays'); assert.equal(save.gems.compareTo(new BigNumber('460')), 0);
    save.settle(27, new BigNumber('16'), true);
    save = new RescueSave(storage);
    assert.equal(save.status(27), 'completed'); assert.equal(save.status(28), 'available');
  }
});

test('the VIP briefing is remembered on its own, and saves from before it still load and see it', () => {
  const storage = new MemoryStorage();
  let save = new RescueSave(storage);
  save.recordWoodenDoorIntro();
  save = new RescueSave(storage);
  assert.equal(save.needsVipIntro, true);
  save.recordVipIntro();
  save = new RescueSave(storage);
  assert.equal(save.needsVipIntro, false);
  assert.equal(save.needsWoodenDoorIntro, false);
  save.settle(1, rescueMaximumReward(rescueLayouts[0]), true);
  const gems = save.gems.toSaveString();
  save.resetVipIntro();
  save = new RescueSave(storage);
  assert.equal(save.needsVipIntro, true);
  assert.equal(save.needsWoodenDoorIntro, false, 'the door introduction keeps its own flag');
  assert.equal(save.status(1), 'completed'); assert.equal(save.gems.toSaveString(), gems);
});

test('the developer win settles every board as an ordinary full rescue', () => {
  const save = new RescueSave(new MemoryStorage());
  const expected = new BigNumber();
  for (const level of rescueLayouts) {
    const puzzle = new RescuePuzzle(level);
    puzzle.debugRescueAll();
    assert.equal(puzzle.finished, true);
    assert.equal(puzzle.lost, 0);
    assert.equal(save.settle(level.id, puzzle.reward, true), true);
    assert.equal(save.status(level.id), 'completed');
    expected.add(rescueMaximumReward(level));
  }
  assert.equal(save.gems.compareTo(expected), 0);
});
