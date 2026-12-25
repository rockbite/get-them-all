import { Container } from 'pixi.js';
import { playSound } from '../../audio/GameSound';
import type { CampaignRingShop } from '../../game/session/CampaignRingShop';
import { currentLocale, localeRevision, t } from '../../localization';
import { inlineX, rightToLeft } from '../../localization/direction';
import type { PackCheckout } from '../../platform/billing/CurrencyPackStore';
import { permanentProfitId, permanentProfitUsd } from '../../platform/billing/PermanentProfitProduct';
import { StoreError } from '../../platform/billing/StoreAdapter';
import { HudInput } from '../HudInput';
import { activeText, HudKit, ink, pressedTint } from '../HudKit';
import type { ShopStatus } from './GemPackSection';
import { shopBannerHeight } from './ShopTile';

// The Figma offer banner: art over a cream top, a yellow strip with the title and a green price button.
const width = 366, height = shopBannerHeight, buttonWidth = 124, buttonX = width - 12 - buttonWidth;
/** The banner's bottom edge in the shop's scrolling content: it starts 4 units down. */
export const permanentProfitRowHeight = 4 + height;

export class PermanentProfitRow {
  private readonly input: HudInput;
  private readonly face;
  private readonly title;
  private readonly price;
  private readonly button;
  private readonly active;
  private quote?: string;
  private busy = false;
  private loading = false;
  private visit = 0;
  private state = '';

  constructor(parent: Container, kit: HudKit, private readonly shop: CampaignRingShop,
    private readonly checkout: PackCheckout | undefined, private readonly status: ShopStatus,
    private readonly reveal: () => void, private readonly onPurchased?: () => void) {
    const root = parent.addChild(new Container());
    root.position.set(12, 4);
    this.face = root.addChild(new Container());
    kit.panel(this.face, 'banner', -4, -4, width + 8, height + 8);
    kit.icon(this.face, 'shop-permanent-profit', width / 2, 48.5, 362, 0xffffff);
    this.title = kit.label(this.face, '', 12, 122, 20, ink, 'black');
    this.button = kit.clay(this.face, 'green', buttonX, 99, buttonWidth, 42);
    this.active = kit.clay(this.face, 'active', buttonX, 101, buttonWidth, 40);
    this.price = kit.label(this.face, '', buttonX + buttonWidth / 2, 117, 20, ink, 'black', .5);
    this.input = new HudInput(root);
  }

  open() {
    const visit = ++this.visit;
    if (!this.checkout || this.shop.ownsDoubleProfit) return;
    this.loading = true;
    void this.checkout.prices().then(products => {
      if (visit === this.visit) this.quote = products.find(p => p.productId === permanentProfitId)?.priceLabel;
    }).catch(() => {
      if (visit === this.visit) this.quote = undefined;
    }).finally(() => { if (visit === this.visit) this.loading = false; });
  }

  update() {
    const owned = this.shop.ownsDoubleProfit;
    const state = [owned, this.quote, this.loading, this.busy, localeRevision()].join('/');
    if (this.state === state) return;
    this.state = state;
    const rtl = rightToLeft();
    this.title.x = inlineX(width, 12);
    this.title.anchor.x = rtl ? 1 : 0;
    for (const plate of [this.button, this.active]) plate.x = inlineX(width, buttonX, buttonWidth);
    this.price.x = inlineX(width, buttonX + buttonWidth / 2);
    this.button.visible = !owned;
    this.active.visible = owned;
    this.price.y = owned ? 121 : 117;
    this.price.tint = owned ? activeText : ink;
    this.price.text = owned ? t('Active').toLocaleUpperCase(currentLocale()) : this.busy || this.loading ? t('Loading…') :
      this.quote ?? (this.checkout ? t('Unavailable') : '$' + permanentProfitUsd.toFixed(2));
    this.title.text = t('2× ring income forever');
    this.price.scale.set(Math.min(1, (buttonWidth - 16) / Math.max(1, this.price.getLocalBounds().width)));
    this.title.scale.set(Math.min(1, (buttonX - 20) / Math.max(1, this.title.getLocalBounds().width)));
    this.input.set('permanent-profit', { x: 0, y: 0, width, height }, {
      label: t('{offer} · {price}', { offer: this.title.text, price: this.price.text }),
      disabled: owned || this.busy || this.loading,
      press: down => { this.face.y = down ? 2 : 0; this.button.tint = down ? pressedTint : 0xffffff; }, focus: this.reveal,
      activate: () => void this.buy(),
    });
  }

  private async buy() {
    if (this.busy || this.shop.ownsDoubleProfit) return;
    if (!this.checkout) { this.status(() => t('Purchases are available in the mobile game.')); return; }
    if (!this.quote) { this.status(() => t('This pack is unavailable in your store.')); this.open(); return; }
    this.busy = true;
    const visit = this.visit;
    this.status(() => t('Opening store…'));
    try {
      const confirmed = await this.checkout.buy(permanentProfitId);
      if (visit !== this.visit) return;
      if (confirmed) this.purchased();
      else this.status(() => t('Waiting for purchase confirmation.'));
    } catch (error) {
      if (visit !== this.visit) return;
      // Attribution or acknowledgement can retry after the entitlement has already been saved.
      if (this.shop.ownsDoubleProfit) { this.purchased(); return; }
      const message = error instanceof StoreError && error.code === 'cancelled' ? 'Purchase cancelled.' :
        error instanceof StoreError && error.code === 'pending' ? 'Waiting for purchase confirmation.' : 'Purchase unconfirmed. Try again later.';
      this.status(() => t(message));
    } finally { this.busy = false; }
  }

  private purchased() {
    playSound('coins');
    this.onPurchased?.();
    this.status(() => t('2× ring income forever'));
  }

  close() { this.visit++; this.loading = false; }
  destroy() { this.close(); this.input.destroy(); }
}
