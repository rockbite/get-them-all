import assert from 'node:assert/strict';
import test from 'node:test';
import raw from '../../backend/lte/balances/idle-outpost-b3/2/balance.json';
import { LteRuntime } from '../../vendor/lte-runner/src/runtime';

test('all three quest lanes start together, retain their own earnings and award the authored chests', () => {
  const r = new LteRuntime(raw, undefined, () => 0);
  assert.deepEqual(Object.values(r.balance.season.goalPools).map(lane => lane.length), [91, 91, 91]);
  assert.equal(r.buyLevels('station-1', 1), 1);
  const easy = r.claimGoal('easy');
  assert.equal(easy?.reward.crateId, 'asm-quest-gold');
  assert.equal(easy.nextGoalId, 'easy-2');
  assert.equal(r.softCurrency.toFixed(), '25');
  assert.equal(r.getCardCount('station-1').toFixed(), '7');
  assert.equal(r.getCardCount('u1').toFixed(), '4');
  assert.equal(r.getCharacterProgress('u1').level, 1);
  assert.equal(r.crates.pendingCount, 0);
  r.creditCollected('400000');
  assert.equal(r.claimGoal('medium')?.reward.crateId, 'asm-quest-bronze');
  assert.equal(r.softCurrency.toFixed(), '37');
  assert.equal(r.goals.getActiveGoal('medium')?.progress.toFixed(), '0');
  assert.equal(r.goals.getActiveGoal('hard')?.progress.toFixed(), '400000');
  r.creditCollected('50000000');
  assert.equal(r.goals.getActiveGoal('medium')?.claimable, true);
  assert.equal(r.claimGoal('medium')?.nextGoalId, 'medium-3');
});

test('free and shop boxes keep the donor card ranges and guaranteed cash', () => {
  const r = new LteRuntime(raw, undefined, () => 0.999999);
  assert.equal(r.crates.claimTimedCrate()?.id, 'asm-free');
  assert.equal(r.openNextCrate()?.crateId, 'asm-free');
  assert.equal(r.softCurrency.toFixed(), '80');
  assert.equal(r.crates.timedCrateSecondsRemaining, 4 * 3600);
  assert.equal(r.crates.claimTimedCrate(), null);
  const tiers = [['asm-basic', '5', '3', '1'], ['asm-rare', '250', '10', '1'], ['asm-epic', '420', '30', '1']];
  for (const [id, cash, stationMin, rareMin] of tiers) {
    const rewards = r.grantCrate(id).rewards;
    assert.equal(rewards.find(row => row.kind === 'soft-currency')!.quantity.toFixed(), cash);
    assert.equal(rewards.find(row => row.kind === 'card' && row.cardKind === 'business')!.quantity.toFixed(), stationMin);
    assert.equal(rewards.find(row => row.kind === 'card' && row.rarity === 1 && row.cardKind === 'character')!.quantity.toFixed(), rareMin);
  }
});
