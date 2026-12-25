import { inlineX } from '../localization/direction';
import { playSound } from '../audio/GameSound';
import { Container, Graphics, Rectangle, type Sprite } from 'pixi.js';
import { HudInput } from './HudInput';
import { HudKit } from './HudKit';
import type { HudEffects } from '../vfx/HudEffects';
import { upgradeRowButtonSize } from './UpgradeRow';

const tipWidth = 30;
const tipInset = 7; // Align the tip's shoulders with the painted edge above the panel shadow.
const tipClearance = tipWidth / 2 + 20; // Keep both shoulders on the straight edge.

/** A Pixi card with a tip, its controls, and the animation that opens and closes it at an anchor. */
export class DockPopout {
  readonly panel = new Container();
  readonly content = this.panel.addChild(new Container({ eventMode: 'none' }));
  readonly input = new HudInput(this.panel);
  /** True while the card animates away. Its controls do not answer meanwhile. */
  closing = false;
  /** 0 when the card is away, 1 when it is fully open. */
  private progress = 0;
  private focusPending = false;
  private tip?: Sprite;
  private width = 0;
  private height = 0;
  private scale = 1;
  private top = 0;
  private bottom = 0;
  private placed = false;
  private purchaseRect?: Parameters<HudInput['set']>[1];
  private guideOutline?: Graphics;
  private guideTime = 0;
  private readonly reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  constructor(private readonly kit: HudKit) {
    this.hide();
  }

  layout(cssScale: number, top: number, dockTop: number) {
    this.scale = cssScale;
    this.top = top;
    this.bottom = dockTop - 11;
  }
  get availableHeight() { return Math.max(1, this.bottom - this.top - 6); }
  widthFit(width: number) { return Math.min((390 - 14) / width, 1 / this.scale); }

  purchaseButton(...args: Parameters<HudInput['set']>) {
    this.input.set(...args);
    this.purchaseRect = args[1];
    if (this.guideOutline) {
      this.guideOutline.position.set(args[1].x, args[1].y);
      this.content.addChild(this.guideOutline);
    }
  }

  suggestPurchase() {
    this.guideTime = 2.5;
    this.drawGuide();
  }

  private drawGuide() {
    const rect = this.purchaseRect;
    if (!rect) return;
    this.guideOutline?.destroy();
    this.guideOutline = this.content.addChild(new Graphics({ eventMode: 'none' })
      .roundRect(2, 2, rect.width - 4, rect.height - 4, 10)
      .stroke({ width: 3, color: 0xffaa4d }));
    this.guideOutline.position.set(rect.x, rect.y);
  }

  private clearGuide() {
    this.guideOutline?.destroy();
    this.guideOutline = undefined;
    this.guideTime = 0;
  }

  /** Starts a visit. The card grows in from its anchor and takes keyboard focus once it is placed. */
  open() {
    playSound('open');
    this.progress = 0;
    this.closing = false;
    this.focusPending = true;
    this.panel.eventMode = 'static';
  }

  /** Starts the closing animation. `animate` reports when it is over. */
  close() {
    if (!this.closing && this.panel.visible) playSound('close');
    this.clearGuide();
    this.closing = true;
    this.panel.eventMode = 'none';
  }

  /** Advances the opening or closing. True on the frame a closing card has gone, which hides it. */
  animate(dt: number) {
    if (this.guideOutline && this.guideTime > 0) {
      this.guideTime = Math.max(0, this.guideTime - dt);
      if (this.guideTime === 0) this.clearGuide();
      else this.guideOutline.alpha = this.reducedMotion.matches ? 1 : .62 + .38 * Math.cos((2.5 - this.guideTime) * 8);
    }
    if (!this.closing) {
      this.progress = Math.min(1, this.progress + dt / .20);
      return false;
    }
    this.progress = Math.max(0, this.progress - dt / .16);
    if (this.progress) return false;
    this.hide();
    return true;
  }

  frame(title: string, width: number, height: number) {
    const { panel, content, kit, input } = this;
    this.guideOutline?.removeFromParent();
    content.removeChildren().forEach(child => child.destroy({ children: true }));
    this.width = width; this.height = height;
    kit.panel(content, 'panel', 0, 0, width, height);
    this.tip = kit.icon(content, 'tip', width / 2, height - tipInset, tipWidth, 0xffffff);
    this.tip.anchor.y = 0;
    panel.hitArea = new Rectangle(0, 0, width, height);
    panel.accessibleTitle = title;
    panel.accessibleHint = null;
    panel.visible = true;
    input.begin();
    this.placed = false;
  }

  /** The clay close button in the card's trailing corner. */
  closeButton(label: string, activate: () => void) {
    // Figma: a 38-unit "Button/Close" 7 units below the body's top and 7 in from its edge.
    const x = inlineX(this.width, this.width - 5 - 7 - 19), y = 5 + 7 + 18;
    const tile = this.content.addChild(new Container());
    tile.position.set(x, y);
    this.kit.art(tile, 'close-button', 0, 0);
    this.input.set('close', { x: x - 23, y: y - 23, width: 46, height: 46 }, {
      label, activate, press: down => { tile.scale.set(down ? .92 : 1); tile.alpha = down ? .82 : 1; },
    });
  }

  /** A point on the card, in HUD coordinates. */
  hudX(x: number) { return this.panel.x + x * this.panel.scale.x; }
  hudY(y: number) { return this.panel.y + y * this.panel.scale.y; }

  playUpgrade(fx: HudEffects, x: number, y: number, maxed = false, holdRepeat = 0) {
    const button = this.purchaseRect ?? upgradeRowButtonSize;
    fx.play(maxed ? 'max-upgrade' : 'upgrade-general', this.hudX(x), this.hudY(y),
      this.panel.scale.x * button.width / upgradeRowButtonSize.width,
      this.panel.scale.y * button.height / upgradeRowButtonSize.height, holdRepeat);
  }

  place(anchor: number, shake: number) {
    const { panel, width, height, progress } = this;
    const fit = Math.min(this.widthFit(width), this.availableHeight / height);
    const left = Math.min(390 - 7 - width * fit, Math.max(7, anchor - width * fit / 2));
    const pin = Math.max(tipClearance, Math.min(width - tipClearance, (anchor - left) / fit));
    const t = progress - 1;
    const zoom = fit * (1 + .14 * (2.7 * t ** 3 + 1.7 * t ** 2));
    const x = left + pin * (fit - zoom) + shake;
    const y = this.bottom - height * zoom + 7 * t * t;
    panel.alpha = Math.min(1, progress / .6);
    if (this.tip) this.tip.x = pin;
    this.transform(x, y, zoom);
  }

  /** Can the full-size card point at this station inside the clear part of the HUD? */
  fitsAtStation(anchorX: number, anchorY: number, questBottom: number) {
    if (!this.tip) return false;
    const fit = this.widthFit(this.width);
    const sideInset = 7 + tipClearance * fit;
    return anchorX >= sideInset && anchorX <= 390 - sideInset
      && anchorY >= questBottom + 8 + (this.tip.y + this.tip.height) * fit
      && anchorY <= this.bottom - 24;
  }

  placeAtStation(anchorX: number, anchorY: number) {
    const { tip, progress } = this;
    if (!tip) return;
    const heightToTip = tip.y + tip.height;
    const fit = Math.min(this.widthFit(this.width), Math.max(1, anchorY - this.top - 8) / heightToTip);
    const left = Math.min(390 - 7 - this.width * fit, Math.max(7, anchorX - this.width * fit / 2));
    const pin = Math.max(tipClearance, Math.min(this.width - tipClearance, (anchorX - left) / fit));
    const zoom = fit * Math.max(.015, 1 - (1 - progress) ** 3);
    tip.x = pin;
    this.panel.alpha = Math.min(1, progress * 3);
    this.transform(anchorX - pin * zoom, anchorY - heightToTip * zoom, zoom);
  }

  private transform(x: number, y: number, zoom: number) {
    const panel = this.panel;
    if (!this.placed || x !== panel.x || y !== panel.y || zoom !== panel.scale.x) {
      this.placed = true;
      panel.position.set(x, y);
      panel.scale.set(zoom);
    }
    if (this.focusPending) {
      this.focusPending = false;
      this.input.focus('close');
    }
  }

  /** Takes the card away at once. */
  hide() {
    this.clearGuide();
    this.closing = false;
    this.panel.visible = false;
  }
}
