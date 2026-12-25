import { Container } from 'pixi.js';
import { activateWithSound } from '../audio/GameSound';
import type { HudKit } from '../ui/HudKit';
import { ConsoleButton, terminal } from './ConsoleButton';

export interface ConsoleShortcut { label: string; run(): void; category?: 'audio' }

/** Audio authoring has one entry on the general-purpose cheat console. */
export class AudioToolsPanel {
  readonly root = new Container({ label: 'Audio tools' });
  readonly height = 282;
  readonly buttons: ConsoleButton[];
  private readonly back;

  constructor(kit: HudKit, shortcuts: readonly ConsoleShortcut[], back: () => void) {
    kit.label(this.root, 'Audio', 0, 12, 17, terminal.text, true);
    kit.label(this.root, 'Mix, synths, music and voices', 0, 34, 11, terminal.muted);
    this.buttons = shortcuts.map(shortcut => new ConsoleButton(kit, this.root, shortcut.label,
      () => activateWithSound(shortcut.run, 'tab')));
    this.back = new ConsoleButton(kit, this.root, 'Back to cheats', () => activateWithSound(back, 'tab'));
    this.buttons.push(this.back);
  }
  layout(width: number) {
    const cell = width / 2;
    this.buttons.slice(0, -1).forEach((button, i) => button.place(i % 2 * cell, 55 + Math.floor(i / 2) * 42, cell - 6, 34));
    this.back.place(0, 235, width - 6, 34);
  }
  cancelDrags() {}
}
