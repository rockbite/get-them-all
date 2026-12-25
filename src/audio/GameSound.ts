import { voiceMix } from './VoiceMix';
import { monsterCueMix, monsterCueVariation, tuneMonsterCue } from './MonsterCueMix';
import { scheduleWheelTick, wheelSynth } from './WheelSynth';

import { cues, type Cue, type SynthTone } from './CueCatalog';
import { EventSynth } from './EventSynth';
import { cueMix } from './CueMix';
import { connectCueVoice, scheduleCueTone, stopCueVoice } from './CueSynth';
import { SynthMusic, type MusicPlayback, type MusicPreview } from './SynthMusic';
import { VoiceSynth } from './VoiceSynth';
import type { VoiceId } from './VoiceSettings';
import type { DrawnVoice } from './VoiceDrawing';
import { DoorRotationSynth } from './DoorRotationSynth';
import { doorRotationMix } from './DoorRotationMix';
import { BalloonFanSynth } from './BalloonFanSynth';
import { WorldAudioPerspective } from './WorldAudioPerspective';
import { ManagerCheerSynth } from './ManagerCheerSynth';
import { MasterAudioBus } from './MasterAudioBus';
import { VehicleAudio } from './VehicleAudio';
import type { VehicleKind } from './VehicleSettings';
import type { Camera } from 'three/webgpu';

let bank: GameSound | undefined;
let cueCount = 0;
export function playSound(cue: Cue, signal?: AbortSignal, pitchOffset = 0) { cueCount++; bank?.play(cue, false, signal, pitchOffset); }
export const playEventSound = (tones: readonly SynthTone[], pan: number, signal: AbortSignal, cue?: string) =>
  bank?.eventSound(tones, pan, signal, cue) ?? false;

/** A purchase or navigation cue produced by the action takes the place of its ordinary click. */
export function activateWithSound(action: () => void, fallback: 'button' | 'tab') {
  const before = cueCount;
  action();
  if (cueCount === before) playSound(fallback);
}
export const playWheelTick = (speed: number, accent: boolean) => bank?.wheel(speed, accent);
export const previewCue = async (cue: Cue) => bank?.previewCue(cue) ?? false;
export const previewWheelTick = async (speed: number, accent: boolean, signal?: AbortSignal) => bank?.previewWheel(speed, accent, signal) ?? false;
export const refreshSoundVolume = () => bank?.refreshVolume();
export const previewMusic = (progress?: number, options?: MusicPreview) => bank?.musicPreview(progress, options);
export const suppressMusic = (suppressed: boolean) => bank?.musicSuppressed(suppressed);
export const previewMonsterCue = async (tones: readonly SynthTone[], cue: string, signal: AbortSignal) =>
  bank?.previewEventCue(tones, cue, signal) ?? false;
export const playEventCheer = (pan: number, signal: AbortSignal) =>
  bank?.eventShout(pan, signal) ?? false;
export const beginCrowdFlight = (pan = 0) => bank?.beginFlight(pan) ?? false;
export const landCrowdFlight = (pan = 0) => bank?.landFlight(pan) ?? false;
export const previewCrowdVoice = async (voice: VoiceId, signal?: AbortSignal, drawing?: DrawnVoice, mutate = false) =>
  bank?.previewVoice(voice, signal, drawing, mutate) ?? false;
export const suppressCrowdVoices = (suppressed: boolean) => bank?.voicesSuppressed(suppressed);
export const suppressDoorRotation = (suppressed: boolean) => bank?.rotationSuppressed(suppressed);
export const previewDoorRotation = async (speed: number, signal: AbortSignal) => bank?.previewRotation(speed, signal) ?? false;
export const setDoorPreviewSpeed = (speed: number) => bank?.rotationPreviewSpeed(speed);
export function finishLevelMusic() { if (bank?.musicFinish()) ++cueCount; }
export const startNextLevelMusic = () => bank?.musicNextLevel();
export const updateBalloonFans = (speed: number, presence: number, pan: number) => bank?.updateBalloonFans(speed, presence, pan);
export const suppressBalloonFans = (suppressed: boolean) => bank?.fansSuppressed(suppressed);
export const previewBalloonFans = async (signal: AbortSignal) => bank?.previewFans(signal) ?? false;
export const playManagerCheer = (character: string, signal?: AbortSignal) => bank?.managerCheer(character, signal) ?? false;
export const previewManagerCheer = async (signal: AbortSignal) => bank?.previewManagerCheer(signal) ?? false;
export const readMasterMeters = () => bank?.master.meters;
export const monitorMasterAudio = (enabled: boolean) => bank?.master.monitor(enabled);
export const resetMasterMeters = () => bank?.master.resetMeters();
export const suppressEventSounds = (suppressed: boolean) => bank?.eventSoundsSuppressed(suppressed);
export const suppressVehicles = (suppressed: boolean) => bank?.vehiclesSuppressed(suppressed);
export const previewVehicle = async (kind: VehicleKind, signal: AbortSignal) => bank?.previewVehicle(kind, signal) ?? false;

export class GameSound {
  readonly master: MasterAudioBus;
  private readonly output: GainNode;
  private readonly worldAudio: WorldAudioPerspective;
  private readonly voices = new Set<AudioScheduledSourceNode>();
  private readonly upgradeVoices = new Set<AudioScheduledSourceNode>();
  private readonly announcementVoices = new Set<AudioScheduledSourceNode>();
  private readonly lastCue = new Map<Cue, number>();
  private active = true;
  private unlocked = false;
  private readonly pendingTaps = new Map<Cue, { time: number; signal?: AbortSignal; pitchOffset: number }>();
  private readonly music?: SynthMusic;
  private readonly musicPlayback?: MusicPlayback;
  private crowdVoices?: VoiceSynth;
  private suppressVoices = false;
  private rotation?: DoorRotationSynth;
  private suppressRotation = false;
  private previewRotationSpeed?: number;
  private stopRotationPreview?: () => void;
  private fans?: BalloonFanSynth;
  private suppressFans = false;
  private managerCheers?: ManagerCheerSynth;
  private readonly vehicles: VehicleAudio;
  private suppressVehicleAudio = false;
  private cueNoise?: AudioBuffer;
  private suppressEventAudio = false;
  private eventSynth?: EventSynth;
  private eventPreviewSynth?: EventSynth;

  static start(volume: () => number, signal: AbortSignal, music?: MusicPlayback) {
    if (typeof AudioContext === 'undefined') return;
    const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
    try { if (session) session.type = 'ambient'; } catch { /* Embedded hosts can own the audio session. */ }
    try {
      return bank = new GameSound(new AudioContext({ latencyHint: 'interactive' }), volume, signal, music);
    } catch (error) { console.warn('Game sound unavailable.', error); }
  }

  private constructor(private readonly context: AudioContext, private readonly volume: () => number, signal: AbortSignal, music?: MusicPlayback) {
    this.output = context.createGain();
    this.master = new MasterAudioBus(context);
    this.output.connect(this.master.input);
    this.worldAudio = new WorldAudioPerspective(context, this.output);
    this.vehicles = new VehicleAudio(context, this.output, () => this.worldAudio.input);
    if (music) this.music = new SynthMusic(context, music, this.master.input);
    this.musicPlayback = music;
    this.refreshVolume();
    void this.master.ready.then(() => {
      if (!this.master.meters.ready || !this.active) return;
      const taps = [...this.pendingTaps]; this.pendingTaps.clear();
      for (const [key, tap] of taps) if (!tap.signal?.aborted && performance.now() - tap.time < 100) this.play(key, false, tap.signal, tap.pitchOffset);
    });
    context.addEventListener('statechange', () => {
      this.syncMusic();
      if (context.state !== 'running') { this.rotation?.stop(); this.fans?.stop(); this.vehicles.stop(); this.eventSynth?.stop(); this.eventPreviewSynth?.stop(); return; }
      const taps = [...this.pendingTaps];
      this.pendingTaps.clear();
      for (const [key, tap] of taps) if (!tap.signal?.aborted && performance.now() - tap.time < 100) this.play(key, false, tap.signal, tap.pitchOffset);
    }, { signal });
    const unlock = () => {
      if (!this.active || document.hidden) return;
      this.unlocked = true;
      if (context.state !== 'running') void context.resume().catch(() => {});
      this.syncMusic();
    };
    for (const type of ['pointerdown', 'pointerup', 'touchend', 'keydown']) {
      window.addEventListener(type, unlock, { capture: true, passive: true, signal });
    }
    signal.addEventListener('abort', () => {
      if (bank === this) bank = undefined;
      this.setActive(false);
      this.music?.destroy();
      this.rotation?.destroy();
      this.fans?.destroy();
      this.vehicles.destroy();
      this.worldAudio.destroy();
      this.master.destroy();
      void context.close().catch(() => {});
    }, { once: true });
  }

  refreshVolume() {
    this.master.refresh();
    this.output.gain.value = this.volume();
    this.music?.refresh();
    if (this.output.gain.value <= 0) { this.rotation?.stop(); this.fans?.stop(); this.vehicles.stop(); this.eventSynth?.stop(); this.eventPreviewSynth?.stop(); }
  }

  setActive(active: boolean) {
    this.active = active;
    this.master.setActive(active);
    if (!active) {
      for (const voice of this.voices) voice.stop();
      this.crowdVoices?.stop();
      this.managerCheers?.stop();
      this.pendingTaps.clear();
      this.stopRotationPreview?.(); this.rotation?.stop();
      this.fans?.stop();
      this.vehicles.stop();
      this.eventSynth?.stop(); this.eventPreviewSynth?.stop();
    }
    if (active && this.unlocked && this.context.state !== 'running') void this.context.resume().catch(() => {});
    this.syncMusic();
  }

  private syncMusic() { this.music?.setActive(this.active && this.unlocked && this.context.state === 'running'); }
  musicPreview(progress?: number, options?: MusicPreview) { this.music?.preview(progress, options); }
  musicSuppressed(suppressed: boolean) { this.music?.setSuppressed(suppressed); }
  musicFinish() {
    const finished = this.music?.finish() ?? false;
    if (finished) this.voice('cheer', false, 0, undefined, undefined, false, true);
    return finished;
  }
  musicNextLevel() { this.music?.nextLevel(); }
  updateWorldPerspective(camera: Parameters<WorldAudioPerspective['update']>[0], fullscreen = false) { this.worldAudio.update(camera, fullscreen); }
  vehiclesSuppressed(suppressed: boolean) {
    this.suppressVehicleAudio = suppressed;
    if (suppressed) this.vehicles.stopWorld();
  }
  updateVehicles(camera: Camera, dt: number, playing: boolean, interrupted = false) {
    if (!this.audible || this.context.state !== 'running' || interrupted) { this.vehicles.stop(); return; }
    this.vehicles.update(camera, dt, playing && !this.suppressVehicleAudio);
  }
  async previewVehicle(kind: VehicleKind, signal: AbortSignal) {
    if (signal.aborted || !this.active || document.hidden || this.output.gain.value <= 0) return false;
    this.unlocked = true; await this.context.resume(); this.syncMusic();
    if (!this.voiceAllowed(true, signal)) return false;
    return this.vehicles.preview(kind, signal);
  }
  fansSuppressed(suppressed: boolean) {
    this.suppressFans = suppressed;
    if (suppressed) this.fans?.stop();
  }
  updateBalloonFans(speed: number, presence: number, pan: number) {
    const playback = this.musicPlayback?.state();
    if (!this.unlocked || !this.active || document.hidden || this.context.state !== 'running'
      || this.output.gain.value <= 0 || playback?.interrupted || cueMix.balloonFan.gain === 0) {
      this.fans?.stop(); return;
    }
    if (this.fans?.previewing) return;
    if (this.suppressFans || playback && !playback.playing) { this.fans?.stop(); return; }
    if (!this.fans && (speed <= .015 || presence <= .005)) return;
    this.fans ??= new BalloonFanSynth(this.context, this.output, () => this.worldAudio.input);
    this.fans.update(speed, presence, pan);
  }
  async previewFans(signal: AbortSignal) {
    if (signal.aborted || !this.active || document.hidden || this.output.gain.value <= 0 || cueMix.balloonFan.gain === 0) return false;
    this.unlocked = true; await this.context.resume();
    if (signal.aborted || !this.active || document.hidden || this.context.state !== 'running'
      || this.output.gain.value <= 0 || this.musicPlayback?.state().interrupted || cueMix.balloonFan.gain === 0) return false;
    const fans = this.fans ??= new BalloonFanSynth(this.context, this.output, () => this.worldAudio.input);
    fans.preview();
    signal.addEventListener('abort', () => fans.stopPreview(), { once: true });
    this.syncMusic();
    return true;
  }
  rotationSuppressed(suppressed: boolean) {
    this.suppressRotation = suppressed;
    if (suppressed) this.rotation?.stop();
  }

  updateRotation(angularSpeed: number, playing: boolean, interrupted = false) {
    if (!this.unlocked || !this.active || document.hidden || this.context.state !== 'running'
      || this.output.gain.value <= 0 || interrupted || doorRotationMix.gain === 0) {
      this.rotation?.stop(); return;
    }
    const preview = this.previewRotationSpeed;
    const speed = preview !== undefined ? preview * doorRotationMix.fullSpeed : playing && !this.suppressRotation ? angularSpeed : 0;
    if (!this.rotation && Math.abs(speed) <= .015) return;
    this.rotation ??= new DoorRotationSynth(this.context, this.output, () => this.worldAudio.input);
    this.rotation.update(speed, preview !== undefined);
  }

  rotationPreviewSpeed(speed: number) {
    if (this.previewRotationSpeed !== undefined) this.previewRotationSpeed = Math.max(0, Math.min(1, speed));
  }

  async previewRotation(speed: number, signal: AbortSignal) {
    if (signal.aborted || !this.active || document.hidden || this.output.gain.value <= 0 || doorRotationMix.gain === 0) return false;
    this.unlocked = true; await this.context.resume();
    if (signal.aborted || !this.active || document.hidden || this.context.state !== 'running'
      || this.output.gain.value <= 0 || this.musicPlayback?.state().interrupted) return false;
    this.stopRotationPreview?.();
    this.rotation?.stop();
    this.previewRotationSpeed = Math.max(0, Math.min(1, speed));
    const stop = () => {
      signal.removeEventListener('abort', stop); this.stopRotationPreview = undefined;
      this.previewRotationSpeed = undefined; this.rotation?.stop();
    };
    this.stopRotationPreview = stop; signal.addEventListener('abort', stop, { once: true });
    this.updateRotation(0, false); this.syncMusic();
    return true;
  }
  voicesSuppressed(suppressed: boolean) {
    this.suppressVoices = suppressed;
    if (suppressed) this.crowdVoices?.stop();
    if (suppressed) this.managerCheers?.stop();
  }

  managerCheer(character: string, signal?: AbortSignal, audition = false) {
    if (!this.voiceAllowed(audition, signal) || cueMix.managerCheer.gain === 0) return false;
    this.managerCheers ??= new ManagerCheerSynth(this.context, this.output);
    return this.managerCheers.play(character, signal);
  }
  async previewManagerCheer(signal: AbortSignal) {
    if (signal.aborted || !this.active || document.hidden || this.output.gain.value <= 0) return false;
    this.unlocked = true; await this.context.resume(); this.syncMusic();
    return this.managerCheer('rail-conductor', signal, true);
  }

  private voiceAllowed(audition: boolean, signal?: AbortSignal) {
    return this.audible && this.context.state === 'running' && !this.musicPlayback?.state().interrupted
      && (audition || !this.suppressVoices) && !signal?.aborted;
  }

  /** Track every audible toss, even if its cheer loses its chance or minimum-gap check. */
  beginFlight(pan = 0) {
    if (!this.voiceAllowed(false)) return false;
    this.voice('cheer', false, pan);
    return true;
  }

  /** Each matching first impact gets its own grunt chance and minimum-gap check. */
  landFlight(pan = 0) { return this.voice('grunt', false, pan); }

  voice(id: VoiceId, audition = false, pan = 0, signal?: AbortSignal, drawing?: DrawnVoice, mutate = false,
    celebration = false) {
    if (!this.voiceAllowed(audition, signal)) return false;
    this.crowdVoices ??= new VoiceSynth(this.context, this.output, () => this.worldAudio.input);
    return this.crowdVoices.play(id, audition || celebration, pan, signal, drawing, mutate || celebration);
  }

  async previewVoice(id: VoiceId, signal?: AbortSignal, drawing?: DrawnVoice, mutate = false) {
    if (signal?.aborted || !this.active || document.hidden || this.output.gain.value <= 0) return false;
    this.unlocked = true;
    await this.context.resume();
    this.syncMusic();
    return this.voice(id, true, 0, signal, drawing, mutate);
  }

  private get audible() {
    return this.unlocked && this.active && !document.hidden && this.output.gain.value > 0;
  }

  async previewEventCue(tones: readonly SynthTone[], cue: string, signal: AbortSignal) {
    if (!this.active || signal.aborted || document.hidden || this.output.gain.value <= 0) return false;
    this.unlocked = true;
    await this.context.resume();
    this.syncMusic();
    return cue === 'shout' ? this.eventShout(0, signal, true) : this.eventSound(tones, 0, signal, cue, true);
  }

  eventShout(pan: number, signal: AbortSignal, preview = false) {
    if (!this.voiceAllowed(preview, signal)) return false;
    this.crowdVoices ??= new VoiceSynth(this.context, this.output, () => this.worldAudio.input);
    const tuning = monsterCueVariation('shout');
    return this.crowdVoices.play('cheer', true, pan, signal, undefined, true,
      { gain: voiceMix.cheer.gain * tuning.gain, semitones: tuning.pitch }, !preview);
  }

  eventSoundsSuppressed(suppressed: boolean) {
    this.suppressEventAudio = suppressed;
    if (suppressed) this.eventSynth?.stop();
  }

  eventSound(tones: readonly SynthTone[], pan: number, signal: AbortSignal, cue?: string, preview = false) {
    if (signal.aborted || !this.audible || this.context.state !== 'running' || this.musicPlayback?.state().interrupted) return false;
    if (!preview && this.suppressEventAudio) return false;
    const tuned = tuneMonsterCue(tones, cue);
    if (!tuned.length) return false;
    if (cue && Object.hasOwn(monsterCueMix, cue)) {
      // Retain headroom even when gain and noise are both at their maximum.
      const sum = tuned.reduce((total, tone) => total + tone.gain, 0);
      if (sum > .15) return this.eventPlayer(preview).play(tuned.map(tone => ({ ...tone, gain: tone.gain * .149 / sum })), pan, signal);
    }
    return this.eventPlayer(preview).play(tuned, pan, signal);
  }

  private eventPlayer(preview: boolean) {
    if (preview) return this.eventPreviewSynth ??= new EventSynth(this.context, this.output);
    return this.eventSynth ??= new EventSynth(this.context, this.worldAudio.input);
  }

  private connect(source: AudioScheduledSourceNode, gain: GainNode, output: AudioNode = this.output,
    group?: Set<AudioScheduledSourceNode>, filter?: BiquadFilterNode, signal?: AbortSignal) {
    this.voices.add(source);
    group?.add(source);
    connectCueVoice(source, gain, output, filter);
    const stop = () => stopCueVoice(source, gain, this.context.currentTime);
    signal?.addEventListener('abort', stop, { once: true });
    source.onended = () => {
      signal?.removeEventListener('abort', stop);
      this.voices.delete(source); group?.delete(source); source.disconnect(); gain.disconnect(); filter?.disconnect();
    };
  }

  private noiseSource() {
    if (!this.cueNoise) {
      this.cueNoise = this.context.createBuffer(1, this.context.sampleRate, this.context.sampleRate);
      const data = this.cueNoise.getChannelData(0);
      let seed = 0x48c13a75;
      for (let i = 0; i < data.length; i++) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        data[i] = seed / 2147483648 - 1;
      }
    }
    const source = this.context.createBufferSource(); source.buffer = this.cueNoise;
    return source;
  }

  play(key: Cue, audition = false, signal?: AbortSignal, pitchOffset = 0) {
    if (signal?.aborted || !this.audible) return;
    // Touch-up can activate the HUD a few milliseconds before WebKit finishes resuming.
    if (this.context.state !== 'running' || !this.master.meters.ready && !this.master.meters.error) {
      // Keep the confirmation and its sparkle together while WebKit resumes audio.
      this.pendingTaps.set(key, { time: performance.now(), signal, pitchOffset });
      return;
    }
    const { tones, variations, intervalMs } = cues[key];
    const { gain, semitones } = cueMix[key];
    // Upgrade tails have their own bounded budget, so confetti cannot steal the next purchase or finale.
    const upgrade = key === 'upgrade' || key === 'maxUpgrade' || key === 'managerUpgrade';
    // Readiness chimes must remain audible even during dense rewards and held upgrades.
    const announcement = key === 'finish' || key === 'slotReady';
    const group = announcement ? this.announcementVoices : upgrade ? this.upgradeVoices : undefined;
    const count = group ? group.size : this.voices.size - this.upgradeVoices.size - this.announcementVoices.size;
    if (gain === 0 || count + tones.length > (announcement ? 8 : 16)) return false;
    const now = this.context.currentTime;
    if (!audition && intervalMs) {
      if (now - (this.lastCue.get(key) ?? -Infinity) < intervalMs / 1000) return;
      this.lastCue.set(key, now);
    }
    const variation = variations ? variations[Math.floor(Math.random() * variations.length)] : 0;
    const pitch = 2 ** ((semitones + variation + pitchOffset) / 12);
    const start = now + .008;
    for (let i = 0; i < tones.length; i++) {
      const tone = tones[i], source = tone.noise ? this.noiseSource() : this.context.createOscillator();
      const level = this.context.createGain(), filter = tone.noise ? this.context.createBiquadFilter() : undefined;
      this.connect(source, level, this.output, group, filter, signal);
      scheduleCueTone(source, level, start, tone, gain, pitch, filter);
    }
    return true;
  }

  async previewCue(key: Cue) {
    if (!this.active || document.hidden || this.output.gain.value <= 0) return false;
    this.unlocked = true;
    await this.context.resume();
    this.syncMusic();
    return !!this.play(key, true);
  }

  async previewWheel(speed: number, accent: boolean, signal?: AbortSignal) {
    if (signal?.aborted || !this.active || document.hidden || this.output.gain.value <= 0) return false;
    this.unlocked = true;
    await this.context.resume();
    if (signal?.aborted) return false;
    this.syncMusic();
    return this.wheel(speed, accent, true);
  }

  // Clayscapes notebook's wooden slider tick, with live developer tuning.
  wheel(speed: number, accent: boolean, audition = false) {
    if (!this.audible || this.voices.size - this.upgradeVoices.size - this.announcementVoices.size >= 16 || this.context.state !== 'running'
      || wheelSynth.gain === 0 || (accent && wheelSynth.accentGain === 0)) return false;
    const source = this.context.createOscillator(), level = this.context.createGain();
    this.connect(source, level, audition ? this.output : this.worldAudio.input);
    scheduleWheelTick(source, level, this.context.currentTime, wheelSynth, speed, accent);
    return true;
  }
}
