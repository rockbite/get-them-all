import type { DrawnVoice } from '../audio/VoiceDrawing';

const copy = (voice: DrawnVoice): DrawnVoice => ({ ...voice, pitch: [...voice.pitch] });

/** One checkpoint per completed gesture, with bounded memory and independent curve arrays. */
export class VoiceDraftHistory {
  private past: DrawnVoice[] = [];
  private future: DrawnVoice[] = [];
  private present: DrawnVoice;
  constructor(voice: DrawnVoice) { this.present = copy(voice); }
  get canUndo() { return this.past.length > 0; }

  reset(voice: DrawnVoice) { this.past.length = this.future.length = 0; this.present = copy(voice); }

  record(voice: DrawnVoice) {
    if (JSON.stringify(voice) === JSON.stringify(this.present)) return;
    this.past.push(this.present);
    if (this.past.length > 50) this.past.splice(0, 1);
    this.present = copy(voice); this.future.length = 0;
  }

  undo(voice: DrawnVoice) {
    this.record(voice);
    if (!this.past.length) return;
    this.future.push(this.present); this.present = this.past.pop()!;
    return copy(this.present);
  }

  redo(voice: DrawnVoice) {
    this.record(voice);
    if (!this.future.length) return;
    this.past.push(this.present); this.present = this.future.pop()!;
    return copy(this.present);
  }
}
