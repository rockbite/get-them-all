import { worldMix } from './CueMix';
import { wheelViewHeight } from '../game/gate/WheelFraming';

type CameraFrame = { left: number; right: number; top: number; bottom: number; zoom: number };
const smooth = (t: number) => t * t * (3 - 2 * t);

/** One retained world-SFX bus. Orthographic scene scale supplies the sense of distance. */
export class WorldAudioPerspective {
  private nodes?: { input: GainNode; filter: BiquadFilterNode };
  private gain = 1;
  private cutoff = 18000;

  constructor(private readonly context: AudioContext, private readonly output: GainNode) {}

  get input(): GainNode {
    if (!this.nodes) {
      const input = this.context.createGain(), filter = this.context.createBiquadFilter();
      input.gain.value = this.gain;
      filter.type = 'lowpass'; filter.Q.value = .5;
      filter.frequency.value = Math.min(this.context.sampleRate * .45, this.cutoff);
      input.connect(filter); filter.connect(this.output);
      this.nodes = { input, filter };
    }
    return this.nodes.input;
  }

  update(camera: CameraFrame, fullscreen = false) {
    const height = camera.top - camera.bottom, width = camera.right - camera.left;
    const scale = wheelViewHeight(width / height, 1, 0) * camera.zoom / height;
    // Preserve the authored mix at normal scale, with gentle boosts near and a floor far away.
    const stops = Math.log2(scale);
    const far = smooth(Math.min(1, Math.max(0, -stops / 2)));
    const near = smooth(Math.min(1, Math.max(0, stops / 2)));
    const gain = 10 ** ((3 * near - 8 * far) / 20), cutoff = (fullscreen ? worldMix.fullscreenCutoffHz : 18000) * (6000 / 18000) ** far;
    if (gain === this.gain && cutoff === this.cutoff) return;
    this.gain = gain; this.cutoff = cutoff;
    if (!this.nodes) return;
    const now = this.context.currentTime;
    this.nodes.input.gain.setTargetAtTime(gain, now, .12);
    this.nodes.filter.frequency.setTargetAtTime(Math.min(this.context.sampleRate * .45, cutoff), now, .18);
  }

  destroy() {
    this.nodes?.input.disconnect(); this.nodes?.filter.disconnect(); this.nodes = undefined;
  }
}
