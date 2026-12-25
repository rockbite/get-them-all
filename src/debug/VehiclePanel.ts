import { Container } from 'pixi.js';
import { previewVehicle } from '../audio/GameSound';
import { acceptVehicleMix, resetVehicleMix, vehicleMix } from '../audio/VehicleMix';
import { vehicleKinds, vehicleLabels, vehicleParameters } from '../audio/VehicleSettings';
import { installAppLifecycle } from '../platform/native/AppLifecycle';
import type { HudKit } from '../ui/HudKit';
import { ConsoleButton, terminal } from './ConsoleButton';
import { SynthSlider } from './SynthSlider';

export class VehiclePanel {
  readonly root = new Container({ label: 'Vehicle audio' });
  readonly height = 615;
  readonly buttons: ConsoleButton[];
  private readonly rows: SynthSlider[];
  private readonly title;
  private readonly previous;
  private readonly next;
  private readonly play;
  private readonly navigation: ConsoleButton[];
  private readonly status;
  private readonly events = new AbortController();
  private session?: AbortController;
  private selected = 0;
  private revision = 0;
  private saving = false;
  private alive = true;

  constructor(kit: HudKit, back: () => void) {
    kit.label(this.root, 'Vehicles / noise + tone', 0, 12, 16, terminal.text, true);
    kit.label(this.root, 'Space: visit cycle | Left/Right: vehicle family', 0, 33, 10, terminal.muted);
    this.previous = new ConsoleButton(kit, this.root, '<', () => this.select(-1));
    this.next = new ConsoleButton(kit, this.root, '>', () => this.select(1));
    this.title = kit.label(this.root, '', 0, 67, 14, terminal.accent, true, .5);
    this.rows = vehicleParameters.map(({ key, label, min, max, step, unit }) =>
      new SynthSlider(kit, this.root, label, min, max, step, unit, () => vehicleMix[this.kind][key], value => {
        vehicleMix[this.kind][key] = value; ++this.revision; this.message('Live changes. Save to game to keep this mix.');
      }, () => {}));
    this.play = new ConsoleButton(kit, this.root, 'Start visit cycle', () => this.toggle());
    this.navigation = [new ConsoleButton(kit, this.root, 'Back', back), new ConsoleButton(kit, this.root, 'Revert', () => {
      resetVehicleMix(); ++this.revision; this.refresh(); this.message('Saved vehicle mix restored.');
    })];
    if (import.meta.env.DEV) this.navigation.push(new ConsoleButton(kit, this.root, 'Save to game', () => { void this.save(); }));
    this.status = kit.label(this.root, 'Loop: approach, doors open, idle, doors close, departure. Sliders stay live.', 0, 568, 11, terminal.muted);
    this.buttons = [this.previous, this.next, ...this.rows.flatMap(row => row.buttons), this.play, ...this.navigation];
    installAppLifecycle({ background: () => this.stopPreview(), foreground() {} }, this.events.signal);
    this.root.once('destroyed', () => { this.alive = false; this.stopPreview(); this.events.abort(); });
  }
  private get kind() { return vehicleKinds[this.selected]; }
  private select(direction: number) {
    const playing = !!this.session; this.stopPreview();
    this.selected = (this.selected + direction + vehicleKinds.length) % vehicleKinds.length;
    this.refresh(); if (playing) this.toggle();
  }
  handleKey(key: string, repeat: boolean) {
    if (key === ' ') { if (!repeat) this.toggle(); return true; }
    if (key !== 'ArrowLeft' && key !== 'ArrowRight') return false;
    this.select(key === 'ArrowLeft' ? -1 : 1); return true;
  }
  private toggle() {
    if (this.session) { this.stopPreview(); return; }
    const session = this.session = new AbortController(); this.play.label.text = 'Stop visit cycle';
    void previewVehicle(this.kind, session.signal).then(played => {
      if (this.session !== session || session.signal.aborted) return;
      if (!played) { this.stopPreview(); this.message('Silent: check Sound and vehicle volume.', true); }
      else this.message('Looping a visit. Tune the engine, flutter and doors while listening.');
    }).catch(error => {
      if (this.session !== session || session.signal.aborted) return;
      this.stopPreview(); this.message('Preview failed: ' + String(error), true);
    });
  }
  stopPreview() { this.session?.abort(); this.session = undefined; if (this.alive) this.play.label.text = 'Start visit cycle'; }
  cancelDrags() { for (const row of this.rows) row.cancelDrag(); }
  private refresh() {
    this.title.text = vehicleLabels[this.kind] + '  ' + (this.selected + 1) + '/' + vehicleKinds.length;
    for (const row of this.rows) row.refresh();
  }
  private message(text: string, error = false) {
    if (!this.alive) return;
    this.status.text = text; this.status.tint = error ? terminal.error : terminal.muted;
  }
  private async save() {
    if (this.saving) return;
    this.saving = true;
    const revision = this.revision, snapshot = structuredClone(vehicleMix);
    this.message('Saving...');
    try {
      const response = await fetch(import.meta.env.BASE_URL + '__audio/vehicles', {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(snapshot),
      });
      if (!response.ok) throw Error(await response.text() || 'HTTP ' + response.status);
      acceptVehicleMix(await response.json());
      this.message(revision === this.revision ? 'Vehicle mix saved.' : 'Earlier mix saved. New changes are unsaved.');
    } catch (error) { this.message('Save failed: ' + String(error), true); }
    finally { this.saving = false; }
  }
  layout(width: number) {
    this.previous.place(0, 50, 42, 34); this.next.place(width - 47, 50, 42, 34); this.title.x = (width - 5) / 2;
    this.rows.forEach((row, i) => row.layout(width, 94 + i * 42));
    this.play.place(0, 482, width - 5, 32);
    this.navigation.forEach((button, i) => button.place(i * width / this.navigation.length, 525, width / this.navigation.length - 5, 32));
    this.status.style.wordWrap = true; this.status.style.wordWrapWidth = width - 6; this.refresh();
  }
}
