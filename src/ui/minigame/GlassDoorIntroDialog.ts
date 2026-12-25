import type { Sprite } from 'pixi.js';
import type { Cue } from '../../audio/CueCatalog';
import { playSound } from '../../audio/GameSound';
import type { RescueContext } from '../../game/minigame/RescueContext';
import { RescueDemoScene } from '../../game/minigame/RescueDemoScene';
import { RescueGlassDoorDemo, glassDoorBeats, glassDoorDemoStage, glassDoorDemoZ, glassParts } from '../../game/minigame/RescueGlassDoorDemo';
import type { SceneSettings } from '../../game/settings';
import { t } from '../../localization';
import type { HudKit } from '../HudKit';
import { RescueLessonDialog } from './RescueLessonDialog';

const fraction = (time: number, start: number, duration: number) => Math.max(0, Math.min(1, (time - start) / duration));
const backOut = (t: number) => 1 + 2.70158 * (t - 1) ** 3 + 1.70158 * (t - 1) ** 2;
const people = [0, 1, 2, 3];
/** Lamp glow: people wait, people go, and the sensor noticing a zombie. */
const wait = 0xe2503f, go = 0x57b947, sensed = 0x5cc3f5;

/** Sounds in story order. */
const cues: readonly (readonly [number, Cue])[] = [
  [glassParts, 'glassSlide'],
  ...glassDoorBeats.bumps.map(at => [at, 'short'] as const),
  [glassDoorBeats.sendAway + .5, 'slotReady'],
  [glassDoorBeats.tap, 'button'], [glassDoorBeats.tap + .05, 'glassSlide'],
  [glassDoorBeats.safe - .2, 'gemCollect'], [glassDoorBeats.finale, 'finish'],
];

interface Burst { at: number; count: number; reach: number; life: number; sparks: Sprite[]; place(): void }

/** Shown on the first glass-door level: zombies walk through, people wait. Send the zombies away, then tap the glass. */
export class GlassDoorIntroDialog extends RescueLessonDialog<RescueGlassDoorDemo> {
  private readonly lamp: Sprite;
  private readonly bursts: Burst[];
  private readonly rays: Sprite;
  private readonly gems: Sprite[];
  private readonly finger: Sprite;
  private readonly lampScale: number;
  private readonly raysScale: number;
  private readonly gemScale: number;
  private readonly fingerScale: number;
  private moment = 0;

  constructor(kit: HudKit, world: RescueContext, settings: SceneSettings, viewed: () => void) {
    super(kit, 'Glass door introduction',
      new RescueDemoScene(world, settings, new RescueGlassDoorDemo(), glassDoorDemoStage, { interval: 0, feather: 26 }), viewed);
    this.lamp = kit.icon(this.movie, 'glow-soft', 0, 0, 90, wait);
    this.lampScale = this.lamp.scale.x;
    this.rays = kit.icon(this.movie, 'gem-glow', 0, 0, 120, 0xffffff);
    this.raysScale = this.rays.scale.x;
    const sparks = (count: number) => Array.from({ length: count }, () => kit.icon(this.movie, 'offer-sparkle', 0, 0, 16, 0xffffff));
    this.bursts = [
      { at: glassDoorBeats.tap, count: 12, reach: 58, life: .6, sparks: sparks(12),
        place: () => this.scene.project(0, .8, glassDoorDemoZ, this.anchor) },
      { at: glassDoorBeats.safe, count: 12, reach: 60, life: .75, sparks: sparks(12), place: () => this.scene.projectPerson(0, this.anchor) },
    ];
    this.gems = people.map(() => kit.icon(this.movie, 'gem', 0, 0, 19, 0xffffff));
    this.gemScale = this.gems[0].scale.x;
    this.finger = kit.icon(this.movie, 'tutorial-finger', 0, 0, 44, 0xffffff);
    this.finger.anchor.set(.12, .06);
    this.fingerScale = this.finger.scale.x;
  }

  protected override restart() { this.moment = 0; this.animate(); }
  protected titleText() { return t('Glass door'); }
  protected copyText() {
    const { moment } = this.scene.demo, { bumps, sendAway, tap } = glassDoorBeats;
    return moment >= tap - .8 ? t('Tap the glass door to let people through.')
      : moment >= sendAway - .55 ? t('Send the zombies away first.')
        : moment >= bumps[0] - .3 ? t('They stay closed for people.')
          : moment >= glassParts - .3 ? t('Glass doors open by themselves for zombies.') : '';
  }

  protected animate() {
    const { demo } = this.scene, { finger, moment: now } = demo;
    let cue: Cue | undefined;
    for (const [at, sound] of cues) if (at > this.moment && at <= now) cue = sound;
    if (cue) playSound(cue);
    this.moment = now;

    const { lamp } = this, { door } = demo;
    lamp.visible = door.glow > .01;
    if (lamp.visible) {
      this.scene.project(0, 1.6, glassDoorDemoZ, this.anchor);
      lamp.position.copyFrom(this.anchor);
      lamp.tint = door.opened ? go : door.sensed ? sensed : wait; lamp.alpha = .75 * door.glow;
      lamp.scale.set(this.lampScale * (door.opened ? 1.9 - .7 * door.glow : .8 + .3 * door.glow));
    }
    for (const burst of this.bursts) this.poseBurst(burst, now);
    this.poseGems(now);

    this.finger.visible = finger.shown > 0;
    if (!this.finger.visible) return;
    this.scene.project(finger.x, finger.y, finger.z, this.anchor);
    const lift = finger.pressed ? 0 : 7;
    this.finger.position.set(this.anchor.x + lift * .6, this.anchor.y + lift + 16 * (1 - finger.shown));
    this.finger.alpha = finger.shown;
    this.finger.scale.set(this.fingerScale * (finger.pressed ? .84 : 1));
  }

  /** Every rescued person earns a gem that pops up over them; the group shines together at the end. */
  private poseGems(now: number) {
    const { demo } = this.scene, celebrate = fraction(now, glassDoorBeats.finale, .35);
    let x = 0, y = 0;
    for (const person of people) {
      const gem = this.gems[person], grow = fraction(now, demo.safeAt(person), .3);
      this.scene.projectPerson(person, this.anchor);
      gem.visible = grow > 0;
      const lift = 6 + 9 * Math.sin(grow * Math.PI / 2) + 10 * Math.sin(Math.PI * fraction(now, glassDoorBeats.finale + person * .06, .45));
      gem.position.set(this.anchor.x, this.anchor.y - lift + 1.2 * Math.sin(now * 4 + person));
      gem.scale.set(this.gemScale * Math.max(0, backOut(grow)) * (1 + .18 * (celebrate > 0 ? backOut(celebrate) : 0)));
      x += this.anchor.x / people.length; y += this.anchor.y / people.length;
    }
    const glow = Math.max(fraction(now, glassDoorBeats.safe, .2) * (1 - .5 * fraction(now, glassDoorBeats.safe + .2, .6)), celebrate);
    this.rays.visible = now >= glassDoorBeats.safe;
    this.rays.position.set(x, y - 18);
    this.rays.alpha = .55 * glow; this.rays.rotation = now * .5;
    this.rays.scale.set(this.raysScale * (1 + .35 * glow));
  }

  private poseBurst(burst: Burst, now: number) {
    const age = fraction(now, burst.at, burst.life), shown = age > 0 && age < 1;
    if (shown) burst.place();
    burst.sparks.forEach((spark, i) => {
      spark.visible = shown;
      if (!shown) return;
      const angle = i / burst.count * Math.PI * 2 + .2, reach = burst.reach * (1 - (1 - age) ** 3) * (i % 2 ? 1 : .68);
      // Sparks fly on an arc, then shrink away instead of fading as a block.
      spark.position.set(this.anchor.x + Math.cos(angle) * reach, this.anchor.y + Math.sin(angle) * reach * .8 + 18 * age * age);
      spark.rotation = age * (i % 2 ? 2 : -2);
      spark.scale.set(Math.min(1, age * 7) * (1 - age ** 3) * (i % 3 ? .3 : .42));
    });
  }
}
