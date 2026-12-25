/** Shared by the audio worklet and offline tests. Stereo-linked, 5 ms lookahead, no sample-loop allocation. */
export class MasterLimiterDSP {
  constructor(rate) {
    this.rate = rate;
    this.delay = Math.max(1, Math.round(rate * .005));
    this.left = new Float32Array(this.delay + 1);
    this.right = new Float32Array(this.delay + 1);
    this.peaks = new Float64Array(this.delay + 2);
    this.positions = new Float64Array(this.delay + 2);
    this.attack = Math.exp(-1 / (rate * .0005));
    this.driveSlew = 1 - Math.exp(-1 / (rate * .01));
    this.releaseMs = 0;
    this.reset();
  }

  reset() {
    this.left.fill(0); this.right.fill(0);
    this.index = this.head = this.tail = this.frame = 0;
    this.gain = this.drive = 1;
    this.clearMeter();
  }
  clearMeter() {
    this.frames = this.prePeak = this.postPeak = this.preSum = this.postSum = 0;
    this.inputOvers = this.guards = 0; this.minGain = 1;
  }

  process(inputL, inputR, outputL, outputR, driveDb, ceilingDb, releaseMs, meter = false) {
    const targetDrive = 10 ** (driveDb / 20);
    // Leave one float32 rounding margin beneath the selected digital sample ceiling.
    const ceiling = 10 ** (ceilingDb / 20) * (1 - 1e-7);
    if (releaseMs !== this.releaseMs) {
      this.releaseMs = releaseMs;
      this.release = Math.exp(-1 / (this.rate * releaseMs / 1000));
    }
    const ringLength = this.left.length, queueLength = this.peaks.length;
    for (let i = 0; i < outputL.length; i++) {
      let rawL = inputL ? inputL[i] : 0, rawR = inputR ? inputR[i] : rawL;
      if (!Number.isFinite(rawL)) rawL = 0;
      if (!Number.isFinite(rawR)) rawR = 0;
      this.drive += (targetDrive - this.drive) * this.driveSlew;
      const left = rawL * this.drive, right = rawR * this.drive;
      const peak = Math.max(Math.abs(left), Math.abs(right));
      while (this.head !== this.tail && this.positions[this.head] < this.frame - this.delay)
        this.head = (this.head + 1) % queueLength;
      while (this.head !== this.tail) {
        const last = (this.tail + queueLength - 1) % queueLength;
        if (this.peaks[last] > peak) break;
        this.tail = last;
      }
      this.peaks[this.tail] = peak; this.positions[this.tail] = this.frame;
      this.tail = (this.tail + 1) % queueLength;
      const maximum = this.peaks[this.head];
      const target = maximum > ceiling ? ceiling / maximum : 1;
      const response = target < this.gain ? this.attack : this.release;
      this.gain = target + (this.gain - target) * response;
      this.left[this.index] = left; this.right[this.index] = right;
      this.index = (this.index + 1) % ringLength;
      const unboundedL = this.left[this.index] * this.gain, unboundedR = this.right[this.index] * this.gain;
      const outL = Math.max(-ceiling, Math.min(ceiling, unboundedL));
      const outR = Math.max(-ceiling, Math.min(ceiling, unboundedR));
      outputL[i] = outL; outputR[i] = outR;
      if (meter) {
        this.prePeak = Math.max(this.prePeak, Math.abs(rawL), Math.abs(rawR));
        this.postPeak = Math.max(this.postPeak, Math.abs(outL), Math.abs(outR));
        this.preSum += rawL * rawL + rawR * rawR;
        this.postSum += outL * outL + outR * outR;
        this.minGain = Math.min(this.minGain, this.gain);
        if (Math.max(Math.abs(rawL), Math.abs(rawR)) >= 1) this.inputOvers++;
        if (Math.max(Math.abs(unboundedL), Math.abs(unboundedR)) > ceiling) this.guards++;
        this.frames++;
      }
      this.frame++;
    }
  }

  meter() {
    return { prePeak: this.prePeak, postPeak: this.postPeak,
      preRms: this.frames ? Math.sqrt(this.preSum / (2 * this.frames)) : 0,
      postRms: this.frames ? Math.sqrt(this.postSum / (2 * this.frames)) : 0,
      reductionDb: Math.max(0, -20 * Math.log10(Math.max(1e-12, this.minGain))),
      inputOvers: this.inputOvers, guards: this.guards };
  }
}

// This self-contained JS module is shipped unchanged; importing the DSP in Node never registers a processor.
if (typeof registerProcessor === 'function') {
  class GameMasterLimiter extends AudioWorkletProcessor {
    static get parameterDescriptors() {
      return [
        { name: 'driveDb', defaultValue: 6, minValue: -12, maxValue: 24, automationRate: 'k-rate' },
        { name: 'ceilingDb', defaultValue: -1, minValue: -12, maxValue: -.1, automationRate: 'k-rate' },
        { name: 'releaseMs', defaultValue: 100, minValue: 20, maxValue: 500, automationRate: 'k-rate' },
      ];
    }
    constructor() {
      super();
      this.dsp = new MasterLimiterDSP(sampleRate); this.monitoring = false;
      this.port.onmessage = ({ data }) => {
        if (data.type === 'monitor') { this.monitoring = data.enabled; this.dsp.clearMeter(); }
        if (data.type === 'reset') this.dsp.reset();
        if (data.type === 'meters-reset') this.dsp.clearMeter();
      };
    }
    process(inputs, outputs, parameters) {
      const output = outputs[0];
      if (!output || !output.length) return true;
      const input = inputs[0];
      this.dsp.process(input?.[0], input?.[1], output[0], output[1],
        parameters.driveDb[0], parameters.ceilingDb[0], parameters.releaseMs[0], this.monitoring);
      if (this.monitoring && this.dsp.frames >= sampleRate / 20) {
        this.port.postMessage(this.dsp.meter()); this.dsp.clearMeter();
      }
      return true;
    }
  }
  registerProcessor('game-master-limiter', GameMasterLimiter);
}
