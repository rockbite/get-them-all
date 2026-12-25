import { Container } from 'pixi.js';
import { previewCue, refreshSoundVolume, resetMasterMeters } from '../audio/GameSound';
import { acceptMasterMix, masterMix, resetMasterMix } from '../audio/MasterMix';
import { masterParameters } from '../audio/MasterSettings';
import type { HudKit } from '../ui/HudKit';
import { ConsoleButton, terminal } from './ConsoleButton';
import { MasterMeterView } from './MasterMeterView';
import { SynthSlider } from './SynthSlider';

/** This panel monitors the running mix and deliberately leaves world sounds and music playing. */
export class MasterAudioPanel {
  readonly root = new Container({ label: 'Master audio' });
  readonly height = 412;
  readonly buttons;
  private readonly meter: MasterMeterView;
  private readonly rows;
  private readonly actions;
  private readonly status;
  private saving = false;
  private revision = 0;
  private alive = true;

  constructor(kit: HudKit, back: () => void) {
    kit.label(this.root, 'Master output / limiter', 0, 12, 16, terminal.text, true);
    kit.label(this.root, 'Live game mix | Space: test chime', 0, 31, 10, terminal.muted);
    this.meter = new MasterMeterView(kit, this.root); this.meter.root.y = 46;
    this.rows = masterParameters.map(({ key, label, min, max, step, unit }) =>
      new SynthSlider(kit, this.root, label, min, max, step, unit, () => masterMix[key], value => {
        masterMix[key] = value; ++this.revision; refreshSoundVolume(); this.message('Live master settings. Save to keep.');
      }, () => {}));
    this.actions = [
      new ConsoleButton(kit, this.root, 'Back', back),
      new ConsoleButton(kit, this.root, 'Test chime', () => { void previewCue('managerUpgrade'); }),
      new ConsoleButton(kit, this.root, 'Reset peaks', resetMasterMeters),
      new ConsoleButton(kit, this.root, 'Revert', () => {
        resetMasterMix(); ++this.revision; refreshSoundVolume(); this.refresh(); this.message('Saved master restored.');
      }),
    ];
    if (import.meta.env.DEV) this.actions.push(new ConsoleButton(kit, this.root, 'Save', () => { void this.save(); }));
    this.buttons = [...this.rows.flatMap(row => row.buttons), ...this.actions];
    this.status = kit.label(this.root, 'Drive raises the mix; the ceiling protects digital sample peaks.', 0, 389, 10, terminal.muted);
    this.root.once('destroyed', () => { this.setActive(false); this.alive = false; });
  }
  setActive(active: boolean) { this.meter.setActive(active); if (!active) this.cancelDrags(); }
  frame(now: number) { this.meter.frame(now); }
  handleKey(key: string, repeat: boolean) {
    if (key !== ' ') return false;
    if (!repeat) void previewCue('managerUpgrade');
    return true;
  }
  cancelDrags() { for (const row of this.rows) row.cancelDrag(); }
  private refresh() { for (const row of this.rows) row.refresh(); }
  private message(text: string, error = false) { if (this.alive) { this.status.text = text; this.status.tint = error ? terminal.error : terminal.muted; } }
  private async save() {
    if (this.saving) return;
    this.saving = true;
    const revision = this.revision, snapshot = { ...masterMix };
    this.message('Saving...');
    try {
      const response = await fetch(import.meta.env.BASE_URL + '__audio/master', {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(snapshot),
      });
      if (!response.ok) throw Error(await response.text() || 'HTTP ' + response.status);
      acceptMasterMix(await response.json());
      this.message(revision === this.revision ? 'Saved master output.' : 'Earlier settings saved; new edits are unsaved.');
    } catch (error) { this.message('Save failed: ' + String(error), true); }
    finally { this.saving = false; }
  }
  layout(width: number) {
    this.meter.layout(width);
    this.rows.forEach((row, i) => row.layout(width, 198 + i * 44));
    this.actions.forEach((button, i) => button.place(i * width / this.actions.length, 345, width / this.actions.length - 5, 32));
    this.status.style.wordWrap = true; this.status.style.wordWrapWidth = width; this.refresh();
  }
}
