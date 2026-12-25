import assert from 'node:assert/strict';
import test from 'node:test';
import balance from '../../backend/lte/balances/tpb-b2/2/balance.json';
import { cardMultiplierPreview } from '../../src/ui/lte/cardMultiplierPreview';

test('event payout preview compounds the Conductor’s earned ranks and stops at the cap', () => {
  const rows = balance.characters.find(c => c.id === 'mi-SW_Gen01Worker02')!.cardBonuses;
  const preview = (level: number) => cardMultiplierPreview(rows, level, 'payoutMultiplier');
  assert.deepEqual(preview(1), { current: '×1', next: '×12' });
  assert.deepEqual(preview(2), { current: '×12', next: '×144' });
  assert.deepEqual(preview(rows.length), { current: preview(rows.length - 1).next, next: undefined });
});

test('unowned and fractional perks start from the neutral multiplier', () => {
  const rows = [null, '1.25', '1.2'].map((speedMultiplier, i) => ({
    level: i + 1, speedMultiplier, payoutMultiplier: null, discountMultiplier: null, tapPowerMultiplier: null,
  }));
  assert.deepEqual(cardMultiplierPreview(rows, 0, 'speedMultiplier'), { current: '×1', next: '×1' });
  assert.deepEqual(cardMultiplierPreview(rows, 2, 'speedMultiplier'), { current: '×1.25', next: '×1.5' });
});

test('station preview uses the next card rank and includes previously earned bonuses', () => {
  const rows = balance.businesses.find(b => b.id === 'mi-SW_business02')!.cardBonuses;
  assert.deepEqual(cardMultiplierPreview(rows, 1, 'payoutMultiplier'), { current: '×1', next: '×3' });
  assert.deepEqual(cardMultiplierPreview(rows, 2, 'payoutMultiplier'), { current: '×3', next: '×9' });
});
