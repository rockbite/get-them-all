import assert from 'node:assert/strict';
import test from 'node:test';
import { DevicePreferences } from '../../src/accounts/DevicePreferences';
import { createRescuePlaytest } from '../../src/debug/RescuePlaytest';
import { BigNumber } from '../../src/game-data/BigNumber';
import { rescueLayout, rescueLayouts, rescueMaximumReward } from '../../src/game/minigame/RescueLayout';
import { STORAGE_PREFIX } from '../../src/shared/constants';
import { accountEpochKey } from '../../src/storage/accountEpoch';
import { RESCUE_SAVE_KEY, RescueSave } from '../../src/storage/RescueSave';

test('normal startup ignores unrelated query parameters and malformed playtests fail before reading saved preferences', () => {
  const unreadable = { getItem() { throw Error('The ordinary player store should not be read here.'); } };
  assert.equal(createRescuePlaytest('?webgl', unreadable), undefined);
  for (const search of ['?puzzle=', '?puzzle=0', '?puzzle=-1', '?puzzle=1.5', '?puzzle=text', '?puzzle=1&puzzle=2'])
    assert.throws(() => createRescuePlaytest(search, unreadable), /one puzzle parameter/);
  for (const id of [20, 999999])
    assert.throws(() => createRescuePlaytest('?puzzle=' + id, unreadable), /Unknown rescue puzzle/);
});

test('a direct playtest unlocks only earlier boards in fresh memory and leaves persistent player data unchanged', () => {
  const saved = new Map([
    [RESCUE_SAVE_KEY, 'existing player data is neither read nor replaced'],
    [accountEpochKey, 'existing-account'],
    [STORAGE_PREFIX + ':language', 'hy'],
    [STORAGE_PREFIX + ':music', '.3'],
    [STORAGE_PREFIX + ':sound', '.4'],
    [STORAGE_PREFIX + ':graphics', 'medium'],
    [STORAGE_PREFIX + ':frame-limit', '30'],
    [STORAGE_PREFIX + ':vibration', 'off'],
    [STORAGE_PREFIX + ':confirm-gems', 'off'],
  ]);
  const original = [...saved], readKeys: string[] = [];
  const preferences = { getItem(key: string) { readKeys.push(key); return saved.get(key) ?? null; } };
  const preview = createRescuePlaytest('?puzzle=10', preferences)!;
  const progress = new RescueSave(preview.storage), expected = new BigNumber();
  assert.equal(preview.id, 10);
  assert.equal(progress.needsRescueIntro, false);
  assert.equal(progress.needsBuildIntro, false);
  assert.equal(progress.status(10), 'available');
  assert.equal(progress.bestRescued(10), undefined);
  for (const level of rescueLayouts) {
    if (level.id < 10) {
      assert.equal(progress.status(level.id), 'completed');
      expected.add(rescueMaximumReward(level));
    } else if (level.id > 10) assert.equal(progress.status(level.id), 'locked');
  }
  assert.equal(progress.gems.compareTo(expected), 0);
  assert.equal(readKeys.includes(RESCUE_SAVE_KEY), false);
  assert.equal(preview.storage.getItem(accountEpochKey), null);
  assert.equal(preview.storage.getItem(STORAGE_PREFIX + ':language'), 'hy');
  const device = new DevicePreferences(preview.storage);
  assert.equal(device.music, .3); assert.equal(device.sound, .4);
  assert.equal(device.quality, 'Medium'); assert.equal(device.frameRate, 30);
  assert.equal(device.vibration, false); assert.equal(device.confirmGems, false);

  progress.settle(10, rescueMaximumReward(rescueLayout(10)), true);
  device.music = 0;
  preview.storage.setItem(STORAGE_PREFIX + ':language', 'en');
  progress.reset();
  assert.deepEqual([...saved], original, 'settlement, preferences and reset never touch persistent storage');
  const reopened = createRescuePlaytest('?puzzle=10', preferences)!;
  assert.equal(new RescueSave(reopened.storage).bestRescued(10), undefined, 'each review starts a fresh attempt');
  assert.equal(new DevicePreferences(reopened.storage).music, .3);
});

test('a puzzle-one playtest skips intros without inventing completed puzzles or rewards', () => {
  const preview = createRescuePlaytest('?puzzle=1', { getItem: () => null })!;
  const progress = new RescueSave(preview.storage);
  assert.equal(progress.completedCount, 0);
  assert.equal(progress.gems.compareTo(BigNumber.ZERO), 0);
  assert.equal(progress.status(1), 'available');
  assert.equal(progress.status(2), 'locked');
  assert.equal(progress.needsRescueIntro, false);
  assert.equal(progress.needsBuildIntro, false);
});

test('a Counter-Rotation playtest opens Puzzle 13 with only its twelve predecessors completed', () => {
  const preview = createRescuePlaytest('?puzzle=13', { getItem: () => null })!;
  const progress = new RescueSave(preview.storage);
  assert.equal(preview.id, 13);
  assert.equal(progress.completedCount, 12);
  assert.equal(progress.status(12), 'completed');
  assert.equal(progress.status(13), 'available');
  assert.equal(progress.bestRescued(13), undefined);
  assert.equal(progress.gems.compareTo(new BigNumber('140')), 0);
  assert.equal(progress.parkPopulation, 140);
  assert.deepEqual(rescueLayout(13).counterRotationPairs, [[0, 1], [3, 4]]);
});
