import assert from 'node:assert/strict';
import test from 'node:test';
import { BoxGeometry, Group, Mesh, MeshBasicMaterial, OrthographicCamera } from 'three/webgpu';
import { BalloonFanSynth } from '../../src/audio/BalloonFanSynth';
import { cueMix, resetCueMix } from '../../src/audio/CueMix';
import { OfferBalloon, offerBalloonPresent } from '../../src/game/OfferBalloon';
import type { Gate } from '../../src/game/Gate';
import { synthAudioFixture } from './synthAudioFixture';

test.beforeEach(t => {
  cueMix.balloonFan = { gain: 1, semitones: 0 };
  t.after(resetCueMix);
});

test('balloon fans use a bounded procedural graph, with speed, distance and live mix affecting the sound', t => {
  const f = synthAudioFixture(t);
  const synth = new BalloonFanSynth(f.context as unknown as AudioContext, f.context.createGain() as unknown as GainNode);
  t.after(() => synth.destroy());
  synth.update(0, 1, 0); synth.update(1, 0, 0);
  assert.equal(f.context.sources.length, 0);
  synth.update(.3, 1, -.5);
  assert.equal(f.context.sources.length, 3);
  assert.equal(f.context.bufferSources.length, 1);
  assert.equal(f.context.bufferSources[0].loop, true);
  assert.ok(f.context.buffers[0].every(v => Number.isFinite(v) && Math.abs(v) <= 1));
  const motor = f.context.sources[0], blades = f.context.sources[2];
  const envelope = f.context.gains.find(gain => gain.gain.events.some(e => e.kind === 'target' && e.value > 0))!;
  const pitch = motor.frequency.events.at(-1)!.value, pulse = blades.frequency.events.at(-1)!.value;
  synth.update(1, 1, .5);
  assert.ok(motor.frequency.events.at(-1)!.value > pitch);
  assert.ok(blades.frequency.events.at(-1)!.value > pulse);
  const closeGain = envelope.gain.events.at(-1)!.value;
  synth.update(1, .2, 1);
  assert.equal(envelope.gain.events.at(-1)!.value, closeGain * .2);
  cueMix.balloonFan.semitones += 12;
  const basePitch = motor.frequency.events.at(-1)!.value;
  synth.update(1, 1, 0);
  assert.equal(motor.frequency.events.at(-1)!.value, basePitch * 2);
  cueMix.balloonFan.gain = .5;
  synth.update(1, 1, 0);
  assert.equal(envelope.gain.events.at(-1)!.value, closeGain * .5);
  for (let i = 0; i < 600; i++) { f.context.currentTime += 1 / 60; synth.update(1, 1, 0); }
  assert.equal(f.context.sources.length, 3, 'no oscillator churn during a flight');
  assert.equal(f.context.bufferSources.length, 1);
  assert.equal(f.context.buffers.length, 1);
});

test('stopped and stale fans fade, disconnect every node, and reuse generated noise on the next flight', t => {
  const f = synthAudioFixture(t), output = f.context.createGain();
  const synth = new BalloonFanSynth(f.context as unknown as AudioContext, output as unknown as GainNode);
  t.after(() => synth.destroy());
  t.mock.timers.enable({ apis: ['setInterval'] });
  const before = f.context.gains.length;
  synth.update(1, 1, 0); synth.update(0, 1, 0);
  f.context.currentTime = .6; t.mock.timers.tick(600);
  assert.ok(f.context.sources.every(source => source.stops.length));
  f.endVoices();
  assert.ok(f.context.sources.every(source => source.disconnected));
  assert.ok(f.context.bufferSources.every(source => source.disconnected));
  assert.ok(f.context.filters.every(filter => filter.disconnected));
  assert.ok(f.context.gains.slice(before).every(gain => gain.disconnected));
  synth.update(1, 1, 0);
  assert.equal(f.context.buffers.length, 1);
  f.context.currentTime = 1.1; t.mock.timers.tick(500);
  assert.ok(f.context.sources.slice(3).every(source => source.stops.length), 'a missing presentation feed stops the sound');
});

test('the shared service respects unlock, tuner suppression, pause, ads, sound volume and backgrounding', async t => {
  let playing = true, interrupted = false;
  const f = synthAudioFixture(t, { volume: () => 0, state: () => ({ playing, interrupted, progress: 0 }) });
  f.sound.updateBalloonFans(1, 1, 0);
  assert.equal(f.context.bufferSources.length, 0);
  await f.sound.previewCue('button'); f.endVoices();
  f.sound.fansSuppressed(true); f.sound.updateBalloonFans(1, 1, 0);
  assert.equal(f.context.bufferSources.length, 0);
  f.sound.fansSuppressed(false); f.sound.updateBalloonFans(1, 1, 0);
  assert.equal(f.context.bufferSources.length, 1);
  for (const guard of ['pause', 'ad', 'mute', 'background', 'hidden'] as const) {
    const before = f.context.bufferSources.length;
    if (guard === 'pause') playing = false;
    if (guard === 'ad') interrupted = true;
    if (guard === 'mute') f.mute(0);
    if (guard === 'background') f.sound.setActive(false);
    if (guard === 'hidden') f.document.hidden = true;
    f.sound.updateBalloonFans(1, 1, 0);
    assert.equal(f.context.bufferSources.length, before);
    assert.ok(f.context.bufferSources.at(-1)!.stops.length, guard);
    f.endVoices();
    playing = true; interrupted = false; f.document.hidden = false; f.mute(1); f.sound.setActive(true);
    f.sound.updateBalloonFans(1, 1, 0);
    assert.equal(f.context.bufferSources.length, before + 1);
  }
  f.lifetime.abort();
  assert.ok(f.context.bufferSources.every(source => source.disconnected));
});

test('the mixer audition spins up and down, ends automatically, and cancels when leaving the mixer', async t => {
  const f = synthAudioFixture(t);
  t.mock.timers.enable({ apis: ['setInterval'] });
  f.sound.fansSuppressed(true);
  const session = new AbortController();
  assert.equal(await f.sound.previewFans(session.signal), true);
  const motor = f.context.sources[0], firstPitch = motor.frequency.events.at(-1)!.value;
  f.context.currentTime = 1; t.mock.timers.tick(1000);
  const cruisePitch = motor.frequency.events.at(-1)!.value;
  assert.ok(cruisePitch > firstPitch);
  f.context.currentTime = 2.8; t.mock.timers.tick(1800);
  assert.ok(motor.frequency.events.at(-1)!.value < cruisePitch);
  f.context.currentTime = 3.1; t.mock.timers.tick(300);
  assert.ok(f.context.sources.every(source => source.stops.length));
  f.endVoices();
  assert.equal(await f.sound.previewFans(session.signal), true);
  session.abort();
  assert.ok(f.context.sources.slice(3).every(source => source.stops.length));
  f.endVoices();
  f.sound.updateBalloonFans(1, 1, 0);
  assert.equal(f.context.bufferSources.length, 2, 'ordinary gameplay remains suppressed while tuning');
});

test('cancelling an audition while the audio context resumes cannot start a late fan', async t => {
  const f = synthAudioFixture(t);
  let resume!: () => void;
  t.mock.method(f.context, 'resume', () => new Promise<void>(resolve => { resume = resolve; }));
  const session = new AbortController(), pending = f.sound.previewFans(session.signal);
  session.abort(); resume();
  assert.equal(await pending, false);
  assert.equal(f.context.sources.length, 0);
});

test('the actual balloon animation coasts on landing, spools up for departure and falls silent after exiting', async t => {
  const f = synthAudioFixture(t);
  t.mock.timers.enable({ apis: ['setInterval'] });
  let now = 100_000;
  t.mock.method(Date, 'now', () => now);
  await f.sound.previewCue('button'); f.endVoices();
  const gate = { root: new Group(), height: .5, radius: 1.5 };
  const camera = new OrthographicCamera(-3, 3, 5, -5, .01, 100);
  camera.position.set(0, 6, 10); camera.lookAt(0, 0, 0); camera.updateMatrixWorld();
  const mesh = () => new Mesh(new BoxGeometry(.4, .4, .4), new MeshBasicMaterial());
  const body = mesh(), propeller = mesh(), counterPropeller = mesh(), shadow = mesh(), basketShadow = mesh();
  body.add(propeller, counterPropeller); gate.root.add(body, shadow, basketShadow);
  const balloon = new OfferBalloon(gate as unknown as Gate, undefined!);
  Object.assign(balloon, { model: { body, propeller, counterPropeller }, shadow, basketShadow, basketBaseY: -.2 });
  t.after(() => balloon.dispose());
  const until = now + 25_000;
  const advance = (steps: number) => {
    for (let i = 0; i < steps; i++) {
      now += 100; f.context.currentTime += .1;
      balloon.update(.1, now < until ? until : 0, camera);
      t.mock.timers.tick(100);
      for (const source of [...f.context.sources, ...f.context.bufferSources])
        if (!source.disconnected && source.stops.at(-1)! <= f.context.currentTime) source.end();
    }
  };
  advance(40);
  assert.equal(offerBalloonPresent(gate as unknown as Gate), true);
  assert.equal(f.context.bufferSources.length, 1, 'arrival sounds with actual spinning propellers');
  const arrival = f.context.sources[1].frequency.events.at(-1)!.value;
  advance(68);
  assert.ok(f.context.sources[1].frequency.events.at(-1)!.value < arrival, 'rotor and whirr coast together');
  advance(25);
  assert.ok(f.context.bufferSources[0].disconnected, 'landed balloon is quiet once its fans stop');
  advance(70);
  assert.equal(f.context.bufferSources.length, 2, 'the same offer audibly spools up before departure');
  advance(48);
  assert.ok(now >= until);
  assert.equal(offerBalloonPresent(gate as unknown as Gate), true, 'expiry does not finish the physical departure');
  advance(112);
  assert.equal(body.visible, false);
  assert.equal(offerBalloonPresent(gate as unknown as Gate), false);
  assert.ok(f.context.bufferSources.every(source => source.disconnected), 'offscreen balloon leaves no fan loop behind');
  assert.equal(f.context.buffers.length, 1);
});
