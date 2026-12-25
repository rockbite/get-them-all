import assert from 'node:assert/strict';
import test from 'node:test';
import { acceptCueMix, cueMix, readCueMix, resetCueMix } from '../../src/audio/CueMix';
import { voiceMix, acceptVoiceMix, resetVoiceMix } from '../../src/audio/VoiceMix';
import { readVoiceMix } from '../../src/audio/VoiceSettings';
import { voiceLibrary } from '../../src/audio/VoiceLibrary';
import { synthAudioFixture } from './synthAudioFixture';

test('character cheers are independent of crowd voices and the player library, with moving vowels and per-character pitch', async t => {
  const f = synthAudioFixture(t), mix = readCueMix(cueMix), voices = readVoiceMix(voiceMix);
  t.after(() => { acceptCueMix(mix); resetCueMix(); acceptVoiceMix(voices); resetVoiceMix(); });
  const libraryBefore = JSON.stringify(voiceLibrary);
  voiceMix.cheer.gain = voiceMix.cheer.chance = 0;
  cueMix.managerCheer = { gain: 1, semitones: 0 };
  t.mock.method(Math, 'random', () => .5);
  assert.equal(await f.sound.previewManagerCheer(new AbortController().signal), true);
  const source = f.context.sources[0];
  assert.equal(source.type, 'custom');
  assert.ok(source.frequency.events.length >= 65);
  assert.ok(new Set(source.frequency.events.map(event => event.value)).size > 8, 'a happy rising and falling pitch contour');
  assert.ok(source.stops[0]! < .7);
  assert.ok(f.context.filters.every(filter => filter.frequency.events.length > 20), 'vowels move through the cheer');
  const conductorPitch = source.frequency.events[0].value;
  f.endVoices();
  assert.equal(f.sound.managerCheer('medic'), true);
  assert.notEqual(f.context.sources.at(-1)!.frequency.events[0].value, conductorPitch);
  assert.equal(JSON.stringify(voiceLibrary), libraryBefore);
  f.endVoices();
  cueMix.managerCheer.semitones = 12; cueMix.managerCheer.gain = .5;
  const gainAt = f.context.gains.length;
  assert.equal(f.sound.managerCheer('rail-conductor'), true);
  assert.equal(f.context.sources.at(-1)!.frequency.events[0].value, conductorPitch * 2);
  assert.equal(f.context.gains[gainAt].gain.events.find(event => event.kind === 'linear')!.value, .075 * .5);
});

test('character cheer variations stay bounded and overlapping cheers finish naturally until their portrait closes', async t => {
  const f = synthAudioFixture(t);
  await f.sound.previewCue('button'); f.endVoices();
  const portrait = new AbortController();
  const first = f.context.sources.length;
  assert.equal(f.sound.managerCheer('rail-conductor', portrait.signal), true);
  const previous = f.context.sources[first], ending = previous.stops[0];
  assert.equal(f.sound.managerCheer('rail-conductor', portrait.signal), true);
  assert.equal(previous.stops.length, 1); assert.equal(previous.stops[0], ending);
  assert.equal(f.sound.managerCheer('pilot', portrait.signal), true, 'there is no hidden celebration burst cap');
  assert.equal(await f.sound.previewManagerCheer(portrait.signal), true);
  assert.equal(await f.sound.previewManagerCheer(portrait.signal), true, 'overlaps have no hidden three-voice cap');
  for (const source of f.context.sources.slice(first)) {
    assert.ok(source.frequency.events.every(event => event.value >= 60 && event.value <= 1200));
    assert.ok(source.stops[0]! < .7);
  }
  portrait.abort();
  for (const source of f.context.sources.slice(first)) assert.ok(source.stops.at(-1)! <= .03);
  f.endVoices();
  assert.equal(f.sound.managerCheer('medic', portrait.signal), false);
  assert.ok(f.context.filters.every(filter => filter.disconnected));
});

test('manager cheer respects mute, background, tuner suppression and a cancelled audio resume', async t => {
  const f = synthAudioFixture(t), session = new AbortController();
  assert.equal(f.sound.managerCheer('rail-conductor'), false);
  await f.sound.previewCue('button'); f.endVoices();
  f.sound.voicesSuppressed(true);
  assert.equal(f.sound.managerCheer('rail-conductor'), false);
  assert.equal(await f.sound.previewManagerCheer(session.signal), true);
  f.sound.setActive(false);
  assert.equal(f.sound.managerCheer('rail-conductor'), false);
  assert.ok(f.context.sources.at(-1)!.stops.length > 1);
  f.endVoices(); f.sound.setActive(true); f.mute(0);
  assert.equal(await f.sound.previewManagerCheer(session.signal), false);
  f.mute(1);
  let resume!: () => void;
  t.mock.method(f.context, 'resume', () => new Promise<void>(resolve => { resume = resolve; }));
  const before = f.context.sources.length, pending = f.sound.previewManagerCheer(session.signal);
  session.abort(); resume();
  assert.equal(await pending, false);
  assert.equal(f.context.sources.length, before);
});
