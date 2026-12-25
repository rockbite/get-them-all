import { Container } from 'pixi.js';
import { previewMonsterCue } from '../audio/GameSound';
import { loadMonsterCuePreviews, monsterCueDefaults, monsterCueLabels, monsterCueMix, saveMonsterCueMix, type MonsterCue } from '../audio/MonsterCueMix';
import { installAppLifecycle } from '../platform/native/AppLifecycle';
import type { HudKit } from '../ui/HudKit';
import { ConsoleButton, terminal } from './ConsoleButton';
import { SynthSlider } from './SynthSlider';

const cues = Object.keys(monsterCueLabels) as MonsterCue[];
const parameters = [
  ['gain', 'Volume', 0, 2, .025, '×'],
  ['pitch', 'Pitch', -12, 12, 1, ' st'],
  ['noise', 'Noise layer', 0, 2, .025, '×'],
  ['tone', 'Tonal layer', 0, 2, .025, '×'],
  ['motion', 'Sweep depth', 0, 2, .05, '×'],
  ['resonance', 'Filter Q', .25, 2, .05, '×'],
  ['fuzz', 'Fuzz drive', 0, 2, .05, '×'],
  ['random', 'Randomizer', 0, 1, .05, '×'],
] as const;

export class MonsterAudioPanel {
  readonly root = new Container({ label: 'Godzilla audio' });
  readonly height = 515;
  private index = 0;
  private width = 0;
  private patches: Awaited<ReturnType<typeof loadMonsterCuePreviews>>;
  private audition = new AbortController();
  private readonly events = new AbortController();
  private readonly selector;
  private readonly actions;
  private readonly rows;
  private readonly title;
  private readonly status;

  constructor(kit: HudKit, back: () => void) {
    this.title = kit.label(this.root, '', 0, 14, 15, terminal.text, true);
    this.selector = [
      new ConsoleButton(kit, this.root, 'Previous', () => this.select(-1)),
      new ConsoleButton(kit, this.root, 'Next', () => this.select(1)),
      new ConsoleButton(kit, this.root, 'Play cue', () => this.preview()),
    ];
    this.rows = parameters.map(([key, label, min, max, step, unit]) =>
      new SynthSlider(kit, this.root, label, min, max, step, unit,
        () => monsterCueMix[this.cue][key], value => { monsterCueMix[this.cue][key] = value; },
        () => this.preview()));
    this.actions = [
      new ConsoleButton(kit, this.root, 'Back', back),
      new ConsoleButton(kit, this.root, 'Reset cue', () => {
        Object.assign(monsterCueMix[this.cue], monsterCueDefaults);
        this.refresh(); this.preview();
      }),
      new ConsoleButton(kit, this.root, 'Save on device', () => {
        try { saveMonsterCueMix(); this.status.text = 'Godzilla sounds saved on this device.'; }
        catch { this.status.text = 'Could not save Godzilla sounds on this device.'; }
      }),
    ];
    this.status = kit.label(this.root, 'Left/Right selects a cue. Space plays it.', 0, 484, 10, terminal.muted);
    installAppLifecycle({ background: () => this.stopPreview(), foreground() {} }, this.events.signal);
    this.root.once('destroyed', () => { this.stopPreview(); this.events.abort(); });
    this.refresh();
  }

  private get cue() { return cues[this.index]; }
  get buttons() { return [...this.selector, ...this.rows.filter(row => row.root.visible).flatMap(row => row.buttons), ...this.actions]; }

  private select(direction: number) {
    this.stopPreview(); this.cancelDrags();
    this.index = (this.index + direction + cues.length) % cues.length;
    this.refresh();
  }

  async open() {
    this.patches = await loadMonsterCuePreviews();
    if (this.root.destroyed) return;
    this.status.text = this.patches ? 'Left/Right selects a cue. Space plays it.' : 'Visit Monster Evacuation to load its sounds.';
    this.refresh();
  }

  private get patch() { return this.patches?.[this.cue] ?? []; }

  private refresh() {
    this.title.text = 'Godzilla / ' + monsterCueLabels[this.cue];
    const patch = this.patch;
    this.rows[2].root.visible = this.rows[5].root.visible = patch.some(tone => tone.noise);
    this.rows[3].root.visible = patch.some(tone => !tone.noise);
    this.rows[4].root.visible = patch.some(tone => tone.sweep);
    this.rows[6].root.visible = patch.some(tone => tone.fuzz);
    this.rows.forEach(row => row.refresh());
    if (this.width) this.layoutRows();
  }

  private preview() {
    if (this.cue !== 'shout' && !this.patch.length) return;
    this.stopPreview();
    const signal = this.audition.signal;
    void previewMonsterCue(this.patch, this.cue, signal).then(played => {
      if (!played && !signal.aborted) this.status.text = 'Check Sound volume or the shout library.';
    }).catch(() => {
      if (!signal.aborted) this.status.text = 'Could not play this cue.';
    });
  }

  stopPreview() { this.audition.abort(); this.audition = new AbortController(); }
  cancelDrags() { this.rows.forEach(row => row.cancelDrag()); }
  handleKey(key: string, repeat: boolean) {
    if (key === ' ') { if (!repeat) this.preview(); return true; }
    if (key === 'ArrowLeft' || key === 'ArrowRight') { this.select(key === 'ArrowLeft' ? -1 : 1); return true; }
    return false;
  }

  private layoutRows() {
    this.rows.filter(row => row.root.visible).forEach((row, i) => row.layout(this.width, 71 + i * 44));
  }

  layout(width: number) {
    const cell = width / 3;
    this.selector.forEach((button, i) => button.place(i * cell, 30, cell - 5, 30));
    this.width = width;
    this.layoutRows();
    this.actions.forEach((button, i) => button.place(i * cell, 430, cell - 5, 32));
  }
}
