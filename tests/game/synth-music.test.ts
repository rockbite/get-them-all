import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { levelMusicProgress, musicCycleSteps, musicStep } from '../../src/audio/MusicScore';
import { acceptMusicMix, musicMix, resetMusicMix } from '../../src/audio/MusicMix';
import { musicTempo, readMusicSettings } from '../../src/audio/MusicSettings';
import { moveMusicBlock, musicBlockIds, musicBlocks, musicBlockSteps, musicTracks } from '../../src/audio/MusicBlocks';
import { synthAudioFixture } from './synthAudioFixture';

function preserveMix(t: TestContext) {
  const original = readMusicSettings(musicMix);
  t.after(() => { acceptMusicMix(original); resetMusicMix(); });
}

function advanceMusic(f: ReturnType<typeof synthAudioFixture>, t: TestContext, seconds: number) {
  const until = f.context.currentTime + seconds;
  while (f.context.currentTime + .025 <= until + .000001) {
    f.context.currentTime += .025;
    for (const source of f.context.sources)
      if (!source.disconnected && source.stops.at(-1)! <= f.context.currentTime) source.end();
    t.mock.timers.tick(25);
  }
}

test('music follows normalized venue upgrades and resets for a new venue', () => {
  assert.equal(levelMusicProgress([1, 0, 0], 250), 0);
  assert.equal(levelMusicProgress([250, 250, 250], 250), 1);
  assert.equal(levelMusicProgress([250, 250, 250, 250], 250), 1);
  assert.ok(levelMusicProgress([120, 60, 20], 250) > levelMusicProgress([60, 20, 0], 250));
  assert.equal(levelMusicProgress([1, 0, 0, 0], 250), 0);
  assert.equal(levelMusicProgress([], 250), 0);
  assert.equal(levelMusicProgress([1000, -10], 250), 249 / 499);
});

test('the repeating hook stays recognizable while progress opens the arrangement', () => {
  const sparse = Array.from({ length: musicCycleSteps }, (_, i) => musicStep(i, 0)).flat();
  const full = Array.from({ length: musicCycleSteps }, (_, i) => musicStep(i, 1)).flat();
  assert.deepEqual(new Set(sparse.map(note => note.track)), new Set(['bass', 'melody']));
  assert.deepEqual(new Set(full.map(note => note.track)), new Set(musicTracks));
  assert.deepEqual(full.filter(note => note.track === 'melody'), sparse.filter(note => note.track === 'melody'));
  assert.ok(full.length > sparse.length * 2);
  for (let i = 0; i < musicCycleSteps; i++) {
    assert.deepEqual(musicStep(i + musicCycleSteps, 1), musicStep(i, 1));
    for (const note of musicStep(i, 1)) {
      assert.ok(note.midi >= 30 && note.midi < 120);
      assert.ok(note.beats > 0 && note.beats < 8);
      assert.ok(note.velocity > 0 && note.velocity <= 1);
      assert.ok(Math.abs(note.pan) <= 1 && note.delay >= 0);
    }
  }
});

test('all eight blocks have distinct stable hooks, and the first block restores the original music', () => {
  const leadBar = (bar: number) => Array.from({ length: 16 }, (_, step) =>
    musicStep(bar * 16 + step, 0).filter(note => note.track === 'melody' && note.delay === 0)
      .map(note => ({ step, midi: note.midi, beats: note.beats }))).flat();
  assert.deepEqual(leadBar(0).map(note => [note.step, note.midi]), [[0, 76], [3, 74], [6, 69], [10, 72], [13, 74]]);
  assert.deepEqual(leadBar(7).map(note => note.midi), [76, 74, 69, 72, 69]);
  const echoes = musicStep(0, 0).filter(note => note.track === 'melody');
  assert.deepEqual(echoes.map(note => [note.part, note.beats, note.velocity, note.pan, note.delay]),
    [['pluck', .8, 1, -.18, 0], ['pluck', .65, .24, .3, .75]]);
  assert.equal(musicBlocks.length, 8);
  assert.equal(new Set(musicBlocks.map((_, index) => JSON.stringify(leadBar(index * 8)))).size, 8);
  for (let block = 0; block < 8; block++) {
    for (let bar = 1; bar < 7; bar++) assert.deepEqual(leadBar(block * 8 + bar), leadBar(block * 8));
    const final = leadBar(block * 8 + 7), first = leadBar(block * 8);
    assert.deepEqual(final.slice(0, -1), first.slice(0, -1), 'only the final cadence varies');
    assert.equal(final.at(-1)!.midi, musicBlocks[block].cadence);
  }
});

test('music authoring validates finite volume and tempo at both boundaries', () => {
  assert.deepEqual(readMusicSettings(musicMix), musicMix);
  const original = readMusicSettings(musicMix);
  assert.equal(readMusicSettings({ ...original, gain: 0 }).gain, 0);
  for (const patch of [{ gain: NaN }, { gain: 1.1 }, { startBpm: 59 }, { endBpm: 141 }, { startBpm: 120, endBpm: 80 },
    { order: ['throughline'] }, { order: Array(8).fill('throughline') }, { mutedTracks: {} },
    { mutedTracks: { ...original.mutedTracks, throughline: ['unknown'] } }])
    assert.throws(() => readMusicSettings({ ...original, ...patch }));
  assert.equal(musicTempo(0, original), original.startBpm);
  assert.equal(musicTempo(1, original), original.endBpm);
  assert.equal(musicTempo(.5, original), (original.startBpm + original.endBpm) / 2);
  assert.equal(musicTempo(-1, original), original.startBpm);
  assert.equal(musicTempo(2, original), original.endBpm);
});

test('reordering and per-block track mutes save independently of live edits and revert together', t => {
  preserveMix(t);
  const order = [...musicBlockIds];
  assert.equal(moveMusicBlock(order, 'throughline', -1), false);
  assert.equal(moveMusicBlock(order, 'lantern', -1), true);
  assert.deepEqual(order.slice(0, 3), ['lantern', 'throughline', 'orbit']);
  assert.equal(new Set(order).size, 8);
  const saved = readMusicSettings({ ...musicMix, order, mutedTracks: { ...musicMix.mutedTracks, lantern: ['drums'] } });
  acceptMusicMix(saved);
  saved.order.reverse(); saved.mutedTracks.lantern.push('bass');
  resetMusicMix();
  assert.deepEqual(musicMix.order, order);
  assert.deepEqual(musicMix.mutedTracks.lantern, ['drums']);
  musicMix.order.reverse(); musicMix.mutedTracks.lantern.length = 0;
  resetMusicMix();
  assert.deepEqual(musicMix.order, order);
  assert.deepEqual(musicMix.mutedTracks.lantern, ['drums']);
});

test('gesture unlock, separate volume buses, mute and foreground lifecycle govern the soundtrack', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let musicVolume = 1;
  const f = synthAudioFixture(t, { volume: () => musicVolume, state: () => ({ progress: 1, playing: true }) });
  assert.equal(f.context.sources.length, 0, 'no autoplay before user input');
  window.dispatchEvent(new Event('pointerdown'));
  assert.ok(f.context.sources.length > 0);
  const musicOutput = f.musicOutput!;
  assert.equal(musicOutput.destination, f.masterInput, 'music bypasses SFX volume through the shared master');
  assert.equal(musicOutput.gain.events.at(-1)!.value, musicMix.gain);
  f.mute(0);
  assert.equal(musicOutput.gain.events.at(-1)!.value, musicMix.gain);
  musicVolume = 0; f.sound.refreshVolume();
  assert.equal(musicOutput.gain.events.at(-1)!.value, 0);
  const before = f.context.sources.length;
  f.context.currentTime = 1; t.mock.timers.tick(25);
  assert.equal(f.context.sources.length, before);
  musicVolume = 1; f.sound.refreshVolume();
  assert.ok(f.context.sources.length > before);
  f.sound.setActive(false);
  const stopped = f.context.sources.length;
  t.mock.timers.tick(10000);
  assert.equal(f.context.sources.length, stopped);
  assert.ok(f.context.sources.every(source => source.stops.at(-1)! <= f.context.currentTime + .05));
  f.sound.setActive(true);
  assert.ok(f.context.sources.length > stopped, 'a previously unlocked foreground can resume');
  f.lifetime.abort();
  assert.equal(musicOutput.disconnected, true);
  assert.equal(f.context.closed, true);
});

test('audio-clock scheduling stays bounded through full phrases and skips a stalled clock', async t => {
  preserveMix(t);
  musicMix.startBpm = musicMix.endBpm = 100;
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const f = synthAudioFixture(t, { volume: () => 1, state: () => ({ progress: 1, playing: true }) });
  await f.sound.master.ready;
  window.dispatchEvent(new Event('pointerdown'));
  let peakVoices = 0;
  const duration = musicCycleSteps * 60 / 100 / 4 + .2;
  for (let tick = 1; tick <= Math.ceil(duration / .025); tick++) {
    f.context.currentTime = tick * .025;
    for (const source of f.context.sources)
      if (!source.disconnected && source.stops.at(-1)! <= f.context.currentTime) source.end();
    t.mock.timers.tick(25);
    peakVoices = Math.max(peakVoices, f.context.sources.filter(source => !source.disconnected).length);
  }
  assert.ok(peakVoices < 32, 'the complete score fits the music voice budget without losing notes');
  assert.ok(f.context.sources.length > 1000, 'exercise the whole extended form and its loop boundary');
  for (let block = 0; block <= 8; block++) {
    const score = musicBlocks[block % 8], [step, midi] = score.melody[0];
    const start = .03 + (block * musicBlockSteps + step + (step % 2 ? .1 : 0)) * .15;
    const lead = f.context.sources.find(source => Math.abs(source.startTime! - start) < .00001
      && source.frequency.events[0].value === 440 * 2 ** ((midi - 69) / 12));
    assert.ok(lead, 'the transport reaches block ' + score.id);
  }
  for (const source of f.context.sources) {
    assert.ok(source.frequency.events.every(event => event.value > 0 && Number.isFinite(event.value)));
    assert.equal(source.level!.gain.events[0].value, 0);
    assert.equal(source.level!.gain.events.at(-1)!.value, 0);
  }
  f.endVoices();
  const before = f.context.sources.length;
  f.context.currentTime += 60; t.mock.timers.tick(25);
  assert.ok(f.context.sources.length - before <= 10, 'never catch up sixty seconds of missed music');
  assert.ok(f.context.sources.slice(before).every(source => source.startTime! >= f.context.currentTime));
  for (let i = 0; i < 16; i++) assert.equal(f.sound.play('button'), true, 'music does not consume SFX polyphony');
});

test('preview overrides progress without touching gameplay; closing, suppression and background stop it', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const state = { progress: 0, playing: false, interrupted: false };
  const f = synthAudioFixture(t, { volume: () => 1, state: () => state });
  window.dispatchEvent(new Event('pointerdown'));
  assert.equal(f.context.sources.length, 0);
  f.sound.musicPreview(1);
  assert.ok(f.context.sources.length >= 7, 'full preview can play while an offline report blocks the level');
  assert.deepEqual(state, { progress: 0, playing: false, interrupted: false });
  state.interrupted = true; f.sound.refreshVolume();
  assert.equal(f.musicOutput!.gain.events.at(-1)!.value, 0, 'an ad interrupts even an explicit preview');
  state.interrupted = false; f.sound.refreshVolume();
  f.sound.musicSuppressed(true);
  assert.equal(f.musicOutput!.gain.events.at(-1)!.value, 0);
  f.sound.musicSuppressed(false);
  const before = f.context.sources.length;
  f.sound.musicPreview();
  f.context.currentTime = 1; t.mock.timers.tick(25);
  assert.equal(f.context.sources.length, before);
  state.playing = true; f.sound.refreshVolume();
  assert.ok(f.context.sources.length > before);
  f.document.hidden = true;
  const hidden = f.context.sources.length;
  t.mock.timers.tick(25);
  assert.equal(f.musicOutput!.gain.events.at(-1)!.value, 0);
  f.context.currentTime = 10; t.mock.timers.tick(25);
  assert.equal(f.context.sources.length, hidden);
});

test('tempo accelerates smoothly with progress without restarting the current melody block', t => {
  preserveMix(t);
  musicMix.startBpm = 84; musicMix.endBpm = 112;
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const state = { progress: 0, playing: true };
  const f = synthAudioFixture(t, { volume: () => 1, state: () => state });
  window.dispatchEvent(new Event('pointerdown'));
  advanceMusic(f, t, 4);
  state.progress = 1;
  advanceMusic(f, t, 11);
  const downbeats = f.context.sources.filter(source => source.type === 'triangle'
    && source.frequency.events[0].value === 440 * 2 ** ((76 - 69) / 12)
    && source.level!.gain.events.some(event => event.kind === 'linear' && event.value === .05)).map(source => source.startTime!);
  const gaps = downbeats.slice(1).map((time, i) => time - downbeats[i]);
  assert.ok(gaps.length >= 5);
  assert.ok(Math.abs(gaps[0] - 4 * 60 / 84) < .00001, 'new level begins at the slow endpoint');
  assert.ok(gaps.at(-1)! < gaps[0] * .88, 'late bars run faster as progress grows');
  assert.ok(gaps.every((gap, i) => i === 0 || Math.abs(gap - gaps[i - 1]) < .4), 'no abrupt tempo jump or phrase restart');
});

test('multitrack audition loops a chosen block, isolates buses, applies saved mutes and uses new patches', t => {
  preserveMix(t);
  musicMix.startBpm = musicMix.endBpm = 100;
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const f = synthAudioFixture(t, { volume: () => 1, state: () => ({ progress: 1, playing: false }) });
  window.dispatchEvent(new Event('pointerdown'));
  f.sound.musicPreview(1, { block: 'orbit', solo: 'melody' });
  const buses = f.musicBuses;
  assert.ok(buses.slice(1).every(bus => bus.gain.events.at(-1)!.value === 0));
  advanceMusic(f, t, 20);
  assert.ok(f.context.sources.length > 80);
  assert.ok(f.context.sources.every(source => source.type === 'custom'), 'only the glass melody is auditioned');
  assert.ok(f.context.sources.some(source => Math.abs(source.startTime! - 19.23) < .00001), 'the same eight-bar block loops');
  f.sound.musicPreview(1, { block: 'orbit', solo: 'bass' });
  assert.equal(buses[0].gain.events.at(-1)!.value, 0);
  assert.equal(buses[1].gain.events.at(-1)!.value, 1);
  musicMix.mutedTracks.orbit.push('drums');
  f.sound.musicPreview(1, { block: 'orbit' });
  assert.equal(buses[3].gain.events.at(-1)!.value, 0);
  const before = f.context.sources.length;
  f.sound.musicPreview(1, { block: 'lantern', solo: 'melody' });
  assert.ok(f.context.sources.slice(before).every(source => source.type === 'sine'));
  assert.ok(f.context.sources.slice(before).some(source => source.frequency.events[0].value === 440 * 2 ** ((72 - 69) / 12)));
  f.sound.musicPreview();
  assert.equal(f.musicOutput!.gain.events.at(-1)!.value, 0);
});

test('the live song follows the edited block order and restores all tracks after solo', t => {
  preserveMix(t);
  moveMusicBlock(musicMix.order, 'orbit', -1); moveMusicBlock(musicMix.order, 'orbit', -1);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const f = synthAudioFixture(t, { volume: () => 1, state: () => ({ progress: 1, playing: true }) });
  window.dispatchEvent(new Event('pointerdown'));
  assert.ok(f.context.sources.some(source => source.type === 'custom'), 'the moved glass block now starts the song');
  f.sound.musicPreview(1, { block: 'orbit', solo: 'melody' });
  f.sound.musicPreview();
  assert.ok(f.musicBuses.slice(1).every(bus => bus.gain.events.at(-1)!.value === 1), 'solo never persists into gameplay');
});
