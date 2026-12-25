import { Container } from 'pixi.js';
import { acceptCueMix, mixerIds, cueMix, worldMix, resetCueMix } from '../audio/CueMix';
import { cues } from '../audio/CueCatalog';
import { previewBalloonFans, previewCue, previewManagerCheer } from '../audio/GameSound';
import type { HudKit } from '../ui/HudKit';
import { ConsoleButton, terminal } from './ConsoleButton';
import { SynthSlider } from './SynthSlider';
import { MasterMeterView } from './MasterMeterView';

export class AudioMixerPanel {
  readonly root = new Container({ label: 'Audio mixer' });
  readonly height = 470;
  readonly buttons: ConsoleButton[];
  private readonly rows: SynthSlider[];
  private readonly actions: ConsoleButton[];
  private readonly selection: ConsoleButton[];
  private readonly name;
  private readonly status;
  private index = 0;
  private saving = false;
  private revision = 0;
  private alive = true;
  private audition?: AbortController;
  private readonly meter: MasterMeterView;
  private readonly masterButton: ConsoleButton;

  constructor(kit: HudKit, back: () => void, master: () => void) {
    kit.label(this.root, 'Synth audio mixer', 0, 12, 16, terminal.text, true);
    kit.label(this.root, 'Arrow keys: select cue | Space: play', 0, 31, 10, terminal.muted);
    this.name = kit.label(this.root, '', 46, 54, 14, terminal.accent);
    this.status = kit.label(this.root, '', 0, 456, 10, terminal.muted);
    this.meter = new MasterMeterView(kit, this.root); this.meter.root.y = 260;
    this.masterButton = new ConsoleButton(kit, this.root, 'Master controls / live game meter', master);
    this.selection = [
      new ConsoleButton(kit, this.root, '<', () => this.select(-1)),
      new ConsoleButton(kit, this.root, '>', () => this.select(1)),
    ];
    this.rows = [
      new SynthSlider(kit, this.root, 'Volume', 0, 4, .025, 'x',
        () => this.level.gain, value => { this.level.gain = value; this.changed(); }, () => this.preview()),
      new SynthSlider(kit, this.root, 'Pitch', -12, 12, .25, ' st',
        () => this.level.semitones, value => { this.level.semitones = value; this.changed(); }, () => this.preview()),
      new SynthSlider(kit, this.root, 'Full-screen world cutoff', 200, 18000, 50, ' Hz',
        () => worldMix.fullscreenCutoffHz, value => { worldMix.fullscreenCutoffHz = value; this.changed(); }, () => {}),
    ];
    this.actions = [
      new ConsoleButton(kit, this.root, 'Back', back),
      new ConsoleButton(kit, this.root, 'Play cue', () => this.preview()),
      new ConsoleButton(kit, this.root, 'Revert', () => {
        resetCueMix(); this.changed(); this.refresh();
      }),
    ];
    if (import.meta.env.DEV) this.actions.push(new ConsoleButton(kit, this.root, 'Save to game', () => { void this.save(); }));
    this.buttons = [...this.selection, ...this.rows.flatMap(row => row.buttons), ...this.actions, this.masterButton];
    this.root.once('destroyed', () => { this.alive = false; this.setActive(false); });
    this.message(import.meta.env.DEV ? 'Live tuning. Save to keep these settings.' : 'Session-only changes in this build.');
  }

  private get cue() { return mixerIds[this.index]; }
  private get level() { return cueMix[this.cue]; }

  handleKey(key: string, repeat: boolean) {
    switch (key) {
      case ' ': if (!repeat) this.preview(); return true;
      case 'ArrowLeft':
      case 'ArrowUp': this.select(-1); return true;
      case 'ArrowRight':
      case 'ArrowDown': this.select(1); return true;
      default: return false;
    }
  }

  private select(step: number) {
    this.cancelDrags();
    this.stopAudition();
    this.index = (this.index + step + mixerIds.length) % mixerIds.length;
    this.refresh();
  }

  cancelDrags() { for (const row of this.rows) row.cancelDrag(); }

  private refresh() {
    const label = this.cue === 'balloonFan' ? 'Balloon fans' : this.cue === 'managerCheer' ? 'Character upgrade cheer' : cues[this.cue].label;
    this.name.text = (this.index + 1) + '/' + mixerIds.length + '   ' + label;
    for (const row of this.rows) row.refresh();
  }

  private changed() { ++this.revision; this.message('Live changes. Revert restores the saved mix.'); }

  private message(text: string, error = false) {
    if (!this.alive) return;
    this.status.text = text;
    this.status.tint = error ? terminal.error : terminal.muted;
  }

  private preview() {
    this.stopAudition();
    const session = this.audition = new AbortController();
    const playback = this.cue === 'balloonFan' ? previewBalloonFans(session.signal)
      : this.cue === 'managerCheer' ? previewManagerCheer(session.signal) : previewCue(this.cue);
    void playback.then(played => {
      if (session.signal.aborted) return;
      if (!played) this.message('Silent: check cue volume and game sound.', true);
    }).catch(error => this.message('Preview failed: ' + String(error), true));
  }
  stopAudition() { this.audition?.abort(); this.audition = undefined; }
  setActive(active: boolean) { this.meter.setActive(active); if (!active) this.stopAudition(); }
  frame(now: number) { this.meter.frame(now); }

  private async save() {
    if (this.saving) return;
    this.saving = true;
    const revision = this.revision;
    this.message('Saving...');
    try {
      const response = await fetch(import.meta.env.BASE_URL + '__audio/mixer', {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ cues: cueMix, ...worldMix }),
      });
      if (!response.ok) throw Error(await response.text() || 'HTTP ' + response.status);
      const saved = await response.json();
      acceptCueMix(saved.cues, saved.fullscreenCutoffHz);
      this.message(revision === this.revision ? 'Saved. Future runs use this mix.' : 'Saved earlier mix. New changes are unsaved.');
    } catch (error) { this.message('Save failed: ' + String(error), true); }
    finally { this.saving = false; }
  }

  layout(width: number) {
    this.meter.layout(width);
    this.masterButton.place(0, 414, width - 5, 30);
    this.selection[0].place(0, 37, 36, 32);
    this.selection[1].place(width - 36, 37, 36, 32);
    this.rows.forEach((row, i) => row.layout(width, 78 + i * 44));
    const w = width / this.actions.length;
    this.actions.forEach((button, i) => button.place(i * w, 217, w - 5, 32));
    this.status.style.wordWrap = true;
    this.status.style.wordWrapWidth = width - 6;
    this.refresh();
  }
}
