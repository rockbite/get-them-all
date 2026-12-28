import type { Sprite } from 'pixi.js';
import { playSound } from '../../audio/GameSound';
import type { RescueContext } from '../../game/minigame/RescueContext';
import { RescueDemoScene } from '../../game/minigame/RescueDemoScene';
import { RescueEnergy } from '../../game/minigame/RescueEnergy';
import { energyBeats, energyDemoCharge, energyDemoStage, RescueEnergyDemo } from '../../game/minigame/RescueEnergyDemo';
import type { SceneSettings } from '../../game/settings';
import { t } from '../../localization';
import type { HudKit } from '../HudKit';
import { energyMeterWidth, RescueEnergyMeter } from './RescueEnergyMeter';
import { RescueLessonDialog } from './RescueLessonDialog';

const meterScale = .8;

/** Shown on the first energy level: each quarter turn drains the battery, and one turn can move two groups. */
export class EnergyIntroDialog extends RescueLessonDialog<RescueEnergyDemo> {
  private readonly meter: RescueEnergyMeter;
  private readonly energy = new RescueEnergy(energyDemoCharge);
  private readonly finger: Sprite;
  private readonly fingerScale: number;
  private moment = 0;

  constructor(kit: HudKit, world: RescueContext, settings: SceneSettings, viewed: () => void) {
    super(kit, 'Door energy introduction',
      new RescueDemoScene(world, settings, new RescueEnergyDemo(), energyDemoStage, { interval: 1 / 30, feather: 26 }), viewed);
    this.meter = new RescueEnergyMeter(kit, this.movie);
    this.meter.layout(150 - energyMeterWidth * meterScale / 2, -8, meterScale);
    this.finger = kit.icon(this.movie, 'tutorial-finger', 0, 0, 40, 0xffffff);
    this.finger.anchor.set(.12, .06);
    this.fingerScale = this.finger.scale.x;
  }

  protected override restart() {
    this.moment = 0;
    this.energy.remaining = energyDemoCharge;
    this.meter.watch(this.energy);
    this.animate();
  }
  protected titleText() { return t('Door energy'); }
  protected copyText() {
    const { moment } = this.scene.demo;
    return moment >= 5.4 ? t('Run out of energy and the doors stop. Plan your turns!')
      : moment >= energyBeats.turns[1] - .6 ? t('One turn can move two groups.')
        : moment >= energyBeats.turns[0] ? t('The more you turn a door, the more energy you spend.') : '';
  }

  protected animate() {
    const { demo } = this.scene, { finger, moment: now } = demo;
    for (const person of [0, 2]) if (demo.safeAt(person) > this.moment && demo.safeAt(person) <= now) playSound('gemCollect');
    const elapsed = Math.max(0, now - this.moment);
    this.moment = now;
    this.energy.remaining = demo.remaining;
    this.scene.project(0, .9, -.9, this.anchor);
    this.meter.update(elapsed, this.anchor.x, this.anchor.y);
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
