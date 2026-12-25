import assert from 'node:assert/strict';
import test from 'node:test';
import { cues } from '../../src/audio/CueCatalog';
import { synthAudioFixture } from './synthAudioFixture';

test('completion confetti uses soft filtered noise timed to the paper fountains, with one reused buffer', async t => {
  const f = synthAudioFixture(t);
  await f.sound.previewCue('button'); f.endVoices();
  const before = f.context.sources.length;
  assert.equal(f.sound.play('completionConfetti'), true);
  assert.equal(f.context.sources.length, before, 'the paper layer adds no pitched oscillators');
  assert.equal(f.context.bufferSources.length, cues.completionConfetti.tones.length);
  assert.equal(f.context.buffers.length, 1);
  const first = f.context.bufferSources[0];
  assert.ok(first.startTime! >= .15 && first.startTime! <= .17, 'the first paper appears at 150 ms with a small audio scheduling margin');
  assert.ok(f.context.bufferSources.every(source => source.stops[0]! < 1.2));
  assert.ok(f.context.filters.every(filter => filter.type === 'bandpass' && filter.frequency.events.every(event => event.value > 0)));
  assert.ok(f.context.bufferSources.every(source => f.envelopeFor(source).gain.events.filter(event => event.kind === 'linear')[0].value <= .025));
  f.endVoices(); f.context.currentTime = 2;
  assert.equal(f.sound.play('completionConfetti'), true);
  assert.equal(f.context.buffers.length, 1);
  f.endVoices();
  assert.ok(f.context.filters.every(filter => filter.disconnected));
});

test('closing the completion preview cancels both sounding and scheduled paper bursts', async t => {
  const f = synthAudioFixture(t), lifetime = new AbortController();
  await f.sound.previewCue('button'); f.endVoices();
  f.sound.play('completionConfetti', false, lifetime.signal);
  f.context.currentTime = .2; lifetime.abort();
  assert.ok(f.context.bufferSources.every(source => source.stops.at(-1)! <= .23));
  f.endVoices();
  assert.ok(f.context.bufferSources.every(source => source.disconnected));
  const before = f.context.bufferSources.length;
  assert.equal(f.sound.play('completionConfetti', false, lifetime.signal), undefined);
  assert.equal(f.context.bufferSources.length, before);
});

test('a cancelled confetti request cannot replay after an interrupted audio context resumes', async t => {
  const f = synthAudioFixture(t), lifetime = new AbortController();
  await f.sound.previewCue('button'); f.endVoices();
  f.context.state = 'suspended';
  f.sound.play('completionConfetti', false, lifetime.signal); lifetime.abort();
  f.context.state = 'running'; f.context.dispatchEvent(new Event('statechange'));
  assert.equal(f.context.bufferSources.length, 0);
});
