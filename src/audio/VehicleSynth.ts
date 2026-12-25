import { connectCueVoice, scheduleCueTone, stopCueVoice } from './CueSynth';
import { vehicleMix } from './VehicleMix';
import type { VehicleKind } from './VehicleSettings';

const patches: Record<VehicleKind, { wave: OscillatorType; harmonic: number; air: number }> = {
  bus: { wave: 'triangle', harmonic: 2, air: 9 }, ambulance: { wave: 'triangle', harmonic: 3, air: 10 },
  train: { wave: 'sine', harmonic: 2.01, air: 14 }, ferry: { wave: 'sine', harmonic: 2, air: 7 },
  helicopter: { wave: 'triangle', harmonic: 2, air: 12 }, propeller: { wave: 'triangle', harmonic: 3, air: 14 },
  jet: { wave: 'sine', harmonic: 2.02, air: 22 }, zeppelin: { wave: 'sine', harmonic: 2, air: 10 },
  starship: { wave: 'sine', harmonic: 3.005, air: 16 },
};

interface MotorNodes {
  tone: OscillatorNode; overtone: OscillatorNode; pulse: OscillatorNode;
  noise: AudioBufferSourceNode; doors: AudioBufferSourceNode;
  toneLevel: GainNode; overtoneLevel: GainNode; noiseLevel: GainNode;
  filter: BiquadFilterNode; doorFilter: BiquadFilterNode;
  tremolo: GainNode; depth: GainNode; engine: GainNode; doorLevel: GainNode; pan: StereoPannerNode;
  start: number;
}

/** Retained engine and door voices: motion changes parameters; audio never drives the animation. */
export class VehicleSynth {
  private nodes?: MotorNodes;
  private readonly latches = new Map<OscillatorNode, GainNode>();

  constructor(private readonly context: AudioContext, private readonly output: AudioNode,
    readonly kind: VehicleKind, private readonly noiseBuffer: () => AudioBuffer) {}

  update(speed: number, presence: number, doorSpeed: number, pan: number, idle = false) {
    const settings = vehicleMix[this.kind], patch = patches[this.kind];
    if (presence <= 0 || settings.gain === 0 && settings.doorGain === 0) { this.stop(); return; }
    const nodes = this.nodes ?? this.start();
    const now = Math.max(this.context.currentTime, nodes.start), response = settings.responseMs / 1000;
    const amount = Math.min(1, Math.max(0, speed) / settings.fullSpeed);
    const pitch = settings.pitchHz * 2 ** (settings.speedPitch * amount / 12);
    const power = idle ? .035 : .08 + .92 * Math.sqrt(amount);
    nodes.tone.frequency.setTargetAtTime(pitch, now, response);
    nodes.overtone.frequency.setTargetAtTime(pitch * patch.harmonic, now, response);
    nodes.filter.frequency.setTargetAtTime(Math.min(this.context.sampleRate * .45, settings.pitchHz * patch.air * (1 + amount)), now, response);
    nodes.toneLevel.gain.setTargetAtTime(Math.cos(settings.noiseMix * Math.PI / 2), now, response);
    nodes.noiseLevel.gain.setTargetAtTime(Math.sin(settings.noiseMix * Math.PI / 2) * 2, now, response);
    nodes.tremolo.gain.setTargetAtTime(1 - settings.modulationDepth / 2, now, response);
    nodes.depth.gain.setTargetAtTime(settings.modulationDepth / 2, now, response);
    nodes.pulse.frequency.setTargetAtTime(settings.modulationHz * (.35 + .65 * amount), now, response);
    nodes.engine.gain.setTargetAtTime(settings.gain * power * presence, now, response);
    nodes.doorLevel.gain.setTargetAtTime(settings.doorGain * Math.sqrt(Math.min(1, Math.abs(doorSpeed))) * presence, now, .015);
    nodes.pan.pan.setTargetAtTime(Math.max(-.8, Math.min(.8, pan)), now, .06);
  }

  latch(closing: boolean, pan: number, presence = 1) {
    const settings = vehicleMix[this.kind];
    if (!settings.doorGain) return;
    const source = this.context.createOscillator(), level = this.context.createGain(), stereo = this.context.createStereoPanner();
    stereo.pan.value = Math.max(-.8, Math.min(.8, pan)); stereo.connect(this.output);
    connectCueVoice(source, level, stereo);
    const pitch = Math.max(80, settings.pitchHz * 2.2);
    scheduleCueTone(source, level, this.context.currentTime + .008, {
      fromHz: pitch, toHz: pitch * .65, decayMs: closing ? 55 : 35, gain: settings.doorGain * (closing ? .6 : .35) * presence,
      delayMs: 0, waveform: 'triangle',
    }, 1, 1);
    this.latches.set(source, level);
    source.onended = () => { this.latches.delete(source); source.disconnect(); level.disconnect(); stereo.disconnect(); };
  }

  private start(): MotorNodes {
    const tone = this.context.createOscillator(), overtone = this.context.createOscillator(), pulse = this.context.createOscillator();
    const noise = this.context.createBufferSource(), doors = this.context.createBufferSource();
    const toneLevel = this.context.createGain(), overtoneLevel = this.context.createGain(), noiseLevel = this.context.createGain();
    const filter = this.context.createBiquadFilter(), doorFilter = this.context.createBiquadFilter();
    const tremolo = this.context.createGain(), depth = this.context.createGain(), engine = this.context.createGain();
    const doorLevel = this.context.createGain(), pan = this.context.createStereoPanner(), settings = vehicleMix[this.kind];
    tone.type = patches[this.kind].wave; overtone.type = pulse.type = 'sine';
    tone.frequency.value = settings.pitchHz; overtone.frequency.value = settings.pitchHz * patches[this.kind].harmonic;
    noise.buffer = doors.buffer = this.noiseBuffer(); noise.loop = doors.loop = true;
    filter.type = 'lowpass'; filter.Q.value = .6; filter.frequency.value = settings.pitchHz * patches[this.kind].air;
    doorFilter.type = 'bandpass'; doorFilter.Q.value = .7; doorFilter.frequency.value = this.kind === 'ferry' ? 650 : 1900;
    toneLevel.gain.value = noiseLevel.gain.value = engine.gain.value = doorLevel.gain.value = depth.gain.value = 0;
    overtoneLevel.gain.value = .14;
    tone.connect(toneLevel); overtone.connect(overtoneLevel); overtoneLevel.connect(toneLevel);
    noise.connect(filter); filter.connect(noiseLevel); noiseLevel.connect(tremolo); toneLevel.connect(tremolo);
    pulse.connect(depth); depth.connect(tremolo.gain); tremolo.connect(engine); engine.connect(pan);
    doors.connect(doorFilter); doorFilter.connect(doorLevel); doorLevel.connect(pan); pan.connect(this.output);
    const start = this.context.currentTime + .008;
    for (const source of [tone, overtone, pulse, noise, doors]) source.start(start);
    return this.nodes = { tone, overtone, pulse, noise, doors, toneLevel, overtoneLevel, noiseLevel, filter, doorFilter,
      tremolo, depth, engine, doorLevel, pan, start };
  }

  stop() {
    const now = this.context.currentTime;
    for (const [source, level] of this.latches) stopCueVoice(source, level, now);
    this.latches.clear();
    const nodes = this.nodes;
    if (!nodes) return;
    this.nodes = undefined;
    for (const gain of [nodes.engine.gain, nodes.doorLevel.gain]) {
      gain.cancelAndHoldAtTime(now); gain.linearRampToValueAtTime(0, now + .06);
    }
    nodes.tone.onended = () => {
      for (const node of [nodes.tone, nodes.overtone, nodes.pulse, nodes.noise, nodes.doors, nodes.toneLevel,
        nodes.overtoneLevel, nodes.noiseLevel, nodes.filter, nodes.doorFilter, nodes.tremolo, nodes.depth,
        nodes.engine, nodes.doorLevel, nodes.pan]) node.disconnect();
    };
    for (const source of [nodes.tone, nodes.overtone, nodes.pulse, nodes.noise, nodes.doors]) source.stop(now + .09);
  }
}
