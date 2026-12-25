import assert from 'node:assert/strict';
import test from 'node:test';
import { MasterLimiterDSP } from '../../src/audio/master-limiter.worklet.js';
import { MasterAudioBus } from '../../src/audio/MasterAudioBus';
import { acceptMasterMix, masterMix, resetMasterMix } from '../../src/audio/MasterMix';
import { readMasterSettings } from '../../src/audio/MasterSettings';
import { synthAudioFixture } from './synthAudioFixture';

function render(left: Float32Array, right = left, driveDb = 0, ceilingDb = -1, rate = 48000) {
  const dsp = new MasterLimiterDSP(rate), outL = new Float32Array(left.length), outR = new Float32Array(left.length);
  for (let at = 0; at < left.length; at += 128) {
    const end = Math.min(left.length, at + 128);
    dsp.process(left.subarray(at, end), right.subarray(at, end), outL.subarray(at, end), outR.subarray(at, end), driveDb, ceilingDb, 100, true);
  }
  return { dsp, outL, outR };
}

test('the limiter preserves quiet stereo audio and meters opposite-polarity channels without cancellation', () => {
  const left = Float32Array.from({ length: 48000 }, (_, i) => .1 * Math.sin(i * 2 * Math.PI * 440 / 48000));
  const right = Float32Array.from(left, value => -value);
  const { dsp, outL, outR } = render(left, right);
  for (let i = dsp.delay; i < left.length; i++) {
    assert.equal(outL[i], left[i - dsp.delay]);
    assert.equal(outR[i], right[i - dsp.delay]);
  }
  const m = dsp.meter();
  assert.ok(Math.abs(m.preRms - .1 / Math.sqrt(2)) < 1e-7);
  assert.ok(m.postRms > .069);
  assert.equal(m.reductionDb, 0);
  assert.equal(m.inputOvers, 0);
});

test('linked lookahead gain and the sample guard bound dense mixes, impulses and non-finite input at multiple sample rates', () => {
  for (const rate of [44100, 48000, 96000]) {
    const left = Float32Array.from({ length: rate / 2 }, (_, i) => Math.sin(i * .11) * 8);
    const right = Float32Array.from(left, value => value * .25);
    left[0] = 1000; left[1200] = -1000; left[1800] = Infinity; left[2000] = NaN;
    const { dsp, outL, outR } = render(left, right, 24, -1, rate);
    const ceiling = 10 ** (-1 / 20);
    assert.ok(outL.every(value => Number.isFinite(value) && Math.abs(value) <= ceiling));
    assert.ok(outR.every(value => Number.isFinite(value) && Math.abs(value) <= ceiling));
    assert.ok(dsp.meter().reductionDb > 20);
    assert.ok(dsp.meter().inputOvers > 0);
    assert.ok(dsp.meter().postPeak > ceiling * .95);
    // Away from intentionally malformed samples, the shared gain preserves stereo image.
    for (let i = 10000; i < 11000; i++) assert.ok(Math.abs(outR[i] * 4 - outL[i]) < 1e-6);
  }
});

test('drive lifts a quiet signal, silence remains silent, and clearing meters does not reset the audio delay', () => {
  const quiet = Float32Array.from({ length: 48000 }, (_, i) => .05 * Math.sin(i * .1));
  const { dsp } = render(quiet, quiet, 6);
  assert.ok(dsp.meter().postRms > dsp.meter().preRms * 1.9);
  const input = new Float32Array(128).fill(.1), zeros = new Float32Array(128), l = new Float32Array(128), r = new Float32Array(128);
  const second = new MasterLimiterDSP(48000);
  second.process(input, input, l, r, 0, -1, 100, true);
  second.clearMeter();
  second.process(zeros, zeros, l, r, 0, -1, 100, true);
  assert.ok(l.some(value => value > 0), 'meter reset preserves pending sound');
  second.reset(); second.process(zeros, zeros, l, r, 0, -1, 100, true);
  assert.ok(l.every(value => value === 0), 'background reset clears old lookahead samples');
});

test('master settings validate complete finite ranges and preserve the saved baseline', () => {
  const original = readMasterSettings(masterMix);
  try {
    for (const patch of [{ driveDb: NaN }, { driveDb: 25 }, { ceilingDb: 0 }, { releaseMs: 0 }])
      assert.throws(() => readMasterSettings({ ...original, ...patch }));
    assert.throws(() => readMasterSettings({ driveDb: 0 }));
    acceptMasterMix({ ...original, driveDb: 3 }); resetMasterMix();
    assert.equal(masterMix.driveDb, 3);
  } finally { acceptMasterMix(original); resetMasterMix(); }
});

test('music and SFX share one protected output and live meter holds reset independently of sound', async t => {
  const f = synthAudioFixture(t, { volume: () => 1, state: () => ({ playing: false, progress: 0 }) });
  await f.sound.master.ready;
  const node = f.context.worklets[0];
  assert.equal(f.context.worklets.length, 1);
  assert.equal(f.context.gains[0].destination, f.masterInput);
  assert.equal(f.musicOutput!.destination, f.masterInput);
  assert.equal(f.masterInput.destination, node);
  assert.equal(node.destination, f.context.destination);
  assert.ok(f.context.moduleUrls[0].endsWith('master-limiter.worklet.js'));
  f.sound.master.monitor(true);
  node.port.onmessage?.({ data: { prePeak: .5, preRms: .1, postPeak: .8, postRms: .2, reductionDb: 2, inputOvers: 1, guards: 0 } });
  const m = f.sound.master.meters;
  assert.ok(Math.abs(m.inputPeakDb + 6.0206) < .001);
  assert.ok(Math.abs(m.outputPeakDb + 1.9382) < .001);
  assert.equal(m.reductionDb, 2); assert.equal(m.inputOvers, 1);
  node.port.onmessage?.({ data: { prePeak: .1, preRms: .01, postPeak: .2, postRms: .02, reductionDb: 0, inputOvers: 0, guards: 0 } });
  assert.ok(m.outputHoldDb > m.outputPeakDb);
  f.sound.master.resetMeters();
  assert.equal(m.outputHoldDb, -Infinity);
  assert.deepEqual(node.port.messages.at(-1), { type: 'meters-reset' });
  f.sound.setActive(false);
  assert.ok(node.port.messages.some(message => (message as {type: string}).type === 'reset'));
  assert.deepEqual(node.port.messages.at(-1), { type: 'monitor', enabled: false });
  f.lifetime.abort();
  assert.equal(node.disconnected, true); assert.equal(node.port.closed, true); assert.equal(f.masterInput.disconnected, true);
});

test('a failed master processor reports the error and never bypasses peak protection', async t => {
  const f = synthAudioFixture(t);
  t.mock.method(console, 'error', () => {});
  t.mock.method(f.context.audioWorklet, 'addModule', async () => { throw Error('Module unavailable'); });
  const bus = new MasterAudioBus(f.context as unknown as AudioContext);
  t.after(() => bus.destroy());
  await bus.ready;
  assert.equal(bus.meters.ready, false);
  assert.match(bus.meters.error, /Module unavailable/);
  assert.equal(f.context.gains.at(-1)!.destination, undefined);
});
