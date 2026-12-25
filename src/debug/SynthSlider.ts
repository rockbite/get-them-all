import { Container, Rectangle } from 'pixi.js';
import type { HudKit } from '../ui/HudKit';
import { ConsoleButton, terminal } from './ConsoleButton';
import { trackConsoleDrag } from './ConsoleDrag';

/** Sprite-backed tuning control; releasing a drag auditions one tick. */
export class SynthSlider {
  readonly root = new Container();
  readonly buttons: ConsoleButton[];
  private readonly valueLabel;
  private readonly track = this.root.addChild(new Container({ eventMode: 'static', cursor: 'pointer' }));
  private readonly fill;
  private readonly rail;
  private readonly handle;
  private width = 1;
  private detach = () => {};

  constructor(kit: HudKit, parent: Container, title: string,
    private readonly min: number, private readonly max: number, private readonly step: number,
    private readonly unit: string, private readonly read: () => number,
    private readonly change: (value: number) => void, preview: () => void) {
    parent.addChild(this.root);
    kit.label(this.root, title, 0, 10, 12, terminal.text);
    this.valueLabel = kit.label(this.root, '', 0, 10, 12, terminal.accent, false, 1);
    this.rail = kit.rule(this.track, 0, 0, 1, 3, terminal.surface);
    this.fill = kit.rule(this.track, 0, 0, 1, 3, terminal.accent);
    this.handle = kit.rule(this.track, 0, -5, 6, 13, terminal.text);
    this.buttons = [
      new ConsoleButton(kit, this.root, '-', () => { this.apply(read() - step); preview(); }),
      new ConsoleButton(kit, this.root, '+', () => { this.apply(read() + step); preview(); }),
    ];
    this.buttons[0].root.label = 'Decrease ' + title;
    this.buttons[1].root.label = 'Increase ' + title;
    this.track.on('pointerdown', event => {
      if (event.button !== 0 || !event.isPrimary) return;
      this.cancelDrag();
      this.detach = trackConsoleDrag(event,
        e => this.apply(min + e.getLocalPosition(this.track).x / this.width * (max - min), true), preview);
    });
    this.root.once('destroyed', () => this.cancelDrag());
  }

  private apply(value: number, snap = false) {
    if (snap) value = Math.round(value / this.step) * this.step;
    const next = Math.min(this.max, Math.max(this.min, Number(value.toFixed(6))));
    if (next !== this.read()) this.change(next);
    this.refresh();
  }

  cancelDrag() { this.detach(); this.detach = () => {}; }

  layout(width: number, y: number) {
    this.root.y = y;
    this.width = width - 108;
    this.valueLabel.x = width - 94;
    this.track.position.set(3, 29);
    this.track.hitArea = new Rectangle(-6, -13, this.width + 12, 30);
    this.rail.width = this.width;
    this.buttons[0].place(width - 82, 6, 36, 32);
    this.buttons[1].place(width - 40, 6, 36, 32);
    this.refresh();
  }

  refresh() {
    const value = this.read(), fraction = (value - this.min) / (this.max - this.min);
    this.valueLabel.text = Number(value.toFixed(3)) + this.unit;
    this.fill.width = Math.max(.01, fraction * this.width);
    this.handle.x = fraction * this.width - 3;
  }
}
