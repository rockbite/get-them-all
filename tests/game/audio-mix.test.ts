import assert from 'node:assert/strict';
import test from 'node:test';
import { acceptCueMix, cueMix, readCueMix, resetCueMix } from '../../src/audio/CueMix';

test('authored mix validates every cue and rejects malformed or out-of-range tuning', () => {
  const original = readCueMix(cueMix);
  assert.throws(() => readCueMix({ ...original, button: { gain: 0.5, semitones: 13 } }), /button/);
  assert.throws(() => readCueMix({ ...original, button: { gain: NaN, semitones: 0 } }), /button/);
  assert.throws(() => readCueMix({ ...original, balloonFan: { gain: 1, semitones: 13 } }), /balloonFan/);
  assert.throws(() => readCueMix({ button: original.button }), /exactly/);
  assert.deepEqual(readCueMix(original), original);
});

test('accepting a saved mix updates the revert baseline independently of live changes', () => {
  const original = readCueMix(cueMix);
  const newMix = { ...original, button: { gain: 0.4, semitones: 2 } };
  try {
    acceptCueMix(newMix);
    assert.deepEqual(cueMix.button, original.button);
    resetCueMix();
    assert.deepEqual(cueMix.button, newMix.button);
  } finally { acceptCueMix(original); resetCueMix(); }
});
