import assert from 'node:assert/strict';
import test from 'node:test';
import { BigNumber } from '../../src/game-data/BigNumber';
import { RESCUE_SAVE_KEY, RescueSave } from '../../src/storage/RescueSave';
import { ParkBuildTutorial } from '../../src/tutorial/ParkBuildTutorial';

class MemoryStorage implements Storage {
  readonly values = new Map<string, string>();
  fail = false;
  writes = 0;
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

test('an unaffordable result returns to the map until a later result funds the first part', () => {
  const storage = new MemoryStorage();
  let save = new RescueSave(storage), tutorial = new ParkBuildTutorial(save);
  save.settle(1, new BigNumber('3'), false);
  assert.equal(tutorial.returnPage, 'rescue');
  assert.equal(tutorial.target(false), null);
  save = new RescueSave(storage); tutorial = new ParkBuildTutorial(save);
  assert.equal(save.parkBuildTutorial, 'waiting');
  save.settle(1, new BigNumber('4'), false);
  assert.equal(save.gems.compareTo(new BigNumber('4')), 0, 'replay credits only the improvement');
  assert.equal(tutorial.returnPage, 'build');
  assert.equal(tutorial.target(false), null, 'the crowd arrival runs before the hand');
  assert.equal(new RescueSave(storage).parkBuildTutorial, 'arriving');
  assert.equal(storage.writes, 2, 'arrival eligibility and reward settle atomically');
  save.completeParkArrival();
  assert.equal(tutorial.target(false), 'marker');
  assert.equal(tutorial.target(true), 'purchase');
  assert.equal(new RescueSave(storage).parkBuildTutorial, 'ready');
  assert.equal(storage.writes, 3, 'completed arrival is a separate resumable milestone');
});

test('a full first rescue starts the crowd arrival; unchanged results do not write again', () => {
  const storage = new MemoryStorage(), save = new RescueSave(storage), tutorial = new ParkBuildTutorial(save);
  assert.equal(tutorial.target(false), null);
  save.settle(1, new BigNumber('12'), true);
  assert.equal(tutorial.returnPage, 'build');
  assert.equal(tutorial.target(false), null);
  assert.equal(save.parkBuildTutorial, 'arriving');
  assert.equal(save.status(2), 'available');
  const writes = storage.writes;
  save.settle(1, new BigNumber('12'), true);
  assert.equal(storage.writes, writes);
});

test('readiness uses the wallet after settlement, including previously earned gems', () => {
  const storage = new MemoryStorage(), save = new RescueSave(storage), tutorial = new ParkBuildTutorial(save);
  save.addDebugGems();
  assert.equal(tutorial.target(false), null, 'a wallet change alone does not start the tutorial');
  save.settle(1, new BigNumber('1'), false);
  assert.equal(save.parkBuildTutorial, 'arriving');
  save.completeParkArrival();
  assert.equal(tutorial.target(false), 'marker');
});

test('a failed reward save cannot start the tutorial and remains retryable', () => {
  const storage = new MemoryStorage(), save = new RescueSave(storage), tutorial = new ParkBuildTutorial(save);
  save.settle(1, new BigNumber('3'), false);
  const before = storage.getItem(RESCUE_SAVE_KEY);
  storage.fail = true;
  assert.throws(() => save.settle(1, new BigNumber('4'), false), /quota/);
  assert.equal(storage.getItem(RESCUE_SAVE_KEY), before);
  assert.equal(tutorial.returnPage, 'rescue');
  assert.equal(tutorial.target(false), null);
  storage.fail = false;
  save.settle(1, new BigNumber('4'), false);
  assert.equal(save.parkBuildTutorial, 'arriving');
  save.completeParkArrival();
  assert.equal(tutorial.target(false), 'marker');
});

test('only a committed first-part purchase completes the tutorial, including across reloads', () => {
  const storage = new MemoryStorage(), save = new RescueSave(storage), tutorial = new ParkBuildTutorial(save);
  const ride = ParkBuildTutorial.attraction;
  save.settle(1, new BigNumber('4'), false);
  save.completeParkArrival();
  assert.equal(save.buildParkPart(ride.id, 'stale-part'), false);
  assert.equal(tutorial.target(true), 'purchase');
  storage.fail = true;
  assert.throws(() => save.buildParkPart(ride.id, ride.parts[0].id), /quota/);
  assert.equal(tutorial.target(true), 'purchase');
  storage.fail = false;
  const writes = storage.writes;
  assert.equal(save.buildParkPart(ride.id, ride.parts[0].id), true);
  assert.equal(storage.writes, writes + 1);
  assert.equal(save.gems.toSaveString(), '0');
  assert.equal(save.parkBuildTutorial, 'complete');
  assert.equal(tutorial.target(false), null);
  assert.equal(tutorial.target(true), null);
  assert.equal(tutorial.returnPage, 'build', 'later exits use the normal park destination even with no gems');
  const restored = new RescueSave(storage);
  assert.equal(restored.parkBuildTutorial, 'complete');
  restored.settle(1, new BigNumber('12'), true);
  assert.equal(new ParkBuildTutorial(restored).target(false), null);
});

test('legacy saves gain tutorial state without changing their economy or completed construction', () => {
  for (const built of [false, true]) {
    const storage = new MemoryStorage(), save = new RescueSave(storage);
    save.settle(1, new BigNumber('12'), true);
    if (built) save.buildParkPart(1, ParkBuildTutorial.attraction.parts[0].id);
    const payload = JSON.parse(storage.getItem(RESCUE_SAVE_KEY)!);
    delete payload.data.tutorials.parkBuild;
    storage.setItem(RESCUE_SAVE_KEY, JSON.stringify(payload));
    const restored = new RescueSave(storage), writes = storage.writes;
    assert.equal(restored.parkBuildTutorial, built ? 'complete' : 'waiting');
    assert.equal(restored.gems.toSaveString(), save.gems.toSaveString());
    assert.equal(restored.parkParts(1), built ? 1 : 0);
    assert.equal(restored.status(1), 'completed');
    assert.equal(storage.writes, writes, 'migration is read-only');
    restored.settle(1, new BigNumber('12'), true);
    assert.equal(restored.parkBuildTutorial, built ? 'complete' : 'arriving');
  }
});

test('a failed arrival-completion save keeps the hand hidden and can be retried after reload', () => {
  const storage = new MemoryStorage(), save = new RescueSave(storage);
  save.settle(1, new BigNumber('12'), true);
  storage.fail = true;
  assert.throws(() => save.completeParkArrival(), /quota/);
  assert.equal(new ParkBuildTutorial(save).target(false), null);
  const restored = new RescueSave(storage);
  assert.equal(restored.parkBuildTutorial, 'arriving');
  storage.fail = false;
  restored.completeParkArrival();
  assert.equal(new ParkBuildTutorial(restored).target(false), 'marker');
  const writes = storage.writes;
  restored.completeParkArrival();
  restored.settle(1, new BigNumber('12'), true);
  assert.equal(storage.writes, writes, 'completed arrivals never replay or save twice');
});

test('malformed tutorial state fails without overwriting the save; reset restores waiting', () => {
  const storage = new MemoryStorage(), save = new RescueSave(storage);
  save.settle(1, new BigNumber('12'), true);
  const good = storage.getItem(RESCUE_SAVE_KEY)!;
  for (const value of [null, true, 1, {}, 'purchase']) {
    const payload = JSON.parse(good); payload.data.tutorials.parkBuild = value;
    const raw = JSON.stringify(payload); storage.setItem(RESCUE_SAVE_KEY, raw);
    assert.throws(() => new RescueSave(storage), /Invalid saved park build tutorial/);
    assert.equal(storage.getItem(RESCUE_SAVE_KEY), raw);
  }
  storage.setItem(RESCUE_SAVE_KEY, good);
  const restored = new RescueSave(storage); restored.reset();
  assert.equal(restored.parkBuildTutorial, 'waiting');
  assert.equal(new ParkBuildTutorial(restored).target(false), null);
});
