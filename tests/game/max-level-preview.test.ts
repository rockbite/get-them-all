import assert from 'node:assert/strict';
import test from 'node:test';
import { maxLevelPreviewSave } from '../../src/debug/MaxLevelPreview';
import { levelForCity, levels } from '../../src/game/economy/Balance';
import { crowdBalance } from '../../src/game/economy/CrowdProgression';
import { LevelRun } from '../../src/game/economy/LevelRun';
import { doorHardCaps } from '../../src/game/economy/types';

function storageFixture() {
  const rows = new Map<string, string>([['get-them-out:player', 'original campaign save']]);
  return { rows, storage: {
    getItem: (key: string) => rows.get(key) ?? null,
    setItem: (key: string, value: string) => { rows.set(key, value); },
  } as Storage };
}

test('the preview loads the authored peak with every station, wheel and shop upgrade', () => {
  const { rows, storage } = storageFixture();
  const data = maxLevelPreviewSave(storage).load();
  assert.equal(data.location + 1, crowdBalance.peakCity);
  assert.equal(data.levelIndex, levels.length - 1);
  const level = levelForCity(data.levelIndex, data.location + 1);
  const run = new LevelRun(level, data.run);
  assert.ok(run.stationLevels.every(rank => rank === level.maxStationLevel));
  assert.deepEqual(run.door, doorHardCaps);
  assert.ok(level.upgrades.every(upgrade => run.has(upgrade.id)));
  assert.equal(data.stationCredit.reduce((sum, count) => sum + count, 0), run.liveWalkerLimit);
  assert.ok(data.stationCredit.every(count => Number.isSafeInteger(count) && count > 0));
  assert.deepEqual(data.plaza?.queued, data.stationCredit);
  assert.equal(rows.get('get-them-out:player'), 'original campaign save');
  assert.deepEqual([...rows.keys()], ['get-them-out:player', 'get-them-out:max-level-preview']);
});

test('reopening the preview restages the peak instead of retaining a completed or drained venue', () => {
  const { storage } = storageFixture();
  const save = maxLevelPreviewSave(storage), data = save.load();
  data.location = 0;
  data.levelIndex = 0;
  data.run = new LevelRun(levels[0]).snapshot();
  data.stationCredit = [0];
  data.plaza = undefined;
  save.write(data);
  const reopened = maxLevelPreviewSave(storage).load();
  assert.equal(reopened.location + 1, crowdBalance.peakCity);
  assert.equal(reopened.levelIndex, levels.length - 1);
  assert.ok(reopened.stationCredit.reduce((sum, count) => sum + count, 0) > 0);
  assert.equal(reopened.offlineOffer, undefined);
});
