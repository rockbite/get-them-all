import assert from 'node:assert/strict';
import test from 'node:test';
import { BigNumber } from '../../src/game-data/BigNumber';
import { rescueLayout, rescueLayouts, rescueMaximumReward } from '../../src/game/minigame/RescueLayout';

/** Every person pays one gem, except red hats at up to five. */
const rewards: Record<number, string> = { 7: '16', 21: '28', 22: '28', 23: '28', 24: '48', 25: '48', 26: '16', 27: '16', 28: '16', 29: '16', 30: '16' };

test('the bonus invitation advertises every available gem in the authored puzzles', () => {
  for (const layout of rescueLayouts) {
    const maximum = rescueMaximumReward(layout);
    assert.ok(maximum instanceof BigNumber);
    assert.equal(maximum.compareTo(new BigNumber(rewards[layout.id] ?? '12')), 0, `Puzzle ${layout.id}`);
  }
});

test('bonus offer rewards include holding-room survivors and keep large payouts in BigNumber', () => {
  const source = rescueLayout(1);
  const rewardPerSurvivor = '1000000000000000000000000000000';
  const maximum = rescueMaximumReward({ ...source, rewardPerSurvivor, rooms: [
    ...source.rooms,
    { ...source.rooms[0], kind: 'holding', count: 2 },
    { ...source.rooms[0], kind: 'zombies', count: 99 },
  ] });
  assert.equal(maximum.compareTo(new BigNumber('14000000000000000000000000000000')), 0);
  assert.equal(rescueMaximumReward(source).compareTo(new BigNumber('12')), 0);
});
