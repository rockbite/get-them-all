import assert from 'node:assert/strict';
import test from 'node:test';
import { cueMix, resetCueMix } from '../../src/audio/CueMix';
import { WorldAudioPerspective } from '../../src/audio/WorldAudioPerspective';
import { wheelViewHeight } from '../../src/game/gate/WheelFraming';
import { synthAudioFixture } from './synthAudioFixture';

function camera(zoom: number, aspect = 1) {
  const height = wheelViewHeight(aspect, 1, 0);
  return { top: height / 2, bottom: -height / 2, left: -height * aspect / 2, right: height * aspect / 2, zoom };
}
function reaches(start: unknown, target: unknown) {
  let node = start;
  for (let i = 0; node && i < 10; i++) {
    if (node === target) return true;
    node = (node as { destination?: unknown }).destination;
  }
  return false;
}

test('orthographic perspective is smooth, bounded, monotonic and independent of viewport aspect', t => {
  const f = synthAudioFixture(t), output = f.context.createGain();
  const bus = new WorldAudioPerspective(f.context as unknown as AudioContext, output as unknown as GainNode);
  t.after(() => bus.destroy());
  bus.update(camera(.25));
  const input = bus.input, filter = f.context.filters[0];
  assert.ok(input.gain.value > .35 && input.gain.value < .5, 'distant world retains an audible floor');
  let previous = input.gain.value;
  const level = f.context.gains.at(-1)!;
  for (const zoom of [.5, 1, 2, 4, 5]) {
    f.context.currentTime += .1;
    bus.update(camera(zoom));
    const gain = level.gain.events.at(-1)!.value;
    assert.ok(gain >= previous && gain < 1.42);
    assert.equal(level.gain.events.at(-1)!.kind, 'target', 'zoom uses a smoothed ramp rather than a gain step');
    previous = gain;
  }
  assert.ok(previous > 1, 'close views make the door louder than its reference level');
  bus.update(camera(.25));
  const farCutoff = filter.frequency.events.at(-1)!.value;
  bus.update(camera(1));
  assert.ok(filter.frequency.events.at(-1)!.value > farCutoff, 'distance gently removes high frequencies');
  assert.equal(level.gain.events.at(-1)!.value, 1);
  const scheduled = level.gain.events.length;
  bus.update(camera(1, .5)); bus.update(camera(1, 2));
  assert.equal(level.gain.events.length, scheduled, 'orientation alone does not change the listening distance');
  const gains = f.context.gains.length, filters = f.context.filters.length;
  for (let i = 0; i < 600; i++) bus.update(camera(.5 + i / 300));
  assert.equal(f.context.gains.length, gains);
  assert.equal(f.context.filters.length, filters);
  bus.destroy();
  assert.equal(level.disconnected, true); assert.equal(filter.disconnected, true);
});

test('door, crowd, balloon and wheel share world perspective while UI and all auditions bypass it', async t => {
  const f = synthAudioFixture(t);
  t.mock.method(Math, 'random', () => 0);
  f.sound.updateWorldPerspective(camera(.25));
  assert.equal(f.context.filters.length, 0, 'no graph is allocated before a world sound is needed');
  await f.sound.previewCue('button'); f.endVoices();
  const master = f.context.gains[0];
  assert.equal(f.context.sources.at(-1)!.level!.destination, master);
  f.sound.updateRotation(4, true);
  const filter = f.context.filters.find(filter => filter.type === 'lowpass')!;
  const world = f.context.gains.find(gain => gain.destination === filter)!;
  assert.ok(world); assert.equal(filter.destination, master);
  assert.ok(reaches(f.context.sources.at(-1)!.level, world), 'door rotation reaches the world bus');
  assert.equal(f.sound.voice('grunt'), true);
  assert.ok(reaches(f.context.sources.at(-1)!.level, world), 'crowd voices reach the world bus');
  const fanAt = f.context.sources.length;
  const buffersBeforeFan = f.context.bufferSources.length;
  f.sound.updateBalloonFans(1, 1, 0);
  assert.equal(f.context.sources.length, fanAt, 'balloon motors are muted by default');
  assert.equal(f.context.bufferSources.length, buffersBeforeFan, 'balloon fan noise is muted by default');
  cueMix.balloonFan.gain = 1;
  t.after(resetCueMix);
  f.sound.updateBalloonFans(1, 1, 0);
  assert.ok(reaches(f.context.sources[fanAt].level, world), 'balloon fans reach the world bus');
  assert.equal(f.sound.wheel(.5, false), true);
  assert.ok(reaches(f.context.sources.at(-1)!.level, world), 'manual door ticks reach the world bus');
  assert.equal(f.sound.play('coins'), true);
  assert.equal(f.context.sources.at(-1)!.level!.destination, master, 'reward collections stay at a consistent level');
  const preview = new AbortController();
  t.after(() => preview.abort());
  assert.equal(await f.sound.previewRotation(.5, preview.signal), true);
  assert.equal(reaches(f.context.sources.at(-1)!.level, world), false);
  assert.ok(reaches(f.context.sources.at(-1)!.level, master));
  const previewFanAt = f.context.sources.length;
  assert.equal(await f.sound.previewFans(preview.signal), true);
  assert.equal(reaches(f.context.sources[previewFanAt].level, world), false);
  assert.ok(reaches(f.context.sources[previewFanAt].level, master));
  assert.equal(await f.sound.previewVoice('grunt'), true);
  assert.equal(reaches(f.context.sources.at(-1)!.level, world), false);
  assert.ok(reaches(f.context.sources.at(-1)!.level, master));
  assert.equal(await f.sound.previewWheel(.5, false), true);
  assert.equal(f.context.sources.at(-1)!.level!.destination, master);
  f.lifetime.abort(); f.endVoices();
  assert.equal(filter.disconnected, true); assert.equal(world.disconnected, true);
});

test('camera movement changes neither music output nor the player sound-volume setting', async t => {
  const f = synthAudioFixture(t, { volume: () => 1, state: () => ({ playing: true, progress: 0 }) });
  await f.sound.previewCue('button');
  const master = f.context.gains[0], music = f.musicOutput!;
  const musicEvents = music.gain.events.length;
  f.sound.updateWorldPerspective(camera(.25)); f.sound.updateRotation(4, true);
  f.sound.updateWorldPerspective(camera(5));
  assert.equal(master.gain.value, 1);
  assert.equal(music.destination, f.masterInput);
  assert.equal(music.gain.events.length, musicEvents);
  f.mute(0);
  f.sound.updateWorldPerspective(camera(1));
  assert.equal(master.gain.value, 0, 'zoom cannot unmute world sounds');
});
