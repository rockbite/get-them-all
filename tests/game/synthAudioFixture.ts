import assert from 'node:assert/strict';
import type { TestContext } from 'node:test';
import { GameSound } from '../../src/audio/GameSound';
import type { MusicPlayback } from '../../src/audio/SynthMusic';

class Parameter {
  value = 0;
  readonly events: { kind: string; value: number; time: number }[] = [];
  setValueAtTime(value: number, time: number) { this.events.push({ kind: 'set', value, time }); }
  linearRampToValueAtTime(value: number, time: number) { this.events.push({ kind: 'linear', value, time }); }
  exponentialRampToValueAtTime(value: number, time: number) {
    assert.ok(value > 0, 'exponential audio ramps require a positive target');
    this.events.push({ kind: 'exponential', value, time });
  }
  setTargetAtTime(value: number, time: number, _constant: number) { this.events.push({ kind: 'target', value, time }); }
  setValueCurveAtTime(_values: Float32Array, _start: number, _duration: number) {}
  cancelScheduledValues(_time: number) {}
  cancelAndHoldAtTime(time: number) { this.events.push({ kind: 'hold', value: this.value, time }); }
}

class Gain {
  readonly gain = new Parameter();
  disconnected = false;
  destination?: unknown;
  connect(target: unknown) { this.destination = target; }
  disconnect() { this.disconnected = true; }
}

class Shaper extends Gain {}
class Panner extends Gain { readonly pan = new Parameter(); }
class Filter extends Gain {
  constructor(readonly context: { sampleRate: number }) { super(); }
  type = 'bandpass';
  readonly frequency = new Parameter();
  readonly Q = new Parameter();
  readonly detune = new Parameter();
}

class Oscillator {
  constructor(readonly context: Context) {}
  type = 'sine';
  readonly detune = new Parameter();
  readonly frequency = new Parameter();
  readonly stops: (number | undefined)[] = [];
  startTime?: number;
  level?: Gain;
  disconnected = false;
  onended?: () => void;
  connect(target: Gain) { this.level = target; }
  disconnect() { this.disconnected = true; }
  start(time: number) { this.startTime = time; }
  stop(time?: number) { this.stops.push(time); }
  setPeriodicWave(_wave: unknown) { this.type = 'custom'; }
  end() { this.onended?.(); }
}

class BufferSource extends Oscillator {
  buffer?: { getChannelData(channel: number): Float32Array };
  loop = false;
}

class Worklet extends Gain {
  readonly parameters = new Map<string, Parameter>();
  readonly events = new EventTarget();
  readonly port = { onmessage: null as ((event: { data: unknown }) => void) | null,
    messages: [] as unknown[], closed: false,
    postMessage: (data: unknown) => { this.port.messages.push(data); },
    close: () => { this.port.closed = true; } };
  constructor(context: Context, _name: string, options: { parameterData: Record<string, number> }) {
    super(); context.worklets.push(this);
    for (const [key, value] of Object.entries(options.parameterData)) {
      const parameter = new Parameter(); parameter.value = value; this.parameters.set(key, parameter);
    }
  }
  addEventListener(type: string, listener: EventListener) { this.events.addEventListener(type, listener); }
}

/** Procedural sources only: asset fetching and audio decoding cannot pass this fixture. */
class Context extends EventTarget {
  static latest: Context;
  currentTime = 0;
  state = 'running';
  readonly sampleRate = 48000;
  readonly destination = {};
  readonly sources: Oscillator[] = [];
  readonly bufferSources: BufferSource[] = [];
  readonly buffers: Float32Array[] = [];
  readonly gains: Gain[] = [];
  readonly filters: Filter[] = [];
  readonly worklets: Worklet[] = [];
  readonly moduleUrls: string[] = [];
  readonly audioWorklet = { addModule: async (url: string | URL) => { this.moduleUrls.push(String(url)); } };
  closed = false;
  constructor() { super(); Context.latest = this; }
  createGain() { const gain = new Gain(); this.gains.push(gain); return gain; }
  createWaveShaper() { return new Shaper(); }
  createStereoPanner() { return new Panner(); }
  createBiquadFilter() { const filter = new Filter(this); this.filters.push(filter); return filter; }
  createPeriodicWave(real: Float32Array, imaginary: Float32Array) { return { real, imaginary }; }
  createOscillator() { const source = new Oscillator(this); this.sources.push(source); return source; }
  createBuffer(_channels: number, frames: number, rate: number) {
    const data = new Float32Array(frames); this.buffers.push(data);
    return { duration: frames / rate, getChannelData: (_channel: number) => data };
  }
  createBufferSource() { const source = new BufferSource(this); this.bufferSources.push(source); return source; }
  async resume() { this.state = 'running'; }
  async close() { this.closed = true; this.state = 'closed'; }
}

export function synthAudioFixture(t: TestContext, music?: MusicPlayback) {
  const document = Object.assign(new EventTarget(), { hidden: false });
  const globals = { AudioContext: Context, AudioWorkletNode: Worklet, document, window: new EventTarget(), navigator: {},
    fetch: () => { throw Error('Synthesized audio must not fetch an asset.'); } };
  const previous = Object.keys(globals).map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const);
  for (const [key, value] of Object.entries(globals)) Object.defineProperty(globalThis, key, { configurable: true, value, writable: true });
  const lifetime = new AbortController();
  let volume = 1;
  const sound = GameSound.start(() => volume, lifetime.signal, music)!;
  assert.ok(sound, 'audio system must initialize without sample APIs');
  const context = Context.latest;
  t.after(() => {
    lifetime.abort();
    for (const [key, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
  });
  return { sound, context, lifetime, document, masterInput: context.gains[1], musicOutput: music ? context.gains[2] : undefined,
    musicBuses: music ? context.gains.slice(3, 8) : [],
    mute(value: number) { volume = value; sound.refreshVolume(); },
    envelopeFor(source: Oscillator) { return (source.level instanceof Filter || source.level instanceof Shaper) ? source.level.destination as Gain : source.level!; },
    endVoices() { for (const source of [...context.sources, ...context.bufferSources]) source.end(); },
  };
}
