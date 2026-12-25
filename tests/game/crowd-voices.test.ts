import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { OrthographicCamera, Vector3 } from 'three/webgpu';
import { voiceMix, acceptVoiceMix, resetVoiceMix } from '../../src/audio/VoiceMix';
import { readVoiceMix, voiceIds } from '../../src/audio/VoiceSettings';
import { attachCrowdVoiceEvents } from '../../src/audio/CrowdVoiceEvents';
import { DoorTraffic, Walker } from '../../src/game/crowd/DoorTraffic';
import { Visitor } from '../../src/game/arrivals/Visitors';
import { synthAudioFixture } from './synthAudioFixture';
import { newDrawnVoice, readVoiceLibrary } from '../../src/audio/VoiceDrawing';
import { acceptVoiceLibrary, resetVoiceLibrary, voiceLibrary } from '../../src/audio/VoiceLibrary';

function preserveMix(t: TestContext) {
  const original = readVoiceMix(voiceMix);
  const library = readVoiceLibrary(voiceLibrary);
  voiceLibrary.voices = [newDrawnVoice(1)];
  t.after(() => { acceptVoiceMix(original); resetVoiceMix(); acceptVoiceLibrary(library); resetVoiceLibrary(); });
}

test('voice tuning validates both complete presets and preserves an independent revert baseline', t => {
  preserveMix(t);
  const original = readVoiceMix(voiceMix);
  for (const patch of [{ pitchHz: 0 }, { gain: NaN }, { chance: 2 }, { durationMs: 801 }, { intervalMs: 0 }])
    assert.throws(() => readVoiceMix({ ...original, cheer: { ...original.cheer, ...patch } }));
  assert.throws(() => readVoiceMix({ cheer: original.cheer }));
  const saved = readVoiceMix(original); saved.cheer.pitchHz = 300;
  acceptVoiceMix(saved); saved.cheer.pitchHz = 500;
  resetVoiceMix(); assert.equal(voiceMix.cheer.pitchHz, 300);
  voiceMix.cheer.pitchHz = 400; resetVoiceMix(); assert.equal(voiceMix.cheer.pitchHz, 300);
});

test('cheers and grunts use finite glottal voices, moving formants and click-free envelopes without assets', async t => {
  preserveMix(t);
  const f = synthAudioFixture(t);
  for (const id of voiceIds) {
    const count = f.context.sources.length, filters = f.context.filters.length, gains = f.context.gains.length;
    assert.equal(await f.sound.previewVoice(id), true);
    const source = f.context.sources[count];
    assert.equal(source.type, 'custom');
    assert.equal(f.context.sources.length - count, 1);
    assert.equal(f.context.filters.length - filters, 3);
    assert.ok(source.stops[0]! > source.startTime! && source.stops[0]! < .95);
    assert.ok(source.frequency.events.every(event => event.value > 0 && Number.isFinite(event.value)));
    const envelope = f.context.gains[gains];
    assert.equal(envelope.gain.events[0].value, 0);
    assert.equal(envelope.gain.events.at(-1)!.value, 0);
    assert.ok(f.context.filters.slice(filters).every(filter => filter.frequency.events.length >= 2));
    source.end();
    assert.ok(f.context.filters.slice(filters).every(filter => filter.disconnected));
    assert.equal(envelope.disconnected, true);
  }
});

test('grunt pitch and duration variants stay bounded, and zero variation yields a repeatable patch', async t => {
  preserveMix(t);
  const f = synthAudioFixture(t), pitches: number[] = [], durations: number[] = [];
  let random = .13;
  t.mock.method(Math, 'random', () => random);
  for (const value of [.1, .9]) {
    random = value;
    const before = f.context.sources.length;
    assert.equal(await f.sound.previewVoice('grunt'), true);
    const voice = f.context.sources[before];
    pitches.push(voice.frequency.events[0].value); durations.push(voice.stops[0]!);
    f.endVoices();
  }
  assert.notEqual(pitches[0], pitches[1]); assert.notEqual(durations[0], durations[1]);
  assert.ok(pitches.every(pitch => Math.abs(12 * Math.log2(pitch / voiceMix.grunt.pitchHz)) <= voiceMix.grunt.variation));
  voiceMix.grunt.variation = voiceMix.grunt.roughness = 0;
  for (const value of [.1, .9]) {
    random = value;
    await f.sound.previewVoice('grunt');
    assert.equal(f.context.sources.at(-1)!.frequency.events[0].value, voiceMix.grunt.pitchHz);
    f.endVoices();
  }
});

test('gameplay respects chance, the exposed minimum gap, mute and audition suppression', async t => {
  preserveMix(t);
  voiceMix.cheer.intervalMs = 80;
  const f = synthAudioFixture(t);
  await f.sound.previewCue('button'); f.endVoices();
  voiceMix.cheer.chance = 0;
  assert.equal(f.sound.voice('cheer'), false);
  assert.equal(await f.sound.previewVoice('cheer'), true, 'audition bypasses chance'); f.endVoices();
  voiceMix.cheer.chance = 1; f.context.currentTime = 1;
  assert.equal(f.sound.voice('cheer'), true); f.endVoices();
  f.context.currentTime = 1.04;
  assert.equal(f.sound.voice('cheer'), false);
  assert.equal(await f.sound.previewVoice('cheer'), true, 'audition bypasses the minimum gap'); f.endVoices();
  f.sound.voicesSuppressed(true);
  assert.equal(f.sound.voice('cheer'), false);
  assert.equal(await f.sound.previewVoice('grunt'), true, 'the voice editor can audition while gameplay speech is suppressed'); f.endVoices();
  f.sound.voicesSuppressed(false);
  f.mute(0); assert.equal(await f.sound.previewVoice('cheer'), false);
  f.mute(1); voiceMix.cheer.gain = 0;
  assert.equal(await f.sound.previewVoice('cheer'), false);
  f.document.hidden = true;
  assert.equal(await f.sound.previewVoice('grunt'), false);
});

test('closing a preview or backgrounding stops voices and cannot play a voice after delayed resume', async t => {
  preserveMix(t);
  const f = synthAudioFixture(t), preview = new AbortController();
  await f.sound.previewVoice('cheer', preview.signal);
  const source = f.context.sources.at(-1)!;
  preview.abort(); assert.ok(source.stops.at(-1)! <= .03); f.endVoices();
  await f.sound.previewVoice('grunt');
  const grunt = f.context.sources.at(-1)!;
  f.sound.setActive(false); assert.ok(grunt.stops.at(-1)! <= .03); f.endVoices();
  f.sound.setActive(true);
  let resume!: () => void;
  t.mock.method(f.context, 'resume', () => new Promise<void>(resolve => { resume = resolve; }));
  const late = new AbortController(), before = f.context.sources.length;
  const pending = f.sound.previewVoice('cheer', late.signal);
  late.abort(); resume();
  assert.equal(await pending, false);
  assert.equal(f.context.sources.length, before);
});

test('walking exits stay silent, flings use a designed voice, and their first floor impact grunts', async t => {
  preserveMix(t);
  voiceMix.cheer.chance = voiceMix.grunt.chance = 1;
  voiceMix.cheer.intervalMs = voiceMix.grunt.intervalMs = 80;
  voiceMix.grunt.variation = 0;
  voiceLibrary.voices[0].roughness = voiceLibrary.voices[0].randomizer = 0;
  t.mock.method(Math, 'random', () => .5);
  const f = synthAudioFixture(t);
  await f.sound.previewCue('button'); f.endVoices();
  const traffic = new DoorTraffic(), camera = new OrthographicCamera(-10, 10, 10, -10, .1, 100);
  camera.position.set(0, 20, 0); camera.lookAt(0, 0, 0); camera.updateMatrixWorld();
  const lifetime = new AbortController(), point = new Vector3();
  let allowed = true, previous = 0, landings = 0;
  const previousExit = () => { ++previous; };
  const previousLanding = () => { ++landings; };
  traffic.onExit = previousExit;
  traffic.onLanding = previousLanding;
  attachCrowdVoiceEvents(traffic, position => {
    point.set(position.x, .65, position.z).project(camera);
    return Math.abs(point.x) <= 1.1 && Math.abs(point.y) <= 1.1 ? point.x * .5 : undefined;
  }, lifetime.signal, () => allowed);
  const before = f.context.sources.length;
  traffic.onExit!({ x: 0, z: 0 }, Visitor.Walker, false);
  assert.equal(f.context.sources.length, before, 'ordinary walking has no crowd voice');
  traffic.onExit!({ x: 100, z: 0 }, Visitor.Walker, true);
  traffic.onExit!({ x: 0, z: 0 }, Visitor.Robot, true);
  allowed = false; traffic.onExit!({ x: 0, z: 0 }, Visitor.Walker, true);
  assert.equal(f.context.sources.length, before);
  const person = new Walker(0, 1);
  allowed = true; traffic.onExit!(person, Visitor.Walker, true);
  assert.equal(f.context.sources.length, before + 1);
  assert.equal(f.context.sources.at(-1)!.frequency.events[0].value, 425, 'the drawn voice plays at takeoff');
  f.context.currentTime = .8; f.endVoices(); traffic.onLanding!(person);
  assert.equal(f.context.sources.length, before + 2);
  assert.equal(f.context.sources.at(-1)!.frequency.events[0].value, voiceMix.grunt.pitchHz,
    'the matching impact grunt follows independently of the takeoff');
  traffic.onLanding!(person);
  assert.equal(f.context.sources.length, before + 2, 'bounces cannot add grunts');
  const next = new Walker(0, 1);
  f.context.currentTime = 1; traffic.onExit!(next, Visitor.Walker, true);
  f.context.currentTime = 2; traffic.onLanding!(next);
  assert.equal(f.context.sources.length, before + 4, 'the next flight is not blocked by a shared pause');
  f.endVoices();
  f.context.currentTime = 25;
  const offscreen = new Walker(0, 1); traffic.onExit!(offscreen, Visitor.Walker, true);
  assert.equal(f.context.sources.length, before + 5);
  offscreen.x = 100; f.context.currentTime = 26; traffic.onLanding!(offscreen);
  offscreen.x = 0; traffic.onLanding!(offscreen);
  assert.equal(f.context.sources.length, before + 5, 'offscreen impacts do not queue a later grunt');
  assert.ok(previous > 0 && landings > 0, 'both previous physical event handlers remain chained');
  lifetime.abort();
  assert.equal(traffic.onExit, previousExit); assert.equal(traffic.onLanding, previousLanding);
});

test('takeoff and impact roll their 80 percent chances independently for each person', async t => {
  preserveMix(t);
  voiceMix.cheer.chance = voiceMix.grunt.chance = .8;
  const f = synthAudioFixture(t), traffic = new DoorTraffic();
  await f.sound.previewCue('button'); f.endVoices();
  let random = .9;
  t.mock.method(Math, 'random', () => random);
  const stop = attachCrowdVoiceEvents(traffic, () => 0); t.after(stop);
  const before = f.context.sources.length, first = new Walker(0, 1);
  traffic.onExit!(first, Visitor.Walker, true);
  assert.equal(f.context.sources.length, before, 'the takeoff voice loses its chance roll');
  random = .79; f.context.currentTime = .8; traffic.onLanding!(first);
  assert.equal(f.context.sources.length, before + 1, 'the impact still gets its own chance'); f.endVoices();
  f.context.currentTime = 25;
  const second = new Walker(0, 1); traffic.onExit!(second, Visitor.Walker, true);
  assert.equal(f.context.sources.length, before + 2, 'the next takeoff wins its chance');
  random = .9; f.context.currentTime = 25.8; traffic.onLanding!(second);
  assert.equal(f.context.sources.length, before + 2, 'the impact can lose independently');
});

test('chance one and an 80 ms gap play dense tosses and impacts without a hidden voice cap or idle pause', async t => {
  preserveMix(t);
  for (const id of voiceIds) { voiceMix[id].chance = 1; voiceMix[id].intervalMs = 80; }
  t.mock.method(Math, 'random', () => .5);
  const f = synthAudioFixture(t), traffic = new DoorTraffic();
  await f.sound.previewCue('button'); f.endVoices();
  const stop = attachCrowdVoiceEvents(traffic, () => 0); t.after(stop);
  const before = f.context.sources.length, people = Array.from({ length: 8 }, () => new Walker(0, 1));
  for (let i = 0; i < people.length; i++) {
    f.context.currentTime = i * .081;
    traffic.onExit!(people[i], Visitor.Walker, true);
    assert.equal(f.context.sources.length, before + i + 1, 'every toss outside the slider gap plays');
  }
  for (let i = 0; i < people.length; i++) {
    f.context.currentTime = .7 + i * .081;
    traffic.onLanding!(people[i]);
    assert.equal(f.context.sources.length, before + people.length + i + 1, 'every first impact gets its own gap check');
    traffic.onLanding!(people[i]);
  }
  assert.ok(f.context.sources.slice(before).every(source => source.stops.length === 1), 'overlaps do not cut previous voices');
  f.endVoices();
  for (const now of [25, 26, 27]) {
    f.context.currentTime = now;
    const person = new Walker(0, 1), count = f.context.sources.length;
    traffic.onExit!(person, Visitor.Walker, true); traffic.onLanding!(person);
    assert.equal(f.context.sources.length, count + 2, 'inactivity adds no extra pause and the two types have independent gaps');
    f.endVoices();
  }
});

test('changing the minimum-gap sliders applies directly and auditions do not consume gameplay gaps', async t => {
  preserveMix(t);
  for (const id of voiceIds) voiceMix[id].chance = 1;
  voiceMix.cheer.intervalMs = 500; voiceMix.grunt.intervalMs = 1000;
  const f = synthAudioFixture(t);
  await f.sound.previewCue('button'); f.endVoices();
  assert.equal(f.sound.voice('cheer'), true); assert.equal(f.sound.voice('grunt'), true);
  f.context.currentTime = .499; assert.equal(f.sound.voice('cheer'), false);
  f.context.currentTime = .5; assert.equal(f.sound.voice('cheer'), true);
  f.context.currentTime = .999; assert.equal(f.sound.voice('grunt'), false);
  f.context.currentTime = 1; assert.equal(f.sound.voice('grunt'), true);
  voiceMix.cheer.intervalMs = voiceMix.grunt.intervalMs = 80;
  f.context.currentTime = 1.05;
  assert.equal(await f.sound.previewVoice('grunt'), true, 'audition bypasses the gap');
  f.context.currentTime = 1.081;
  assert.equal(f.sound.voice('grunt'), true, 'audition did not move the last gameplay time');
  assert.equal(f.sound.voice('cheer'), true, 'changed sliders need no other pacing reset');
});

test('a missed or gap-limited takeoff does not suppress its landing grunt or reserve a hidden pause', async t => {
  preserveMix(t);
  for (const id of voiceIds) { voiceMix[id].chance = 1; voiceMix[id].intervalMs = 80; }
  const f = synthAudioFixture(t), traffic = new DoorTraffic();
  await f.sound.previewCue('button'); f.endVoices();
  const stop = attachCrowdVoiceEvents(traffic, () => 0); t.after(stop);
  voiceMix.cheer.chance = 0;
  const before = f.context.sources.length, missed = new Walker(0, 1);
  traffic.onExit!(missed, Visitor.Walker, true); traffic.onLanding!(missed);
  assert.equal(f.context.sources.length, before + 1, 'a silent takeoff still allows the first-impact grunt');
  voiceMix.cheer.chance = 1;
  const first = new Walker(0, 1); traffic.onExit!(first, Visitor.Walker, true);
  assert.equal(f.context.sources.length, before + 2, 'failed chance did not consume the takeoff gap');
  f.context.currentTime = .04;
  const limited = new Walker(0, 1); traffic.onExit!(limited, Visitor.Walker, true);
  assert.equal(f.context.sources.length, before + 2, 'a toss within 80 ms is still limited by the slider');
  f.context.currentTime = .081; traffic.onLanding!(limited);
  assert.equal(f.context.sources.length, before + 3, 'gap-limited takeoff did not exclude its landing');
});

test('an 80 percent voice chance admits rolls below .8 and rejects rolls at or above it for both types', async t => {
  preserveMix(t);
  const f = synthAudioFixture(t);
  await f.sound.previewCue('button'); f.endVoices();
  let random = .5;
  t.mock.method(Math, 'random', () => random);
  for (const id of voiceIds) {
    voiceMix[id].chance = .8;
    for (const [roll, expected] of [[.79, true], [.8, false], [.99, false], [.1, true]] as const) {
      random = roll; f.context.currentTime += 25;
      assert.equal(f.sound.voice(id), expected, id + ' probability boundary');
      f.endVoices();
    }
  }
});
