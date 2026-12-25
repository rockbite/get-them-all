import { Vector3, type Camera, type Object3D } from 'three/webgpu';
import { vehicleAudioSources, type VehicleAudioSource } from './VehicleAudioSources';
import { vehicleMix } from './VehicleMix';
import { VehicleSynth } from './VehicleSynth';
import type { VehicleKind } from './VehicleSettings';

interface Tracked {
  synth: VehicleSynth; position: Vector3; door: number; phase: string; visible: boolean; seen: boolean;
}
function shown(object: Object3D) {
  for (let node: Object3D | null = object; node; node = node.parent) if (!node.visible) return false;
  return true;
}

/** One motor per visible transport. A shared procedural noise buffer serves every vehicle and preview. */
export class VehicleAudio {
  private readonly tracked = new Map<VehicleAudioSource, Tracked>();
  private readonly point = new Vector3();
  private readonly screen = new Vector3();
  private buffer?: AudioBuffer;
  private watchdog?: ReturnType<typeof setInterval>;
  private lastFeed = 0;
  private previewTimer?: ReturnType<typeof setInterval>;
  private previewVoice?: VehicleSynth;
  private cancelPreview?: () => void;

  constructor(private readonly context: AudioContext, private readonly output: AudioNode,
    private readonly worldOutput: () => AudioNode) {}

  update(camera: Camera, dt: number, playing: boolean) {
    if (!playing) { this.stopWorld(); return; }
    this.lastFeed = this.context.currentTime;
    this.watchdog ??= setInterval(() => { if (this.context.currentTime - this.lastFeed > .4) this.stopWorld(); }, 100);
    for (const state of this.tracked.values()) state.seen = false;
    for (const source of vehicleAudioSources) {
      let state = this.tracked.get(source);
      if (!state) {
        state = { synth: new VehicleSynth(this.context, this.worldOutput(), source.kind, this.noise), position: new Vector3(),
          door: source.stop.boarding, phase: source.stop.phase, visible: false, seen: true };
        this.tracked.set(source, state);
      }
      state.seen = true;
      const object = source.stop.motionObject, phase = source.stop.phase;
      object.getWorldPosition(this.point); this.screen.copy(this.point).project(camera);
      const edge = Math.max(Math.abs(this.screen.x), Math.abs(this.screen.y));
      const visible = source.stop.active && !!source.root.parent && shown(object) && phase !== 'away' && edge < 1.18
        && this.screen.z >= -1 && this.screen.z <= 1;
      if (visible) {
        const rolling = phase === 'arriving' || phase === 'departing';
        const speed = state.visible && dt > 0 && rolling ? this.point.distanceTo(state.position) / dt : 0;
        const doorSpeed = state.visible && dt > 0 ? (source.stop.boarding - state.door) / dt : 0;
        const pan = this.screen.x * .65, presence = Math.min(1, (1.18 - edge) / .2);
        state.synth.update(speed, presence, doorSpeed, pan, !rolling);
        if (state.visible && state.phase !== phase && (phase === 'unloading' || phase === 'departing'))
          state.synth.latch(phase === 'departing', pan, presence);
      } else state.synth.stop();
      state.position.copy(this.point); state.door = source.stop.boarding; state.phase = phase; state.visible = visible;
    }
    for (const [source, state] of this.tracked) if (!state.seen) { state.synth.stop(); this.tracked.delete(source); }
  }

  preview(kind: VehicleKind, signal: AbortSignal) {
    this.stopPreview();
    if (signal.aborted || vehicleMix[kind].gain === 0 && vehicleMix[kind].doorGain === 0) return false;
    const voice = this.previewVoice = new VehicleSynth(this.context, this.output, kind, this.noise);
    const start = this.context.currentTime;
    let previousDoor = 0, previousPhase = 0, previousAt = start;
    const pump = () => {
      if (signal.aborted || document.hidden || this.context.state !== 'running') { this.stopPreview(); return; }
      const now = this.context.currentTime, at = (now - start) % 5.8;
      const phase = at < 1.6 ? 0 : at < 2 ? 1 : at < 3 ? 2 : at < 3.4 ? 3 : at < 5 ? 4 : 5;
      const door = phase === 1 ? (at - 1.6) / .4 : phase === 2 ? 1 : phase === 3 ? 1 - (at - 3) / .4 : 0;
      const moving = phase === 0 || phase === 4;
      const u = phase === 0 ? at / 1.6 : phase === 4 ? (at - 3.4) / 1.6 : 0;
      const speed = moving ? Math.sin(u * Math.PI) * vehicleMix[kind].fullSpeed : 0;
      const presence = phase === 5 ? 0 : phase === 0 ? Math.min(1, u * 3) : phase === 4 ? Math.min(1, (1 - u) * 3) : 1;
      voice.update(speed, presence, now > previousAt ? (door - previousDoor) / (now - previousAt) : 0,
        phase === 0 ? -.5 * (1 - u) : phase === 4 ? .5 * u : 0, !moving);
      if (phase !== previousPhase && (phase === 2 || phase === 4)) voice.latch(phase === 4, 0);
      previousDoor = door; previousPhase = phase; previousAt = now;
    };
    signal.addEventListener('abort', this.stopPreview, { once: true });
    this.cancelPreview = () => { signal.removeEventListener('abort', this.stopPreview); };
    pump(); this.previewTimer = setInterval(pump, 25);
    return true;
  }

  private readonly noise = () => {
    if (!this.buffer) {
      this.buffer = this.context.createBuffer(1, this.context.sampleRate, this.context.sampleRate);
      const data = this.buffer.getChannelData(0);
      let seed = 0x57a413c9;
      for (let i = 0; i < data.length; i++) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        data[i] = seed / 2147483648 - 1;
      }
    }
    return this.buffer;
  };

  stopWorld() {
    clearInterval(this.watchdog); this.watchdog = undefined;
    for (const state of this.tracked.values()) { state.synth.stop(); state.visible = false; }
  }
  readonly stopPreview = () => {
    clearInterval(this.previewTimer); this.previewTimer = undefined;
    this.cancelPreview?.(); this.cancelPreview = undefined;
    this.previewVoice?.stop(); this.previewVoice = undefined;
  };
  stop() { this.stopWorld(); this.stopPreview(); }
  destroy() { this.stop(); this.tracked.clear(); }
}
