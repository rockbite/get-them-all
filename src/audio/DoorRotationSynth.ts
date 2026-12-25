import { doorRotationMix } from './DoorRotationMix';

interface RotationNodes {
  tone: OscillatorNode; noise: AudioBufferSourceNode;
  toneLevel: GainNode; noiseLevel: GainNode; filter: BiquadFilterNode; envelope: GainNode;
}

/** A quiet bearing tone and filtered air noise, independent of hand-input tick cues. */
export class DoorRotationSynth {
  private noiseBuffer?: AudioBuffer;
  private nodes?: RotationNodes;
  private tail?: RotationNodes;
  private timer?: ReturnType<typeof setInterval>;
  private lastFeed = 0;
  private quietSince?: number;

  constructor(private readonly context: AudioContext, private readonly output: GainNode,
    private readonly worldOutput?: () => AudioNode) {}

  update(angularSpeed: number, audition = false) {
    const settings = doorRotationMix, speed = Math.abs(angularSpeed), now = this.context.currentTime;
    this.lastFeed = now;
    const moving = speed > .015 && settings.gain > 0;
    if (!this.nodes && !moving) return;
    const nodes = this.nodes ?? this.start(audition);
    const amount = moving ? Math.min(1, speed / settings.fullSpeed) : 0;
    const volume = settings.gain * Math.sqrt(amount), response = settings.responseMs / 1000;
    nodes.tone.frequency.setTargetAtTime(settings.toneHz + settings.toneRiseHz * amount, now, response);
    nodes.filter.frequency.setTargetAtTime(Math.min(this.context.sampleRate * .45, settings.noiseHz + settings.noiseRiseHz * amount), now, response);
    nodes.toneLevel.gain.setTargetAtTime(Math.cos(settings.noiseMix * Math.PI / 2), now, response);
    nodes.noiseLevel.gain.setTargetAtTime(Math.sin(settings.noiseMix * Math.PI / 2) * 2, now, response);
    nodes.envelope.gain.setTargetAtTime(volume, now, response);
    if (moving) this.quietSince = undefined;
    else this.quietSince ??= now;
  }

  private start(audition: boolean) {
    // Procedural noise is generated in memory once; no recording, fetch or decoder.
    if (!this.noiseBuffer) {
      this.noiseBuffer = this.context.createBuffer(1, this.context.sampleRate, this.context.sampleRate);
      const data = this.noiseBuffer.getChannelData(0);
      let seed = 0x52a37b91;
      for (let i = 0; i < data.length; i++) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        data[i] = seed / 2147483648 - 1;
      }
    }
    const tone = this.context.createOscillator(), noise = this.context.createBufferSource();
    const toneLevel = this.context.createGain(), noiseLevel = this.context.createGain();
    const filter = this.context.createBiquadFilter(), envelope = this.context.createGain();
    tone.type = 'triangle'; tone.frequency.value = doorRotationMix.toneHz;
    noise.buffer = this.noiseBuffer; noise.loop = true;
    filter.type = 'bandpass'; filter.Q.value = .7; filter.frequency.value = doorRotationMix.noiseHz;
    toneLevel.gain.value = noiseLevel.gain.value = envelope.gain.value = 0;
    tone.connect(toneLevel); toneLevel.connect(envelope);
    noise.connect(filter); filter.connect(noiseLevel); noiseLevel.connect(envelope);
    envelope.connect(!audition && this.worldOutput ? this.worldOutput() : this.output);
    this.nodes = { tone, noise, toneLevel, noiseLevel, filter, envelope };
    tone.start(); noise.start();
    this.timer = setInterval(this.checkIdle, 100);
    return this.nodes;
  }

  private readonly checkIdle = () => {
    const now = this.context.currentTime;
    // A stalled render loop cannot leave a motor drone running indefinitely.
    if (now - this.lastFeed > .4 && this.quietSince === undefined) {
      this.nodes?.envelope.gain.setTargetAtTime(0, now, .04); this.quietSince = now - .3;
    }
    if (this.quietSince !== undefined && now - this.quietSince > .5) this.stop();
  };

  stop() {
    clearInterval(this.timer); this.timer = undefined; this.quietSince = undefined;
    if (!this.nodes) return;
    if (this.tail) this.dispose(this.tail);
    const nodes = this.nodes; this.nodes = undefined; this.tail = nodes;
    const now = this.context.currentTime;
    nodes.envelope.gain.cancelScheduledValues(now);
    nodes.envelope.gain.setTargetAtTime(0, now, .008);
    nodes.tone.onended = () => { this.dispose(nodes); if (this.tail === nodes) this.tail = undefined; };
    nodes.tone.stop(now + .05); nodes.noise.stop(now + .05);
  }

  private dispose(nodes: RotationNodes) {
    nodes.tone.onended = null;
    nodes.tone.disconnect(); nodes.noise.disconnect(); nodes.filter.disconnect();
    nodes.toneLevel.disconnect(); nodes.noiseLevel.disconnect(); nodes.envelope.disconnect();
  }

  destroy() {
    clearInterval(this.timer);
    for (const nodes of [this.nodes, this.tail]) if (nodes) {
      nodes.tone.stop(); nodes.noise.stop(); this.dispose(nodes);
    }
    this.nodes = this.tail = undefined;
  }
}
