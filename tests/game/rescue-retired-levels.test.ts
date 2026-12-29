import assert from 'node:assert/strict';
import test from 'node:test';
import legacy from '../fixtures/rescue-v1-completed18.json';
import { BigNumber } from '../../src/game-data/BigNumber';
import { RESCUE_SAVE_KEY, RescueSave } from '../../src/storage/RescueSave';
import { RescuePuzzleFeedback } from '../../src/debug/RescuePuzzleFeedback';
import { playerSaveKey } from '../../src/storage/playerSaveScope';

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

test('a genuine completed-18 save retains its wallet, park and population while the new Puzzles 17 and 18 start unplayed', () => {
  const storage = new MemoryStorage(), raw = JSON.stringify(legacy);
  storage.values.set(RESCUE_SAVE_KEY, raw);
  const save = new RescueSave(storage);
  assert.equal(save.completedCount, 16);
  assert.equal(save.parkPopulation, 216);
  assert.equal(save.gems.toSaveString(), legacy.data.gems);
  assert.equal(storage.writes, 0, 'loading must not rewrite the historical save');
  for (let id = 1; id <= 16; id++) assert.equal(save.status(id), 'completed');
  assert.equal(save.status(17), 'available', 'the removed Delayed Drive result must not complete the new board');
  assert.equal(save.bestRescued(17), undefined);
  assert.equal(save.status(18), 'locked', 'the removed Crank Decoy result must not unlock or complete the new board');
  assert.equal(save.bestRescued(18), undefined);
  assert.throws(() => save.settle(18, new BigNumber('16'), true), /locked/);
  storage.fail = true;
  assert.throws(() => save.setProfileName('Rescuer'), /quota/);
  assert.equal(storage.getItem(RESCUE_SAVE_KEY), raw);
  assert.equal(save.profileName, legacy.data.profile.name);
  assert.equal(save.parkPopulation, 216);
  storage.fail = false;
  save.setProfileName('Rescuer');
  const migrated = JSON.parse(storage.getItem(RESCUE_SAVE_KEY)!);
  assert.equal(migrated.version, 2);
  const { '17': delayed, '18': decoy, ...active } = legacy.data.puzzles;
  assert.deepEqual(migrated.data.puzzles, active);
  assert.deepEqual(migrated.data.retiredPuzzles, { 'delayed-drive': delayed, 'crank-decoy': decoy });
  for (const key of ['gems', 'tickets', 'tutorials', 'build', 'park'] as const)
    assert.deepEqual(migrated.data[key], legacy.data[key]);
  const restored = new RescueSave(storage), written = storage.getItem(RESCUE_SAVE_KEY);
  assert.equal(restored.completedCount, 16);
  assert.equal(restored.parkPopulation, 216);
  assert.equal(restored.gems.toSaveString(), legacy.data.gems);
  assert.equal(restored.settle(16, new BigNumber('16'), true), false);
  assert.equal(storage.getItem(RESCUE_SAVE_KEY), written, 'old active replays must not pay twice');
});

test('the new Puzzles 17 and 18 each pay their own reward once and keep both archived results', () => {
  for (const migrateFirst of [false, true]) {
    const storage = new MemoryStorage();
    storage.values.set(RESCUE_SAVE_KEY, JSON.stringify(legacy));
    let save = new RescueSave(storage);
    if (migrateFirst) { save.setProfileName('Rescuer'); save = new RescueSave(storage); }
    const expected = BigNumber.fromSaveString(legacy.data.gems);
    for (const [id, people, population] of [[17, 12, 228], [18, 16, 244]] as const) {
      const reward = new BigNumber(String(people));
      expected.add(reward);
      assert.equal(save.status(id), 'available');
      save.settle(id, reward, true);
      save = new RescueSave(storage);
      assert.equal(save.status(id), 'completed');
      assert.equal(save.bestRescued(id), people);
      assert.equal(save.completedCount, id);
      assert.equal(save.parkPopulation, population);
      assert.equal(save.gems.compareTo(expected), 0);
    }
    const written = storage.getItem(RESCUE_SAVE_KEY)!, data = JSON.parse(written).data;
    assert.deepEqual(data.retiredPuzzles, { 'delayed-drive': legacy.data.puzzles[17], 'crank-decoy': legacy.data.puzzles[18] });
    save.settle(17, new BigNumber('12'), true);
    save.settle(18, new BigNumber('16'), true);
    assert.equal(storage.getItem(RESCUE_SAVE_KEY), written, 'a replay must not pay twice');
  }
});

test('partial and zero retired results retain exactly the people already rescued', () => {
  for (const [id, best, population] of [[17, '0', 192], [17, '5e0', 197], [18, '3e0', 207]] as const) {
    const data = structuredClone(legacy) as any;
    if (id === 17) delete data.data.puzzles[18];
    data.data.puzzles[id] = { best, completed: false };
    const storage = new MemoryStorage();
    storage.values.set(RESCUE_SAVE_KEY, JSON.stringify(data));
    let save = new RescueSave(storage);
    assert.equal(save.parkPopulation, population);
    assert.equal(save.completedCount, 16);
    save.setProfileName('Rescuer');
    save = new RescueSave(storage);
    assert.equal(save.parkPopulation, population);
    assert.equal(save.gems.toSaveString(), data.data.gems);
  }
});

test('retirement migration still rejects invalid bounds, unknown levels and impossible historical unlocks', () => {
  const variants: ((data: any) => void)[] = [
    data => { data.data.puzzles[17].best = '1.3e1'; },
    data => { data.data.puzzles[18].best = '-1e0'; },
    data => { data.data.puzzles[18].completed = 'yes'; },
    data => { data.data.puzzles[17].completed = false; },
    data => { delete data.data.puzzles[17]; },
    data => { data.data.puzzles[16].completed = false; },
    data => { data.data.puzzles[19] = { best: '0', completed: false }; },
  ];
  for (const mutate of variants) {
    const data = structuredClone(legacy);
    mutate(data);
    const storage = new MemoryStorage(), raw = JSON.stringify(data);
    storage.values.set(RESCUE_SAVE_KEY, raw);
    assert.throws(() => new RescueSave(storage));
    assert.equal(storage.getItem(RESCUE_SAVE_KEY), raw);
    assert.equal(storage.writes, 0);
  }
});

test('retired playtest ratings do not prevent startup or attach themselves to future reused IDs', () => {
  const storage = new MemoryStorage(), key = playerSaveKey('rescue-puzzle-feedback');
  storage.values.set(key, JSON.stringify({ version: 3, ratings: { 13: 'right', 16: 'hard', 17: 'easy', 18: 'easy' } }));
  const feedback = new RescuePuzzleFeedback(storage);
  assert.deepEqual(feedback.export(), [{ id: 13, rating: 'right' }, { id: 16, rating: 'hard' }]);
  assert.equal(storage.writes, 0);
  feedback.set(16, 'right');
  assert.deepEqual(JSON.parse(storage.getItem(key)!), { version: 4, ratings: { 13: 'right', 16: 'right' } });
  for (const id of [17, 18]) assert.equal(feedback.get(id), undefined);
  assert.throws(() => feedback.set(20, 'easy'), /Unknown rescue puzzle/);
});
