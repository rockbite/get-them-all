import { masterMix } from './MasterMix';
import { masterParameters } from './MasterSettings';

export interface MasterMeters {
  ready: boolean; error: string; inputPeakDb: number; inputRmsDb: number; outputPeakDb: number; outputRmsDb: number;
  inputHoldDb: number; outputHoldDb: number; reductionDb: number; inputOvers: number; guards: number;
}
const db = (amplitude: number) => amplitude > 0 ? Math.max(-120, 20 * Math.log10(amplitude)) : -Infinity;

/** Every game sound reaches this one bus; the worklet performs gain, peak protection and stereo metering. */
export class MasterAudioBus {
  readonly input: GainNode;
  readonly meters: MasterMeters = { ready: false, error: '', inputPeakDb: -Infinity, inputRmsDb: -Infinity,
    outputPeakDb: -Infinity, outputRmsDb: -Infinity, inputHoldDb: -Infinity, outputHoldDb: -Infinity,
    reductionDb: 0, inputOvers: 0, guards: 0 };
  readonly ready: Promise<void>;
  private processor?: AudioWorkletNode;
  private monitoring = false;
  private active = true;
  private disposed = false;

  constructor(private readonly context: AudioContext) {
    this.input = context.createGain();
    this.input.gain.value = 1;
    this.ready = this.load();
  }
  private async load() {
    try {
      await this.context.audioWorklet.addModule(new URL('./master-limiter.worklet.js', import.meta.url));
      if (this.disposed) return;
      const node = this.processor = new AudioWorkletNode(this.context, 'game-master-limiter', {
        numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2], channelCount: 2, channelCountMode: 'explicit',
        parameterData: { ...masterMix },
      });
      node.port.onmessage = ({ data }) => {
        if (!this.active || !this.monitoring) return;
        const m = this.meters;
        m.inputPeakDb = db(data.prePeak); m.inputRmsDb = db(data.preRms);
        m.outputPeakDb = db(data.postPeak); m.outputRmsDb = db(data.postRms);
        m.inputHoldDb = Math.max(m.inputHoldDb, m.inputPeakDb); m.outputHoldDb = Math.max(m.outputHoldDb, m.outputPeakDb);
        m.reductionDb = data.reductionDb; m.inputOvers += data.inputOvers; m.guards += data.guards;
      };
      node.addEventListener('processorerror', () => {
        this.meters.ready = false; this.meters.error = 'Master audio processor stopped.';
        console.error(this.meters.error);
      });
      this.input.connect(node); node.connect(this.context.destination);
      this.meters.ready = true; this.refresh(); this.monitor(this.monitoring);
    } catch (error) {
      if (this.disposed) return;
      this.meters.error = 'Master audio unavailable: ' + String(error);
      console.error(this.meters.error);
    }
  }
  refresh() {
    if (!this.processor) return;
    for (const { key } of masterParameters)
      this.processor.parameters.get(key)!.setValueAtTime(masterMix[key], this.context.currentTime);
  }
  monitor(enabled: boolean) {
    this.monitoring = enabled;
    this.processor?.port.postMessage({ type: 'monitor', enabled: enabled && this.active });
  }
  resetMeters() {
    Object.assign(this.meters, { inputPeakDb: -Infinity, inputRmsDb: -Infinity, outputPeakDb: -Infinity,
      outputRmsDb: -Infinity, inputHoldDb: -Infinity, outputHoldDb: -Infinity, reductionDb: 0, inputOvers: 0, guards: 0 });
    this.processor?.port.postMessage({ type: 'meters-reset' });
  }
  setActive(active: boolean) {
    this.active = active;
    this.input.gain.setTargetAtTime(active ? 1 : 0, this.context.currentTime, .008);
    if (!active) { this.resetMeters(); this.processor?.port.postMessage({ type: 'reset' }); }
    this.monitor(this.monitoring);
  }
  destroy() {
    this.disposed = true; this.input.disconnect(); this.processor?.disconnect();
    if (this.processor) { this.processor.port.onmessage = null; this.processor.port.close(); }
  }
}
