import { Container } from 'pixi.js';
import type { RescueLayout } from '../../game/minigame/RescueLayout';
import type { RescueScene } from '../../game/minigame/RescueScene';
import { t } from '../../localization';
import { HudKit, placeInline } from '../HudKit';

/** Retained atlas icon and bitmap copy anchored to the clear front edge of the rescue pad. */
export class RescueSafeZoneLabel {
  readonly root = new Container({ label: 'Safe zone label', eventMode: 'none' });
  private readonly icon;
  private readonly title;
  private readonly left = { x: 0, y: 0 };
  private readonly right = { x: 0, y: 0 };
  private width = 0;

  constructor(kit: HudKit) {
    this.icon = kit.icon(this.root, 'rescue-safe-shield', 0, 0, 17, 0xffffff);
    this.title = kit.label(this.root, '', 0, 0, 15, 0x235681, true);
  }

  frame(scene: RescueScene, layout: RescueLayout) {
    const [x, z] = layout.exit, r = layout.safeRadius;
    scene.projectGround(x - r * .87, z + r * .9, this.left);
    scene.projectGround(x + r * .87, z + r * .9, this.right);
    this.width = this.right.x - this.left.x;
    this.root.position.set((this.left.x + this.right.x) / 2, (this.left.y + this.right.y) / 2);
    this.refreshCopy();
  }

  refreshCopy() {
    this.title.text = t('SAFE ZONE');
    this.root.scale.set(1);
    const width = placeInline([this.icon, this.title], 0, 0, 5, .5);
    this.root.scale.set(Math.min(1, this.width / width));
  }
}
