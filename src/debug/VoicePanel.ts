import { Container } from 'pixi.js';
import { previewCrowdVoice } from '../audio/GameSound';
import { acceptVoiceMix, resetVoiceMix, voiceMix, voiceParameters } from '../audio/VoiceMix';
import { installAppLifecycle } from '../platform/native/AppLifecycle';
import type { HudKit } from '../ui/HudKit';
import { ConsoleButton, terminal } from './ConsoleButton';
import { SynthSlider } from './SynthSlider';
import { SynthTickSimulation } from './SynthTickSimulation';
import { VoiceDrawingEditor } from './VoiceDrawingEditor';

export class VoicePanel {
  readonly root = new Container({ label: 'Crowd voice editor' });
  readonly height = 895;
  private readonly tuning = this.root.addChild(new Container());
  private readonly drawing: VoiceDrawingEditor;
  private readonly rows: SynthSlider[];
  private readonly selection: ConsoleButton[];
  private readonly actions: ConsoleButton[];
  private readonly navigation: ConsoleButton[];
  private readonly status;
  private readonly events = new AbortController();
  private audition = new AbortController();
  private readonly simulation = new SynthTickSimulation((_accent, signal) => this.preview(signal));
  private mode = 0;
  private active = false;
  private foreground = true;
  private saving = false;
  private revision = 0;
  private alive = true;

  constructor(kit: HudKit, host: HTMLElement, back: () => void) {
    kit.label(this.root, 'Draw crowd voices', 0, 12, 16, terminal.text, true);
    kit.label(this.root, 'Ctrl/Cmd+Z: undo | +Shift: redo | Space: prototype', 0, 33, 10, terminal.muted);
    this.selection = ['Draw shouts', 'Shout mix', 'Fall grunt'].map((label, i) => new ConsoleButton(kit, this.root, label, () => this.select(i)));
    this.drawing = new VoiceDrawingEditor(kit, host, this.root, back);
    this.rows = voiceParameters.map(({ key, label, min, max, step, unit }) =>
      new SynthSlider(kit, this.tuning, label, min, max, step, unit, () => this.settings[key], value => {
        this.settings[key] = value; ++this.revision; this.message('Live mix changes. Save mix to keep them.');
      }, () => { if (!this.simulation.running) this.preview(); }));
    this.simulation.intervalMs = 950;
    this.actions = [new ConsoleButton(kit, this.tuning, 'Play voice', () => this.preview()), new ConsoleButton(kit, this.tuning, 'Loop', () => {
      if (this.simulation.running) this.stopAudition();
      else { this.simulation.start(); this.actions[1].label.text = 'Stop loop'; }
    })];
    this.navigation = [new ConsoleButton(kit, this.tuning, 'Back', back), new ConsoleButton(kit, this.tuning, 'Revert mix', () => {
      resetVoiceMix(); ++this.revision; this.refresh(); this.message('Saved voice mix restored.');
    })];
    if (import.meta.env.DEV) this.navigation.push(new ConsoleButton(kit, this.tuning, 'Save mix', () => { void this.save(); }));
    this.status = kit.label(this.tuning, '', 0, 545, 11, terminal.muted);
    this.message('Space auditions. Save mix keeps volume, tone and gameplay settings.');
    installAppLifecycle({ background: () => { this.foreground = false; this.stopAudition(); this.drawing.setActive(false); },
      foreground: () => { this.foreground = true; this.drawing.setActive(this.active && this.mode === 0); } }, this.events.signal);
    this.root.once('destroyed', () => { this.alive = false; this.stopAudition(); this.events.abort(); });
    this.refresh();
  }

  private get id() { return this.mode === 2 ? 'grunt' : 'cheer'; }
  private get settings() { return voiceMix[this.id]; }
  get buttons() { return [...this.selection, ...(this.mode === 0 ? this.drawing.buttons
    : [...this.rows.filter(row => row.root.visible).flatMap(row => row.buttons), ...this.actions, ...this.navigation])]; }
  get editingText() { return this.mode === 0 && this.drawing.editingText; }
  finishText() { this.drawing.finishText(); }
  undoDrawing(redo: boolean) { if (this.mode !== 0) return false; this.drawing.undo(redo); return true; }

  setActive(active: boolean) {
    this.active = active; this.drawing.setActive(active && this.foreground && this.mode === 0);
    if (!active) this.stopAudition();
  }

  handleKey(key: string, repeat: boolean) {
    if (this.mode === 0) return this.drawing.handleKey(key, repeat);
    if (key === ' ') { if (!repeat) this.preview(); return true; }
    return false;
  }

  private select(mode: number) {
    this.stopAudition(); this.cancelDrags(); this.mode = mode; this.refresh();
    this.drawing.setActive(this.active && this.foreground && mode === 0);
  }

  private refresh() {
    this.selection.forEach((button, i) => { button.label.tint = i === this.mode ? terminal.accent : terminal.text; });
    this.drawing.root.visible = this.mode === 0; this.tuning.visible = this.mode !== 0;
    let rowY = 0;
    this.rows.forEach((row, i) => {
      row.root.visible = this.mode === 2 || ['gain', 'chance', 'intervalMs'].includes(voiceParameters[i].key);
      if (row.root.visible) { row.root.y = rowY; rowY += 42; row.refresh(); }
    });
  }

  private preview(signal = this.audition.signal) {
    void previewCrowdVoice(this.id, signal).then(played => {
      if (!signal.aborted && !played) this.message(this.id === 'cheer' ? 'Add a voice to the library first; check Shout volume if it stays silent.' : 'Silent or busy: check Sound volume and voice Volume.', true);
    }).catch(error => { if (!signal.aborted) this.message('Preview failed: ' + String(error), true); });
  }

  stopAudition() {
    this.simulation.stop(); this.audition.abort(); this.audition = new AbortController(); this.drawing.stopAudition();
    if (this.alive) this.actions[1].label.text = 'Loop';
  }
  cancelDrags() { for (const row of this.rows) row.cancelDrag(); this.drawing.cancelDrags(); }
  private message(text: string, error = false) {
    if (!this.alive) return;
    this.status.text = text; this.status.tint = error ? terminal.error : terminal.muted;
  }

  private async save() {
    if (this.saving) return;
    this.saving = true; const revision = this.revision; this.message('Saving mix...');
    try {
      const response = await fetch(import.meta.env.BASE_URL + '__audio/voices', {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(voiceMix),
      });
      if (!response.ok) throw Error(await response.text() || 'HTTP ' + response.status);
      acceptVoiceMix(await response.json());
      this.message(revision === this.revision ? 'Voice mix saved.' : 'Earlier mix saved. New changes are unsaved.');
    } catch (error) { this.message('Save failed: ' + String(error), true); }
    finally { this.saving = false; }
  }

  layout(width: number) {
    this.selection.forEach((button, i) => button.place(i * width / 3, 45, width / 3 - 5, 28));
    this.drawing.root.y = this.tuning.y = 85; this.drawing.layout(width);
    this.rows.forEach(row => row.layout(width, 0));
    this.actions.forEach((button, i) => button.place(i * width / 2, 400, width / 2 - 5, 32));
    this.navigation.forEach((button, i) => button.place(i * width / this.navigation.length, 444, width / this.navigation.length - 5, 32));
    this.status.style.wordWrap = true; this.status.style.wordWrapWidth = width - 6;
    this.refresh();
  }
}
