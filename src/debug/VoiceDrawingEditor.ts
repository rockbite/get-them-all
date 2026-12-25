import { Container, Rectangle } from 'pixi.js';
import { previewCrowdVoice } from '../audio/GameSound';
import { acceptVoiceLibrary, resetVoiceLibrary, voiceLibrary } from '../audio/VoiceLibrary';
import { maxDrawnVoices, newDrawnVoice, readDrawnVoice, readVoiceLibrary, smoothPitchCurve, type DrawnVoice } from '../audio/VoiceDrawing';
import type { HudKit } from '../ui/HudKit';
import { GameTextField } from '../ui/GameTextField';
import { ConsoleButton, terminal } from './ConsoleButton';
import { SynthSlider } from './SynthSlider';
import { VoicePitchPad } from './VoicePitchPad';
import { VoiceVowelTimeline } from './VoiceVowelTimeline';
import { VoiceDraftHistory } from './VoiceDraftHistory';
import { VoiceFadeTimeline } from './VoiceFadeTimeline';
import { storeVoiceDraft } from '../audio/VoiceLibraryEditing';

/** Draft drawing, auditions and a project-owned shout library have separate lifetimes. */
export class VoiceDrawingEditor {
  readonly root = new Container({ label: 'Voice drawing editor' });
  private draft = newDrawnVoice(1);
  private readonly history = new VoiceDraftHistory(this.draft);
  private previewMutations = false;
  private editingId?: number;
  private page = 0;
  private nextId = 1;
  private readonly name: GameTextField;
  private readonly nameTarget;
  private readonly namePlate;
  private readonly draftActions: ConsoleButton[];
  private readonly pad: VoicePitchPad;
  private readonly vowels: VoiceVowelTimeline;
  private readonly fades: VoiceFadeTimeline;
  private readonly rows: SynthSlider[];
  private readonly actions: ConsoleButton[];
  private readonly slots: ConsoleButton[];
  private readonly paging: ConsoleButton[];
  private readonly navigation: ConsoleButton[];
  private readonly libraryLabel;
  private readonly status;
  private removed?: { voice: DrawnVoice; index: number };
  private audition = new AbortController();
  private timer?: ReturnType<typeof setTimeout>;
  private looping = false;
  private playStart = 0;
  private playDuration = 0;
  private alive = true;
  private saving = false;
  private revision = 0;

  constructor(kit: HudKit, host: HTMLElement, parent: Container, back: () => void) {
    parent.addChild(this.root);
    this.namePlate = kit.rule(this.root, 0, 0, 150, 28, terminal.surface);
    this.name = new GameTextField(host, kit, { label: 'Voice name', placeholder: 'Voice name', size: 12,
      color: terminal.text, muted: terminal.muted }, () => { this.draft.name = this.name.input.value; this.recordEdit(); });
    this.name.input.maxLength = 32; this.name.input.disabled = true;
    this.root.addChild(this.name.root);
    this.nameTarget = this.root.addChild(new Container({ label: 'Edit voice name', eventMode: 'static' }));
    this.name.bind(this.nameTarget);
    this.draftActions = [
      new ConsoleButton(kit, this.root, 'New', () => this.newDraft()),
      new ConsoleButton(kit, this.root, 'Flat', () => { this.draft.pitch.fill(425); this.pad.refresh(); this.previewEdit(); }),
      new ConsoleButton(kit, this.root, 'Smooth', () => {
        this.cancelDrags(); smoothPitchCurve(this.draft.pitch); this.pad.refresh(); this.previewEdit();
      }),
      new ConsoleButton(kit, this.root, 'Undo', () => this.undo()),
    ];
    this.pad = new VoicePitchPad(kit, this.root, () => this.draft, () => this.finishText(), () => this.previewEdit());
    this.vowels = new VoiceVowelTimeline(kit, this.root, () => this.draft, () => this.finishText(), () => this.previewEdit());
    this.fades = new VoiceFadeTimeline(kit, this.root, () => this.draft, () => this.finishText(), () => this.previewEdit());
    this.rows = [
      { key: 'durationMs', label: 'Duration', min: 100, max: 2000, step: 10, unit: ' ms' },
      { key: 'pitchSemitones', label: 'Pitch', min: -24, max: 24, step: .5, unit: ' st' },
      { key: 'formant', label: 'Mouth tone', min: .6, max: 1.8, step: .025, unit: 'x' },
      { key: 'roughness', label: 'Roughness', min: 0, max: 1, step: .025, unit: '' },
      { key: 'randomizer', label: 'Randomizer', min: 0, max: 100, step: 5, unit: '%' },
    ].map(({ key, label, min, max, step, unit }) => new SynthSlider(kit, this.root, label, min, max, step, unit,
      () => this.draft[key as 'durationMs' | 'pitchSemitones' | 'formant' | 'roughness' | 'randomizer'] * (key === 'randomizer' ? 100 : 1), value => {
        this.finishText(); this.draft[key as 'durationMs' | 'pitchSemitones' | 'formant' | 'roughness' | 'randomizer'] = key === 'randomizer' ? value / 100 : value;
        if (key === 'randomizer') this.previewMutations = true;
        this.pad.refresh(); this.vowels.refresh(); this.fades.refresh();
      }, () => this.previewEdit()));
    this.actions = [
      new ConsoleButton(kit, this.root, 'Prototype', () => { this.stopAudition(); this.previewMutations = false; this.play(); }),
      new ConsoleButton(kit, this.root, 'Loop', () => {
        if (this.looping) this.stopAudition();
        else { this.looping = true; this.actions[1].label.text = 'Stop loop'; this.play(); }
      }),
      new ConsoleButton(kit, this.root, 'Add to library', () => this.add()),
      new ConsoleButton(kit, this.root, 'Play variant', () => { this.stopAudition(); this.previewMutations = true; this.play(); }),
    ];
    this.libraryLabel = kit.label(this.root, '', 0, 625, 11, terminal.accent);
    this.slots = Array.from({ length: 4 }, (_, slot) => new ConsoleButton(kit, this.root, '', () => this.load(this.page * 4 + slot)));
    this.paging = [
      new ConsoleButton(kit, this.root, '<', () => { this.page = Math.max(0, this.page - 1); this.refreshLibrary(); }),
      new ConsoleButton(kit, this.root, '>', () => { this.page = Math.min(Math.max(0, Math.ceil(voiceLibrary.voices.length / 4) - 1), this.page + 1); this.refreshLibrary(); }),
      new ConsoleButton(kit, this.root, 'Delete voice', () => this.remove()),
      new ConsoleButton(kit, this.root, 'Undo delete', () => this.undoDelete()),
    ];
    this.navigation = [new ConsoleButton(kit, this.root, 'Back', back), new ConsoleButton(kit, this.root, 'Revert library', () => {
      resetVoiceLibrary(); ++this.revision; this.removed = undefined; this.newDraft(); this.message('Saved library restored.');
    })];
    if (import.meta.env.DEV) this.navigation.push(new ConsoleButton(kit, this.root, 'Save library', () => { void this.save(); }));
    this.status = kit.label(this.root, '', 0, 765, 11, terminal.muted);
    this.root.onRender = () => {
      if (!this.playDuration) return;
      const time = (performance.now() - this.playStart) / this.playDuration;
      this.pad.setPlayhead(time < 1 ? time : undefined);
      if (time >= 1) this.playDuration = 0;
    };
    this.root.once('destroyed', () => { this.alive = false; this.stopAudition(); this.name.destroy(); });
    this.newDraft();
  }

  get buttons() { return [...this.draftActions, ...this.vowels.buttons, ...this.rows.flatMap(row => row.buttons), ...this.actions,
    ...this.slots.filter(button => button.root.visible), ...this.paging, ...this.navigation]; }
  get editingText() { return document.activeElement === this.name.input; }
  finishText() { this.name.input.blur(); }
  setActive(active: boolean) { this.name.input.disabled = !active; if (!active) { this.cancelDrags(); this.stopAudition(); } }
  cancelDrags() { this.pad.cancelDrag(); this.vowels.cancelDrag(); this.fades.cancelDrag(); for (const row of this.rows) row.cancelDrag(); this.finishText(); }

  handleKey(key: string, repeat: boolean) {
    if (key === ' ') { if (!repeat) { this.stopAudition(); this.previewMutations = false; this.play(); } return true; }
    if (key === 'Delete' || key === 'Backspace') { if (!repeat) this.remove(); return true; }
    if (key !== 'ArrowLeft' && key !== 'ArrowRight') return false;
    const index = voiceLibrary.voices.findIndex(voice => voice.id === this.editingId);
    this.load(Math.max(0, Math.min(voiceLibrary.voices.length - 1, index + (key === 'ArrowRight' ? 1 : -1))));
    return true;
  }

  private newDraft() {
    this.stopAudition();
    for (const voice of voiceLibrary.voices) this.nextId = Math.max(this.nextId, voice.id + 1);
    this.editingId = undefined; this.draft = newDrawnVoice(this.nextId); this.history.reset(this.draft); this.previewMutations = false;
    this.refreshDraft(); this.refreshLibrary();
    this.message(voiceLibrary.voices.length ? 'New draft. Select a library voice to edit it, or Add to library to create one.' : 'Library empty. Draw a voice, add it, then Save library. Shouts stay silent until you add one.');
  }

  private refreshDraft() {
    this.name.input.value = this.draft.name;
    // place() refreshes the Pixi text after loading a library entry.
    this.name.place(this.name.root.x, 14, this.namePlate.width - 12);
    this.pad.refresh(); this.vowels.refresh(); this.fades.refresh(); for (const row of this.rows) row.refresh();
    this.actions[2].label.text = this.editingId === undefined ? 'Add to library' : 'Update voice';
    this.draftActions[3].root.alpha = this.history.canUndo ? 1 : .45;
  }

  private load(index: number) {
    const voice = voiceLibrary.voices[index]; if (!voice) return;
    this.stopAudition(); this.editingId = voice.id; this.draft = readDrawnVoice(voice); this.page = Math.floor(index / 4);
    this.history.reset(this.draft); this.previewMutations = false;
    this.refreshDraft(); this.refreshLibrary(); this.play();
  }

  private add() {
    this.cancelDrags();
    const updating = this.editingId !== undefined;
    if (this.commitDraft()) this.message(updating ? 'Voice updated. Save library to keep it.' : 'Voice added. Save library to keep it.');
  }

  private commitDraft() {
    try {
      const voice = storeVoiceDraft(voiceLibrary, this.draft, this.editingId);
      this.editingId = voice.id; this.draft = voice; this.nextId = Math.max(this.nextId, voice.id + 1); ++this.revision;
      this.page = Math.floor(voiceLibrary.voices.findIndex(entry => entry.id === voice.id) / 4);
      this.refreshDraft(); this.refreshLibrary(); return true;
    } catch (error) { this.message(String(error), true); return false; }
  }

  private remove() {
    const index = voiceLibrary.voices.findIndex(voice => voice.id === this.editingId);
    if (index < 0) return;
    this.removed = { voice: voiceLibrary.voices[index], index }; voiceLibrary.voices.splice(index, 1); ++this.revision;
    this.newDraft(); this.message('Voice deleted. Undo delete restores it; Save library keeps this change.');
  }

  private undoDelete() {
    if (!this.removed || voiceLibrary.voices.length >= maxDrawnVoices) return;
    const { voice, index } = this.removed; voiceLibrary.voices.splice(index, 0, voice); this.removed = undefined; ++this.revision;
    this.load(index);
  }

  private recordEdit() { this.history.record(this.draft); this.draftActions[3].root.alpha = this.history.canUndo ? 1 : .45; }

  undo(redo = false) {
    this.cancelDrags(); this.stopAudition();
    const draft = redo ? this.history.redo(this.draft) : this.history.undo(this.draft);
    if (!draft) { this.message(redo ? 'Nothing to redo.' : 'Nothing to undo.'); return; }
    this.draft = draft; this.refreshDraft(); this.play();
  }

  private previewEdit() { this.recordEdit(); if (!this.looping) this.play(); }
  private play() {
    this.finishText(); clearTimeout(this.timer); this.audition.abort(); this.audition = new AbortController();
    const signal = this.audition.signal, duration = this.draft.durationMs;
    // The synth schedules the draft immediately; edits during resume must not alter it.
    const drawing = { ...this.draft, pitch: [...this.draft.pitch] };
    const mutate = this.previewMutations;
    void previewCrowdVoice('cheer', signal, drawing, mutate).then(played => {
      if (signal.aborted) return;
      if (!played) { this.message('Silent or busy: check Sound volume and Shout mix volume.', true); return; }
      this.playStart = performance.now(); this.playDuration = duration;
      this.message((mutate ? 'Playing variant / range ' + Math.round(drawing.randomizer * 100) + '%' : 'Playing exact prototype') + ': ' + (drawing.name || 'Untitled')
        + (this.editingId === undefined ? '. Add to library to apply.' : '. Update voice to apply; Save library keeps edits.'));
      if (this.looping) this.timer = setTimeout(() => this.play(), duration * (mutate ? 1 + drawing.randomizer * .2 : 1) + 250);
    }).catch(error => { if (!signal.aborted) { this.stopAudition(); this.message('Preview failed: ' + String(error), true); } });
  }

  stopAudition() {
    clearTimeout(this.timer); this.looping = false; this.audition.abort(); this.audition = new AbortController();
    this.playDuration = 0; this.pad.setPlayhead();
    if (this.alive) this.actions[1].label.text = 'Loop';
  }

  private refreshLibrary() {
    this.page = Math.min(this.page, Math.max(0, Math.ceil(voiceLibrary.voices.length / 4) - 1));
    this.libraryLabel.text = 'Library: ' + voiceLibrary.voices.length + ' voices / page ' + (this.page + 1) + ' of ' + Math.max(1, Math.ceil(voiceLibrary.voices.length / 4));
    this.slots.forEach((button, i) => {
      const voice = voiceLibrary.voices[this.page * 4 + i]; button.root.visible = !!voice;
      if (!voice) return;
      button.label.text = voice.name.length > 11 ? voice.name.slice(0, 9) + '..' : voice.name;
      button.root.label = 'Edit and audition ' + voice.name;
      button.label.tint = this.editingId === voice.id ? terminal.accent : terminal.text;
    });
    this.paging[2].root.alpha = this.editingId === undefined ? .45 : 1;
    this.paging[3].root.alpha = this.removed ? 1 : .45;
  }

  private message(text: string, error = false) {
    if (!this.alive) return;
    this.status.text = text; this.status.tint = error ? terminal.error : terminal.muted;
  }

  private async save() {
    if (this.saving) return;
    this.cancelDrags();
    // Saving a loaded voice includes its current draft, including a changed name.
    // A fresh draft still needs an explicit Add, so saving a deletion cannot recreate it.
    if (this.editingId !== undefined && !this.commitDraft()) return;
    const snapshot = readVoiceLibrary(voiceLibrary), revision = this.revision;
    const draftSnapshot = JSON.stringify(this.draft);
    this.saving = true; this.message('Saving library...');
    try {
      const response = await fetch(import.meta.env.BASE_URL + '__audio/voice-library', {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(snapshot),
      });
      if (!response.ok) throw Error(await response.text() || 'HTTP ' + response.status);
      acceptVoiceLibrary(await response.json());
      this.message(revision === this.revision && draftSnapshot === JSON.stringify(this.draft)
        ? 'Saved ' + snapshot.voices.length + ' voices. Gameplay uses only this library.' : 'Earlier library saved. New changes are unsaved.');
    } catch (error) { this.message('Save failed: ' + String(error), true); }
    finally { this.saving = false; }
  }

  layout(width: number) {
    this.namePlate.width = width - 216; this.nameTarget.hitArea = new Rectangle(0, 0, width - 216, 28);
    this.name.place(6, 14, width - 228);
    this.draftActions.forEach((button, i) => button.place(width - 210 + i * 52.5, 0, 47.5, 28));
    this.pad.layout(width, 44); this.vowels.layout(width, 208); this.fades.layout(width, 292);
    this.rows.forEach((row, i) => row.layout(width, 368 + i * 42));
    this.actions.forEach((button, i) => button.place(i * width / 4, 586, width / 4 - 5, 30));
    this.slots.forEach((button, i) => button.place(i * width / 4, 642, width / 4 - 5, 28));
    this.paging[0].place(0, 680, 32, 28); this.paging[1].place(38, 680, 32, 28);
    this.paging[2].place(78, 680, (width - 83) / 2 - 3, 28); this.paging[3].place(78 + (width - 83) / 2, 680, (width - 83) / 2 - 3, 28);
    this.navigation.forEach((button, i) => button.place(i * width / this.navigation.length, 722, width / this.navigation.length - 5, 30));
    for (const button of [...this.actions, ...this.slots, ...this.paging, ...this.navigation]) button.label.style.fontSize = 11;
    this.status.style.wordWrap = true; this.status.style.wordWrapWidth = width - 6;
    this.refreshDraft(); this.refreshLibrary();
  }
}
