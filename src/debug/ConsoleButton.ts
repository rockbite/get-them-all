import { Container, Rectangle } from 'pixi.js';
import type { HudKit } from '../ui/HudKit';

export const terminal = {
  background: 0x10171a, header: 0x20292d, surface: 0x2d393e, pressed: 0x46565b,
  text: 0xe5eeeb, muted: 0xa4b6b6, accent: 0xffb76b, error: 0xffa89a,
};

export class ConsoleButton {
  readonly root: Container;
  readonly label;
  private readonly plate;
  private focused = false;
  private down = false;

  constructor(kit: HudKit, parent: Container, text: string, readonly run: () => void,
    private readonly fill = terminal.surface, color = terminal.text) {
    const root = this.root = parent.addChild(new Container({ label: text, eventMode: 'static', cursor: 'pointer' }));
    root.interactiveChildren = false;
    this.plate = kit.rule(root, 0, 0, 1, 1, fill);
    this.label = kit.label(root, text, 0, 0, 13, color, true, .5);
    const press = (down: boolean) => { this.down = down; this.paint(); };
    root.on('pointerdown', e => { if (e.button === 0) press(true); });
    root.on('pointerup', () => press(false)).on('pointerupoutside', () => press(false))
      .on('pointercancel', () => press(false));
    root.on('pointertap', e => { if (e.button === 0) run(); });
  }

  place(x: number, y: number, width: number, height: number) {
    this.root.position.set(x, y);
    this.root.hitArea = new Rectangle(0, 0, width, height);
    this.plate.setSize(width, height);
    this.label.position.set(width / 2, height / 2);
  }

  focus(value: boolean) { this.focused = value; this.paint(); }

  private paint() {
    this.plate.tint = this.focused || this.down ? terminal.pressed : this.fill;
  }
}
