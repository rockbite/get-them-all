import { Container } from 'pixi.js';
import { previewWheelTick } from '../audio/GameSound';
import { acceptWheelSynth, resetWheelSynth, synthParameters, waveforms, wheelSynth } from '../audio/WheelSynth';
import { installAppLifecycle } from '../platform/native/AppLifecycle';
import type { HudKit } from '../ui/HudKit';
import { ConsoleButton, terminal } from './ConsoleButton';
import { SynthSlider } from './SynthSlider';
import { SynthTickSimulation } from './SynthTickSimulation';

/** Developer controls stay silent so clicks do not mask the tone being auditioned. */
export class SynthPanel {
  readonly root = new Container({ label: 'Wheel tick synth' });
  readonly buttons: ConsoleButton[];
  readonly height = 608;
  private readonly sliders: SynthSlider[] = [];
  private readonly waveform;
  private readonly simulationButton;
  private readonly actions: ConsoleButton[];
  private readonly navigation: ConsoleButton[];
  private readonly status;
  private speed = .5;
  private saving = false;
  private revision = 0;
  private alive = true;
  private readonly events = new AbortController();
  private readonly simulation = new SynthTickSimulation((accent, signal) => this.preview(accent, signal));

  constructor(kit: HudKit, back: () => void) {
    kit.label(this.root, 'Wheel tick synth', 0, 12, 16, terminal.text, true);
    kit.label(this.root, 'Changes apply to the live wheel.', 0, 33, 11, terminal.muted);
    kit.label(this.root, 'Waveform', 0, 62, 12, terminal.text);
    this.waveform = new ConsoleButton(kit, this.root, wheelSynth.waveform, () => {
      wheelSynth.waveform = waveforms[(waveforms.indexOf(wheelSynth.waveform) + 1) % waveforms.length];
      this.changed(); this.refresh(); this.previewEdit();
    });
    for (const { key, label, min, max, step, unit } of synthParameters) {
      this.sliders.push(new SynthSlider(kit, this.root, label, min, max, step, unit,
        () => wheelSynth[key], value => { wheelSynth[key] = value; this.changed(); }, () => this.previewEdit()));
    }
    this.sliders.push(new SynthSlider(kit, this.root, 'Preview speed', 0, 1, .05, '',
      () => this.speed, value => { this.speed = value; }, () => this.previewEdit()));
    this.sliders.push(new SynthSlider(kit, this.root, 'Tick interval', 72, 1000, 10, ' ms',
      () => this.simulation.intervalMs, value => { this.simulation.intervalMs = value; }, () => {}));
    this.simulationButton = new ConsoleButton(kit, this.root, 'Start loop', () => {
      if (this.simulation.running) this.stopSimulation();
      else {
        this.simulation.start();
        this.simulationButton.label.text = 'Stop loop';
        this.message('Repeating. Every fourth tick is accented.');
      }
    });
    this.actions = [
      new ConsoleButton(kit, this.root, 'Play tick', () => this.preview(false)),
      new ConsoleButton(kit, this.root, 'Play accent', () => this.preview(true)),
      this.simulationButton,
    ];
    this.navigation = [
      new ConsoleButton(kit, this.root, 'Back', back),
      new ConsoleButton(kit, this.root, 'Revert', () => {
        resetWheelSynth(); this.changed(); this.refresh(); this.previewEdit();
      }),
    ];
    if (import.meta.env.DEV) this.navigation.push(new ConsoleButton(kit, this.root, 'Save to game', () => { void this.save(); }));
    this.status = kit.label(this.root, import.meta.env.DEV ? 'Save to game keeps this tone after reload.' : 'Session-only tuning in this build.',
      0, 590, 10, terminal.muted);
    this.buttons = [this.waveform, ...this.sliders.flatMap(row => row.buttons), ...this.actions, ...this.navigation];
    installAppLifecycle({ background: () => this.stopSimulation(), foreground() {} }, this.events.signal);
    this.root.once('destroyed', () => {
      this.alive = false;
      this.stopSimulation();
      this.events.abort();
    });
  }

  private changed() {
    ++this.revision;
    this.message('Live changes. Revert restores the saved tone.');
  }

  private message(text: string, error = false) {
    if (!this.alive) return;
    this.status.text = text;
    this.status.tint = error ? terminal.error : terminal.muted;
  }

  // Tone edits are heard on the next periodic tick instead of adding off-beat previews.
  private previewEdit() { if (!this.simulation.running) this.preview(false); }

  stopSimulation() {
    if (!this.simulation.running) return;
    this.simulation.stop();
    if (!this.alive) return;
    this.simulationButton.label.text = 'Start loop';
    this.message('Simulation stopped.');
  }

  private preview(accent: boolean, signal?: AbortSignal) {
    void previewWheelTick(this.speed, accent, signal).then(played => {
      if (signal?.aborted) return;
      if (!played) this.message('Silent: check sound volume and synth volume.', true);
    }).catch(error => {
      if (signal?.aborted) return;
      this.stopSimulation();
      this.message('Preview failed: ' + String(error), true);
    });
  }

  private async save() {
    if (this.saving) return;
    this.saving = true;
    const revision = this.revision;
    const snapshot = { ...wheelSynth };
    this.message('Saving...');
    try {
      const response = await fetch(import.meta.env.BASE_URL + '__audio/mix', {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(snapshot),
      });
      if (!response.ok) throw Error(await response.text() || 'HTTP ' + response.status);
      acceptWheelSynth(await response.json());
      this.message(revision === this.revision ? 'Saved. Future runs use this tone.' : 'Saved earlier tone. New changes are unsaved.');
    } catch (error) { this.message('Save failed: ' + String(error), true); }
    finally { this.saving = false; }
  }

  cancelDrags() { for (const row of this.sliders) row.cancelDrag(); }

  refresh() {
    this.waveform.label.text = wheelSynth.waveform;
    for (const row of this.sliders) row.refresh();
  }

  layout(width: number) {
    this.waveform.place(width - 158, 46, 154, 32);
    for (let i = 0; i < this.sliders.length; ++i) this.sliders[i].layout(width, 83 + i * 42);
    this.actions.forEach((button, i) => button.place(i * width / this.actions.length, 508, width / this.actions.length - 6, 32));
    this.navigation.forEach((button, i) => button.place(i * width / this.navigation.length, 546, width / this.navigation.length - 6, 32));
    this.status.style.wordWrap = true;
    this.status.style.wordWrapWidth = width - 6;
    this.refresh();
  }
}
