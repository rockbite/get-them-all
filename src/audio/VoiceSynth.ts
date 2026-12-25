import { voiceMix } from './VoiceMix';
import type { VoiceId, VoiceSettings } from './VoiceSettings';
import { vowelBlendAt, vowelFormants, type DrawnVoice } from './VoiceDrawing';
import { voiceLibrary } from './VoiceLibrary';
import type { CueLevels } from './CueMixSettings';
import { voiceEnvelopePoints } from './VoiceEnvelope';

const vowels = {
  grunt: [
    [[550, 1100, 2450], [450, 1000, 2200]],
    [[450, 800, 2350], [380, 750, 2100]],
    [[650, 1250, 2400], [500, 1050, 2200]],
  ],
};

/** One glottal oscillator feeding three moving vocal resonances; no speech API or samples. */
export class VoiceSynth {
  private readonly voices = new Map<OscillatorNode, () => void>();
  private readonly last = new Map<VoiceId, number>();
  private readonly glottis: PeriodicWave;

  constructor(private readonly context: AudioContext, private readonly output: GainNode,
    private readonly worldOutput?: () => AudioNode) {
    const harmonics = new Float32Array(33);
    for (let n = 1; n < harmonics.length; n++) harmonics[n] = 1 / n ** 1.15;
    this.glottis = context.createPeriodicWave(new Float32Array(harmonics.length), harmonics);
  }

  play(id: VoiceId, audition = false, pan = 0, signal?: AbortSignal, drawing?: DrawnVoice, mutate = false, tuning?: CueLevels, world = !audition) {
    const settings = voiceMix[id], now = this.context.currentTime;
    const gain = tuning?.gain ?? settings.gain, basePitch = 2 ** ((tuning?.semitones ?? 0) / 12);
    if (signal?.aborted || gain === 0) return false;
    if (!audition && (now - (this.last.get(id) ?? -Infinity) < settings.intervalMs / 1000 || Math.random() >= settings.chance)) return false;
    if (id === 'cheer' && !drawing) {
      if (!voiceLibrary.voices.length) return false;
      drawing = voiceLibrary.voices[Math.floor(Math.random() * voiceLibrary.voices.length)];
    }
    if (!audition) this.last.set(id, now);
    const mutation = drawing && (!audition || mutate) ? drawing.randomizer : 0;
    const pitchScale = basePitch * 2 ** ((drawing ? drawing.pitchSemitones : 0) / 12)
      * (mutation ? 2 ** ((Math.random() * 2 - 1) * 3 * mutation / 12) : 1);
    const durationScale = mutation ? 1 + (Math.random() * 2 - 1) * .2 * mutation : 1;
    const mouthScale = mutation ? 1 + (Math.random() * 2 - 1) * .4 * mutation : 1;
    // Move the vowel crossover by up to 30 percentage points at full randomizer.
    const transition = drawing ? Math.max(.05, Math.min(.95, drawing.transition + (mutation ? (Math.random() * 2 - 1) * .3 * mutation : 0))) : .5;
    const variation = drawing ? 0 : settings.variation / 12;
    const duration = drawing ? drawing.durationMs / 1000 * durationScale : settings.durationMs / 1000 * (1 + (Math.random() * 2 - 1) * .15 * variation);
    const shape = drawing ? drawing.formant * mouthScale : settings.formant * (1 + (Math.random() * 2 - 1) * .1 * variation);
    const choices = vowels.grunt, vowel = choices[settings.variation ? Math.floor(Math.random() * choices.length) : 0];
    const source = this.context.createOscillator(), envelope = this.context.createGain(), stereo = this.context.createStereoPanner();
    const nodes: AudioNode[] = [source, envelope, stereo];
    source.setPeriodicWave(this.glottis);
    if (drawing) {
      // A stable per-voice jitter stream adds texture without changing the drawn melody on replay.
      let seed = mutation ? Math.floor(Math.random() * 4294967296) : drawing.id;
      for (let i = 0; i < drawing.pitch.length; i++) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        const rough = (seed / 4294967296 * 2 - 1) * drawing.roughness * .6;
        const hz = drawing.pitch[i] * pitchScale * 2 ** (rough / 12), time = now + duration * i / (drawing.pitch.length - 1);
        if (i === 0) source.frequency.setValueAtTime(hz, time);
        else source.frequency.exponentialRampToValueAtTime(hz, time);
      }
    } else this.gruntPitch(source.frequency, now, duration, settings, basePitch);
    for (let i = 0; i < 3; i++) {
      const filter = this.context.createBiquadFilter(), weight = this.context.createGain();
      filter.type = 'bandpass';
      filter.Q.value = 4 + i * 2;
      if (drawing) {
        const start = vowelFormants[drawing.startVowel][i], end = vowelFormants[drawing.endVowel][i];
        filter.frequency.setValueAtTime(start * shape, now);
        for (let frame = 1; frame <= 32; frame++) {
          const time = frame / 32, blend = vowelBlendAt(time, transition);
          filter.frequency.exponentialRampToValueAtTime((start + (end - start) * blend) * shape, now + duration * time);
        }
      } else {
        filter.frequency.setValueAtTime(vowel[0][i] * shape, now);
        filter.frequency.exponentialRampToValueAtTime(vowel[1][i] * shape, now + duration * .7);
      }
      weight.gain.value = [1, .65, .35][i];
      source.connect(filter); filter.connect(weight); weight.connect(envelope);
      nodes.push(filter, weight);
    }
    const peak = gain * (1 + (Math.random() * 2 - 1) * .1 * variation);
    const amp = envelope.gain;
    amp.setValueAtTime(0, now);
    if (drawing) {
      for (const [time, level] of voiceEnvelopePoints(drawing, duration).slice(1))
        amp.linearRampToValueAtTime(peak * level, now + duration * time);
    } else {
      amp.linearRampToValueAtTime(peak, now + duration * .1);
      amp.linearRampToValueAtTime(peak * .35, now + duration * .4);
      amp.linearRampToValueAtTime(peak * .2, now + duration * .57);
      amp.exponentialRampToValueAtTime(Math.min(.00001, peak * .001), now + duration);
    }
    amp.linearRampToValueAtTime(0, now + duration + .015);
    stereo.pan.value = Math.max(-.6, Math.min(.6, pan));
    envelope.connect(stereo); stereo.connect(world && this.worldOutput ? this.worldOutput() : this.output);
    const stop = () => {
      amp.cancelScheduledValues(this.context.currentTime);
      amp.setTargetAtTime(0, this.context.currentTime, .006);
      source.stop(this.context.currentTime + .03);
    };
    this.voices.set(source, stop);
    signal?.addEventListener('abort', stop, { once: true });
    source.onended = () => {
      this.voices.delete(source);
      signal?.removeEventListener('abort', stop);
      for (const node of nodes) node.disconnect();
    };
    source.start(now); source.stop(now + duration + .02);
    return true;
  }

  private gruntPitch(parameter: AudioParam, now: number, duration: number, settings: VoiceSettings, pitch: number) {
    const start = settings.pitchHz * pitch * 2 ** ((Math.random() * 2 - 1) * settings.variation / 12);
    parameter.setValueAtTime(start, now);
    for (let i = 1; i <= 12; i++) {
      const t = i / 12;
      const contour = Math.sin(t * Math.PI * .8) * settings.sweep;
      const rough = (Math.random() * 2 - 1) * settings.roughness * 2;
      parameter.exponentialRampToValueAtTime(start * 2 ** ((contour + rough) / 12), now + t * duration);
    }
  }

  stop() { for (const stop of this.voices.values()) stop(); }
}
