import { t, localeRevision } from '../../localization';
import { Container } from 'pixi.js';
import { HudKit, ink } from '../HudKit';
import type { HudInput } from '../HudInput';
import { cardHeight, cardWidth } from '../managers/InventoryTile';
import { receivedTwinkles, revealTitle } from './BoxRevealArt';

/**
 * Draws one reward's front. On a panel tile it is centred on (0, 0); with `cards` it is a Manager card from (0, 0).
 */
type DrawReward = (front: Container, index: number) => string;
const gap = 8;
// Figma "Box reveal · Cards received": up to two cards 156 tall, their centres 158 apart; wider rows use the roster's
// 124-unit columns at the card's own size.
const pairScale = 156 / cardHeight, pairStep = 158, columnStep = 124, rowGap = 12;
const flipSeconds = 0.32;
const impactAt = 0.68;
const shakeSeconds = 0.115;

export class BoxRewardGrid {
  readonly root = new Container({ label: 'box-reward-grid' });
  private readonly tiles: ReturnType<BoxRewardGrid['makeTile']>[];
  private readonly stagger: number;
  private age = 0;
  private language = localeRevision();
  private readonly duration: number;
  get ready() { return this.age >= this.duration; }

  private pressedReady = false;
  private readonly width: number;
  private readonly height: number;

  /**
   * `cards` shows campaign Manager cards in Figma's reveal: no panel behind each front, the light backdrop drawn by the
   * carton's renderer, a white title and the blue Done button.
   */
  constructor(private readonly kit: HudKit, count: number, private readonly draw: DrawReward,
    private readonly land?: (index: number) => void, private readonly cards = false) {
    this.width = cards ? cardWidth : 112;
    this.height = cards ? cardHeight : 132;
    this.tiles = Array.from({ length: count }, (_, index) => this.makeTile(index, draw));
    this.stagger = Math.min(0.075, 0.62 / Math.max(1, count - 1));
    this.duration = (count - 1) * this.stagger + flipSeconds;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) this.update(this.duration);
    this.present();
  }

  private makeTile(index: number, draw: DrawReward) {
    const slot = this.root.addChild(new Container());
    const flip = slot.addChild(new Container());
    const back = flip.addChild(new Container());
    const front = flip.addChild(new Container());
    const { kit, width, height } = this;
    kit.panel(back, 'panel', -width / 2, -height / 2, width, height);
    kit.panel(back, 'panel', -width / 2 + 4, -height / 2 + 4, width - 8, height - 8).tint = 0x518b82;
    kit.icon(back, 'manager-cards', 0, 0, 44, 0xffffff);
    if (!this.cards) kit.panel(front, 'panel', -width / 2, -height / 2, width, height);
    const content = front.addChild(new Container());
    if (this.cards) content.position.set(-width / 2, -height / 2);
    const label = draw(content, index);
    const glints = [
      kit.icon(slot, 'quest-glint', 0, 0, 16, 0xffda80),
      kit.icon(slot, 'quest-glint', 0, 0, 10, 0xfff3c8),
    ];
    return { slot, flip, back, front, content, label, glints };
  }

  rewardTile(index: number) { return this.tiles[index].content; }

  /** Centre the rows on `middle`, or between `top` and `bottom`, shrinking them only when they would not fit. */
  private layout(top: number, bottom: number, middle = (top + bottom) / 2) {
    const { width, height } = this;
    const columns = Math.min(3, this.tiles.length);
    const rows = Math.ceil(this.tiles.length / columns);
    const size = this.cards && this.tiles.length <= 2 ? pairScale : 1;
    const step = this.cards ? (this.tiles.length <= 2 ? pairStep : columnStep) : width + gap;
    const rowStep = height * size + (this.cards ? rowGap : gap);
    const totalHeight = rows * rowStep - (rowStep - height * size);
    const scale = Math.min(1, Math.max(1, bottom - top - 14) / totalHeight);
    this.root.scale.set(scale);
    const y = Math.max(top, Math.min(bottom - totalHeight * scale, middle - totalHeight * scale / 2));
    this.root.position.set(195, y);
    this.tiles.forEach(({ slot }, i) => {
      const row = Math.floor(i / columns);
      const rowLength = Math.min(columns, this.tiles.length - row * columns);
      slot.scale.set(size);
      slot.position.set((i % columns - (rowLength - 1) / 2) * step, height * size / 2 + row * rowStep);
    });
    return { top: y, bottom: y + totalHeight * scale };
  }

  drawSummary(art: Container, input: HudInput, title: string, viewHeight: number, top: number, bottom: number,
    finish: () => void, inspect?: (index: number, source: Container) => void) {
    const { kit, width, height } = this;
    // Figma's title centre is 113 down the frame, its cards centred 14 above the middle and the button 92 off the bottom.
    const y = this.cards ? viewHeight - bottom - 92 : viewHeight - bottom - 66;
    if (this.cards) {
      revealTitle(kit, art, title, 195, top + 113);
      const row = this.layout(top + 150, y - 24, viewHeight / 2 - 14);
      receivedTwinkles(kit, art, row.top, row.bottom);
    } else {
      kit.rule(art, 0, 0, 390, viewHeight, 0x97eee0);
      kit.label(art, title, 195, top + 40, 25, ink, true, 0.5);
      this.layout(top + 67, y - 16);
    }
    // A press that began during the cascade can only reveal, even if the last card lands before release.
    const press = (down: boolean) => { if (down) this.pressedReady = this.ready; };
    input.set('advance-grid', { x: 0, y: 0, width: 390, height: viewHeight }, {
      label: this.ready ? t('Continue') : t('Reveal next card'), press,
      activate: () => { if (this.pressedReady) finish(); else this.advance(); },
    });
    if (inspect && this.ready) {
      this.tiles.forEach(({slot, label}, index) => {
        const scale = this.root.scale.x * slot.scale.x;
        input.set('received-' + index, {
          x: this.root.x + slot.x * this.root.scale.x - width * scale / 2, y: this.root.y + slot.y * this.root.scale.x - height * scale / 2,
          width: width * scale, height: height * scale,
        }, { label, activate: source => inspect(index, source) });
      });
    }
    // Figma's Done is the blue 300 × 47 button with 18-unit ExtraBold text.
    const [buttonX, buttonWidth, buttonHeight] = this.cards ? [45, 300, 47] : [30, 330, 45];
    const button = kit.dialogButton(art, this.cards ? 'primary' : 'buy', buttonX, y, buttonWidth, buttonHeight, false);
    const action = this.ready ? t('Done') : t('Reveal all');
    const caption = kit.label(button.face, action, 195, y + buttonHeight / 2 - 2, this.cards ? 18 : 20, button.color, true, 0.5);
    caption.scale.set(Math.min(1, (buttonWidth - 24) / Math.max(1, caption.width)));
    input.set('box-done', { x: buttonX, y, width: buttonWidth, height: buttonHeight }, {
      label: action, press: down => { press(down); button.press(down); },
      activate: () => { if (this.pressedReady) finish(); else this.revealAll(); },
    });
  }

  update(dt: number) {
    if (this.language !== localeRevision()) {
      this.language = localeRevision();
      this.tiles.forEach((tile, index) => {
        for (const child of tile.content.removeChildren()) child.destroy({ children: true });
        tile.label = this.draw(tile.content, index);
      });
    }
    if (this.ready) return;
    const before = this.age;
    this.age = Math.min(this.duration, this.age + dt);
    for (let i = 0; i < this.tiles.length; i++) {
      const at = i * this.stagger + flipSeconds * impactAt;
      if (before < at && this.age >= at) this.land?.(i);
    }
    this.present();
  }

  advance() {
    // Land the next card in draw order. The remaining cards keep their stagger.
    const firstImpact = flipSeconds * impactAt;
    const nextIndex = Math.max(0, Math.floor((this.age - firstImpact) / this.stagger + 1e-6) + 1);
    const next = nextIndex < this.tiles.length ? firstImpact + nextIndex * this.stagger : this.duration;
    this.update(Math.max(0, next - this.age));
  }

  revealAll() { this.update(this.duration - this.age); }

  private present() {
    const lastImpact = this.duration - flipSeconds * (1 - impactAt);
    const shake = Math.max(0, Math.min(1, (this.age - lastImpact) / shakeSeconds));
    const kick = this.ready ? 0 : Math.sin(shake * 2 * Math.PI) * (1 - shake) ** 2;
    this.root.pivot.set(-1.8 * kick, 1.4 * kick);
    this.tiles.forEach(({ flip, back, front, glints }, i) => {
      const t = this.ready ? 1 : Math.max(0, Math.min(1, (this.age - i * this.stagger) / flipSeconds));
      const turn = Math.min(1, t / impactAt);
      const ease = 1 - (1 - turn) ** 2;
      const angle = Math.PI * turn;
      const lift = Math.sin(angle);
      const settle = Math.max(0, (t - impactAt) / (1 - impactAt));
      const scale = 0.76 + 0.36 * ease - 0.12 * (1 - (1 - settle) ** 2);
      flip.scale.set(scale * Math.max(0.035, Math.abs(Math.cos(angle))), scale);
      const side = i % 2 ? 1 : -1;
      flip.rotation = side * (0.075 * (1 - ease) - 0.045 * lift);
      flip.y = 7 * (1 - ease) - 13 * lift;
      front.visible = turn >= 0.5;
      back.visible = !front.visible;
      const burst = Math.max(0, (t - 0.4) / 0.6);
      const flash = Math.sin(Math.PI * burst);
      glints.forEach((star, j) => {
        star.visible = burst > 0 && t < 1;
        if (!star.visible) return;
        const direction = j ? -side : side;
        const size = (j ? 10 : 16) * flash;
        star.scale.set(size / Math.max(star.texture.width, star.texture.height));
        star.position.set(direction * (39 + burst * 15), (j ? 1 : -1) * (46 + burst * 16));
        star.rotation = direction * burst * 0.4;
        star.alpha = 1 - burst * burst;
      });
    });
  }
}
