import type { Container } from 'pixi.js';
import { formatRings } from '../../game-data/formatAmount';
import type { BigNumber } from '../../game-data/BigNumber';
import { ringBoosts, type RingOffer } from '../../game/session/CampaignRingShop';
import { t } from '../../localization';
import { outingDuration } from '../StationUpgradeCard';
import { ink, type HudKit } from '../HudKit';

export function ringOfferName(id: RingOffer) {
  return id === 'instantRings' ? t('Instant rings') : t('×{multiplier} ring income', { multiplier: ringBoosts[id].multiplier });
}

/** The offer art with its amount or remaining time in plain ink below, in the shop and its confirmation. */
export function ringOfferArt(kit: HudKit, parent: Container, x: number, y: number, extent: number, font: number, maxWidth: number) {
  const icon = kit.icon(parent, 'shop-instantRings', x, y, extent, 0xffffff);
  const value = kit.label(parent, '', x, y + extent * .66, font, ink, true, .5);
  return (id: RingOffer, quote: BigNumber, remaining: number) => {
    kit.setIcon(icon, 'shop-' + id, extent);
    value.text = id === 'instantRings' ? formatRings(quote) : outingDuration(remaining || ringBoosts[id].seconds);
    value.scale.set(Math.min(1, maxWidth / Math.max(1, value.getLocalBounds().width)));
  };
}
