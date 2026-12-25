import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { drawPitchStroke, newDrawnVoice, readDrawnVoice, readVoiceLibrary, vowelFormants } from '../../src/audio/VoiceDrawing';
import { acceptVoiceLibrary, resetVoiceLibrary, voiceLibrary } from '../../src/audio/VoiceLibrary';
import { storeVoiceDraft } from '../../src/audio/VoiceLibraryEditing';
import { acceptVoiceMix, resetVoiceMix, voiceMix } from '../../src/audio/VoiceMix';
import { synthAudioFixture } from './synthAudioFixture';

function preserve(t: TestContext) {
  const library = readVoiceLibrary(voiceLibrary), mix = structuredClone(voiceMix);
  t.after(() => { acceptVoiceLibrary(library); resetVoiceLibrary(); acceptVoiceMix(mix); resetVoiceMix(); });
}
const near = (actual: number, expected: number) => assert.ok(Math.abs(actual - expected) < 1e-8, `${actual} ≈ ${expected}`);

test('voice pitch migrates at unison, validates its range and saves independently of the drawn curve', () => {
  const draft = newDrawnVoice(4), curve = [...draft.pitch];
  assert.equal(draft.pitchSemitones, 0);
  assert.equal(readDrawnVoice({ ...draft, pitchSemitones: undefined }).pitchSemitones, 0);
  for (const value of [-24.1, 24.1, NaN, Infinity, '12', null])
    assert.throws(() => readDrawnVoice({ ...draft, pitchSemitones: value }), /pitch/);
  const library = { voices: [readDrawnVoice(draft)] };
  for (const pitchSemitones of [-24, .5, 24]) {
    draft.pitchSemitones = pitchSemitones;
    storeVoiceDraft(library, draft, draft.id);
    const saved = readVoiceLibrary(JSON.parse(JSON.stringify(library)));
    assert.equal(saved.voices.length, 1); assert.equal(saved.voices[0].id, 4);
    assert.equal(saved.voices[0].pitchSemitones, pitchSemitones);
    assert.deepEqual(saved.voices[0].pitch, curve);
  }
});

test('pitch transposes every curve sample while preserving duration and mouth tone', async t => {
  preserve(t);
  const f = synthAudioFixture(t), draft = newDrawnVoice(5);
  draft.roughness = 0; draft.durationMs = 1000;
  drawPitchStroke(draft.pitch, 0, 60, 1, 1200);
  const curve = [...draft.pitch];
  for (const offset of [-24, -12, 0, .5, 12, 24]) {
    draft.pitchSemitones = offset;
    const before = f.context.filters.length;
    assert.equal(await f.sound.previewVoice('cheer', undefined, draft), true);
    const source = f.context.sources.at(-1)!;
    source.frequency.events.forEach((event, i) => {
      near(event.value, curve[i] * 2 ** (offset / 12));
      near(event.time, i / (curve.length - 1));
    });
    near(source.stops[0]!, 1.02);
    for (let i = 0; i < 3; i++) near(f.context.filters[before + i].frequency.events[0].value, vowelFormants[draft.startVowel][i]);
    assert.deepEqual(draft.pitch, curve);
    f.endVoices();
  }
});

test('variant and gameplay pitch randomization use the transposed voice as their center', async t => {
  preserve(t);
  const f = synthAudioFixture(t), draft = newDrawnVoice(6);
  draft.pitch.fill(300); draft.pitchSemitones = 12; draft.roughness = 0; draft.randomizer = 1;
  voiceLibrary.voices = [draft]; voiceMix.cheer.chance = 1;
  const original = structuredClone(draft);
  let random = .1;
  t.mock.method(Math, 'random', () => random);
  for (const value of [.1, .9]) {
    random = value;
    for (const mode of ['prototype', 'variant', 'gameplay'] as const) {
      f.context.currentTime += 25;
      assert.equal(mode === 'gameplay' ? f.sound.voice('cheer')
        : await f.sound.previewVoice('cheer', undefined, draft, mode === 'variant'), true);
      const mutation = mode === 'prototype' ? 0 : value === .1 ? -2.4 : 2.4;
      near(f.context.sources.at(-1)!.frequency.events[0].value, 600 * 2 ** (mutation / 12));
      assert.deepEqual(draft, original);
      f.endVoices();
    }
  }
});
