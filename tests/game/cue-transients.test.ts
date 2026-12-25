import assert from 'node:assert/strict';
import test from 'node:test';
import { cues } from '../../src/audio/CueCatalog';
import { scheduleCueTone } from '../../src/audio/CueSynth';
import { synthAudioFixture } from './synthAudioFixture';

test('confetti filters feed a silent-initialized output envelope, including their ringing tails', async t => {
  const f = synthAudioFixture(t);
  await f.sound.previewCue('confetti');
  for (const source of f.context.bufferSources) {
    const filter = source.level!, envelope = f.envelopeFor(source);
    assert.notEqual(filter, envelope);
    assert.equal(filter.destination, envelope, 'the filter is before the final volume envelope');
    assert.equal(envelope.destination, f.context.gains[0], 'the enveloped signal reaches the SFX output');
    assert.equal(envelope.gain.value, 0, 'future or cancelled sources cannot expose a default unity gain');
    const silence = envelope.gain.events.at(-1)!;
    assert.equal(silence.value, 0);
    assert.ok(source.stops[0]! > silence.time, 'the source stops after reaching digital silence');
  }
});

test('a stale scheduling timestamp cannot start a noise burst or sparkle midway through its attack', t => {
  const f = synthAudioFixture(t);
  for (const tone of cues.confetti.tones) {
    const source = tone.noise ? f.context.createBufferSource() : f.context.createOscillator();
    const envelope = f.context.createGain(), filter = tone.noise ? f.context.createBiquadFilter() : undefined;
    f.context.currentTime = .5;
    scheduleCueTone(source as unknown as OscillatorNode, envelope as unknown as GainNode, 0, tone, 1, 1,
      filter as unknown as BiquadFilterNode | undefined);
    assert.ok(source.startTime! > f.context.currentTime);
    assert.ok(envelope.gain.events.every(event => event.time >= source.startTime!));
    assert.equal(envelope.gain.events[0].value, 0);
    assert.equal(envelope.gain.events.at(-1)!.value, 0);
    assert.ok(source.stops[0]! > envelope.gain.events.at(-1)!.time);
  }
});

test('cancelling confetti holds the interpolated gain and fades to zero before stopping every source', async t => {
  const f = synthAudioFixture(t), lifetime = new AbortController();
  await f.sound.previewCue('button'); f.endVoices();
  const before = f.context.sources.length;
  f.sound.play('confetti', false, lifetime.signal);
  f.context.currentTime = .06; lifetime.abort();
  for (const source of [...f.context.sources.slice(before), ...f.context.bufferSources]) {
    const events = f.envelopeFor(source).gain.events;
    assert.equal(events.at(-2)!.kind, 'hold', 'cancellation preserves the active ramp value');
    assert.equal(events.at(-2)!.time, f.context.currentTime);
    assert.equal(events.at(-1)!.kind, 'linear'); assert.equal(events.at(-1)!.value, 0);
    assert.ok(source.stops.at(-1)! > events.at(-1)!.time);
  }
});
