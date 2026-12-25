import { inlineX } from '../../localization/direction';
import type { GameLabel } from '../GameLabel';
import { t, onLocaleChange, currentLocale } from '../../localization';
import { Container, Graphics } from 'pixi.js';
import { refreshCopy, refreshLabel } from './refreshCopy';
import { shopSectionHeading } from './RingShopSection';
import { gemPacks, type GemPack } from '../../game/boxes/GemPacks';
import type { GemPackStore } from '../../platform/billing/GemPackStore';
import { HudInput } from '../HudInput';
import { HudKit, ink } from '../HudKit';
import { shopCard, shopGlow } from './ShopTile';
import type { BigNumber } from '../../game-data/BigNumber';

// Figma: a pill heading over two rows of 114 by 142 cards, each with its own gem pile art.
const width = 114, height = 142;
const pileArt = [[56, 60], [56, 60], [56, 60], [56, 60], [60, 84], [60, 72]] as const;
export const gemSectionHeight = 42 + 2 * height + 12 + 10;

/**
 * Figma's "Best value" badge over the largest pack: a pale orange pill with an orange rim, half above the card,
 * and two sparkles beside the pile.
 */
export function bestValue(card: Container, kit: HudKit, width = 114) {
  const badge = card.addChild(new Graphics());
  const label = kit.label(card, '', width / 2, -4.5, 11, ink, true, .5);
  refreshCopy(label, () => {
    label.text = t('Best value').toLocaleUpperCase(currentLocale());
    label.scale.set(Math.min(1, 92 / Math.max(1, label.getLocalBounds().width)));
    const pill = Math.max(76, label.width + 16);
    badge.clear()
      .roundRect(width / 2 - pill / 2, -12, pill, 19, 9.5).fill({ color: 0x362e29, alpha: .1 })
      .roundRect(width / 2 - pill / 2, -13, pill, 17, 8.5).fill(0xffdb99).stroke({ width: 1.5, color: 0xe67614 });
  });
  kit.icon(card, 'offer-sparkle', 12, 22, 13, 0xffffff);
  kit.icon(card, 'offer-sparkle', 101, 46, 11, 0xffffff);
}

export type ShopStatus = (read: () => string) => void;

/** The two currencies share a footer, which keeps the most recent message in the active language. */
export function shopStatus(label: GameLabel): ShopStatus {
  const center = label.x;
  let message = () => '';
  label.style.align = 'center';
  label.style.wordWrap = true;
  label.style.wordWrapWidth = 300;
  refreshCopy(label, () => { label.x = inlineX(390, center); label.text = message(); });
  return read => { message = read; label.text = read(); };
}

export class GemPackSection {
  private readonly input: HudInput;
  private readonly prices = new Map<string, GameLabel>();
  private quotes = new Map<string, string>();
  private pending = false;
  private visit = 0;
  private readonly unsubscribe: () => void;

  constructor(parent: Container, kit: HudKit, private readonly store: GemPackStore | undefined,
    private readonly setStatus: ShopStatus, focus: (y: number, height: number) => void, sectionY: number,
    private readonly onPurchased: (source: Container, amount: BigNumber) => void) {
    shopSectionHeading(parent, kit, sectionY + 2, () => t('Gem packs'));
    this.input = new HudInput(parent);
    gemPacks.forEach((pack, i) => {
      const x = 15 + (i % 3) * 123, y = sectionY + 42 + Math.floor(i / 3) * (height + 12);
      const card = parent.addChild(new Container());
      card.position.set(x, y);
      shopCard(card, kit, width, height);
      const [artY, artSize] = pileArt[Math.min(i, pileArt.length - 1)];
      // Figma's soft orange glow: a blurred 34-unit #FFB948 disc centred behind the art at (57, 55).
      shopGlow(card, kit, 57, 55, 0xffb948);
      const pile = kit.icon(card,'gem-pack-' + Math.min(i + 1, pileArt.length), 57, artY, artSize, 0xffffff);
      const amount = () => t('{amount} gems', { amount: pack.amount.toIntegerString() });
      refreshLabel(kit.label(card, '', 57, 14, 17, ink, true, .5), amount, 104);
      const button = kit.dialogButton(card, 'buy', 10, 91, 94, 40, false);
      const price = kit.label(button.face, '', 57, 109, 17, button.color, true, .5);
      this.prices.set(pack.productId, price);
      if (i === gemPacks.length - 1) bestValue(card, kit);
      refreshCopy(card, () => {
        card.x = inlineX(390, x, width);
        this.input.set(pack.productId, { x: card.x, y, width, height }, {
          label: amount(), press: button.press, focus: () => focus(y, height),
          activate: () => { void this.buy(pack, pile); }
        });
      });
    });
    parent.addChild(this.input.root);
    this.unsubscribe = onLocaleChange(() => this.showPrices());
  }

  private showPrices() {
    for (const pack of gemPacks) {
      const label = this.prices.get(pack.productId)!;
      label.text = this.store ? this.quotes.get(pack.productId) || t('Unavailable') : '$' + pack.listPriceUsd.toFixed(2);
      label.scale.set(Math.min(1, 80 / label.getLocalBounds().width));
      this.input.describe(pack.productId, t('{amount} gems, {price}', { amount: pack.amount.toIntegerString(), price: label.text }));
    }
  }

  open() {
    const visit = ++this.visit;
    this.setStatus(() => '');
    this.showPrices();
    if (this.store) void this.store.prices().catch(() => new Map<string, string>()).then(quotes => {
      if (visit !== this.visit) return;
      this.quotes = quotes;
      this.showPrices();
    });
  }

  private async buy(pack: GemPack, pile: Container) {
    if (this.pending) return;
    if (!this.store) { this.setStatus(() => t('Purchases are available in the mobile game.')); return; }
    if (!this.quotes.has(pack.productId)) { this.setStatus(() => t('This pack is unavailable in your store.')); return; }
    this.pending = true;
    this.setStatus(() => t('Opening store…'));
    const visit = this.visit;
    try {
      const message = await this.store.buyMessage(pack);
      if (visit === this.visit) {
        this.setStatus(() => t(message, { amount: pack.amount.toIntegerString() }));
        if (message === '{amount} gems added.') this.onPurchased(pile, pack.amount);
      }
    } finally { this.pending = false; }
  }

  close() { this.visit++; }

  destroy() { this.unsubscribe(); this.close(); this.input.destroy(); }
}
