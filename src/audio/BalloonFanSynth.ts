import { cueMix } from './CueMix';

interface FanNodes {
  motor: OscillatorNode; twin: OscillatorNode; blades: OscillatorNode; air: AudioBufferSourceNode;
  motorLevel: GainNode; twinLevel: GainNode; bladeDepth: GainNode; chop: GainNode;
  filter: BiquadFilterNode; envelope: GainNode; pan: StereoPannerNode;
}

/** Twin electric propellers: a soft beating motor under pulsed, filtered air. No sampled audio. */
export class BalloonFanSynth {
  private noise?: AudioBuffer;
  private nodes?: FanNodes;
  private tail?: FanNodes;
  private timer?: ReturnType<typeof setInterval>;
  private lastFeed = 0;
  private quietSince?: number;
  private previewUntil = 0;

  constructor(private readonly context: AudioContext, private readonly output: GainNode,
    private readonly worldOutput?: () => AudioNode) {}
  get previewing() { return this.previewUntil > this.context.currentTime; }

  preview() {
    this.stop();
    this.previewUntil = this.context.currentTime + 3;
    this.update(1, 1, 0);
  }
  stopPreview() { if (this.previewUntil) this.stop(); }

  update(speed: number, presence: number, pan: number) {
    const now = this.context.currentTime, mix = cueMix.balloonFan;
    if (this.previewing) {
      const elapsed = 3 - (this.previewUntil - now);
      speed = elapsed < .65 ? .25 + .75 * elapsed / .65 : Math.min(1, 3 - elapsed);
      presence = 1; pan = 0;
    }
    speed = Math.max(0, Math.min(1, speed));
    presence = Math.max(0, Math.min(1, presence));
    this.lastFeed = now;
    const moving = speed > .015 && presence > .005 && mix.gain > 0;
    if (!this.nodes && !moving) return;
    const pitch = 2 ** (mix.semitones / 12), nodes = this.nodes ?? this.start(speed, pitch);
    const hz = (70 + 120 * speed) * pitch;
    nodes.motor.frequency.setTargetAtTime(hz, now, .07);
    nodes.twin.frequency.setTargetAtTime(hz * 1.012, now, .07);
    nodes.blades.frequency.setTargetAtTime((5 + 22 * speed) * pitch, now, .07);
    nodes.filter.frequency.setTargetAtTime(Math.min(this.context.sampleRate * .45, (400 + 1100 * speed) * pitch), now, .09);
    nodes.pan.pan.setTargetAtTime(Math.max(-1, Math.min(1, pan)), now, .09);
    nodes.envelope.gain.setTargetAtTime(moving ? .035 * mix.gain * speed ** .7 * presence : 0, now, .07);
    if (moving) this.quietSince = undefined;
    else this.quietSince ??= now;
  }

  private start(speed: number, pitch: number) {
    if (!this.noise) {
      this.noise = this.context.createBuffer(1, this.context.sampleRate, this.context.sampleRate);
      const data = this.noise.getChannelData(0);
      let seed = 0x327a9c51;
      for (let i = 0; i < data.length; i++) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        data[i] = seed / 2147483648 - 1;
      }
    }
    const motor = this.context.createOscillator(), twin = this.context.createOscillator(), blades = this.context.createOscillator();
    const air = this.context.createBufferSource(), filter = this.context.createBiquadFilter();
    const motorLevel = this.context.createGain(), twinLevel = this.context.createGain(), bladeDepth = this.context.createGain();
    const chop = this.context.createGain(), envelope = this.context.createGain(), pan = this.context.createStereoPanner();
    motor.type = twin.type = 'triangle'; blades.type = 'sine';
    motor.frequency.value = (70 + 120 * speed) * pitch; twin.frequency.value = motor.frequency.value * 1.012;
    blades.frequency.value = (5 + 22 * speed) * pitch;
    motorLevel.gain.value = .18; twinLevel.gain.value = .12;
    chop.gain.value = .72; bladeDepth.gain.value = .28; envelope.gain.value = 0;
    filter.type = 'bandpass'; filter.Q.value = .65;
    filter.frequency.value = Math.min(this.context.sampleRate * .45, (400 + 1100 * speed) * pitch);
    air.buffer = this.noise; air.loop = true;
    motor.connect(motorLevel); motorLevel.connect(envelope);
    twin.connect(twinLevel); twinLevel.connect(envelope);
    air.connect(filter); filter.connect(chop); chop.connect(envelope);
    blades.connect(bladeDepth); bladeDepth.connect(chop.gain);
    envelope.connect(pan); pan.connect(!this.previewing && this.worldOutput ? this.worldOutput() : this.output);
    const nodes = { motor, twin, blades, air, motorLevel, twinLevel, bladeDepth, chop, filter, envelope, pan };
    this.nodes = nodes;
    motor.start(); twin.start(); blades.start(); air.start();
    this.timer = setInterval(this.checkIdle, 100);
    return nodes;
  }

  private readonly checkIdle = () => {
    const now = this.context.currentTime;
    if (this.previewUntil) {
      if (this.previewing) this.update(0, 0, 0);
      else this.stop();
      return;
    }
    // Stops a propeller left sounding by a hidden scene or a stalled render loop.
    if (now - this.lastFeed > .4) { this.stop(); return; }
    if (this.quietSince !== undefined && now - this.quietSince > .4) this.stop();
  };

  stop() {
    clearInterval(this.timer); this.timer = undefined; this.previewUntil = 0; this.quietSince = undefined;
    if (!this.nodes) return;
    if (this.tail) this.dispose(this.tail);
    const nodes = this.nodes; this.nodes = undefined; this.tail = nodes;
    const now = this.context.currentTime;
    nodes.envelope.gain.cancelScheduledValues(now);
    nodes.envelope.gain.setTargetAtTime(0, now, .008);
    nodes.motor.onended = () => { this.dispose(nodes); if (this.tail === nodes) this.tail = undefined; };
    nodes.motor.stop(now + .05); nodes.twin.stop(now + .05); nodes.blades.stop(now + .05); nodes.air.stop(now + .05);
  }

  private dispose(nodes: FanNodes) {
    nodes.motor.onended = null;
    nodes.motor.disconnect(); nodes.twin.disconnect(); nodes.blades.disconnect(); nodes.air.disconnect();
    nodes.motorLevel.disconnect(); nodes.twinLevel.disconnect(); nodes.bladeDepth.disconnect(); nodes.chop.disconnect();
    nodes.filter.disconnect(); nodes.envelope.disconnect(); nodes.pan.disconnect();
  }

  destroy() {
    this.stop();
    if (this.tail) { this.dispose(this.tail); this.tail = undefined; }
  }
}
