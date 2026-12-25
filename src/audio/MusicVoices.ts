import type { MusicNote, MusicPart } from './MusicScore';
import { musicTracks, type MusicTrack } from './MusicBlocks';

const patches: Record<MusicPart, { waveform: OscillatorType; gain: number; attack: number }> = {
  bass: { waveform: 'sine', gain: .105, attack: .012 },
  pluck: { waveform: 'triangle', gain: .05, attack: .006 },
  round: { waveform: 'sine', gain: .065, attack: .018 },
  glass: { waveform: 'custom', gain: .045, attack: .004 },
  wood: { waveform: 'sine', gain: .07, attack: .003 },
  pad: { waveform: 'sine', gain: .018, attack: .45 },
  kick: { waveform: 'sine', gain: .1, attack: .004 },
  hat: { waveform: 'triangle', gain: .009, attack: .002 },
  rim: { waveform: 'triangle', gain: .014, attack: .002 },
  answer: { waveform: 'sine', gain: .04, attack: .006 },
};
const frequency = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

/** Music has its own bounded voice budget so it never steals an interaction cue. */
export class MusicVoices {
  private readonly voices = new Map<OscillatorNode, { gain: GainNode; start: number }>();
  private readonly buses: Record<MusicTrack, GainNode>;
  private readonly levels = { melody: 1, bass: 1, chords: 1, drums: 1, counter: 1 };
  private readonly glass: PeriodicWave;
  constructor(private readonly context: AudioContext, output: GainNode) {
    this.glass = context.createPeriodicWave(new Float32Array(6), new Float32Array([0, 1, 0, .17, 0, .06]));
    this.buses = Object.fromEntries(musicTracks.map(track => {
      const bus = context.createGain();
      bus.gain.value = 1; bus.connect(output);
      return [track, bus];
    })) as Record<MusicTrack, GainNode>;
  }

  setTracks(muted: readonly MusicTrack[], solo?: MusicTrack) {
    for (const track of musicTracks) {
      const level = Number(solo ? track === solo : !muted.includes(track));
      if (this.levels[track] === level) continue;
      this.buses[track].gain.setTargetAtTime(level, this.context.currentTime, .02);
      this.levels[track] = level;
    }
  }

  play(note: MusicNote, time: number, beat: number) {
    if (this.voices.size >= 32) return;
    const patch = patches[note.part], start = time + note.delay * beat;
    const end = start + note.beats * beat, attack = Math.min(patch.attack, (end - start) * .4);
    const source = this.context.createOscillator(), gain = this.context.createGain();
    const pan = this.context.createStereoPanner(), peak = patch.gain * note.velocity;
    if (patch.waveform === 'custom') source.setPeriodicWave(this.glass);
    else source.type = patch.waveform;
    source.frequency.setValueAtTime(frequency(note.midi), start);
    if (note.part === 'wood') {
      source.frequency.setValueAtTime(frequency(note.midi) * 1.025, start);
      source.frequency.exponentialRampToValueAtTime(frequency(note.midi), start + .04);
    }
    if (note.part === 'kick') source.frequency.exponentialRampToValueAtTime(48, start + .065);
    if (note.part === 'rim') source.frequency.exponentialRampToValueAtTime(520, end);
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(peak, start + attack);
    if (note.part === 'pad') gain.gain.linearRampToValueAtTime(peak * .7, end - .35);
    else gain.gain.exponentialRampToValueAtTime(.00001, end - .005);
    gain.gain.linearRampToValueAtTime(0, end);
    pan.pan.value = note.pan;
    source.connect(gain); gain.connect(pan); pan.connect(this.buses[note.track]);
    this.voices.set(source, { gain, start });
    source.onended = () => { this.voices.delete(source); source.disconnect(); gain.disconnect(); pan.disconnect(); };
    source.start(start); source.stop(end + .005);
  }

  stop(at = this.context.currentTime) {
    for (const source of this.voices.keys()) source.stop(at);
    this.voices.clear();
  }

  /** Keep sounding notes' tails while cancelling scheduled echoes beyond the handoff. */
  release(at: number) {
    for (const [source, { gain, start }] of this.voices) {
      if (start >= at) { source.stop(at); this.voices.delete(source); continue; }
      gain.gain.cancelAndHoldAtTime(at);
      gain.gain.setTargetAtTime(0, at, .012);
      source.stop(at + .05);
    }
  }

  destroy() {
    this.stop();
    for (const bus of Object.values(this.buses)) bus.disconnect();
  }
}
