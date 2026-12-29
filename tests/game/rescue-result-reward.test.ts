import assert from 'node:assert/strict';
import test from 'node:test';
import { BigNumber } from '../../src/game-data/BigNumber';
import { RescueResultReward } from '../../src/ui/minigame/RescueResultReward';

test('exit previews include pending improvement without treating it as a bank credit', () => {
  const receipt = new RescueResultReward(), paid = new BigNumber('4'), out = new BigNumber();
  receipt.begin(paid);
  receipt.preview(new BigNumber('5'), new BigNumber('4'), paid, out);
  assert.equal(out.toIntegerString(), '1');
  assert.equal(receipt.added.toIntegerString(), '0');
  receipt.preview(new BigNumber('3'), new BigNumber('4'), paid, out);
  assert.equal(out.toIntegerString(), '0', 'a worse replay never shows a loss');
  assert.equal(paid.toIntegerString(), '4', 'preview cannot mutate the save');
});

test('a checkpoint remains in the receipt without double-counting the pending exit reward', () => {
  const receipt = new RescueResultReward(), out = new BigNumber();
  receipt.begin(new BigNumber('4'));
  receipt.credit(new BigNumber('1'));
  receipt.preview(new BigNumber('6'), new BigNumber('6'), new BigNumber('5'), out);
  assert.equal(out.toIntegerString(), '2');
  assert.equal(receipt.added.toIntegerString(), '1');
  assert.equal(receipt.previous.toIntegerString(), '4');
  receipt.credit(new BigNumber('1'));
  receipt.preview(new BigNumber('6'), new BigNumber('6'), new BigNumber('6'), out);
  assert.equal(out.toIntegerString(), '2');
  receipt.begin(new BigNumber('6'));
  assert.equal(receipt.added.toIntegerString(), '0', 'a new attempt starts a new receipt');
  assert.equal(receipt.previous.toIntegerString(), '6');
});

test('a worse retry can still preview an unpaid best buffered by an earlier attempt', () => {
  const receipt = new RescueResultReward(), out = new BigNumber();
  receipt.begin(BigNumber.ZERO);
  receipt.preview(new BigNumber('3'), new BigNumber('5'), BigNumber.ZERO, out);
  assert.equal(out.toIntegerString(), '5');
  assert.equal(receipt.added.toIntegerString(), '0');
});

test('receipt amounts retain BigNumber precision and copy shared values', () => {
  const receipt = new RescueResultReward(), previous = BigNumber.fromSaveString('1e40'), grant = BigNumber.fromSaveString('2e39');
  receipt.begin(previous);
  receipt.credit(grant);
  previous.set(0); grant.set(0);
  assert.equal(receipt.previous.toSaveString(), '1e40');
  assert.equal(receipt.added.toSaveString(), '2e39');
});
