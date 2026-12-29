import type { Container, Sprite } from 'pixi.js';
import type { RescueDemoScene } from '../../game/minigame/RescueDemoScene';
import type { RescueTurnDemo } from '../../game/minigame/RescueTurnDemo';
import type { HudKit } from '../HudKit';

/** The hand that turns the door in a lesson. */
export class DemoFinger {
  private readonly sprite: Sprite;
  private readonly scale: number;
  private readonly ground = { x: 0, z: 0 };
  private readonly screen = { x: 0, y: 0 };

  constructor(kit: HudKit, parent: Container) {
    this.sprite = kit.icon(parent, 'tutorial-finger', 0, 0, 40, 0xffffff);
    this.sprite.anchor.set(.12, .06);
    this.scale = this.sprite.scale.x;
  }

  update(scene: RescueDemoScene<RescueTurnDemo>) {
    const { sprite, ground, screen } = this, { finger } = scene.demo;
    sprite.visible = finger.shown > 0;
    if (!sprite.visible) return;
    scene.demo.fingerPoint(ground);
    scene.project(ground.x, .9, ground.z, screen);
    sprite.position.set(screen.x, screen.y + 14 * (1 - finger.shown));
    sprite.alpha = finger.shown;
    sprite.scale.set(this.scale * (finger.pressed ? .88 : 1));
  }
}
