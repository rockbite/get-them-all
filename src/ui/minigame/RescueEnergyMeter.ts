import { Container } from 'pixi.js';
import { playSound } from '../../audio/GameSound';
import { RescueEnergy } from '../../game/minigame/RescueEnergy';
import type { GameLabel } from '../GameLabel';
import { HudKit, ink, shortOnLight } from '../HudKit';

export const energyMeterWidth = 236;
export const energyMeterHeight = 34;
const bar = { x: 40, y: 10, width: 152, height: 14 };
const lowUnits = 3;
const floatTime = .8;

interface SpentMark { root: Container; age: number; x: number; y: number }

/** The battery of an energy level: a notched bar, the units left, and a mark that rises from the door for each unit spent. */
export class RescueEnergyMeter {
  readonly root = new Container({ label: 'Door energy', eventMode: 'none', visible: false });
  private readonly body = this.root.addChild(new Container());
  private readonly marksRoot = this.root.addChild(new Container());
  private readonly icon;
  private readonly count: GameLabel;
  private readonly notches: Container;
  private readonly ghost: (fraction: number) => void;
  private readonly normal: (fraction: number) => void;
  private readonly low: (fraction: number) => void;
  private readonly marks: SpentMark[];
  private readonly iconScale: number;
  private readonly reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  private energy?: RescueEnergy;
  private units = -1;
  private trail = 1;
  private pop = 0;
  private shake = 0;
  private time = 0;
  private x = 0;

  constructor(private readonly kit: HudKit, parent: Container) {
    parent.addChild(this.root);
    kit.pill(this.body, 0, 0, energyMeterWidth, energyMeterHeight);
    this.ghost = kit.progressMeter(this.body, bar.x, bar.y, bar.width, bar.height, 0xdccbb8, 0xfff8ec);
    this.normal = kit.progressMeter(this.body, bar.x, bar.y, bar.width, bar.height, 0xdccbb8, 0xffb514);
    // Only the first meter's track is wanted; the later ones would cover the trail.
    this.low = kit.progressMeter(this.body, bar.x, bar.y, bar.width, bar.height, 0xdccbb8, 0xe84c4c);
    this.body.children[3].visible = this.body.children[5].visible = false;
    this.notches = this.body.addChild(new Container());
    this.icon = kit.icon(this.body, 'energy', 20, 16, 34, 0xffffff);
    this.iconScale = this.icon.scale.x;
    this.count = kit.label(this.body, '', 214, 17, 19, ink, 'black', .5);
    this.marks = Array.from({ length: 4 }, () => {
      const root = this.marksRoot.addChild(new Container({ visible: false }));
      kit.icon(root, 'energy', 9, 0, 22, 0xffffff);
      kit.label(root, '−1', -9, 0, 19, ink, 'black', .5);
      return { root, age: floatTime, x: 0, y: 0 };
    });
  }

  layout(x: number, y: number, scale = 1) { this.x = x; this.body.scale.set(scale); this.body.position.set(x, y); }

  /** Start showing this charge from full. */
  watch(energy: RescueEnergy | undefined) {
    this.root.visible = !!energy;
    for (const mark of this.marks) { mark.age = floatTime; mark.root.visible = false; }
    if (energy?.capacity !== this.energy?.capacity) {
      for (const notch of this.notches.removeChildren()) notch.destroy();
      for (let i = 1; i < (energy?.capacity ?? 0); i++)
        this.kit.rule(this.notches, bar.x + bar.width * i / energy!.capacity - .5, bar.y + 1.5, 1, bar.height - 3, 0x8a6a3c).alpha = .4;
    }
    this.energy = energy;
    this.units = energy?.units ?? -1;
    this.trail = energy ? energy.remaining / energy.capacity : 1;
    this.pop = this.shake = this.time = 0;
    this.update(0, 0, 0);
  }

  /** `x`, `y`: the door being turned, in the parent's units. */
  update(dt: number, x: number, y: number) {
    const energy = this.energy;
    if (!energy) return;
    this.time += dt;
    const units = energy.units;
    if (units < this.units) {
      this.pop = 1;
      if (!this.reduced.matches) this.mark(x, y);
      if (energy.empty) { this.shake = 1; playSound('energyOut'); }
      else if (units > 0 && units <= lowUnits && energy.capacity > lowUnits) playSound('energyLow');
    }
    this.units = units;
    const share = energy.remaining / energy.capacity, low = units <= lowUnits && energy.capacity > lowUnits;
    // The pale trail lingers on what was just spent, then catches up.
    this.trail = share > this.trail ? share : Math.max(share, this.trail - dt * (.04 + (this.trail - share) * 2.2));
    this.ghost(this.trail); this.normal(low ? 0 : share); this.low(low ? share : 0);
    this.count.text = String(units);
    this.count.tint = low ? shortOnLight : ink;
    this.pop = Math.max(0, this.pop - dt / .28); this.shake = Math.max(0, this.shake - dt / .5);
    const still = this.reduced.matches, beat = low && units > 0 && !still ? .06 * Math.max(0, Math.sin(this.time * 6)) : 0;
    this.icon.scale.set(this.iconScale * (1 + (still ? 0 : .28 * this.pop ** 2) + beat));
    this.icon.alpha = energy.empty ? .4 : 1;
    this.count.scale.set(1 + (still ? 0 : .3 * this.pop ** 2) + beat);
    this.body.x = this.x + (still ? 0 : Math.sin(this.time * 58) * 6 * this.shake);
    for (const mark of this.marks) {
      if (!mark.root.visible) continue;
      mark.age += dt;
      const t = Math.min(1, mark.age / floatTime);
      mark.root.visible = t < 1;
      mark.root.position.set(mark.x, mark.y - 34 * (1 - (1 - t) ** 3));
      mark.root.scale.set(Math.min(1, .5 + t * 5));
      mark.root.alpha = Math.min(1, (1 - t) * 2.5);
    }
  }

  private mark(x: number, y: number) {
    const mark = this.marks.reduce((oldest, next) => next.age > oldest.age ? next : oldest);
    mark.age = 0; mark.x = x; mark.y = y; mark.root.visible = true;
  }

  destroy() { this.root.destroy({ children: true }); }
}
