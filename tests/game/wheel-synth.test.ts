import assert from 'node:assert/strict';
import test from 'node:test';
import mix from '../../src/audio/mix.json';
import { GameSound } from '../../src/audio/GameSound';
import { acceptWheelSynth, readWheelSynth, resetWheelSynth, scheduleWheelTick, wheelSynth } from '../../src/audio/WheelSynth';

// A legacy fixture protects the migration; authored mix edits need no test changes.
const legacy = {
  waveform: 'triangle', startHz: 1635, endHz: 975, sweepMs: 30, decayMs: 45,
  gain: .042, speedPitch: 1, accentPitch: 1, accentGain: .057 / .042,
};

function voice() {
  const pitch: number[][] = [], volume: number[][] = [], starts: number[] = [], stops: number[] = [];
  const source = {
    type: '',
    frequency: {
      setValueAtTime: (value: number, time: number) => pitch.push([value, time]),
      exponentialRampToValueAtTime: (value: number, time: number) => pitch.push([value, time]),
    },
    start: (time: number) => starts.push(time), stop: (time: number) => stops.push(time),
  };
  const gain = { gain: {
    setValueAtTime: (value: number, time: number) => volume.push([value, time]),
    exponentialRampToValueAtTime: (value: number, time: number) => {
      assert.ok(volume[0][0] > 0 && value > 0);
      volume.push([value, time]);
    },
  } };
  return {
    source, pitch, volume, starts, stops,
    play: (settings: typeof wheelSynth, speed: number, accent: boolean) =>
      scheduleWheelTick(source as unknown as OscillatorNode, gain as unknown as GainNode, 1, settings, speed, accent),
  };
}

test('the legacy preset preserves the original tone for normal and accented speeds', () => {
  for (const speed of [0, .5, 1]) for (const accent of [false, true]) {
    const v = voice(), pitch = .15 + .45 * speed + (accent ? .12 : 0);
    v.play(readWheelSynth(legacy), speed, accent);
    assert.equal(v.source.type, 'triangle');
    assert.ok(Math.abs(v.pitch[0][0] - (1500 + pitch * 900)) < 1e-10);
    assert.ok(Math.abs(v.pitch[1][0] - (900 + pitch * 500)) < 1e-10);
    assert.equal(v.pitch[1][1], 1.03);
    assert.ok(Math.abs(v.volume[0][0] - (accent ? .057 : .042)) < 1e-10);
    assert.deepEqual(v.volume[1], [.0005, 1.045]);
    assert.deepEqual(v.starts, [1]);
    assert.ok(Math.abs(v.stops[0] - 1.06) < 1e-10);
  }
});

test('live controls change the scheduled voice and zero gain avoids exponential ramps', () => {
  const settings = { ...readWheelSynth(legacy), waveform: 'sine' as const,
    startHz: 200, endHz: 100, gain: 0, sweepMs: 200, decayMs: 100, speedPitch: 0, accentPitch: 0 };
  const v = voice();
  v.play(settings, 1, true);
  assert.equal(v.source.type, 'sine');
  assert.deepEqual(v.pitch, [[200, 1], [100, 1.2]]);
  assert.deepEqual(v.volume, [[0, 1]]);
  assert.ok(v.stops[0] > v.pitch[1][1], 'the voice must outlive the pitch sweep');
});

test('preset validation rejects missing, nonnumeric and out-of-range synth values', () => {
  assert.deepEqual(readWheelSynth(mix.wheelTick), mix.wheelTick);
  for (const value of [null, {}, { ...mix.wheelTick, waveform: 'custom' },
    { ...mix.wheelTick, gain: NaN }, { ...mix.wheelTick, startHz: 0 },
    { ...mix.wheelTick, decayMs: -1 }, { ...mix.wheelTick, speedPitch: '1' }]) {
    assert.throws(() => readWheelSynth(value));
  }
});

test('accepting a saved mix preserves newer edits and revert restores the authored tone', () => {
  try {
    acceptWheelSynth(legacy);
    resetWheelSynth();
    wheelSynth.gain = .05;
    acceptWheelSynth({ ...legacy, gain: .04 });
    assert.equal(wheelSynth.gain, .05);
    resetWheelSynth();
    assert.equal(wheelSynth.gain, .04);
    acceptWheelSynth({ ...legacy, gain: .03 });
    assert.equal(wheelSynth.gain, .03);
  } finally {
    acceptWheelSynth(mix.wheelTick);
    resetWheelSynth();
  }
});

test('stopping a preview while the audio context resumes prevents a late tick', async () => {
  const documentBefore = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { hidden: false } });
  try {
    let resume!: () => void, ticks = 0;
    const ready = new Promise<void>(resolve => { resume = resolve; });
    const sound = Object.assign(Object.create(GameSound.prototype), { active: true, output: { gain: { value: 1 } },
      context: { resume: () => ready }, wheel: () => { ++ticks; return true; } }) as GameSound;
    const session = new AbortController();
    const pending = GameSound.prototype.previewWheel.call(sound, .5, false, session.signal);
    session.abort();
    resume();
    assert.equal(await pending, false);
    assert.equal(ticks, 0);
    assert.equal(await GameSound.prototype.previewWheel.call(sound, .5, false), true);
    assert.equal(ticks, 1);
  } finally {
    if (documentBefore) Object.defineProperty(globalThis, 'document', documentBefore);
    else Reflect.deleteProperty(globalThis, 'document');
  }
});
