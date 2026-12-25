import { Container, Graphics } from 'pixi.js';
import { t } from '../../localization';
import { inlineX, rightToLeft } from '../../localization/direction';
import type { AdShop } from '../AdShop';
import { HudInput } from '../HudInput';
import { HudKit, ink } from '../HudKit';
import { refreshCopy, refreshLabel } from './refreshCopy';
import { shopBannerGap } from './ShopTile';

// Figma's "Remove ad breaks pass row": a 61-unit shop card with the struck-out video icon and a green button.
const width = 366, height = 61, buttonWidth = 94, buttonHeight = 40, buttonY = 9;
/** The row and the gap above it. The shop moves everything below up by this much once the pass is owned. */
export const adBreakOfferRowHeight = shopBannerGap + height;

/** A four-point sparkle, as on Figma's rewarded-video badge. */
function sparkle(graphics: Graphics, x: number, y: number, radius: number) {
  const k = radius * .26;
  graphics.poly([x, y - radius, x + k, y - k, x + radius, y, x + k, y + k,
    x, y + radius, x - k, y + k, x - radius, y, x - k, y - k]).fill(0xffffff);
}

export class AdBreakOfferRow {
  readonly root = new Container({ visible: false });
  private readonly input: HudInput;

  constructor(kit: HudKit, private readonly pass: NonNullable<AdShop['pass']>,
    reveal: (y: number, height: number) => void) {
    this.root.x = 12;
    kit.panel(this.root, 'panel', 0, 0, width, height);
    // The badge's origin is the video icon's centre, 31.5 units in from the card's leading edge.
    const badge = this.root.addChild(new Container());
    badge.y = 31;
    kit.icon(badge, 'rewarded-video', 0, 0, 41);
    const marks = badge.addChild(new Graphics());
    marks.moveTo(-11.1, 18.5).lineTo(19.6, -7.3).stroke({ width: 4.3, color: 0xce0f0f });
    sparkle(marks, 16.5, -18, 3.8);
    sparkle(marks, 17.5, 3, 2.6);
    sparkle(marks, -19.5, -3, 2.6);
    const title = kit.label(this.root, '', 0, 29.5, 18, ink, 'black');
    refreshLabel(title, () => {
      title.x = inlineX(width, 64);
      title.anchor.x = rightToLeft() ? 1 : 0;
      return t('Remove ad breaks');
    }, 176);
    const action = this.root.addChild(new Container());
    const button = kit.dialogButton(action, 'buy', 0, buttonY, buttonWidth, buttonHeight, false);
    refreshLabel(kit.label(button.face, '', buttonWidth / 2, buttonY + (buttonHeight - 4) / 2, 16, button.color, true, .5),
      () => t('View offer'), buttonWidth - 12);
    this.input = new HudInput(this.root);
    refreshCopy(this.root, () => {
      badge.x = inlineX(width, 31.5);
      action.x = inlineX(width, width - 12 - buttonWidth, buttonWidth);
      this.input.set('shop-remove-ad-breaks', { x: 0, y: 0, width, height }, {
        label: t('View remove ad breaks offer'), press: button.press,
        focus: () => reveal(this.root.y, height), activate: source => pass.open(source),
      });
    });
  }

  layout(y: number) {
    this.root.y = y;
    this.root.visible = this.pass.visible();
  }

  destroy() { this.input.destroy(); }
}
