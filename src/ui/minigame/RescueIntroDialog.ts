import { Container } from 'pixi.js';
import { playSound } from '../../audio/GameSound';
import { RescueDemo } from '../../game/minigame/RescueDemo';
import { RescueDemoScene, revolvingDoorStage } from '../../game/minigame/RescueDemoScene';
import type { SceneSettings } from '../../game/settings';
import type { RescueContext } from '../../game/minigame/RescueContext';
import { t } from '../../localization';
import type { HudKit } from '../HudKit';
import { RescueLessonDialog } from './RescueLessonDialog';

/** The first briefing: a blade separates survivors from zombies, and every survivor carries a gem. */
export class RescueIntroDialog extends RescueLessonDialog<RescueDemo> {
  private readonly gems: Container[] = [];
  private gemSound = false;

  constructor(kit: HudKit, world: RescueContext, settings: SceneSettings, viewed: () => void) {
    super(kit, 'Rescue introduction', new RescueDemoScene(world, settings, new RescueDemo(), revolvingDoorStage), viewed);
    for (let i = 0; i < 2; i++) {
      const gem = this.movie.addChild(new Container({ visible: false }));
      kit.icon(gem, 'gem', 0, 0, 27, 0xffffff);
      const shine = kit.icon(gem, 'offer-sparkle', 12, -10, 12, 0xffffff);
      shine.alpha = .8;
      this.gems.push(gem);
    }
  }

  protected override restart() {
    this.gemSound = false;
    for (const gem of this.gems) gem.visible = false;
  }
  protected titleText() { return t('Protect the survivors'); }
  protected copyText() {
    const { demo } = this.scene;
    return demo.complete ? t('Keep zombies away from survivors. Turn the doors to rescue them and collect their gems.')
      : demo.showingGems ? t('Every survivor carries a gem.') : '';
  }

  protected animate() {
    const { demo } = this.scene;
    if (demo.showingGems && !this.gemSound) { this.gemSound = true; playSound('gemCollect'); }
    for (let i = 0; i < this.gems.length; i++) {
      const gem = this.gems[i];
      this.scene.projectPerson(i, this.anchor);
      gem.visible = demo.gemReveal > 0 && demo.gemPocket < 1;
      gem.position.set(this.anchor.x + demo.gemPocket * (i ? -7 : 7),
        this.anchor.y + 20 * demo.gemPocket + (1 - demo.gemReveal) * 12);
      gem.scale.set(demo.gemReveal * (1 - .85 * demo.gemPocket));
      gem.alpha = 1 - demo.gemPocket;
    }
  }
}
