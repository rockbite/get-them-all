import type { Sprite } from 'pixi.js';
import type { Cue } from '../../audio/CueCatalog';
import { playSound } from '../../audio/GameSound';
import type { RescueContext } from '../../game/minigame/RescueContext';
import { RescueDemoScene } from '../../game/minigame/RescueDemoScene';
import { RescueWoodenDoorDemo, woodenDoorBeats, woodenDoorDemoStage, woodenDoorDemoZ } from '../../game/minigame/RescueWoodenDoorDemo';
import type { SceneSettings } from '../../game/settings';
import { t } from '../../localization';
import type { HudKit } from '../HudKit';
import { RescueDoorCountdown } from './RescueDoorCountdown';
import { RescueLessonDialog } from './RescueLessonDialog';

const fraction = (time: number, start: number, duration: number) => Math.max(0, Math.min(1, (time - start) / duration));
const people = [0, 1, 2, 3];

/** Shown on the first wooden-door level: the revolving door swings the people out just before the planks give way. */
export class WoodenDoorIntroDialog extends RescueLessonDialog<RescueWoodenDoorDemo> {
  private readonly countdown: RescueDoorCountdown;
  private readonly gems: Sprite[];
  private readonly finger: Sprite;
  private readonly gemScale: number;
  private readonly fingerScale: number;
  private moment = 0;

  constructor(kit: HudKit, world: RescueContext, settings: SceneSettings, viewed: () => void) {
    super(kit, 'Wooden door introduction',
      new RescueDemoScene(world, settings, new RescueWoodenDoorDemo(), woodenDoorDemoStage, { interval: 0, feather: 26 }), viewed);
    this.countdown = new RescueDoorCountdown(kit, this.movie, 26);
    this.gems = people.map(() => kit.icon(this.movie, 'gem', 0, 0, 17, 0xffffff));
    this.gemScale = this.gems[0].scale.x;
    this.finger = kit.icon(this.movie, 'tutorial-finger', 0, 0, 40, 0xffffff);
    this.finger.anchor.set(.12, .06);
    this.fingerScale = this.finger.scale.x;
  }

  protected override restart() { this.moment = 0; this.countdown.clear(); this.animate(); }
  protected titleText() { return t('Wooden door'); }
  protected copyText() {
    return this.scene.demo.moment >= woodenDoorBeats.swing
      ? t('Wooden doors break when time runs out. Move survivors away before zombies get in.') : '';
  }

  protected animate() {
    const { demo } = this.scene, { door, finger, moment: now } = demo;
    const cues: readonly (readonly [number, Cue])[] = [[demo.safeAt(0), 'gemCollect'], [woodenDoorBeats.safe + .45, 'finish']];
    let cue: Cue | undefined;
    for (const [at, sound] of cues) if (at > this.moment && at <= now) cue = sound;
    if (cue) playSound(cue);
    this.moment = now;

    this.scene.project(0, .74, woodenDoorDemoZ + .1, this.anchor);
    this.countdown.show(this.anchor.x, this.anchor.y, demo.remaining, door.damage, door.broken);

    // Each rescued person earns a gem that pops up and stays over them.
    for (const person of people) {
      const gem = this.gems[person], grow = fraction(now, demo.safeAt(person), .3);
      gem.visible = grow > 0;
      if (!gem.visible) continue;
      this.scene.projectPerson(person, this.anchor);
      gem.position.set(this.anchor.x, this.anchor.y - 4 - 10 * Math.sin(grow * Math.PI / 2) + 1.2 * Math.sin(now * 4 + person));
      gem.scale.set(this.gemScale * (1 + 2.70158 * (grow - 1) ** 3 + 1.70158 * (grow - 1) ** 2));
    }

    this.finger.visible = finger.shown > 0;
    if (!this.finger.visible) return;
    const point = { x: 0, z: 0 };
    demo.fingerPoint(point);
    this.scene.project(point.x, .9, point.z, this.anchor);
    this.finger.position.set(this.anchor.x, this.anchor.y + 14 * (1 - finger.shown));
    this.finger.alpha = finger.shown;
    this.finger.scale.set(this.fingerScale * (finger.pressed ? .88 : 1));
  }
}
