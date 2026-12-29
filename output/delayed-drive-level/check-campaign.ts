import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { RescueSave, RESCUE_SAVE_KEY } from '../../src/storage/RescueSave';
import { rescueLayout, rescueMaximumReward, rescueSurvivorCount } from '../../src/game/minigame/RescueLayout';
import { BigNumber } from '../../src/game-data/BigNumber';

const read = (path: string) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
const before = read('./catalog-before.json');
const after = read('../../src/game/data/minigames.json');
assert.equal(after.rescue.length, 17);
assert.deepEqual(after.rescue.slice(0, 16), before.rescue);
const { rescue: oldLevels, ...oldSettings } = before;
const { rescue: newLevels, ...newSettings } = after;
assert.deepEqual(newSettings, oldSettings);
assert.deepEqual(read('../../tools/puzzles/timed-solutions.json').filter((p: { id: number }) => p.id <= 16),
  read('./proofs-before.json'));

// This complete save was captured before adding Puzzle 17; never read the user's storage.
const original = readFileSync(new URL('./completed16-before.json', import.meta.url), 'utf8').trim();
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
assert.equal(save.completedCount, 16);
assert.equal(save.status(17), 'available');
for (let id = 1; id <= 16; id++) {
  assert.equal(save.status(id), 'completed');
  assert.equal(save.bestRescued(id), rescueSurvivorCount(rescueLayout(id)));
  assert.equal(save.settle(id, rescueMaximumReward(rescueLayout(id)), true), false);
}
assert.equal(writes, 0);
assert.equal(values.get(RESCUE_SAVE_KEY), original);
const reward = rescueMaximumReward(rescueLayout(17));
const expected = new BigNumber().set(save.gems).add(reward);
const population = save.parkPopulation;
save.settle(17, reward, true);
save = new RescueSave(storage);
assert.equal(save.completedCount, 17);
assert.equal(save.status(17), 'completed');
assert.equal(save.gems.compareTo(expected), 0);
assert.equal(save.parkPopulation, population + rescueSurvivorCount(rescueLayout(17)));
assert.deepEqual(JSON.parse(values.get(RESCUE_SAVE_KEY)!).data.puzzles['16'], JSON.parse(original).data.puzzles['16']);
const complete = values.get(RESCUE_SAVE_KEY);
assert.equal(save.settle(17, reward, true), false);
assert.equal(values.get(RESCUE_SAVE_KEY), complete);
const result = { existingLevels1Through16Unchanged: true, existingProofsUnchanged: true,
  catalogSettingsUnchanged: true, oldCompletedSaveLoads: true, level17Unlocks: true,
  existingRewardsPreserved: true, level17SettlementAndReload: true, duplicateReplayReward: false };
writeFileSync(new URL('./campaign-check.json', import.meta.url), JSON.stringify(result, null, 2) + '\n');
console.log(result);
