import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { FinishReadyCue } from '../../src/audio/FinishReadyCue';
import { musicFinale } from '../../src/audio/MusicFinale';
import { musicMix, acceptMusicMix, resetMusicMix } from '../../src/audio/MusicMix';
import { readMusicSettings } from '../../src/audio/MusicSettings';
import { synthAudioFixture } from './synthAudioFixture';
import { cues } from '../../src/audio/CueCatalog';

function preserve(t: TestContext) {
  const original = readMusicSettings(musicMix);
  t.after(() => { acceptMusicMix(original); resetMusicMix(); });
  musicMix.gain = .55;
}

function advance(f: ReturnType<typeof synthAudioFixture>, t: TestContext, seconds: number) {
  const until = f.context.currentTime + seconds;
  while (f.context.currentTime + .025 <= until + .000001) {
    f.context.currentTime += .025;
    for (const source of f.context.sources)
      if (!source.disconnected && source.stops.at(-1)! <= f.context.currentTime) source.end();
    t.mock.timers.tick(25);
  }
}

test('Finish ready chimes once per venue and never for restored cards or language/layout rebuilds', () => {
  const cue = new FinishReadyCue(), first = {}, second = {}, restored = {};
  assert.equal(cue.update(first, false, true), false);
  assert.equal(cue.update(first, true, true), true);
  for (let i = 0; i < 20; i++) assert.equal(cue.update(first, true, true), false);
  cue.update(first, false, true); assert.equal(cue.update(first, true, true), false, 'spending and earning again does not spam the chime');
  assert.equal(cue.update(second, false, true), false);
  assert.equal(cue.update(second, true, true), true);
  assert.equal(cue.update(restored, true, true), false, 'a save restored with Finish ready stays quiet');
});

test('a newly-ready Finish waits behind a blocking UI and cancels if it stops being available', () => {
  const cue = new FinishReadyCue(), run = {};
  cue.update(run, false, false);
  assert.equal(cue.update(run, true, false), false);
  assert.equal(cue.update(run, true, true), true);
  const next = {}; cue.update(next, false, false);
  cue.update(next, true, false); cue.update(next, false, true);
  assert.equal(cue.update(next, true, true), true);
});

test('the Finish-ready announcement keeps its complete phrase during a full reward and upgrade mix', async t => {
  const f = synthAudioFixture(t);
  await f.sound.previewCue('button'); f.endVoices();
  for (let i = 0; i < 8; i++) assert.equal(f.sound.play('questClaim'), true);
  for (let i = 0; i < 8; i++) assert.equal(f.sound.play('upgrade'), true);
  const previous = f.context.sources.map(source => [...source.stops]), before = f.context.sources.length;
  assert.equal(f.sound.play('finish'), true, 'the readiness phrase has reserved voices');
  const phrase = f.context.sources.slice(before);
  assert.equal(phrase.length, cues.finish.tones.length);
  assert.ok(phrase.some(source => source.startTime! > .5), 'the musical answer is scheduled after the opening call');
  assert.ok(Math.max(...phrase.map(source => source.stops[0]!)) > .8, 'the phrase has time to register');
  assert.equal(f.sound.play('finish'), false, 'the reserved group stays bounded');
  previous.forEach((stops, i) => assert.deepEqual(f.context.sources[i].stops, stops, 'other sounds finish naturally'));
  f.endVoices();
  assert.equal(f.sound.play('finish'), true, 'ending the phrase releases its reservation');
});

test('the original layered fanfare uses pentatonic notes across its melody, bass, harmony and bell answers', () => {
  const pentatonic = new Set([0, 2, 4, 7, 9]);
  for (let chord = 0; chord < 4; chord++) for (const lead of ['pluck', 'round', 'glass', 'wood'] as const) {
    const score = musicFinale(chord, lead), melody = score.filter(note => note.track === 'melody');
    assert.ok(melody.every(note => note.part === lead));
    assert.ok(score.every(note => pentatonic.has(note.midi % 12)), 'no leading-tone or major-scale passing notes remain');
    assert.equal(melody[0].midi, chord < 2 ? 76 : 79);
    assert.equal(melody.at(-1)!.midi, 84);
    assert.ok(melody.length > 6, 'the original developed answer remains');
    assert.ok(score.every((note, i) => note.beats > 0 && note.velocity > 0 && note.velocity <= 1 && (i === 0 || note.delay >= score[i - 1].delay)));
    assert.ok(Math.max(...score.map(note => note.delay + note.beats)) < 5);
    const landing = score.filter(note => note.track === 'chords' && note.delay >= melody.at(-1)!.delay);
    assert.deepEqual(landing.map(note => note.midi % 12), [0, 4, 7, 9, 2], 'the original warm C6/9 landing remains');
    const answers = score.filter(note => note.track === 'counter');
    assert.ok(answers.some(note => note.pan < 0) && answers.some(note => note.pan > 0));
    for (const note of score) assert.ok(score.filter(other => other.delay <= note.delay && other.delay + other.beats >= note.delay).length < 24,
      'the final chord fits inside the music voice budget with room for the handoff');
  }
});

test('completion picks up at the running tempo and lead, plays one fanfare, then waits through arbitrary input', t => {
  preserve(t); musicMix.startBpm = musicMix.endBpm = 100;
  musicMix.order.splice(musicMix.order.indexOf('orbit'), 1); musicMix.order.unshift('orbit');
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const state = { progress: 1, playing: true, interrupted: false };
  const f = synthAudioFixture(t, { volume: () => 1, state: () => state });
  window.dispatchEvent(new Event('pointerdown')); advance(f, t, .65);
  const before = f.context.sources.length, at = f.context.currentTime;
  state.playing = false; // The real session stops ordinary music before opening the completion dialog.
  assert.equal(f.sound.musicFinish(), true);
  assert.equal(f.sound.musicFinish(), false, 'repeated presentation cannot replay the fanfare');
  advance(f, t, 5);
  const celebration = f.context.sources.slice(before).filter(source => source.frequency.events.length === 65);
  assert.equal(celebration.length, 1, 'completion adds one brief crowd celebration');
  const melody = f.context.sources.slice(before).filter(source =>
    (source.level?.destination as { destination?: unknown } | undefined)?.destination === f.musicBuses[0]);
  assert.deepEqual(melody.map(source => source.frequency.events[0].value), musicFinale(0, 'glass')
    .filter(note => note.track === 'melody').map(note => 440 * 2 ** ((note.midi - 69) / 12)));
  assert.ok(melody[0].startTime! >= at && melody[0].startTime! < at + .2);
  for (const source of f.context.sources.slice(0, before))
    if (source.startTime! >= melody[0].startTime!) assert.ok(source.stops.at(-1)! <= melody[0].startTime!, 'scheduled echoes cannot spill over the handoff');
  assert.ok(Math.abs(melody[1].startTime! - melody[0].startTime! - .15) < .000001, 'same 100 BPM subdivision');
  assert.ok(f.context.gains.some(gain => gain.gain.events.some(event => event.kind === 'hold')), 'old melody tails crossfade into the cadence');
  const waiting = f.context.sources.length;
  state.playing = true;
  window.dispatchEvent(new Event('keydown')); window.dispatchEvent(new Event('pointerdown'));
  advance(f, t, 10);
  assert.equal(f.context.sources.length, waiting, 'even a still-playing gameplay flag and unrelated input cannot restart music');
  assert.equal(f.musicOutput!.gain.events.at(-1)!.value, 0);
});

test('Next cancels any remaining fanfare and starts the new venue at its slow opening tempo', t => {
  preserve(t); musicMix.startBpm = 84; musicMix.endBpm = 112;
  const first = musicMix.order.indexOf('throughline');
  [musicMix.order[0], musicMix.order[first]] = [musicMix.order[first], musicMix.order[0]];
  musicMix.mutedTracks.throughline = [];
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const state = { progress: 1, playing: true };
  const f = synthAudioFixture(t, { volume: () => 1, state: () => state });
  window.dispatchEvent(new Event('pointerdown')); advance(f, t, 8);
  f.sound.musicFinish(); advance(f, t, .25);
  const before = f.context.sources.length;
  state.progress = 0; f.sound.musicNextLevel(); advance(f, t, .75);
  const lead = f.context.sources.slice(before).filter(source => source.type === 'triangle' && source.frequency.events[0].value < 1000);
  assert.ok(lead.length >= 2);
  assert.equal(lead[0].frequency.events[0].value, 440 * 2 ** ((76 - 69) / 12));
  const second = lead.find(source => source.frequency.events[0].value === 440 * 2 ** ((74 - 69) / 12))!;
  assert.ok(Math.abs(second.startTime! - lead[0].startTime! - (3 / 4 + .025) * 60 / 84) < .000001);
});

test('backgrounding, interruptions and muted music cancel completion without a delayed encore on resume', t => {
  preserve(t);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const state = { progress: 1, playing: true, interrupted: false };
  let volume = 1;
  const f = synthAudioFixture(t, { volume: () => volume, state: () => state });
  window.dispatchEvent(new Event('pointerdown')); f.sound.musicFinish();
  f.sound.setActive(false); advance(f, t, 5);
  const stopped = f.context.sources.length;
  f.sound.setActive(true); advance(f, t, 2);
  assert.equal(f.context.sources.length, stopped);
  volume = 0; f.sound.musicNextLevel();
  assert.equal(f.sound.musicFinish(), false); volume = 1; f.sound.refreshVolume(); advance(f, t, 2);
  assert.equal(f.context.sources.length, stopped, 'unmuting does not replay an old completion');
  f.sound.musicNextLevel(); f.sound.musicFinish(); state.interrupted = true; f.sound.refreshVolume();
  const interrupted = f.context.sources.length;
  state.interrupted = false; f.sound.refreshVolume(); advance(f, t, 2);
  assert.equal(f.context.sources.length, interrupted);
});
