import assert from 'node:assert/strict';
import test from 'node:test';
import { BigNumber } from '../../src/game-data/BigNumber';
import { parkAttractions } from '../../src/game/park/ParkCatalog';
import { rescueLayouts, rescueMaximumReward, rescueSurvivorCount } from '../../src/game/minigame/RescueLayout';
import { RESCUE_SAVE_KEY, RescueSave } from '../../src/storage/RescueSave';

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

function fundedPark() {
  const storage = new MemoryStorage(), save = new RescueSave(storage);
  save.settle(1, rescueMaximumReward(rescueLayouts[0]), true);
  assert.equal(save.unlockParkAttraction(parkAttractions[0].id), true);
  return { storage, save };
}

test('a fresh park has no attractions, no Happiness, and no synthetic population', () => {
  const storage = new MemoryStorage(), save = new RescueSave(storage);
  assert.deepEqual(save.parkUnlocked, []);
  assert.equal(save.happiness.toSaveString(), '0');
  assert.equal(save.parkPopulation, 0);
  assert.equal(storage.length, 0, 'loading a fresh game does not mutate storage');
  assert.equal(Object.isFrozen(save.parkUnlocked), true);
});

test('old train saves gain an empty park without resetting, refunding, or writing on load', () => {
  const storage = new MemoryStorage(), train = new RescueSave(storage);
  train.settle(1, rescueMaximumReward(rescueLayouts[0]), true);
  train.beginBuildQuest(1);
  train.completeBuildQuest(1);
  train.setProfileName('Captain');
  const legacy = JSON.parse(storage.getItem(RESCUE_SAVE_KEY)!);
  delete legacy.data.park;
  const raw = JSON.stringify(legacy);
  storage.setItem(RESCUE_SAVE_KEY, raw);
  const writes = storage.writes, save = new RescueSave(storage);
  assert.equal(save.gems.toSaveString(), '0', 'spent train gems are not refunded');
  assert.equal(save.buildCompleted, 1);
  assert.equal(save.buildPending, null);
  assert.equal(save.parkPopulation, 12);
  assert.equal(save.happiness.toSaveString(), '0');
  assert.deepEqual(save.parkUnlocked, []);
  assert.equal(storage.writes, writes);
  assert.equal(storage.getItem(RESCUE_SAVE_KEY), raw);
  save.grantParkHappiness(new BigNumber('7'));
  const persisted = JSON.parse(storage.getItem(RESCUE_SAVE_KEY)!);
  assert.deepEqual(persisted.data.build, legacy.data.build);
  assert.deepEqual(persisted.data.puzzles, legacy.data.puzzles);
  assert.equal(persisted.data.profile.name, 'Captain');
  assert.equal(new RescueSave(storage).happiness.toNativeInt(), 7);
});

test('Rescue-only and interrupted train saves migrate without treating old purchases as park unlocks', () => {
  for (const pending of [false, true]) {
    const storage = new MemoryStorage(), before = new RescueSave(storage);
    before.settle(1, rescueMaximumReward(rescueLayouts[0]), true);
    if (pending) before.beginBuildQuest(1);
    const legacy = JSON.parse(storage.getItem(RESCUE_SAVE_KEY)!);
    delete legacy.data.park;
    if (!pending) delete legacy.data.build;
    storage.setItem(RESCUE_SAVE_KEY, JSON.stringify(legacy));
    const save = new RescueSave(storage);
    assert.equal(save.buildPending, pending ? 1 : null);
    assert.equal(save.parkPopulation, 12);
    assert.deepEqual(save.parkUnlocked, []);
    assert.equal(save.happiness.toSaveString(), '0');
    assert.equal(save.gems.toNativeInt(), pending ? 0 : 12);
  }
});

test('first attraction costs gems and commits the debit and unlock in one write', () => {
  const storage = new MemoryStorage(), save = new RescueSave(storage), first = parkAttractions[0];
  assert.equal(first.currency, 'gems');
  assert.equal(first.cost.toNativeInt(), 12);
  save.grantParkHappiness(new BigNumber('100'));
  const writes = storage.writes, revision = save.revision;
  assert.equal(save.unlockParkAttraction(first.id), false, 'Happiness cannot pay the first gem price');
  assert.equal(storage.writes, writes);
  assert.equal(save.revision, revision);
  save.settle(1, rescueMaximumReward(rescueLayouts[0]), true);
  const before = storage.writes;
  assert.equal(save.unlockParkAttraction(first.id), true);
  assert.equal(storage.writes, before + 1);
  assert.equal(save.gems.toSaveString(), '0');
  assert.equal(save.happiness.toNativeInt(), 100);
  assert.deepEqual(save.parkUnlocked, [first.id]);
  const restored = new RescueSave(storage);
  assert.deepEqual(restored.parkUnlocked, [first.id]);
  assert.equal(restored.gems.toSaveString(), '0');
  assert.equal(restored.parkPopulation, 12);
  assert.equal(save.unlockParkAttraction(first.id), false);
  assert.equal(storage.writes, before + 1, 'repeated unlocks never charge again');
});

test('later attractions use Happiness, unlock in sequence, and never mutate authored costs', () => {
  const { storage, save } = fundedPark();
  const gems = save.gems.toSaveString();
  assert.throws(() => save.unlockParkAttraction(parkAttractions[2].id), /locked/);
  for (let index = 1; index < parkAttractions.length; index++) {
    const attraction = parkAttractions[index], authoredCost = attraction.cost.toSaveString();
    assert.equal(attraction.currency, 'happiness');
    const writes = storage.writes;
    assert.equal(save.unlockParkAttraction(attraction.id), false);
    assert.equal(storage.writes, writes);
    save.grantParkHappiness(attraction.cost);
    assert.equal(save.unlockParkAttraction(attraction.id), true);
    assert.equal(save.happiness.toSaveString(), '0');
    assert.equal(attraction.cost.toSaveString(), authoredCost);
    assert.equal(save.gems.toSaveString(), gems);
    assert.deepEqual(new RescueSave(storage).parkUnlocked, parkAttractions.slice(0, index + 1).map(row => row.id));
  }
  for (const id of [0, 8, NaN, 1.5]) assert.throws(() => save.unlockParkAttraction(id));
});

test('population follows cumulative best rescues and ignores retries, spending, and Happiness grants', () => {
  const storage = new MemoryStorage();
  let save = new RescueSave(storage);
  save.settle(1, new BigNumber('5'), false);
  assert.equal(save.parkPopulation, 5);
  save.settle(1, new BigNumber('3'), false);
  assert.equal(save.parkPopulation, 5);
  save.settle(1, new BigNumber('9'), false);
  assert.equal(save.parkPopulation, 9);
  save = new RescueSave(storage);
  assert.equal(save.parkPopulation, 9);
  for (const layout of rescueLayouts) save.settle(layout.id, rescueMaximumReward(layout), true);
  const expected = rescueLayouts.reduce((sum, layout) => sum + rescueSurvivorCount(layout), 0);
  assert.equal(save.parkPopulation, expected);
  save.unlockParkAttraction(parkAttractions[0].id);
  save.addDebugHappiness(new BigNumber('500'));
  save.settle(1, rescueMaximumReward(rescueLayouts[0]), true);
  assert.equal(save.parkPopulation, expected);
  assert.equal(new RescueSave(storage).parkPopulation, expected);
});

test('failed unlocks and reward writes leave wallets, unlocks, population and revision unchanged', () => {
  const { storage, save } = fundedPark(), attraction = parkAttractions[1];
  save.grantParkHappiness(attraction.cost);
  const before = storage.getItem(RESCUE_SAVE_KEY), happiness = save.happiness, gems = save.gems;
  const unlocks = save.parkUnlocked, population = save.parkPopulation, revision = save.revision;
  const grant = new BigNumber('17'), encoded = grant.toSaveString(), used = BigNumber.poolStats().used;
  storage.fail = true;
  assert.throws(() => save.unlockParkAttraction(attraction.id), /quota/);
  assert.throws(() => save.grantParkHappiness(grant), /quota/);
  assert.equal(grant.toSaveString(), encoded, 'a failed grant remains available to retry');
  assert.equal(save.happiness, happiness);
  assert.equal(save.gems, gems);
  assert.equal(save.parkUnlocked, unlocks);
  assert.equal(save.parkPopulation, population);
  assert.equal(save.revision, revision);
  assert.equal(storage.getItem(RESCUE_SAVE_KEY), before);
  assert.equal(BigNumber.poolStats().used, used);
  storage.fail = false;
  assert.equal(save.unlockParkAttraction(attraction.id), true);
  assert.equal(save.grantParkHappiness(grant), true);
  assert.equal(save.happiness.toNativeInt(), 17);
});

test('zero, invalid and stale Happiness grants cannot change the save', () => {
  const { storage, save } = fundedPark();
  const writes = storage.writes, revision = save.revision, used = BigNumber.poolStats().used;
  assert.equal(save.grantParkHappiness(new BigNumber()), false);
  assert.throws(() => save.grantParkHappiness(BigNumber.fromSaveString('-1e0')));
  assert.equal(storage.writes, writes);
  assert.equal(save.revision, revision);
  const stale = new RescueSave(storage);
  save.grantParkHappiness(new BigNumber('1'));
  const raw = storage.getItem(RESCUE_SAVE_KEY);
  assert.throws(() => stale.grantParkHappiness(new BigNumber('50')), /another window/);
  assert.throws(() => stale.unlockParkAttraction(parkAttractions[1].id), /another window/);
  assert.equal(storage.getItem(RESCUE_SAVE_KEY), raw);
  assert.equal(BigNumber.poolStats().used, used);
});

test('corrupt park currency and unlock data is rejected without erasing the save', () => {
  const { storage } = fundedPark(), good = storage.getItem(RESCUE_SAVE_KEY)!;
  const invalid = [null, [], { happiness: 'lots', unlocked: [] }, { happiness: '-1e0', unlocked: [] },
    { happiness: '1.00e1', unlocked: [] }, { happiness: '0', unlocked: null },
    { happiness: '0', unlocked: [2] }, { happiness: '0', unlocked: [1, 1] },
    { happiness: '0', unlocked: [1, 3] }, { happiness: '0', unlocked: ['1'] },
    { happiness: '0', unlocked: [1, 2, 3, 4, 5, 6, 7, 8] }];
  for (const park of invalid) {
    const payload = JSON.parse(good); payload.data.park = park;
    const raw = JSON.stringify(payload); storage.setItem(RESCUE_SAVE_KEY, raw);
    const writes = storage.writes;
    assert.throws(() => new RescueSave(storage));
    assert.equal(storage.getItem(RESCUE_SAVE_KEY), raw);
    assert.equal(storage.writes, writes);
  }
});

test('large Happiness save amounts remain lossless through unrelated writes', () => {
  const { storage } = fundedPark();
  const encoded = '1.2345678901234567e40';
  const payload = JSON.parse(storage.getItem(RESCUE_SAVE_KEY)!);
  payload.data.park.happiness = encoded;
  storage.setItem(RESCUE_SAVE_KEY, JSON.stringify(payload));
  const save = new RescueSave(storage);
  save.setProfileName('Captain');
  assert.equal(save.happiness.toSaveString(), encoded);
  assert.equal(new RescueSave(storage).happiness.toSaveString(), encoded);
  assert.equal(JSON.parse(storage.getItem(RESCUE_SAVE_KEY)!).data.park.happiness, encoded);
});

test('reset clears park progress and invalidates old park sessions', () => {
  const { storage, save } = fundedPark();
  save.grantParkHappiness(new BigNumber('100'));
  const stale = new RescueSave(storage);
  save.reset();
  assert.equal(save.happiness.toSaveString(), '0');
  assert.deepEqual(save.parkUnlocked, []);
  assert.equal(save.parkPopulation, 0);
  assert.equal(storage.getItem(RESCUE_SAVE_KEY), null);
  assert.throws(() => stale.grantParkHappiness(new BigNumber('10')), /account has changed/);
  assert.throws(() => stale.unlockParkAttraction(parkAttractions[1].id), /account has changed/);
  assert.equal(new RescueSave(storage).parkPopulation, 0);
});
