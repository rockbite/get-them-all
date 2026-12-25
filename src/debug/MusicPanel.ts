import { resetMonsterMusicMix, saveMonsterMusicMix } from '../audio/MonsterScore';
import { Container } from 'pixi.js';
import { previewMusic, refreshSoundVolume } from '../audio/GameSound';
import { acceptMusicMix, musicMix, musicParameters, resetMusicMix } from '../audio/MusicMix';
import { installAppLifecycle } from '../platform/native/AppLifecycle';
import type { HudKit } from '../ui/HudKit';
import { ConsoleButton, terminal } from './ConsoleButton';
import { SynthSlider } from './SynthSlider';
import { MusicBlockEditor } from './MusicBlockEditor';
import { musicBlock } from '../audio/MusicBlocks';
import { musicTempo } from '../audio/MusicSettings';

export class MusicPanel {
  readonly root = new Container({ label: 'Synth soundtrack' });
  readonly height = 650;
  readonly buttons: ConsoleButton[];
  private readonly rows: SynthSlider[];
  private readonly actions: ConsoleButton[];
  private readonly previewButton: ConsoleButton;
  private readonly sequenceButton: ConsoleButton;
  private readonly navigation: ConsoleButton[];
  private readonly saveButton?: ConsoleButton;
  private readonly introButton: ConsoleButton;
  private readonly editor: MusicBlockEditor;
  private readonly status;
  private readonly events = new AbortController();
  private intensity = 50;
  private previewMode?: 'block' | 'sequence';
  private saving = false;
  private revision = 0;
  private alive = true;

  constructor(kit: HudKit, back: () => void) {
    kit.label(this.root, 'Throughline / block editor', 0, 12, 16, terminal.text, true);
    kit.label(this.root, 'Left/Right: block | Up/Down: progress | Space: loop', 0, 33, 10, terminal.muted);
    this.editor = new MusicBlockEditor(kit, this.root, () => this.changed(), () => {
      this.previewMode = 'block'; this.updatePreview();
    });
    this.editor.root.y = 48;
    this.rows = musicParameters.map(({ key, label, min, max, step, unit }) =>
      new SynthSlider(kit, this.root, label, min, max, step, unit, () => this.editor.settings[key], value => {
        const musicMix = this.editor.settings;
        musicMix[key] = key === 'startBpm' ? Math.min(value, musicMix.endBpm)
          : key === 'endBpm' ? Math.max(value, musicMix.startBpm) : value;
        this.changed(); refreshSoundVolume();
        this.updatePreview();
      }, () => {}));
    this.rows.push(new SynthSlider(kit, this.root, 'Preview intensity', 0, 100, 5, '%',
      () => this.intensity, value => { this.intensity = value; this.updatePreview(); }, () => {}));
    this.previewButton = new ConsoleButton(kit, this.root, 'Loop block', () => this.togglePreview('block'));
    this.sequenceButton = new ConsoleButton(kit, this.root, 'Play all', () => this.togglePreview('sequence'));
    this.actions = [
      new ConsoleButton(kit, this.root, 'Back', back), this.previewButton, this.sequenceButton,
    ];
    this.navigation = [
      new ConsoleButton(kit, this.root, 'Revert', () => {
        if (this.editor.monster) resetMonsterMusicMix(); else resetMusicMix(); ++this.revision; refreshSoundVolume();
        for (const row of this.rows) row.refresh();
        this.editor.refresh(); this.updatePreview();
        this.message('Saved mix restored.');
      }),
    ];
    const soundtrack = new ConsoleButton(kit, this.root, 'Godzilla', () => {
      this.editor.monster = this.editor.monster ? undefined : 'intro';
      for (const row of this.rows) row.refresh();
      soundtrack.label.text = this.editor.monster ? 'Main music' : 'Godzilla';
      this.editor.refresh();
      this.previewMode = 'block';
      this.updatePreview();
    });
    this.navigation.unshift(soundtrack);
    const intro = new ConsoleButton(kit, this.root, 'Intro', () => {
      this.editor.monster = 'intro';
      this.editor.refresh();
      this.previewMode = 'block';
      this.updatePreview();
    });
    this.navigation.push(intro);
    intro.root.visible = false;
    this.introButton = intro;
    if (import.meta.env.DEV) {
      this.saveButton = new ConsoleButton(kit, this.root, 'Save to game', () => { void this.save(); });
      this.navigation.push(this.saveButton);
    }
    this.status = kit.label(this.root, '', 0, 619, 10, terminal.muted);
    this.buttons = [...this.editor.buttons, ...this.rows.flatMap(row => row.buttons), ...this.actions, ...this.navigation];
    this.message('M: mute in this block. S: audition solo. Save keeps order, mutes and tempo.');
    installAppLifecycle({ background: () => this.followGame(), foreground() {} }, this.events.signal);
    this.root.once('destroyed', () => {
      this.followGame(); this.alive = false; this.events.abort();
    });
  }

  handleKey(key: string, repeat: boolean) {
    if (key === ' ') { if (!repeat) this.togglePreview('block'); return true; }
    if (key === 'ArrowLeft' || key === 'ArrowRight') { this.editor.select(key === 'ArrowLeft' ? -1 : 1); return true; }
    const direction = key === 'ArrowDown' ? -1 : key === 'ArrowUp' ? 1 : 0;
    if (!direction) return false;
    this.intensity = Math.max(0, Math.min(100, this.intensity + direction * 5));
    this.rows.at(-1)!.refresh();
    this.updatePreview();
    return true;
  }

  private changed() { ++this.revision; this.message('Live changes. Save to keep this arrangement.'); }

  private togglePreview(mode: 'block' | 'sequence') {
    if (this.previewMode === mode) this.followGame();
    else { this.previewMode = mode; this.updatePreview(); }
  }

  private updatePreview() {
    this.introButton.root.visible = !!this.editor.monster;
    if (this.saveButton) this.saveButton.label.text = this.editor.monster ? 'Save on device' : 'Save to game';
    this.previewButton.label.text = this.previewMode === 'block' ? 'Follow game' : 'Loop block';
    this.sequenceButton.label.text = this.previewMode === 'sequence' ? 'Follow game' : 'Play all';
    if (!this.previewMode) return;
    if (this.editor.monster) {
      const part = this.previewMode === 'sequence' ? 'sequence' : this.editor.monster;
      previewMusic(this.intensity / 100, { monster: part, block: part === 'gameplay' ? this.editor.blockId : undefined, muted: part === 'intro' ? this.editor.muted : undefined, solo: this.editor.solo });
      this.message(part === 'sequence' ? 'Playing intro into gameplay.' : 'Looping Godzilla ' + part + '.');
      return;
    }
    previewMusic(this.intensity / 100, {
      block: this.previewMode === 'block' ? this.editor.blockId : undefined, solo: this.editor.solo,
    });
    this.message((this.previewMode === 'block' ? 'Looping ' + musicBlock(this.editor.blockId).label : 'Playing all eight blocks')
      + '. Target ' + musicTempo(this.intensity / 100, musicMix).toFixed(1) + ' BPM.'
      + (this.editor.solo ? ' Solo: ' + this.editor.solo + '.' : ''));
  }

  followGame() {
    if (!this.previewMode) return;
    this.previewMode = undefined;
    previewMusic();
    this.editor.clearSolo(); this.updatePreview();
    this.message('Following live venue progress.');
  }

  cancelDrags() { for (const row of this.rows) row.cancelDrag(); }

  private message(text: string, error = false) {
    if (!this.alive) return;
    this.status.text = text;
    this.status.tint = error ? terminal.error : terminal.muted;
  }

  private async save() {
    if (this.editor.monster) {
      try { saveMonsterMusicMix(); this.message('Godzilla mix saved on this device.'); }
      catch (error) { this.message('Save failed: ' + String(error), true); }
      return;
    }
    if (this.saving) return;
    this.saving = true;
    const revision = this.revision;
    this.message('Saving...');
    try {
      const response = await fetch(import.meta.env.BASE_URL + '__audio/music', {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(musicMix),
      });
      if (!response.ok) throw Error(await response.text() || 'HTTP ' + response.status);
      acceptMusicMix(await response.json());
      this.message(revision === this.revision ? 'Saved. Future runs use this mix.' : 'Saved earlier mix. New changes are unsaved.');
    } catch (error) { this.message('Save failed: ' + String(error), true); }
    finally { this.saving = false; }
  }

  layout(width: number) {
    this.editor.layout(width);
    this.rows.forEach((row, i) => row.layout(width, 342 + i * 44));
    const w = width / this.actions.length;
    this.actions.forEach((button, i) => button.place(i * w, 526, w - 5, 32));
    this.navigation.forEach((button, i) => button.place(i * width / this.navigation.length, 565, width / this.navigation.length - 5, 32));
    this.status.style.wordWrap = true;
    this.status.style.wordWrapWidth = width - 6;
  }
}
