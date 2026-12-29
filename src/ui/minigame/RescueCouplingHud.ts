import { Container } from 'pixi.js';
import type { RescueLayout } from '../../game/minigame/RescueLayout';
import type { RescuePuzzle } from '../../game/minigame/RescuePuzzle';
import type { RescueWheelRegion } from '../../game/minigame/RescueScene';
import { HudKit } from '../HudKit';

const pairColors = [0x39789a, 0x995477];

/** Retained, noninteractive pair cues; ordinary boards have no additional visible HUD. */
export class RescueCouplingHud {
  readonly root = new Container({ label: 'Rescue coupled doors', eventMode: 'none', visible: false });
  private readonly badges = new Container({ eventMode: 'none' });
  private readonly legend = new Container({ eventMode: 'none' });
  private readonly wheelBadges: Container[] = [];
  private layout?: RescueLayout;

  constructor(private readonly kit: HudKit) {
    this.root.addChild(this.badges, this.legend);
  }

  configure(layout: RescueLayout) {
    if (this.layout === layout) return;
    this.layout = layout;
    for (const parent of [this.badges, this.legend])
      for (const child of parent.removeChildren()) child.destroy({ children: true });
    this.wheelBadges.length = 0;
    const pairs = layout.counterRotationPairs;
    if (!pairs?.length) { this.root.visible = false; return; }
    for (let wheel = 0; wheel < layout.wheels.length; wheel++) {
      const badge = this.badges.addChild(new Container({ eventMode: 'none' }));
      const pair = pairs.findIndex(([a, b]) => a === wheel || b === wheel);
      const color = pair < 0 ? 0x8a775e : pairColors[pair % pairColors.length];
      this.kit.pill(badge, -12, -12, 24, 24).tint = color;
      this.kit.label(badge, this.letter(wheel), 0, 0, 15, 0xffffff, true, .5);
      this.wheelBadges.push(badge);
    }
    pairs.forEach(([a, b], index) => {
      const x = 195 + (index - (pairs.length - 1) / 2) * 150;
      this.kit.label(this.legend, `${this.letter(a)} ↻  =  ${this.letter(b)} ↺`, x, 0, 16,
        pairColors[index % pairColors.length], true, .5);
    });
  }

  private letter(wheel: number) { return String.fromCharCode(65 + wheel); }

  frame(regions: readonly RescueWheelRegion[], legendY: number) {
    this.legend.y = legendY;
    for (let wheel = 0; wheel < this.wheelBadges.length; wheel++)
      this.wheelBadges[wheel].position.set(regions[wheel].x, regions[wheel].y);
  }

  show(playing: boolean) { this.root.visible = playing && !!this.layout?.counterRotationPairs?.length; }

  pose(puzzle: RescuePuzzle) {
    if (!this.root.visible) return;
    for (let wheel = 0; wheel < this.wheelBadges.length; wheel++)
      this.wheelBadges[wheel].scale.set(Math.abs(puzzle.wheels[wheel].angularSpeed) > .01 ? 1.1 : 1);
  }

  destroy() { this.root.destroy({ children: true }); }
}
