import assert from 'node:assert/strict';
import test from 'node:test';
import { BoxOpeningAudio } from '../../src/audio/BoxOpeningAudio';
import type { Cue } from '../../src/audio/CueCatalog';
import { synthAudioFixture } from './synthAudioFixture';

test('carton movement sounds follow animation time once, with one lift per revealed reward', () => {
  const cues: Cue[] = [], pitches: number[] = [];
  const motion = new BoxOpeningAudio(false, (cue, pitch) => {
    cues.push(cue);
    if (pitch !== undefined) pitches.push(pitch);
  });
  motion.advance(.05); assert.deepEqual(cues, []);
  motion.advance(.08); assert.deepEqual(cues, ['boxRustle']);
  for (let i = 2; i <= 12; i++) motion.advance(i * .08);
  assert.deepEqual(cues, ['boxRustle', 'boxFlap', 'boxSettle']);
  motion.lift(); motion.lift();
  assert.deepEqual(cues.slice(-2), ['rewardLift', 'rewardLift']);
  assert.deepEqual(pitches, [0, 2]);
  const before = cues.length;
  motion.advance(.96); motion.advance(8); motion.advance(9);
  assert.equal(cues.length, before, 'idle bobbing does not make repetitive box noises');
});

test('fast-forwarded and reduced-motion openings skip obsolete movement sounds without a burst', () => {
  const cues: Cue[] = [], motion = new BoxOpeningAudio(false, cue => cues.push(cue));
  motion.advance(.6);
  assert.deepEqual(cues, []);
  motion.advance(.68); motion.advance(.76); motion.advance(.84); motion.advance(.96);
  assert.deepEqual(cues, ['boxSettle']);
  const reduced = new BoxOpeningAudio(true, cue => cues.push(cue));
  reduced.advance(2); reduced.lift();
  assert.deepEqual(cues, ['boxSettle', 'rewardLift']);
});

test('box rustles use one reused procedural noise buffer and release every one-shot source and filter', async t => {
  const f = synthAudioFixture(t);
  await f.sound.previewCue('boxRustle');
  assert.equal(f.context.buffers.length, 1);
  assert.equal(f.context.bufferSources.length, 2);
  for (const source of f.context.bufferSources) {
    assert.ok(source.stops[0]! < .2);
    assert.ok(f.envelopeFor(source).gain.events.at(-1)!.value === 0);
  }
  assert.ok(f.context.buffers[0].every(sample => Number.isFinite(sample) && Math.abs(sample) <= 1));
  f.endVoices();
  f.context.currentTime = .3;
  assert.equal(f.sound.play('boxRustle'), true);
  assert.equal(f.context.buffers.length, 1, 'another flap uses the existing generated noise');
  f.endVoices();
  assert.ok(f.context.bufferSources.every(source => source.disconnected));
  assert.ok(f.context.filters.every(filter => filter.disconnected));
});
