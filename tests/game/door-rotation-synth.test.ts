import assert from 'node:assert/strict';
import test from 'node:test';
import { DoorRotationSynth } from '../../src/audio/DoorRotationSynth';
import { doorRotationMix, acceptDoorRotation, resetDoorRotation } from '../../src/audio/DoorRotationMix';
import { readDoorRotation } from '../../src/audio/DoorRotationSettings';
import { synthAudioFixture } from './synthAudioFixture';

test('rotation mix validates complete settings and keeps an independent saved baseline', () => {
  const original = readDoorRotation(doorRotationMix);
  try {
    for (const patch of [{ gain: NaN }, { noiseMix: 2 }, { fullSpeed: 0 }, { toneHz: 0 }])
      assert.throws(() => readDoorRotation({ ...original, ...patch }));
    assert.throws(() => readDoorRotation({}));
    const next = { ...original, gain: .03 }; acceptDoorRotation(next); next.gain = .05;
    resetDoorRotation(); assert.equal(doorRotationMix.gain, .03);
  } finally { acceptDoorRotation(original); resetDoorRotation(); }
});

test('speed drives a quiet noise and tone graph that reuses its sources during steady motion', t => {
  const f = synthAudioFixture(t), output = f.context.createGain();
  const synth = new DoorRotationSynth(f.context as unknown as AudioContext, output as unknown as GainNode);
  t.after(() => synth.destroy());
  synth.update(0); assert.equal(f.context.sources.length, 0);
  synth.update(doorRotationMix.fullSpeed * .5);
  assert.equal(f.context.sources.length, 1); assert.equal(f.context.bufferSources.length, 1);
  assert.equal(f.context.sources[0].type, 'triangle'); assert.equal(f.context.bufferSources[0].loop, true);
  const data = f.context.buffers[0];
  assert.equal(data.length, f.context.sampleRate); assert.ok(data.every(value => Number.isFinite(value) && Math.abs(value) <= 1));
  const pitch = f.context.sources[0].frequency.events.at(-1)!.value;
  synth.update(doorRotationMix.fullSpeed);
  assert.ok(f.context.sources[0].frequency.events.at(-1)!.value > pitch);
  for (let i = 0; i < 120; i++) { f.context.currentTime += 1 / 60; synth.update(doorRotationMix.fullSpeed); }
  assert.equal(f.context.sources.length, 1); assert.equal(f.context.bufferSources.length, 1);
  assert.equal(f.context.filters.length, 1); assert.equal(f.context.buffers.length, 1);
  synth.update(-doorRotationMix.fullSpeed);
  assert.equal(f.context.sources[0].frequency.events.at(-1)!.value, doorRotationMix.toneHz + doorRotationMix.toneRiseHz);
});

test('a stationary or stale door fades and releases its procedural sources', t => {
  const f = synthAudioFixture(t), output = f.context.createGain();
  const synth = new DoorRotationSynth(f.context as unknown as AudioContext, output as unknown as GainNode);
  t.after(() => synth.destroy());
  t.mock.timers.enable({ apis: ['setInterval'] });
  synth.update(2); synth.update(0);
  f.context.currentTime = .7; t.mock.timers.tick(700);
  assert.ok(f.context.sources[0].stops.length); f.context.sources[0].end();
  assert.equal(f.context.sources[0].disconnected, true); assert.equal(f.context.bufferSources[0].disconnected, true);
  synth.update(2); assert.equal(f.context.buffers.length, 1, 'generated noise is reused after a stop');
  f.context.currentTime = 2; t.mock.timers.tick(500);
  f.context.currentTime = 2.3; t.mock.timers.tick(300);
  assert.ok(f.context.sources[1].stops.length, 'a missing frame feed cannot leave a drone stuck on');
});

test('gameplay suppression, SFX mute, pause and preview cancellation guard the continuous layer', async t => {
  const f = synthAudioFixture(t);
  f.sound.updateRotation(4, true); assert.equal(f.context.sources.length, 0, 'no sound before input unlock');
  await f.sound.previewCue('button'); f.endVoices();
  f.sound.rotationSuppressed(true); const before = f.context.sources.length;
  f.sound.updateRotation(4, true); assert.equal(f.context.sources.length, before);
  const session = new AbortController();
  assert.equal(await f.sound.previewRotation(.5, session.signal), true);
  assert.equal(f.context.sources.length, before + 1);
  session.abort(); assert.ok(f.context.sources.at(-1)!.stops.length);
  f.sound.rotationSuppressed(false); f.sound.updateRotation(4, false);
  f.mute(0); f.sound.updateRotation(4, true);
  const muted = f.context.sources.length;
  assert.equal(await f.sound.previewRotation(.5, new AbortController().signal), false);
  assert.equal(f.context.sources.length, muted);
  f.mute(1); f.sound.setActive(false); f.sound.updateRotation(4, true);
  assert.equal(f.context.sources.length, muted);
});

test('aborting a rotation preview during audio resume prevents a late continuous source', async t => {
  const f = synthAudioFixture(t);
  let resume!: () => void;
  t.mock.method(f.context, 'resume', () => new Promise<void>(resolve => { resume = resolve; }));
  const session = new AbortController(), pending = f.sound.previewRotation(.5, session.signal);
  session.abort(); resume();
  assert.equal(await pending, false); assert.equal(f.context.sources.length, 0); assert.equal(f.context.bufferSources.length, 0);
});
