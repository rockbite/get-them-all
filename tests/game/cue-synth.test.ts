import assert from 'node:assert/strict';
import test from 'node:test';
import { cueIds, cues } from '../../src/audio/CueCatalog';
import { cueMix, readCueMix, acceptCueMix, resetCueMix } from '../../src/audio/CueMix';
import { activateWithSound, playSound } from '../../src/audio/GameSound';
import { synthAudioFixture } from './synthAudioFixture';

test('every registered cue plays immediately using finite procedural voices with click-free envelopes', async t => {
  const f = synthAudioFixture(t);
  assert.equal(f.context.sources.length, 0);
  for (const cue of cueIds) {
    const before = f.context.sources.length;
    const beforeNoise = f.context.bufferSources.length, beforeFilters = f.context.filters.length;
    assert.equal(await f.sound.previewCue(cue), true, cue);
    const voices = [...f.context.sources.slice(before), ...f.context.bufferSources.slice(beforeNoise)];
    assert.equal(voices.length, cues[cue].tones.length);
    const noiseCount = cues[cue].tones.filter(tone => tone.noise).length;
    assert.equal(f.context.bufferSources.length - beforeNoise, noiseCount);
    assert.equal(f.context.filters.length - beforeFilters, noiseCount);
    for (const voice of voices) {
      const envelope = f.envelopeFor(voice);
      assert.ok(voice.startTime! >= f.context.currentTime);
      assert.ok(voice.stops[0]! > voice.startTime! && voice.stops[0]! < f.context.currentTime + 1);
      assert.ok(voice.frequency.events.every(event => Number.isFinite(event.value) && event.value > 0));
      assert.equal(envelope.gain.events[0].value, 0);
      assert.equal(envelope.gain.events.at(-1)!.value, 0);
      voice.end();
      assert.equal(voice.disconnected, true);
      assert.equal(envelope.disconnected, true);
    }
    for (const filter of f.context.filters.slice(beforeFilters)) {
      assert.ok(filter.frequency.events.every(event => Number.isFinite(event.value) && event.value > 0));
      assert.equal(filter.disconnected, true);
    }
  }
});

test('live mix pitch and gain are applied to the next synthesized voice', async t => {
  const f = synthAudioFixture(t), original = readCueMix(cueMix);
  t.after(() => { acceptCueMix(original); resetCueMix(); });
  cueMix.button = { gain: .5, semitones: 12 };
  assert.equal(await f.sound.previewCue('button'), true);
  const voice = f.context.sources[0], tone = cues.button.tones[0];
  assert.equal(voice.frequency.events[0].value, tone.fromHz * 2);
  assert.equal(voice.level!.gain.events.find(event => event.kind === 'linear')!.value, tone.gain * .5);
});

test('coin variation changes base pitch separately from the authored mix', async t => {
  const f = synthAudioFixture(t);
  t.mock.method(Math, 'random', () => .99);
  assert.equal(await f.sound.previewCue('coins'), true);
  const variation = cues.coins.variations!.at(-1)!;
  const expected = cues.coins.tones[0].fromHz * 2 ** ((cueMix.coins.semitones + variation) / 12);
  assert.equal(f.context.sources[0].frequency.events[0].value, expected);
});

test('mute and backgrounding prevent new voices; shutdown stops delayed reward notes', async t => {
  const f = synthAudioFixture(t), original = readCueMix(cueMix);
  t.after(() => { acceptCueMix(original); resetCueMix(); });
  f.mute(0);
  assert.equal(await f.sound.previewCue('finish'), false);
  assert.equal(f.context.sources.length, 0);
  f.mute(1);
  cueMix.finish.gain = 0;
  assert.equal(await f.sound.previewCue('finish'), false);
  assert.equal(f.context.sources.length, 0);
  resetCueMix();
  assert.equal(await f.sound.previewCue('finish'), true);
  assert.ok(f.context.sources.some(source => source.startTime! > f.context.currentTime));
  f.sound.setActive(false);
  for (const voice of f.context.sources) assert.equal(voice.stops.at(-1), undefined);
  assert.equal(await f.sound.previewCue('button'), false);
  f.sound.setActive(true);
  f.document.hidden = true;
  assert.equal(await f.sound.previewCue('button'), false);
  f.lifetime.abort();
  assert.equal(f.context.closed, true);
});

test('the polyphony limit reserves whole cues and returns freed voices to the budget', async t => {
  const f = synthAudioFixture(t);
  assert.equal(await f.sound.previewCue('button'), true);
  for (let i = 1; i < 15; i++) assert.equal(f.sound.play('button'), true);
  assert.equal(f.sound.play('questClaim'), false);
  assert.equal(f.context.sources.length, 15);
  f.endVoices();
  assert.equal(f.sound.play('questClaim'), true);
  assert.equal(f.context.sources.length, 15 + cues.questClaim.tones.length);
});

test('resource bursts retain their throttle while explicit auditions bypass it', async t => {
  const f = synthAudioFixture(t);
  await f.sound.previewCue('button'); f.endVoices();
  assert.equal(f.sound.play('gemCollect'), true);
  const count = f.context.sources.length;
  f.sound.play('gemCollect');
  assert.equal(f.context.sources.length, count);
  f.context.currentTime = .066;
  assert.equal(f.sound.play('gemCollect'), true);
  assert.equal(await f.sound.previewCue('gemCollect'), true);
});

test('confetti sparkles have one bounded voice cluster per burst and bypass the cooldown in the mixer', async t => {
  const f = synthAudioFixture(t);
  await f.sound.previewCue('button'); f.endVoices();
  const count = () => f.context.sources.length + f.context.bufferSources.length;
  const before = count(), noiseBefore = f.context.bufferSources.length;
  assert.equal(f.sound.play('confetti'), true);
  assert.equal(count() - before, cues.confetti.tones.length);
  assert.ok(f.context.bufferSources.length > noiseBefore, 'paper noise accompanies the pitched sparkles');
  assert.ok(f.context.sources.some(source => source.startTime! > f.context.currentTime), 'glints unfold over the burst');
  f.endVoices();
  f.context.currentTime = .239;
  f.sound.play('confetti');
  assert.equal(count() - before, cues.confetti.tones.length, 'rapid upgrades do not stack sparkles or noise');
  f.context.currentTime = .241;
  assert.equal(f.sound.play('confetti'), true);
  assert.equal(f.sound.play('upgrade'), true, 'the upgrade confirmation keeps its independent cadence');
  assert.equal(await f.sound.previewCue('confetti'), true);
  assert.equal(f.context.buffers.length, 1, 'paper noise reuses the generated buffer');
  const active = [...f.context.sources, ...f.context.bufferSources].filter(source => !source.disconnected);
  f.sound.setActive(false);
  assert.ok(active.every(source => source.stops.at(-1) === undefined), 'backgrounding cancels delayed glints');
});

test('audio unlock preserves the upgrade and sparkle layers and backgrounding clears queued bursts', async t => {
  const f = synthAudioFixture(t);
  await f.sound.previewCue('button'); f.endVoices();
  f.context.state = 'suspended';
  const count = () => f.context.sources.length + f.context.bufferSources.length;
  const before = count();
  f.sound.play('upgrade'); f.sound.play('confetti');
  assert.equal(count(), before);
  f.context.state = 'running'; f.context.dispatchEvent(new Event('statechange'));
  assert.equal(count() - before, cues.upgrade.tones.length + cues.confetti.tones.length);
  f.endVoices();
  const after = count();
  f.context.state = 'suspended';
  f.sound.play('confetti');
  f.sound.setActive(false);
  f.context.state = 'running'; f.context.dispatchEvent(new Event('statechange'));
  assert.equal(count(), after);
});

test('a specialized synthesized action replaces the generic button click', async t => {
  const f = synthAudioFixture(t);
  await f.sound.previewCue('button'); f.endVoices();
  let before = f.context.sources.length;
  activateWithSound(() => playSound('finish'), 'button');
  assert.equal(f.context.sources.length - before, cues.finish.tones.length);
  f.endVoices();
  before = f.context.sources.length;
  activateWithSound(() => {}, 'button');
  assert.equal(f.context.sources.length - before, cues.button.tones.length);
});
