import assert from 'node:assert/strict';
import test from 'node:test';
import { BigNumber } from '../../src/game-data/BigNumber';
import { parkAttraction, parkAttractions } from '../../src/game/park/ParkCatalog';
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

function buildRide(save: RescueSave, id: number) {
  const attraction = parkAttraction(id);
  if (save.parkParts(id) === attraction.parts.length) return false;
  for (const part of attraction.parts.slice(save.parkParts(id))) if (!save.buildParkPart(id, part.id)) return false;
  return true;
}

function fundedPark() {
  const storage = new MemoryStorage(), save = new RescueSave(storage);
  save.settle(1, rescueMaximumReward(rescueLayouts[0]), true);
  save.settle(2, new BigNumber('4'), false);
  assert.equal(buildRide(save, parkAttractions[0].id), true);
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
  assert.equal(first.cost.toNativeInt(), 16);
  save.grantParkHappiness(new BigNumber('100'));
  const writes = storage.writes, revision = save.revision;
  assert.equal(buildRide(save, first.id), false, 'Happiness cannot pay the first gem price');
  assert.equal(storage.writes, writes);
  assert.equal(save.revision, revision);
  save.settle(1, rescueMaximumReward(rescueLayouts[0]), true);
  save.settle(2, new BigNumber('4'), false);
  const before = storage.writes;
  assert.equal(buildRide(save, first.id), true);
  assert.equal(storage.writes, before + first.parts.length);
  assert.equal(save.gems.toSaveString(), '0');
  assert.equal(save.happiness.toNativeInt(), 100);
  assert.deepEqual(save.parkUnlocked, [first.id]);
  const restored = new RescueSave(storage);
  assert.deepEqual(restored.parkUnlocked, [first.id]);
  assert.equal(restored.gems.toSaveString(), '0');
  assert.equal(restored.parkPopulation, 16);
  assert.equal(buildRide(save, first.id), false);
  assert.equal(storage.writes, before + first.parts.length, 'repeated unlocks never charge again');
});

test('every later attraction spends gems, preserves Happiness, and restores its unlock without recharging', () => {
  const { storage, save } = fundedPark();
  save.grantParkHappiness(new BigNumber('10000'));
  const happiness = save.happiness.toSaveString();
  assert.throws(() => buildRide(save, parkAttractions[2].id), /locked/);
  for (let index = 1; index < parkAttractions.length; index++) {
    const attraction = parkAttractions[index], authoredCost = attraction.cost.toSaveString();
    assert.equal(attraction.currency, 'gems');
    const writes = storage.writes;
    if (save.gems.compareTo(attraction.parts[0].cost) < 0)
      assert.equal(save.buildParkPart(attraction.id, attraction.parts[0].id), false, 'Happiness cannot substitute for gems');
    assert.equal(storage.writes, writes);
    while (save.gems.compareTo(attraction.cost) < 0) save.addDebugGems();
    const wallet = new BigNumber().set(save.gems);
    const fundedWrites = storage.writes;
    assert.equal(buildRide(save, attraction.id), true);
    assert.equal(storage.writes, fundedWrites + attraction.parts.length, 'debit and unlock commit together');
    assert.equal(save.happiness.toSaveString(), happiness);
    assert.equal(attraction.cost.toSaveString(), authoredCost);
    assert.equal(wallet.sub(save.gems).compareTo(attraction.cost), 0, 'only the gem price is charged');
    assert.ok(save.gems.compareTo(BigNumber.ZERO) >= 0);
    const remaining = save.gems.toSaveString();
    const restored = new RescueSave(storage);
    assert.deepEqual(restored.parkUnlocked, parkAttractions.slice(0, index + 1).map(row => row.id));
    assert.equal(restored.gems.toSaveString(), remaining);
    assert.equal(restored.happiness.toSaveString(), happiness);
    assert.equal(buildRide(restored, attraction.id), false);
    assert.equal(storage.writes, fundedWrites + attraction.parts.length, 'restored attractions never charge again');
  }
  for (const id of [0, 8, NaN, 1.5]) assert.throws(() => buildRide(save, id));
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
  buildRide(save, parkAttractions[0].id);
  save.addDebugHappiness(new BigNumber('500'));
  save.settle(1, rescueMaximumReward(rescueLayouts[0]), true);
  assert.equal(save.parkPopulation, expected);
  assert.equal(new RescueSave(storage).parkPopulation, expected);
});

test('failed unlocks and reward writes leave wallets, unlocks, population and revision unchanged', () => {
  const { storage, save } = fundedPark(), attraction = parkAttractions[1];
  while (save.gems.compareTo(attraction.cost) < 0) save.addDebugGems();
  const before = storage.getItem(RESCUE_SAVE_KEY), happiness = save.happiness, gems = save.gems;
  const unlocks = save.parkUnlocked, population = save.parkPopulation, revision = save.revision;
  const grant = new BigNumber('17'), encoded = grant.toSaveString(), used = BigNumber.poolStats().used;
  storage.fail = true;
  assert.throws(() => buildRide(save, attraction.id), /quota/);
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
  assert.equal(buildRide(save, attraction.id), true);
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
  assert.throws(() => buildRide(stale, parkAttractions[1].id), /another window/);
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
  assert.throws(() => buildRide(stale, parkAttractions[1].id), /account has changed/);
  assert.equal(new RescueSave(storage).parkPopulation, 0);
});

test('stages charge once, restore partial structures, and unlock only after the final part', () => {
  const storage = new MemoryStorage(), save = new RescueSave(storage), slide = parkAttractions[0];
  assert.equal(slide.key, 'slide');
  assert.deepEqual(parkAttractions.map(a => a.parts.length), [2, 4, 3, 5, 5, 5, 5]);
  save.settle(1, rescueMaximumReward(rescueLayouts[0]), true);
  const writes = storage.writes;
  assert.equal(save.buildParkPart(slide.id, slide.parts[1].id), false, 'cannot skip the first part');
  assert.equal(save.buildParkPart(slide.id, slide.parts[0].id), true);
  assert.equal(storage.writes, writes + 1);
  assert.equal(save.gems.compareTo(new BigNumber('8')), 0);
  assert.equal(save.parkParts(1), 1);
  assert.deepEqual(save.parkUnlocked, []);
  assert.equal(save.buildParkPart(slide.id, slide.parts[0].id), false, 'stale tap cannot purchase the next part');
  const restored = new RescueSave(storage);
  assert.equal(restored.parkParts(1), 1);
  assert.deepEqual(restored.parkUnlocked, []);
  const beforeShortfall = storage.writes;
  assert.equal(restored.buildParkPart(1, slide.parts[1].id), false, 'the ramp needs another 4 gems');
  assert.equal(storage.writes, beforeShortfall);
  restored.settle(2, new BigNumber('4'), false);
  storage.fail = true;
  assert.throws(() => restored.buildParkPart(1, slide.parts[1].id), /quota/);
  assert.equal(restored.gems.compareTo(new BigNumber('12')), 0);
  assert.equal(restored.parkParts(1), 1);
  storage.fail = false;
  assert.equal(restored.buildParkPart(1, slide.parts[1].id), true);
  assert.equal(restored.gems.toSaveString(), '0');
  assert.deepEqual(restored.parkUnlocked, [1]);
  assert.equal(new RescueSave(storage).parkParts(1), 2);
});

test('old one-purchase parks preserve attraction identity after Slide moves first', () => {
  for (let count = 0; count <= parkAttractions.length; count++) {
    const storage = new MemoryStorage(), save = new RescueSave(storage);
    save.addDebugGems();
    const payload = JSON.parse(storage.getItem(RESCUE_SAVE_KEY)!);
    payload.data.park = { happiness: '9e0', unlocked: Array.from({ length: count }, (_, i) => i + 1) };
    const raw = JSON.stringify(payload); storage.setItem(RESCUE_SAVE_KEY, raw);
    const writes = storage.writes, restored = new RescueSave(storage);
    assert.equal(storage.writes, writes);
    assert.equal(storage.getItem(RESCUE_SAVE_KEY), raw);
    assert.equal(restored.gems.toNativeInt(), 50);
    assert.equal(restored.happiness.toNativeInt(), 9);
    const legacyKeys = ['trampoline', 'slide', 'teacups', 'ferris', 'bumper', 'swings', 'stage'].slice(0, count);
    const expected = parkAttractions.filter(a => legacyKeys.includes(a.key)).map(a => a.id);
    assert.deepEqual(restored.parkUnlocked, expected);
    if (count === 1) {
      assert.equal(restored.parkParts(1), 0);
      assert.equal(restored.parkParts(3), 3);
      assert.equal(restored.buildParkPart(1, 'supports'), true);
      assert.equal(new RescueSave(storage).parkParts(3), 3);
    }
  }
});

test('the teacup/trampoline swap retains partial paid construction through further purchases and reloads', () => {
  for (const trampolineParts of [1, 2, 3]) {
    const { storage, save } = fundedPark();
    for (let i = 0; i < 4; i++) save.addDebugGems();
    const payload = JSON.parse(storage.getItem(RESCUE_SAVE_KEY)!);
    payload.data.park.parts = { slide: 2, trampoline: trampolineParts };
    storage.setItem(RESCUE_SAVE_KEY, JSON.stringify(payload));
    const before = storage.getItem(RESCUE_SAVE_KEY), writes = storage.writes;
    let restored = new RescueSave(storage);
    assert.equal(storage.getItem(RESCUE_SAVE_KEY), before);
    assert.equal(storage.writes, writes, 'loading does not charge, refund or write');
    assert.equal(restored.parkParts(3), trampolineParts);
    const wallet = new BigNumber().set(restored.gems), teacups = parkAttractions[1];
    for (const part of teacups.parts) {
      assert.equal(restored.buildParkPart(teacups.id, part.id), true);
      restored = new RescueSave(storage);
      assert.equal(restored.parkParts(3), trampolineParts, 'a saved trampoline is never reset');
    }
    assert.equal(wallet.sub(restored.gems).compareTo(teacups.cost), 0);
    if (trampolineParts < 3) {
      const trampoline = parkAttractions[2];
      assert.equal(restored.buildParkPart(trampoline.id, trampoline.parts[trampolineParts].id), true);
      assert.equal(new RescueSave(storage).parkParts(3), trampolineParts + 1);
    }
  }
});

test('malformed or newer staged saves are rejected without changing stored data', () => {
  const { storage } = fundedPark(), good = storage.getItem(RESCUE_SAVE_KEY)!;
  for (const bad of [
    { version: 3, parts: {} }, { version: 2, parts: { slide: 3 } },
    { version: 2, parts: { slide: -1 } }, { version: 2, parts: { slide: 1.5 } },
    { version: 2, parts: { slide: '1' } }, { version: 2, parts: { unknown: 1 } },
    { version: 2, parts: { trampoline: 1 } }, { version: 2, parts: [] },
  ]) {
    const payload = JSON.parse(good);
    payload.data.park = { happiness: '0', ...bad };
    const raw = JSON.stringify(payload); storage.setItem(RESCUE_SAVE_KEY, raw);
    assert.throws(() => new RescueSave(storage));
    assert.equal(storage.getItem(RESCUE_SAVE_KEY), raw);
  }
});

test('the developer build raises parts in order for free and stops at a finished park', () => {
  const storage = new MemoryStorage(), save = new RescueSave(storage);
  assert.throws(() => save.addDebugParkPart(2), /not under construction/);
  for (const attraction of parkAttractions) for (let part = 1; part <= attraction.parts.length; part++) {
    save.addDebugParkPart(attraction.id);
    assert.equal(new RescueSave(storage).parkParts(attraction.id), part, 'each part is a readable save');
  }
  assert.equal(save.gems.toSaveString(), '0');
  assert.deepEqual(save.parkUnlocked, parkAttractions.map(a => a.id));
  assert.throws(() => save.addDebugParkPart(7), /not under construction/);
});
