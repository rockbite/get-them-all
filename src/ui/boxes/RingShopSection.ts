import { Container, Graphics } from 'pixi.js';
import { BigNumber } from '../../game-data/BigNumber';
import { formatRings } from '../../game-data/formatAmount';
import type { GameSession } from '../../game/GameSession';
import { ringBoosts, ringOffers, ringPrices, type RingOffer } from '../../game/session/CampaignRingShop';
import { currentLocale, localeRevision, t } from '../../localization';
import { inlineX } from '../../localization/direction';
import { HudInput } from '../HudInput';
import { HudKit, activeText, ink, placeInline, pressedTint, shortOnDark } from '../HudKit';
import { refreshCopy, refreshLabel } from './refreshCopy';
import { ringOfferArt } from './RingOfferArt';
import { drawPillWash, shopCard } from './ShopTile';

export const ringSectionY = 5, ringSectionHeight = 204;

/**
 * A centred cream pill, at least 200 units wide, that grows with its title. `tone` is the top of Figma's
 * "Section/Header row" gradient, which fades down to cream; without it the pill stays plain cream.
 */
export function shopSectionHeading(parent: Container, kit: HudKit, y: number, read: () => string, maxWidth = 336,
  tone?: number, least = 200) {
  const pill = kit.pill(parent, 95, y - 2, least);
  const wash = tone === undefined ? undefined : parent.addChild(new Graphics());
  const label = kit.label(parent, '', 195, y + 15, 20, ink, 'black', .5);
  refreshLabel(label, read, maxWidth);
  refreshCopy(pill, () => {
    // Figma pads the title 16 units each side; the pill never narrows below `least`.
    const inner = Math.max(least, label.width + 32);
    pill.width = inner + 10;
    pill.x = 195 - inner / 2 - 5;
    if (wash && tone !== undefined) drawPillWash(wash, 195 - inner / 2, y - 2, inner, 34, tone);
  });
}

export class RingShopSection {
  private readonly inputs: HudInput[] = [];
  private readonly refresh: (() => void)[] = [];
  private readonly quote = new BigNumber();
  private revision = -1;
  private language = -1;
  private second = -1;
  private multiplier = -1;

  constructor(parent: Container, kit: HudKit, private readonly game: GameSession,
    open: (id: RingOffer, source: Container) => void, reveal: (y: number, height: number) => void) {
    shopSectionHeading(parent, kit, ringSectionY, () => t('Rings and boosts'));
    const top = ringSectionY + 41, width = 114, height = 141;
    for (const [index, id] of ringOffers.entries()) {
      const card = parent.addChild(new Container({ label: id }));
      refreshCopy(card, () => card.position.set(inlineX(390, 15 + index * 124, width), top));
      const body = card.addChild(new Container());
      shopCard(body, kit, width, height);
      // An active boost keeps the cream card, outlines it in green and shows the flat Active plate.
      const outline = body.addChild(new Graphics()).roundRect(1, 1, width - 2, height - 2, 13).stroke({ width: 2, color: 0xa8cf8a });
      const art = ringOfferArt(kit, body, width / 2, 35, 66, 17, 98);
      const button = kit.clay(body, 'green', 10, 91, width - 20, 40);
      const active = kit.clay(body, 'active', 10, 94, width - 20, 36);
      const gem = kit.icon(body, 'gem', 0, 0, 19, 0xffffff);
      const caption = kit.label(body, '', 0, 0, 18, ink, true);
      const input = new HudInput(card);
      this.inputs.push(input);
      input.set('shop-' + id, { x: 0, y: 0, width, height }, {
        label: '', press: down => { body.y = down ? 2 : 0; button.tint = down ? pressedTint : 0xffffff; },
        focus: () => reveal(top, height), activate: source => open(id, source),
      });
      this.refresh.push(() => {
        const remaining = id === 'instantRings' ? 0 : Math.ceil(game.ringShop.remaining(id));
        art(id, this.quote, remaining);
        outline.visible = active.visible = !!remaining;
        button.visible = gem.visible = !remaining;
        const price = formatRings(ringPrices[id]);
        caption.text = remaining ? t('Active').toLocaleUpperCase(currentLocale()) : price;
        caption.tint = remaining ? activeText : game.data.gems.lessThen(ringPrices[id]) ? shortOnDark : ink;
        caption.scale.set(Math.min(1, 80 / Math.max(1, caption.getLocalBounds().width)));
        placeInline(remaining ? [caption] : [gem, caption], width / 2, remaining ? 112 : 109, 4, .5);
        const offer = id === 'instantRings' ? t('{amount} rings', { amount: formatRings(this.quote) })
          : t('×{multiplier} ring income for {minutes} min', {
            multiplier: ringBoosts[id].multiplier, minutes: ringBoosts[id].seconds / 60,
          });
        input.describe('shop-' + id, t('{offer}, {price} gems', { offer, price }));
      });
    }
  }

  update() {
    const second = Math.floor(Date.now() / 1000), game = this.game;
    const multiplier = game.doorIncomeMultiplier;
    if (second === this.second && this.revision === game.upgradeRevision && this.multiplier === multiplier && this.language === localeRevision()) return;
    this.second = second;
    this.revision = game.upgradeRevision;
    this.multiplier = multiplier;
    this.language = localeRevision();
    game.ringShop.instantRings(this.quote);
    for (const refresh of this.refresh) refresh();
  }

  destroy() { for (const input of this.inputs) input.destroy(); }
}
