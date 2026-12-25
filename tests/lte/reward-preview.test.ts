import assert from 'node:assert/strict';
import test from 'node:test';
import { rewardPreview } from '../../src/lte/content/rewardPreview';
import type { RewardItem } from '../../src/game/rewards/RewardItem';

test('stage totals and placement ranges group only the same currency, manager or box', () => {
  const tiers: { items: RewardItem[] }[] = [
    { items: [{ kind: 'cash', amount: '999999999' }, { kind: 'manager-cards', managerId: 'marine', count: 3 },
      { kind: 'box', box: 'big', count: 1 }] },
    { items: [{ kind: 'cash', amount: '1' }, { kind: 'manager-cards', managerId: 'medic', count: 2 },
      { kind: 'box', box: 'small', count: 4 }] },
    { items: [{ kind: 'manager-cards', managerId: 'marine', count: 2 }] },
  ];
  const amounts = (track: 'stages' | 'ranks') =>
    Object.fromEntries(rewardPreview(tiers, track).map(({ payload, amount }) => [payload.key, amount]));
  assert.deepEqual(amounts('stages'), { cash: '1B', 'manager:marine': '5', 'manager:medic': '2', 'box:big': '1', 'box:small': '4' });
  assert.deepEqual(amounts('ranks'), { cash: '1-999M', 'manager:marine': '2-3', 'manager:medic': '2', 'box:big': '1', 'box:small': '4' });
});
