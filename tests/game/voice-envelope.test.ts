import assert from 'node:assert/strict';
import test from 'node:test';
import { newDrawnVoice, readDrawnVoice, readVoiceLibrary } from '../../src/audio/VoiceDrawing';
import { moveVoiceFade, voiceEnvelopeAt, voiceEnvelopePoints } from '../../src/audio/VoiceEnvelope';
import { synthAudioFixture } from './synthAudioFixture';

const near = (actual: number, expected: number) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} ≈ ${expected}`);

test('legacy voices keep their original envelope and authored fades round-trip through the library', () => {
  const voice = newDrawnVoice(1);
  const legacy = { ...voice, fadeIn: undefined, fadeOut: undefined };
  assert.equal(readDrawnVoice(legacy).fadeIn, .06); assert.equal(readDrawnVoice(legacy).fadeOut, .2);
  const points = voiceEnvelopePoints(readDrawnVoice(legacy));
  points.forEach(([time, gain], i) => { near(time, [0, .06, .4, .8, 1][i]); near(gain, [0, 1, .8, .65, 0][i]); });
  voice.fadeIn = .3; voice.fadeOut = .4;
  assert.deepEqual(readVoiceLibrary(JSON.parse(JSON.stringify({ voices: [voice] }))).voices[0], voice);
  for (const patch of [{ fadeIn: NaN }, { fadeOut: Infinity }, { fadeIn: -1 }, { fadeOut: 2 }, { fadeIn: .6, fadeOut: .5 }])
    assert.throws(() => readDrawnVoice({ ...voice, ...patch }), /fades/);
});

test('fade handles clamp at the timeline edges and cannot cross each other', () => {
  const voice = newDrawnVoice(1);
  moveVoiceFade(voice, 'in', 2); near(voice.fadeIn, .8);
  moveVoiceFade(voice, 'out', -1); near(voice.fadeOut, .2);
  moveVoiceFade(voice, 'in', -1); near(voice.fadeIn, 0);
  moveVoiceFade(voice, 'out', -1); near(voice.fadeOut, 1);
  moveVoiceFade(voice, 'out', 2); near(voice.fadeOut, 0);
  moveVoiceFade(voice, 'in', .375); moveVoiceFade(voice, 'out', .6);
  near(voice.fadeIn, .375); near(voice.fadeOut, .4);
});

test('all fade extremes form ordered, finite envelopes with silent endpoints and click protection', () => {
  for (const durationMs of [100, 700, 2000]) for (const [fadeIn, fadeOut] of [[0, 0], [1, 0], [0, 1], [.4, .6], [.2, .35]]) {
    const voice = { ...newDrawnVoice(1), durationMs, fadeIn, fadeOut }, points = voiceEnvelopePoints(voice);
    near(voiceEnvelopeAt(0, points), 0); near(voiceEnvelopeAt(1, points), 0);
    assert.ok(points[1][0] * durationMs >= 3 - 1e-9);
    assert.ok((1 - points.at(-2)![0]) * durationMs >= 3 - 1e-9);
    for (let i = 1; i < points.length; i++) assert.ok(points[i][0] > points[i - 1][0]);
    for (let i = 0; i <= 100; i++) {
      const gain = voiceEnvelopeAt(i / 100, points);
      assert.ok(Number.isFinite(gain) && gain >= 0 && gain <= 1);
    }
  }
});

test('prototype and mutated auditions schedule authored fades against the actual playback duration', async t => {
  const f = synthAudioFixture(t), voice = newDrawnVoice(1);
  voice.durationMs = 1000; voice.fadeIn = .25; voice.fadeOut = .4; voice.randomizer = 1;
  t.mock.method(Math, 'random', () => .9);
  for (const mutate of [false, true]) {
    const before = f.context.gains.length;
    assert.equal(await f.sound.previewVoice('cheer', undefined, voice, mutate), true);
    const duration = f.context.sources.at(-1)!.stops[0]! - .02;
    near(duration, mutate ? 1.16 : 1);
    const envelope = f.context.gains.slice(before).find(gain => gain.gain.events.some(event => event.kind === 'linear'))!;
    const ramps = envelope.gain.events.filter(event => event.kind === 'linear');
    near(ramps[0].time, duration * .25);
    near(ramps[2].time, duration * .6);
    near(ramps[3].time, duration); near(ramps[3].value, 0);
    f.endVoices();
  }
});
