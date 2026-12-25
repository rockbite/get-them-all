import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { Group, OrthographicCamera, Scene } from 'three/webgpu';
import { acceptVehicleMix, resetVehicleMix, vehicleMix } from '../../src/audio/VehicleMix';
import { readVehicleMix, vehicleKinds } from '../../src/audio/VehicleSettings';
import { registerVehicleAudio } from '../../src/audio/VehicleAudioSources';
import { VehicleSynth } from '../../src/audio/VehicleSynth';
import { TransportStop } from '../../src/game/stations/TransportStop';
import { synthAudioFixture } from './synthAudioFixture';

function preserve(t: TestContext) {
  const saved = readVehicleMix(vehicleMix);
  t.after(() => { acceptVehicleMix(saved); resetVehicleMix(); });
  for (const kind of vehicleKinds) Object.assign(vehicleMix[kind], { gain: .009, doorGain: .012, pitchHz: 100, speedPitch: 12 });
}
class TestStop extends TransportStop {
  constructor(root: Group) { super(0, -10, 1); root.add(this.motionObject); this.show(true); }
  protected setBoarding(_open: number) {}
}

test('vehicle presets validate every family and preserve an independent revert baseline', t => {
  preserve(t);
  const snapshot = readVehicleMix(vehicleMix);
  assert.throws(() => readVehicleMix({}));
  for (const patch of [{ gain: NaN }, { noiseMix: 2 }, { pitchHz: 0 }, { fullSpeed: 0 }, { modulationDepth: -1 }])
    assert.throws(() => readVehicleMix({ ...snapshot, bus: { ...snapshot.bus, ...patch } }));
  snapshot.bus.gain = .02; acceptVehicleMix(snapshot); snapshot.bus.gain = .03;
  resetVehicleMix(); assert.equal(vehicleMix.bus.gain, .02);
  vehicleMix.bus.pitchHz = 200; resetVehicleMix(); assert.equal(vehicleMix.bus.pitchHz, snapshot.bus.pitchHz);
});

test('engine speed, blend and flutter remain live on retained sources; envelopes fade to zero before cleanup', t => {
  preserve(t);
  const f = synthAudioFixture(t), output = f.context.createGain();
  const buffer = f.context.createBuffer(1, f.context.sampleRate, f.context.sampleRate);
  const synth = new VehicleSynth(f.context as unknown as AudioContext, output as unknown as AudioNode, 'bus', () => buffer as unknown as AudioBuffer);
  t.after(() => synth.stop());
  const gainsAt = f.context.gains.length;
  synth.update(vehicleMix.bus.fullSpeed / 2, 1, 1, -.5);
  assert.equal(f.context.sources.length, 3); assert.equal(f.context.bufferSources.length, 2);
  const [tone, overtone, pulse] = f.context.sources;
  const pitch = tone.frequency.events.at(-1)!.value;
  const engine = f.context.gains[gainsAt + 5], doors = f.context.gains[gainsAt + 6];
  assert.equal(engine.gain.value, 0); assert.equal(doors.gain.value, 0, 'both noise layers begin silent');
  vehicleMix.bus.noiseMix = .8; vehicleMix.bus.modulationDepth = .9; vehicleMix.bus.modulationHz = 20;
  for (let i = 0; i < 120; i++) { f.context.currentTime += 1 / 60; synth.update(vehicleMix.bus.fullSpeed, 1, 0, .5); }
  assert.equal(f.context.sources.length, 3); assert.equal(f.context.bufferSources.length, 2, 'steady movement does not rebuild audio graphs');
  assert.ok(tone.frequency.events.at(-1)!.value > pitch);
  assert.ok(overtone.frequency.events.every(event => Number.isFinite(event.value)));
  assert.equal(pulse.frequency.events.at(-1)!.value, 20);
  assert.equal(f.context.gains[gainsAt + 4].gain.events.at(-1)!.value, .45);
  assert.equal(doors.gain.events.at(-1)!.value, 0, 'stationary doors stop their air noise');
  synth.stop();
  for (const gain of [engine.gain, doors.gain]) {
    assert.equal(gain.events.at(-1)!.value, 0);
    assert.ok(gain.events.at(-1)!.time < tone.stops.at(-1)!);
    assert.ok(gain.events.some(event => event.kind === 'hold'), 'cancellation preserves the current level');
  }
  tone.end();
  assert.ok(f.context.sources.every(source => source.disconnected));
  assert.ok(f.context.bufferSources.every(source => source.disconnected));
});

test('real transport phases drive engine motion and one latch per door movement, then release on removal', async t => {
  preserve(t);
  const f = synthAudioFixture(t), scene = new Scene(), root = new Group(), stop = new TestStop(root);
  scene.add(root);
  const unregister = registerVehicleAudio(root, new Map([[0, stop]]), [{ type: 'bus' }]); t.after(unregister);
  const camera = new OrthographicCamera(-12, 12, 12, -12, .1, 100);
  camera.position.set(0, 20, 0); camera.lookAt(0, 0, 0); camera.updateMatrixWorld();
  f.sound.updateVehicles(camera, .02, true); assert.equal(f.context.sources.length, 0, 'input must unlock audio first');
  await f.sound.previewCue('button'); f.endVoices();
  const before = f.context.sources.length;
  const step = () => { stop.tick(.02, 4, 4); f.context.currentTime += .02; f.sound.updateVehicles(camera, .02, true); };
  for (let i = 0; i < 150 && stop.phase !== 'unloading'; i++) step();
  assert.equal(stop.phase, 'unloading'); assert.equal(stop.boarding, 1);
  assert.equal(f.context.sources.length, before + 4, 'one retained motor and one opening latch');
  const motor = f.context.sources[before];
  assert.ok(new Set(motor.frequency.events.map(event => event.value)).size > 5, 'pitch follows the actual eased travel');
  f.sound.updateVehicles(camera, .02, true);
  assert.equal(f.context.sources.length, before + 4, 'a repeated frame does not replay a door latch');
  for (let i = 0; i < 150 && stop.phase !== 'departing'; i++) step();
  assert.equal(stop.boarding, 0); assert.equal(f.context.sources.length, before + 5, 'closing adds one separate latch');
  root.position.x = 100; f.sound.updateVehicles(camera, .02, true);
  assert.ok(motor.stops.length, 'offscreen transports fade away');
  f.endVoices();
  root.position.x = 0; f.sound.updateVehicles(camera, .02, true);
  const returned = f.context.sources.at(-3)!;
  unregister(); f.sound.updateVehicles(camera, .02, true);
  assert.ok(returned.stops.length, 'disposing a venue releases its motors');
  f.endVoices();
});

test('all vehicle families audition complete loops using one procedural noise buffer and stop on abort', async t => {
  preserve(t);
  t.mock.timers.enable({ apis: ['setInterval'] });
  const f = synthAudioFixture(t);
  for (const kind of vehicleKinds) {
    const session = new AbortController(), before = f.context.sources.length;
    assert.equal(await f.sound.previewVehicle(kind, session.signal), true);
    for (let i = 0; i < 110; i++) { f.context.currentTime += .05; t.mock.timers.tick(50); }
    const sources = f.context.sources.slice(before);
    assert.equal(sources.length, 5, kind + ': three motor oscillators and both door latches');
    assert.ok(sources.every(source => source.frequency.events.every(event => Number.isFinite(event.value) && event.value >= 0)));
    assert.equal(f.context.buffers.length, 1, 'all motors and doors share generated noise');
    session.abort();
    assert.ok(sources.every(source => source.stops.length)); f.endVoices();
  }
  const before = f.context.sources.length;
  f.context.currentTime += 10; t.mock.timers.tick(10000);
  assert.equal(f.context.sources.length, before, 'an aborted cycle cannot restart later');
});

test('vehicle previews respect mute, background, interruption and abort during resume', async t => {
  preserve(t);
  t.mock.timers.enable({ apis: ['setInterval'] });
  const f = synthAudioFixture(t), session = new AbortController();
  await f.sound.previewVehicle('train', session.signal);
  f.context.currentTime = .5; t.mock.timers.tick(500);
  const motor = f.context.sources[0];
  f.sound.updateVehicles(new OrthographicCamera(), .02, true, true);
  assert.ok(motor.stops.length, 'an ad or billing interruption stops the preview too');
  await f.sound.previewVehicle('bus', new AbortController().signal);
  f.context.currentTime += .5; t.mock.timers.tick(500);
  const restarted = f.context.sources.at(-3)!;
  f.mute(0); assert.ok(restarted.stops.length);
  assert.equal(await f.sound.previewVehicle('bus', new AbortController().signal), false);
  f.mute(1); f.document.hidden = true;
  assert.equal(await f.sound.previewVehicle('bus', new AbortController().signal), false);
  f.document.hidden = false; f.sound.setActive(false);
  assert.equal(await f.sound.previewVehicle('bus', new AbortController().signal), false);
  f.sound.setActive(true);
  let resume!: () => void;
  t.mock.method(f.context, 'resume', () => new Promise<void>(resolve => { resume = resolve; }));
  const late = new AbortController(), count = f.context.sources.length, pending = f.sound.previewVehicle('bus', late.signal);
  late.abort(); resume(); assert.equal(await pending, false);
  assert.equal(f.context.sources.length, count);
});
