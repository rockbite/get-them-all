import { Container } from 'pixi.js';
import { previewDoorRotation, setDoorPreviewSpeed } from '../audio/GameSound';
import { acceptDoorRotation, doorRotationMix, resetDoorRotation } from '../audio/DoorRotationMix';
import { rotationParameters } from '../audio/DoorRotationSettings';
import { installAppLifecycle } from '../platform/native/AppLifecycle';
import type { HudKit } from '../ui/HudKit';
import { ConsoleButton, terminal } from './ConsoleButton';
import { SynthSlider } from './SynthSlider';

/** A sustained preview owns its abort signal; tuning controls deliberately stay silent. */
export class DoorRotationPanel {
  readonly root = new Container({ label: 'Door rotation synth' });
  readonly height = 560;
  readonly buttons: ConsoleButton[];
  private readonly rows: SynthSlider[];
  private readonly previewButton;
  private readonly navigation: ConsoleButton[];
  private readonly status;
  private readonly events = new AbortController();
  private session?: AbortController;
  private speed = 50;
  private saving = false;
  private revision = 0;
  private alive = true;

  constructor(kit: HudKit, back: () => void) {
    kit.label(this.root, 'Door rotation / noise + tone', 0, 12, 16, terminal.text, true);
    kit.label(this.root, 'Space: preview | Up/Down: audition speed', 0, 33, 10, terminal.muted);
    this.rows = rotationParameters.map(({ key, label, min, max, step, unit }) =>
      new SynthSlider(kit, this.root, label, min, max, step, unit, () => doorRotationMix[key], value => {
        doorRotationMix[key] = value; ++this.revision; this.message('Live settings. Save to keep this door sound.');
      }, () => {}));
    this.rows.push(new SynthSlider(kit, this.root, 'Preview speed', 0, 100, 5, '%', () => this.speed, value => {
      this.speed = value; setDoorPreviewSpeed(value / 100);
    }, () => {}));
    this.previewButton = new ConsoleButton(kit, this.root, 'Start preview', () => this.toggle());
    this.navigation = [new ConsoleButton(kit, this.root, 'Back', back), new ConsoleButton(kit, this.root, 'Revert', () => {
      resetDoorRotation(); ++this.revision; this.refresh(); this.message('Saved door sound restored.');
    })];
    if (import.meta.env.DEV) this.navigation.push(new ConsoleButton(kit, this.root, 'Save to game', () => { void this.save(); }));
    this.status = kit.label(this.root, 'Gameplay follows actual rotor motion, including inertia and motor drive.', 0, 520, 11, terminal.muted);
    this.buttons = [...this.rows.flatMap(row => row.buttons), this.previewButton, ...this.navigation];
    installAppLifecycle({ background: () => this.stopPreview(), foreground() {} }, this.events.signal);
    this.root.once('destroyed', () => { this.alive = false; this.stopPreview(); this.events.abort(); });
  }

  handleKey(key: string, repeat: boolean) {
    if (key === ' ') { if (!repeat) this.toggle(); return true; }
    if (key !== 'ArrowUp' && key !== 'ArrowDown') return false;
    this.speed = Math.max(0, Math.min(100, this.speed + (key === 'ArrowUp' ? 5 : -5)));
    setDoorPreviewSpeed(this.speed / 100); this.refresh(); return true;
  }

  private toggle() {
    if (this.session) { this.stopPreview(); return; }
    const session = this.session = new AbortController();
    this.previewButton.label.text = 'Stop preview';
    void previewDoorRotation(this.speed / 100, session.signal).then(played => {
      if (this.session !== session || session.signal.aborted) return;
      if (!played) { this.stopPreview(); this.message('Silent: check Sound volume and rotation Volume.', true); }
      else this.message('Previewing. Move speed to hear the door coast from quiet to a soft whirr.');
    }).catch(error => {
      if (this.session !== session || session.signal.aborted) return;
      this.stopPreview(); this.message('Preview failed: ' + String(error), true);
    });
  }

  stopPreview() {
    this.session?.abort(); this.session = undefined;
    if (this.alive) this.previewButton.label.text = 'Start preview';
  }
  cancelDrags() { for (const row of this.rows) row.cancelDrag(); }
  private refresh() { for (const row of this.rows) row.refresh(); }
  private message(text: string, error = false) {
    if (!this.alive) return;
    this.status.text = text; this.status.tint = error ? terminal.error : terminal.muted;
  }

  private async save() {
    if (this.saving) return;
    this.saving = true;
    const revision = this.revision, snapshot = { ...doorRotationMix };
    this.message('Saving...');
    try {
      const response = await fetch(import.meta.env.BASE_URL + '__audio/door-rotation', {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(snapshot),
      });
      if (!response.ok) throw Error(await response.text() || 'HTTP ' + response.status);
      acceptDoorRotation(await response.json());
      this.message(revision === this.revision ? 'Saved. Future runs use this door sound.' : 'Earlier sound saved. New changes are unsaved.');
    } catch (error) { this.message('Save failed: ' + String(error), true); }
    finally { this.saving = false; }
  }

  layout(width: number) {
    this.rows.forEach((row, i) => row.layout(width, 48 + i * 42));
    this.previewButton.place(0, 440, width - 5, 32);
    this.navigation.forEach((button, i) => button.place(i * width / this.navigation.length, 481, width / this.navigation.length - 5, 32));
    this.status.style.wordWrap = true; this.status.style.wordWrapWidth = width - 6; this.refresh();
  }
}
