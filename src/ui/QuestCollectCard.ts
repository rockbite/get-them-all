import { t } from '../localization';
import { Container, type NineSliceSprite, type Sprite } from 'pixi.js';
import { HudKit, ink, placeInline, pressedTint } from './HudKit';
import type { HudEffects } from '../vfx/HudEffects';

const reminderDelay = .42;
const reminderFade = .15;

/** The hit target stays planted while the raised button depresses under the pointer. */
export class QuestCollectCard {
  readonly gem: Sprite;
  private readonly button: Container;
  private readonly plate: NineSliceSprite;
  private readonly faceHeight: number;
  elapsed: number;

  constructor(readonly face: Container, kit: HudKit, private readonly width: number, height: number, single: boolean,
    count: string, elapsed: number, reduced: boolean, currency: string) {
    this.elapsed = elapsed;
    // Figma "HUD/Quest collect" (17:228): the green clay button, a 50-unit face over a 4-unit lip, with a dark
    // "Collect!" over the reward icon and amount.
    const faceHeight = this.faceHeight = height - 4;
    this.button = face.addChild(new Container());
    this.plate = kit.clay(this.button, 'green', 0, 0, width, faceHeight);
    const title = kit.label(this.button, t('Collect!'), width / 2, faceHeight * .29, single ? 20 : 18, ink, true, .5);
    title.scale.set(Math.min(1, (width - 14) / title.width));
    this.gem = kit.icon(this.button, currency, 0, 0, single ? 25 : 23, 0xffffff);
    const amount = kit.label(this.button, '+' + count, 0, 0, single ? 17 : 16, ink, true);
    placeInline([this.gem, amount], width / 2, faceHeight * .7, 0, .5);
    this.gem.x += this.gem.width / 2;
    this.gem.anchor.set(.5);
    this.update(0, reduced);
  }

  press(down: boolean) {
    this.button.y = down ? 2 : 0;
    this.plate.tint = down ? pressedTint : 0xffffff;
  }

  playOutline(fx: HudEffects) {
    const center = fx.root.toLocal({ x: this.width / 2, y: this.faceHeight / 2 }, this.button);
    // The Nixie outline starts at the single-card plate dimensions in HUD units.
    fx.play('quest-collect', center.x, center.y, this.width / 136, this.faceHeight / 56);
  }

  update(dt: number, reduced: boolean) {
    const settled = reminderDelay + reminderFade;
    this.elapsed = reduced ? settled : Math.min(settled, this.elapsed + dt);
  }

  get fingerAlpha() { return Math.min(1, Math.max(0, (this.elapsed - reminderDelay) / reminderFade)); }
}
