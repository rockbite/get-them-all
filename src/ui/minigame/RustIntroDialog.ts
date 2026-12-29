import { playSound } from '../../audio/GameSound';
import type { RescueContext } from '../../game/minigame/RescueContext';
import { RescueDemoScene } from '../../game/minigame/RescueDemoScene';
import { RescueRustDemo, rustBeats, rustDemoStage } from '../../game/minigame/RescueRustDemo';
import { demoGate } from '../../game/minigame/RescueTurnDemo';
import type { SceneSettings } from '../../game/settings';
import { t } from '../../localization';
import type { HudKit } from '../HudKit';
import { DemoFinger } from './DemoFinger';
import { RescueLessonDialog } from './RescueLessonDialog';
import { RescueRustBadges } from './RescueRustBadges';

/** Shown on the first level with rusty doors: three turns each, and then the door stays where it stopped. */
export class RustIntroDialog extends RescueLessonDialog<RescueRustDemo> {
  private readonly badges: RescueRustBadges;
  private readonly finger: DemoFinger;
  private moment = 0;

  constructor(kit: HudKit, world: RescueContext, settings: SceneSettings, viewed: () => void) {
    super(kit, 'Rusty door introduction',
      new RescueDemoScene(world, settings, new RescueRustDemo(), rustDemoStage, { interval: 1 / 30, feather: 26 }), viewed);
    this.badges = new RescueRustBadges(kit, this.movie);
    this.finger = new DemoFinger(kit, this.movie);
  }

  protected override restart() {
    this.moment = 0;
    this.badges.reset();
    this.animate();
  }
  protected titleText() { return t('Rusty doors'); }
  protected copyText() {
    const { moment } = this.scene.demo;
    return moment >= rustBeats.tug + 1.3 ? t('Plan where each rusty door stops!')
      : moment >= rustBeats.turns[2] + rustBeats.turnTime ? t('Then it jams and stays there for good.')
        : moment >= rustBeats.turns[0] ? t('A rusty door makes only 3 turns, in any direction.') : '';
  }

  protected animate() {
    const { demo } = this.scene, now = demo.moment;
    for (let person = 0; person < demo.actors.length; person += 2)
      if (demo.safeAt(person) > this.moment && demo.safeAt(person) <= now) playSound('gemCollect');
    if (this.moment < rustBeats.tug && now >= rustBeats.tug) playSound('rustStuck');
    const elapsed = Math.max(0, now - this.moment);
    this.moment = now;
    this.scene.project(demoGate.x, .45, demoGate.z, this.anchor);
    const { x, y } = this.anchor;
    this.scene.project(demoGate.x + demoGate.radius, .45, demoGate.z, this.anchor);
    this.badges.update(elapsed, [demo], [{ x, y, rx: this.anchor.x - x }]);
    this.finger.update(this.scene);
  }
}
