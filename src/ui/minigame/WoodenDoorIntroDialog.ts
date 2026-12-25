import { playSound } from '../../audio/GameSound';
import type { RescueContext } from '../../game/minigame/RescueContext';
import { RescueDemoScene } from '../../game/minigame/RescueDemoScene';
import { RescueWoodenDoorDemo, woodenDoorDemoStage } from '../../game/minigame/RescueWoodenDoorDemo';
import type { SceneSettings } from '../../game/settings';
import { t } from '../../localization';
import type { HudKit } from '../HudKit';
import { RescueDoorCountdown } from './RescueDoorCountdown';
import { RescueLessonDialog } from './RescueLessonDialog';

/** Shown on the first wooden-door level: the planks give way and a zombie reaches the survivor. */
export class WoodenDoorIntroDialog extends RescueLessonDialog<RescueWoodenDoorDemo> {
  private readonly countdown: RescueDoorCountdown;
  private bitten = false;

  constructor(kit: HudKit, world: RescueContext, settings: SceneSettings, viewed: () => void) {
    super(kit, 'Wooden door introduction',
      new RescueDemoScene(world, settings, new RescueWoodenDoorDemo(), woodenDoorDemoStage), viewed);
    this.countdown = new RescueDoorCountdown(kit, this.movie, 26);
  }

  protected override restart() { this.bitten = false; this.countdown.clear(); }
  protected titleText() { return t('Wooden door'); }
  protected copyText() {
    return this.scene.demo.door.broken ? t('Wooden doors break when time runs out. Move survivors away before zombies get in.') : '';
  }

  protected animate() {
    const { demo } = this.scene, { door } = demo;
    this.scene.project(0, .74, .1, this.anchor);
    this.countdown.show(this.anchor.x, this.anchor.y, demo.countdown, door.damage, door.broken);
    if (demo.actors[0].motion === 'bitten' && !this.bitten) { this.bitten = true; playSound('short'); }
  }
}
