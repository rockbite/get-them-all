import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { drawPitchStroke, heightAtPitch, newDrawnVoice, pitchAtHeight, readDrawnVoice, readVoiceLibrary, smoothPitchCurve, vowelBlendAt, vowelFormants } from '../../src/audio/VoiceDrawing';
import { acceptVoiceLibrary, resetVoiceLibrary, voiceLibrary } from '../../src/audio/VoiceLibrary';
import { acceptVoiceMix, resetVoiceMix, voiceMix } from '../../src/audio/VoiceMix';
import { synthAudioFixture } from './synthAudioFixture';

function preserve(t: TestContext) {
  const library = readVoiceLibrary(voiceLibrary), mix = structuredClone(voiceMix);
  t.after(() => { acceptVoiceLibrary(library); resetVoiceLibrary(); acceptVoiceMix(mix); resetVoiceMix(); });
}

test('curve smoothing reduces jagged pitch changes in semitone space while preserving endpoints and a flat voice', () => {
  const pitch = Array.from({ length: 65 }, (_, i) => (i < 32 ? 200 : 400) * (i % 2 ? 1.2 : .8));
  const start = pitch[0], end = pitch.at(-1);
  const energy = (curve: number[]) => curve.slice(1).reduce((sum, hz, i) => sum + Math.abs(Math.log2(hz / curve[i])), 0);
  const before = energy(pitch);
  smoothPitchCurve(pitch);
  assert.ok(energy(pitch) < before * .25);
  assert.equal(pitch[0], start); assert.equal(pitch.at(-1), end);
  assert.ok(pitch[48] > pitch[16] * 1.8, 'the overall rising gesture survives');
  const flat = Array(65).fill(425); smoothPitchCurve(flat);
  assert.ok(flat.every(hz => hz === 425));
});

test('drawn voice saves validate curves, vowels and identity and keep a separate revert baseline', t => {
  preserve(t);
  const voice = newDrawnVoice(1);
  for (const patch of [{ id: 0 }, { name: '' }, { pitch: [200, 300] }, { pitch: Array(65).fill(NaN) },
    { startVowel: 'x' }, { transition: 0 }, { transition: 1 }, { durationMs: 2001 }, { formant: Infinity }, { randomizer: -1 }, { randomizer: NaN }])
    assert.throws(() => readDrawnVoice({ ...voice, ...patch }));
  assert.throws(() => readVoiceLibrary({ voices: [voice, voice] }));
  assert.throws(() => readVoiceLibrary({ voices: Array.from({ length: 49 }, (_, i) => newDrawnVoice(i + 1)) }));
  assert.deepEqual(readVoiceLibrary({ voices: [] }), { voices: [] });
  acceptVoiceLibrary({ voices: [voice] }); voice.pitch[0] = 600; resetVoiceLibrary();
  assert.equal(voiceLibrary.voices[0].pitch[0], 425);
  voiceLibrary.voices[0].pitch[0] = 700; voiceLibrary.voices.pop(); resetVoiceLibrary();
  assert.equal(voiceLibrary.voices[0].pitch[0], 425);
});

test('freehand strokes fill skipped columns, work in either direction and preserve untouched regions', () => {
  const pitch = newDrawnVoice(1).pitch;
  drawPitchStroke(pitch, .25, 200, .75, 800);
  assert.equal(pitch[0], 425); assert.equal(pitch[16], 200); assert.equal(pitch[32], 400); assert.equal(pitch[48], 800); assert.equal(pitch[64], 425);
  drawPitchStroke(pitch, .75, 800, .25, 200);
  assert.equal(pitch[32], 400);
  drawPitchStroke(pitch, -1, 1, 2, 10000);
  assert.equal(pitch[0], 60); assert.equal(pitch[64], 1200);
  for (const hz of [60, 100, 425, 1200]) assert.ok(Math.abs(pitchAtHeight(heightAtPitch(hz)) - hz) < .0001);
});

test('moving the vowel marker preserves the selected hold durations and smooth crossover', () => {
  assert.equal(vowelBlendAt(0, .5), 0); assert.equal(vowelBlendAt(1, .5), 1);
  assert.ok(Math.abs(vowelBlendAt(.5, .5) - .5) < .0001);
  assert.equal(vowelBlendAt(.5, .25), 1); assert.equal(vowelBlendAt(.5, .75), 0);
  assert.equal(vowelBlendAt(0, .05), 0); assert.equal(vowelBlendAt(1, .95), 1);
});

test('audition follows the drawn Hz curve and vowel timing exactly, including long voices and repeatable texture', async t => {
  preserve(t);
  const f = synthAudioFixture(t), voice = newDrawnVoice(1);
  voice.durationMs = 2000; voice.roughness = 0; voice.transition = .25;
  drawPitchStroke(voice.pitch, 0, 200, 1, 800);
  assert.equal(await f.sound.previewVoice('cheer', undefined, voice), true);
  const source = f.context.sources.at(-1)!;
  assert.deepEqual(source.frequency.events.map(event => event.value), voice.pitch);
  assert.equal(source.frequency.events.at(-1)!.time, 2);
  assert.equal(source.stops[0], 2.02);
  const secondFormant = f.context.filters[1].frequency.events;
  assert.equal(secondFormant[0].value, 850); assert.equal(secondFormant[16].value, 2450);
  f.endVoices(); voice.transition = .75;
  await f.sound.previewVoice('cheer', undefined, voice);
  assert.equal(f.context.filters[4].frequency.events[16].value, 850);
  f.endVoices(); voice.roughness = .5;
  await f.sound.previewVoice('cheer', undefined, voice);
  const textured = f.context.sources.at(-1)!.frequency.events;
  f.endVoices(); t.mock.method(Math, 'random', () => .9);
  await f.sound.previewVoice('cheer', undefined, voice);
  assert.deepEqual(f.context.sources.at(-1)!.frequency.events, textured);
});

test('an empty library never plays an old cheer; drafts can audition and only library entries reach gameplay', async t => {
  preserve(t);
  const f = synthAudioFixture(t), draft = newDrawnVoice(7);
  voiceLibrary.voices.length = 0; voiceMix.cheer.chance = 1;
  await f.sound.previewCue('button'); f.endVoices();
  assert.equal(f.sound.voice('cheer'), false); assert.equal(await f.sound.previewVoice('cheer'), false);
  assert.equal(await f.sound.previewVoice('cheer', undefined, draft), true); f.endVoices();
  assert.equal(voiceLibrary.voices.length, 0, 'audition does not implicitly add a voice');
  const entry = readDrawnVoice(draft); entry.roughness = entry.randomizer = 0; entry.pitch.fill(300); voiceLibrary.voices.push(entry);
  f.context.currentTime = 3;
  assert.equal(f.sound.voice('cheer'), true);
  assert.equal(f.context.sources.at(-1)!.frequency.events[0].value, 300);
  f.endVoices(); voiceLibrary.voices.length = 0; f.context.currentTime = 6;
  assert.equal(f.sound.voice('cheer'), false); assert.equal(await f.sound.previewVoice('grunt'), true);
});

test('runtime mutations scale with each prototype randomizer without changing its drawing or exact audition', async t => {
  preserve(t);
  const f = synthAudioFixture(t), draft = newDrawnVoice(8), original = structuredClone(draft);
  draft.roughness = 0; draft.randomizer = 1; draft.pitch.fill(400);
  const prototype = structuredClone(draft);
  let random = .1;
  t.mock.method(Math, 'random', () => random);
  const results: { pitch: number; duration: number; mouth: number }[] = [];
  for (const value of [.1, .9]) {
    random = value; const filter = f.context.filters.length;
    await f.sound.previewVoice('cheer', undefined, draft, true);
    const source = f.context.sources.at(-1)!;
    results.push({ pitch: source.frequency.events[0].value, duration: source.stops[0]! - .02, mouth: f.context.filters[filter].frequency.events[0].value });
    f.endVoices();
  }
  assert.notDeepEqual(results[0], results[1]);
  for (const take of results) {
    assert.ok(Math.abs(12 * Math.log2(take.pitch / 400)) <= 3);
    assert.ok(take.duration >= .56 && take.duration <= .84);
    assert.ok(take.mouth >= 460 * .6 && take.mouth <= 460 * 1.4);
  }
  assert.ok(results[1].mouth - results[0].mouth > 460 * .5, 'full randomizer makes the mouth tone clearly different');
  await f.sound.previewVoice('cheer', undefined, draft);
  assert.equal(f.context.sources.at(-1)!.frequency.events[0].value, 400); f.endVoices();
  voiceLibrary.voices = [draft]; voiceMix.cheer.chance = 1; f.context.currentTime = 3;
  assert.equal(f.sound.voice('cheer'), true);
  assert.notEqual(f.context.sources.at(-1)!.frequency.events[0].value, 400);
  assert.deepEqual(draft, prototype, 'mutations never modify the authored prototype');
  assert.equal(readDrawnVoice({ ...original, randomizer: undefined }).randomizer, .25, 'old library entries migrate to a subtle range');
});

test('vowel crossover randomization scales with the slider, stays within the voice and leaves prototypes unchanged', async t => {
  preserve(t);
  const f = synthAudioFixture(t), draft = newDrawnVoice(9);
  voiceLibrary.voices = [draft]; voiceMix.cheer.chance = 1;
  let random = .1;
  t.mock.method(Math, 'random', () => random);
  const cases = [
    { transition: .5, amount: 1, random: .1, expected: .26 },
    { transition: .5, amount: 1, random: .9, expected: .74 },
    { transition: .5, amount: .25, random: .1, expected: .44 },
    { transition: .5, amount: .25, random: .9, expected: .56 },
    { transition: .05, amount: 1, random: .1, expected: .05 },
    { transition: .95, amount: 1, random: .9, expected: .95 },
    { transition: .34, amount: 0, random: .9, expected: .34 },
  ];
  for (const scenario of cases) {
    draft.transition = scenario.transition; draft.randomizer = scenario.amount; random = scenario.random;
    const prototype = structuredClone(draft);
    for (const mode of ['variant', 'gameplay', 'prototype'] as const) {
      const before = f.context.filters.length;
      f.context.currentTime += 25;
      const played = mode === 'gameplay' ? f.sound.voice('cheer')
        : await f.sound.previewVoice('cheer', undefined, draft, mode === 'variant');
      assert.equal(played, true);
      const crossover = mode === 'prototype' ? scenario.transition : scenario.expected;
      for (let formant = 0; formant < 3; formant++) {
        const events = f.context.filters[before + formant].frequency.events;
        const start = vowelFormants[draft.startVowel][formant], end = vowelFormants[draft.endVowel][formant];
        const mouthScale = events[0].value / start;
        events.forEach((event, i) => {
          const expected = start + (end - start) * vowelBlendAt(i / 32, crossover);
          assert.ok(Math.abs(event.value / mouthScale - expected) < 1e-8, mode + ' uses the expected vowel timing');
        });
      }
      assert.deepEqual(draft, prototype);
      f.endVoices();
    }
  }
});
