import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { RescueSave, RESCUE_SAVE_KEY } from '../../src/storage/RescueSave';
import { rescueLayout, rescueMaximumReward, rescueSurvivorCount } from '../../src/game/minigame/RescueLayout';
import { BigNumber } from '../../src/game-data/BigNumber';

const read = (path: string) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
const before = read('./catalog-before.json'), after = read('../../src/game/data/minigames.json');
const oldCount = before.rescue.length, newId = oldCount + 1;
assert.equal(newId, 18);
assert.equal(after.rescue.length, newId);
assert.deepEqual(after.rescue.slice(0, oldCount), before.rescue);
const { rescue: oldLevels, ...oldSettings } = before;
const { rescue: newLevels, ...newSettings } = after;
assert.deepEqual(newSettings, oldSettings);
assert.deepEqual(read('../../tools/puzzles/timed-solutions.json').filter((p: { id: number }) => p.id <= oldCount),
  read('./proofs-before.json'));

// Captured with the real save service before adding Puzzle 18; never reads user storage.
const original = readFileSync(new URL('./completed17-before.json', import.meta.url), 'utf8').trim();
const values = new Map([[RESCUE_SAVE_KEY, original]]);
let writes = 0;
const storage: Storage = {
  get length() { return values.size; },
  key: i => [...values.keys()][i] ?? null,
  getItem: key => values.get(key) ?? null,
  setItem(key, value) { writes++; values.set(key, value); },
  removeItem: key => { values.delete(key); },
  clear: () => values.clear(),
};
let save = new RescueSave(storage);
assert.equal(save.completedCount, oldCount);
assert.equal(save.status(newId), 'available');
for (let id = 1; id <= oldCount; id++) {
  assert.equal(save.status(id), 'completed');
  assert.equal(save.bestRescued(id), rescueSurvivorCount(rescueLayout(id)));
  assert.equal(save.settle(id, rescueMaximumReward(rescueLayout(id)), true), false);
}
assert.equal(writes, 0);
assert.equal(values.get(RESCUE_SAVE_KEY), original);
const reward = rescueMaximumReward(rescueLayout(newId));
const expected = new BigNumber().set(save.gems).add(reward), population = save.parkPopulation;
save.settle(newId, reward, true);
save = new RescueSave(storage);
assert.equal(save.completedCount, newId);
assert.equal(save.status(newId), 'completed');
assert.equal(save.gems.compareTo(expected), 0);
assert.equal(save.parkPopulation, population + rescueSurvivorCount(rescueLayout(newId)));
const allResults = JSON.parse(values.get(RESCUE_SAVE_KEY)!).data.puzzles;
delete allResults[newId];
assert.deepEqual(allResults, JSON.parse(original).data.puzzles);
const complete = values.get(RESCUE_SAVE_KEY);
assert.equal(save.settle(newId, reward, true), false);
assert.equal(values.get(RESCUE_SAVE_KEY), complete);
const result = { existingLevels1Through17Unchanged: true, existingProofsUnchanged: true,
  catalogSettingsUnchanged: true, oldCompletedSaveLoads: true, level18Unlocks: true,
  existingRewardsPreserved: true, level18SettlementAndReload: true, duplicateReplayReward: false };
writeFileSync(new URL('./campaign-check.json', import.meta.url), JSON.stringify(result, null, 2) + '\n');
console.log(result);
