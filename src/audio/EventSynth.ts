import type { SynthTone } from './CueCatalog';
import { connectCueVoice, scheduleCueTone, stopCueVoice } from './CueSynth';

const fuzzCurve = Float32Array.from({ length: 1025 }, (_, i) => Math.tanh(3.6 * (i / 512 - 1)));
const sweepCurve = Float32Array.from({ length: 128 }, (_, i) => {
  const t = i / 127;
  return 510 * Math.sin(2 * Math.PI * (2.5 * t + 3 * t * t)) + 125 * Math.sin(2 * Math.PI * 13 * t);
});

// Cents relative to the layer's base glide. The two vocal registers share an inflection.
function inflection(points: readonly (readonly [number, number])[], cycles: number, vibrato: number) {
  let next = 1;
  return Float32Array.from({ length: 256 }, (_, i) => {
    const t = i / 255;
    while (t > points[next][0]) next++;
    const [a, from] = points[next - 1], [b, to] = points[next];
    const u = (t - a) / (b - a);
    return from + (to - from) * u * u * (3 - 2 * u)
      + vibrato * Math.sin(2 * Math.PI * cycles * t) * Math.sin(Math.PI * t) ** 2;
  });
}

const inflections = {
  growl: inflection([[0,-140],[.16,90],[.36,470],[.51,415],[.68,510],[.86,80],[1,-100]], 21, 39),
  buzz: inflection([[0,165],[.08,0],[.36,22],[.64,-12],[.88,6],[1,-40]], 27, 11),
  whine: inflection([[0,-130],[.12,170],[.27,110],[.42,240],[.58,60],[.67,105],[.86,-80],[1,-160]], 15, 34),
};

// Broad upper partials carry the size of the animal and the bite of the bugle on small speakers.
const partials = {
  throat: [0, .8, .42, .29, .46, .38, .21, .11, .075, .09, .14, .12, .07, .035],
  brass: [0, 1, .68, .46, .27, .16, .09, .04],
};

function randomBeamSweep(high: boolean) {
  const phase = Math.random() * 2 * Math.PI;
  const rate = (high ? 1.4 : 3) * (.7 + Math.random() * .6);
  const acceleration = (high ? 5 : 2) * (.55 + Math.random() * .9);
  const depth = (high ? 840 : 590) * (.8 + Math.random() * .4);
  const flutter = (high ? 23 : 17) * (.75 + Math.random() * .5);
  const flutterPhase = Math.random() * 2 * Math.PI;
  return Float32Array.from({ length: 256 }, (_, i) => {
    const t = i / 255;
    return depth * Math.sin(2 * Math.PI * (rate * t + acceleration * t * t) + phase)
      + (high ? 140 : 85) * Math.sin(2 * Math.PI * flutter * t + flutterPhase);
  });
}

/** Package-owned patches use the game's audio bus and the lifetime of their event visit. */
export class EventSynth {
  private readonly voices = new Map<AudioScheduledSourceNode, GainNode>();
  private readonly waves = new Map<keyof typeof partials, PeriodicWave>();
  private noise?: AudioBuffer;
  constructor(private readonly context: AudioContext, private readonly output: AudioNode) {}

  play(tones: readonly SynthTone[], pan: number, signal: AbortSignal) {
    if (signal.aborted) return false;
    if (!tones.length || tones.length > 16 || !Number.isFinite(pan) || Math.abs(pan) > 1)
      throw Error('Invalid event sound.');
    let sum = 0;
    for (const tone of tones) {
      const { fromHz, toHz, decayMs, gain, delayMs, attackMs = 3, holdMs = 0 } = tone;
      if (![fromHz,toHz,decayMs,gain,delayMs,attackMs,holdMs].every(Number.isFinite)
        || !['sine','triangle'].includes(tone.waveform) || fromHz < 20 || toHz < 20 || fromHz > 16000 || toHz > 16000
        || tone.voicing && (tone.noise || !Object.hasOwn(partials, tone.voicing))
        || tone.sweep && tone.sweep !== true && tone.sweep !== 'beam-high' && tone.sweep !== 'beam-low' && !Object.hasOwn(inflections, tone.sweep)
        || tone.fuzz && tone.noise || gain < 0 || gain > .15 || decayMs < 1 || decayMs > 6000 || delayMs < 0 || delayMs > 4000
        || attackMs < 1 || attackMs > 2500 || holdMs < 0 || holdMs > 4000)
        throw Error('Invalid event sound tone.');
      sum += gain;
    }
    if (sum > .15) throw Error('Event sound exceeds its gain range.');
    if (this.voices.size + tones.length > 64) return false;
    const stereo = this.context.createStereoPanner(); stereo.pan.value = pan; stereo.connect(this.output);
    const start = this.context.currentTime + .008;
    let remaining = tones.length;
    for (const tone of tones) {
      const source = tone.noise ? this.noiseSource() : this.context.createOscillator();
      const gain = this.context.createGain(), filter = tone.noise ? this.context.createBiquadFilter() : undefined;
      const shaper = tone.fuzz && tone.fuzzAmount !== 0 ? this.context.createWaveShaper() : undefined;
      if (shaper) {
        const amount = tone.fuzzAmount ?? 1;
        shaper.curve = amount === 1 ? fuzzCurve : Float32Array.from(fuzzCurve, (_, i) =>
          Math.tanh(3.6 * amount * (i / 512 - 1)) / Math.tanh(3.6 * amount));
        shaper.oversample = '2x';
        source.connect(shaper);
        shaper.connect(gain);
        gain.gain.value = 0;
        gain.connect(stereo);
      } else connectCueVoice(source, gain, stereo, filter);
      this.voices.set(source, gain);
      const stop = () => stopCueVoice(source, gain, this.context.currentTime);
      signal.addEventListener('abort', stop, { once: true });
      source.onended = () => {
        signal.removeEventListener('abort', stop); this.voices.delete(source);
        source.disconnect(); gain.disconnect(); filter?.disconnect(); shaper?.disconnect();
        if (--remaining === 0) stereo.disconnect();
      };
      const onset = scheduleCueTone(source, gain, start, tone, 1, 1, filter, {
        wave: tone.voicing && this.wave(tone.voicing),
        noiseOffset: tone.noise ? Math.random() * this.noise!.duration : undefined,
      });
      if (filter) {
        const q = tone.sweep === 'beam-low' ? .8 : tone.sweep === 'beam-high' ? .95 : .7;
        filter.Q.value = q * (tone.resonance ?? 1);
      }
      if (tone.sweep && tone.motion !== 0) {
        const duration = ((tone.attackMs ?? (tone.noise ? 12 : 3)) + (tone.holdMs ?? 0) + tone.decayMs) / 1000;
        const curve = tone.sweep === true ? sweepCurve
          : tone.sweep === 'beam-high' || tone.sweep === 'beam-low' ? randomBeamSweep(tone.sweep === 'beam-high')
          : inflections[tone.sweep];

        const depth = tone.motion ?? 1;
        const detune = filter ? filter.detune : (source as OscillatorNode).detune;
        detune.setValueCurveAtTime(depth === 1 ? curve : curve.map(value => value * depth), onset, duration);
      }
    }
    return true;
  }

  private wave(voicing: keyof typeof partials) {
    let wave = this.waves.get(voicing);
    if (!wave) {
      const harmonics = Float32Array.from(partials[voicing]);
      wave = this.context.createPeriodicWave(new Float32Array(harmonics.length), harmonics);
      this.waves.set(voicing, wave);
    }
    return wave;
  }

  private noiseSource() {
    if (!this.noise) {
      this.noise = this.context.createBuffer(1, this.context.sampleRate, this.context.sampleRate);
      const samples = this.noise.getChannelData(0);
      let seed = 0x4b61696a;
      for (let i = 0; i < samples.length; i++) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        samples[i] = seed / 2147483648 - 1;
      }
    }
    const source = this.context.createBufferSource(); source.buffer = this.noise; source.loop = true;
    return source;
  }

  stop() {
    for (const [source, gain] of this.voices) stopCueVoice(source, gain, this.context.currentTime);
  }
}
