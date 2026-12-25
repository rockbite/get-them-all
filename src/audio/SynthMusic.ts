import { monsterIntroSixteenth, monsterIntroStep, monsterMusicMix, monsterMusicStep } from './MonsterScore';
import { musicMix } from './MusicMix';
import { musicCycleSteps, musicStep } from './MusicScore';
import { MusicVoices } from './MusicVoices';
import { musicBlock, musicBlockSteps, type MusicBlockId, type MusicTrack } from './MusicBlocks';
import { musicTempo } from './MusicSettings';
import { musicFinale } from './MusicFinale';
import type { MusicNote } from './MusicScore';

export interface MusicPreview { block?: MusicBlockId; solo?: MusicTrack; monster?: 'intro' | 'gameplay' | 'sequence'; muted?: readonly MusicTrack[] }

export interface MusicPlayback {
  volume(): number;
  state(): { progress: number; playing: boolean; interrupted?: boolean; monster?: boolean; monsterBreath?: boolean; monsterIntro?: number };
}

/** Audio-clock scheduling with a short lookahead; rendering never determines note timing. */
export class SynthMusic {
  private readonly output: GainNode;
  private readonly voices: MusicVoices;
  private timer?: ReturnType<typeof setTimeout>;
  private active = false;
  private suppressed = false;
  private previewProgress?: number;
  private previewOptions?: MusicPreview;
  private step = 0;
  private monster = false;
  private introStep = 0;
  private previewStarted = 0;
  private introTime = -1;
  private next = 0;
  private bpm = musicMix.startBpm;
  private progress = 0;
  private playing = false;
  private stopped = false;
  private volume = -1;
  private waitingForNext = false;
  private ending?: { start: number; beat: number; notes: MusicNote[]; index: number; end: number };

  constructor(private readonly context: AudioContext, private readonly playback: MusicPlayback, destination: AudioNode = context.destination) {
    this.output = context.createGain();
    this.output.gain.value = 0;
    this.output.connect(destination);
    this.voices = new MusicVoices(context, this.output);
  }

  setActive(active: boolean) {
    this.active = active;
    this.refresh();
  }

  setSuppressed(suppressed: boolean) { this.suppressed = suppressed; this.refresh(); }

  preview(progress?: number, options?: MusicPreview) {
    if (progress !== undefined && this.ending) this.stopPlayback();
    if (options?.block !== this.previewOptions?.block && progress !== undefined) this.stopPlayback();
    if (options?.monster !== this.previewOptions?.monster) {
      this.stopPlayback();
      this.introTime = -1;
      this.introStep = 0;
      this.previewStarted = this.context.currentTime;
    }
    this.previewProgress = progress === undefined ? undefined : Math.max(0, Math.min(1, progress));
    this.previewOptions = progress === undefined ? undefined : options;
    this.refresh();
  }

  finish() {
    if (this.waitingForNext) return false;
    this.waitingForNext = true;
    const state = this.playback.state(), now = this.context.currentTime;
    if (!this.active || this.suppressed || document.hidden || state.interrupted || this.context.state !== 'running'
      || this.playback.volume() * musicMix.gain <= 0 || this.previewProgress !== undefined) {
      this.stopPlayback(); return false;
    }
    const step = this.playing ? this.step : 0;
    const block = musicBlock(musicMix.order[Math.floor(step / musicBlockSteps) % musicMix.order.length]);
    const beat = 60 / (this.playing ? this.bpm : musicTempo(state.progress, musicMix));
    const start = this.playing ? Math.max(now + .02, this.next) : now + .03;
    const notes = musicFinale(Math.floor(step / 32) % 4, block.lead);
    this.voices.release(start);
    const length = notes.reduce((last, note) => Math.max(last, note.delay + note.beats), 0);
    this.ending = { start, beat, notes, index: 0, end: start + length * beat + .08 };
    this.playing = true; this.volume = -1; this.refresh();
    return true;
  }

  nextLevel() {
    if (!this.waitingForNext) return;
    this.stopPlayback(); this.waitingForNext = false; this.refresh();
  }

  private stopPlayback() {
    this.ending = undefined;
    if (!this.playing) return;
    const now = this.context.currentTime;
    this.voices.stop(now + .05);
    this.output.gain.cancelScheduledValues(now);
    this.output.gain.setTargetAtTime(0, now, .01);
    this.playing = false;
  }

  refresh() {
    if (this.stopped) return;
    clearTimeout(this.timer);
    this.timer = undefined;
    this.pump();
  }

  private readonly pump = () => {
    const state = this.playback.state(), now = this.context.currentTime;
    const preview = this.previewOptions?.monster;
    const monster = !!preview || !!state.monster && this.previewProgress === undefined;
    const intensity = this.previewProgress ?? state.progress;
    const settings = monster ? monsterMusicMix : musicMix;
    if (monster !== this.monster) {
      this.stopPlayback();
      this.monster = monster;
    }
    const elapsed = now - this.previewStarted;
    const intro = preview === 'intro' ? elapsed % 6
      : preview === 'sequence' && elapsed < 6 ? elapsed
      : !preview && monster ? state.monsterIntro ?? -1 : -1;
    if (monster && intro < 0 && this.introTime >= 0 && this.playing) {
      // Leave the cinematic cadence ringing while the gameplay bass takes over.
      this.step = 0;
      this.next = now + .008;
      this.progress = intensity;
      this.bpm = musicTempo(this.progress, settings);
    } else if ((intro >= 0) !== (this.introTime >= 0) || intro < this.introTime && intro >= 0) {
      this.stopPlayback();
      this.introStep = intro < .12 ? 0 : Math.ceil(intro / monsterIntroSixteenth);
    }
    this.introTime = intro;
    const volume = settings.gain * this.playback.volume() * (monster && intro < 0 && state.monsterBreath ? .67 : 1);
    const audible = this.active && !this.suppressed && !document.hidden && !state.interrupted
      && this.context.state === 'running' && volume > 0
      && (this.previewProgress !== undefined || this.ending !== undefined || state.playing && !this.waitingForNext);
    if (!audible) {
      this.stopPlayback();
    } else if (intro >= 0) {
      this.playing = true;
      const { muted = [], solo } = this.previewOptions ?? {};
      this.voices.setTracks(muted, solo);
      if (volume !== this.volume) {
        this.output.gain.setTargetAtTime(volume, now, .12);
        this.volume = volume;
      }
      const beat = monsterIntroSixteenth * 4;
      while (this.introStep * monsterIntroSixteenth <= intro + .045) {
        const delay = this.introStep * monsterIntroSixteenth - intro;
        const notes = monsterIntroStep(this.introStep++);
        if (delay >= -.12) for (const note of notes) {
          if (solo ? note.track === solo : !muted.includes(note.track))
            this.voices.play(note, now + Math.max(.006, delay), beat);
        }
      }
    } else if (this.ending) {
      const ending = this.ending;
      if (volume !== this.volume) {
        this.output.gain.setTargetAtTime(volume, now, .04); this.volume = volume;
      }
      this.voices.setTracks([]);
      while (ending.index < ending.notes.length) {
        const note = ending.notes[ending.index], at = ending.start + note.delay * ending.beat;
        if (at >= now + .12) break;
        ++ending.index;
        if (at >= now) this.voices.play(note, ending.start, ending.beat);
      }
      if (now >= ending.end) this.stopPlayback();
    } else {
      const target = monster ? intensity : this.previewProgress ?? state.progress;
      const targetBpm = musicTempo(target, settings);
      if (!this.playing) {
        this.step = this.previewOptions?.block ? settings.order.indexOf(this.previewOptions.block) * musicBlockSteps : 0;
        this.next = now + .03; this.bpm = targetBpm; this.progress = target;
        this.output.gain.setValueAtTime(0, now);
        this.volume = -1;
        this.playing = true;
      }
      if (volume !== this.volume) {
        this.output.gain.setTargetAtTime(volume, now, .2);
        this.volume = volume;
      }
      // A stalled tab skips missed beats; it must never replay a backlog in one burst.
      const sixteenth = 60 / this.bpm / 4;
      if (this.next < now) {
        const skipped = Math.ceil((now - this.next) / sixteenth);
        this.step += skipped; this.next += skipped * sixteenth;
      }
      const currentBlock = this.previewOptions?.block
        ?? settings.order[Math.floor(this.step / musicBlockSteps) % settings.order.length];
      this.voices.setTracks(settings.mutedTracks[currentBlock], this.previewOptions?.solo);
      while (this.next < now + .12) {
        if (this.previewOptions?.block) {
          const position = settings.order.indexOf(this.previewOptions.block);
          this.step = position * musicBlockSteps + this.step % musicBlockSteps;
        }
        this.bpm += (targetBpm - this.bpm) * Math.min(1, sixteenth / 4);
        const beat = 60 / this.bpm;
        this.progress += (target - this.progress) * Math.min(1, beat / 8);
        const swing = !monster && this.step % 2 ? beat * .025 : 0;
        const block = settings.order[Math.floor(this.step / musicBlockSteps) % settings.order.length];
        const muted = settings.mutedTracks[block], solo = this.previewOptions?.solo;
        this.voices.setTracks(muted, solo);
        for (const note of (monster ? monsterMusicStep(this.step, this.progress) : musicStep(this.step, this.progress, settings.order))) {
          if (solo ? note.track === solo : !muted.includes(note.track)) this.voices.play(note, this.next + swing, beat);
        }
        this.next += beat / 4;
        this.step = (this.step + 1) % musicCycleSteps;
      }
    }
    if (this.active) this.timer = setTimeout(this.pump, 25);
  };

  destroy() {
    this.stopped = true;
    clearTimeout(this.timer);
    this.voices.destroy();
    this.output.disconnect();
  }
}
