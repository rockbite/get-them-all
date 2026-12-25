import { Container } from 'pixi.js';
import { playSound } from '../../audio/GameSound';
import type { HudKit } from '../HudKit';

const calm = 0xffffff, urgent = 0xffdc3d;

/** Whole seconds over a wooden door, with the crack and break sounds that belong to them. */
export class RescueDoorCountdown {
  readonly root = new Container({ label: 'Wooden door countdown', eventMode: 'none', visible: false });
  private readonly label;
  private seconds = -1;
  private broken = false;

  constructor(kit: HudKit, parent: Container, size = 20) {
    this.label = kit.label(this.root, '', 0, 0, size, calm, 'shadow', .5);
    parent.addChild(this.root);
  }

  clear() { this.seconds = -1; this.broken = false; this.root.visible = false; }

  show(x: number, y: number, remaining: number, damage: number, broken: boolean) {
    if (broken && !this.broken) playSound('woodBreak');
    this.broken = broken;
    this.root.visible = !broken;
    if (broken) return;
    this.root.position.set(x, y);
    const seconds = Math.ceil(remaining - 1e-6);
    if (seconds !== this.seconds) {
      if (this.seconds >= 0 && seconds < this.seconds) playSound('woodCrack');
      this.seconds = seconds;
      this.label.text = String(seconds);
    }
    // The last three seconds turn yellow and beat once per second.
    const late = damage > 0 && remaining <= 3;
    this.label.tint = late ? urgent : calm;
    this.label.scale.set(late ? 1 + .3 * Math.max(0, remaining % 1 - .55) / .45 : 1);
  }
}
