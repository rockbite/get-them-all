import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { RescueSave, RESCUE_SAVE_KEY } from '../../src/storage/RescueSave';
import { rescueLayout, rescueMaximumReward } from '../../src/game/minigame/RescueLayout';

// Actual isolated QA save captured before this redesign, after completing the former 14/15 layouts.
const original = readFileSync(new URL('../counter-rotation-expansion/campaign-after15.json', import.meta.url), 'utf8').trim();
const values = new Map([[RESCUE_SAVE_KEY, original]]);
let writes = 0;
const storage = {
  get length() { return values.size; },
  key: (i: number) => [...values.keys()][i] ?? null,
  getItem: (key: string) => values.get(key) ?? null,
  setItem(key: string, value: string) { writes++; values.set(key, value); },
  removeItem: (key: string) => { values.delete(key); },
  clear: () => values.clear(),
};
const save = new RescueSave(storage);
assert.equal(save.completedCount, 15);
assert.equal(save.status(16), 'available');
for (const id of [14, 15]) {
  assert.equal(save.status(id), 'completed');
  assert.equal(save.bestRescued(id), 12);
  assert.equal(save.settle(id, rescueMaximumReward(rescueLayout(id)), true), false);
}
assert.equal(writes, 0);
assert.equal(values.get(RESCUE_SAVE_KEY), original);
const result = { oldCompletedLayoutsLoad: true, oldBestsPreserved: true, duplicateReplayReward: false,
  migrationWrites: writes, gems: save.gems.toSaveString(), population: save.parkPopulation };
writeFileSync(new URL('./old-save-compatibility.json', import.meta.url), JSON.stringify(result, null, 2) + '\n');
console.log(result);
