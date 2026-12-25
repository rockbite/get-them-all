import { currentLocale, t } from '../../localization';
import { Container, Graphics } from 'pixi.js';
import { formatRings } from '../../game-data/formatAmount';
import { HudKit, ink, muted, shortOnLight } from '../../ui/HudKit';
import { shopCard, shopGlow } from '../../ui/boxes/ShopTile';
import { drawChip, shortPrice, wellTint } from '../../ui/UpgradeCardControls';
import type { EventTradeSide } from '../economy/EventReadModel';
import { itemName, type EventCommerceSource } from './EventCommerceSource';
import { setEventShopArt } from './EventShopArt';

/** Figma "Trade · Offer" (23:4009): each side is a 132 x 163 card inside the dialog's tan well. */
export const tradeSideWidth = 132, tradeSideHeight = 163;
/** The gold of the side the player receives. */
const rewardFill = 0xffdb99;

function sideArt(kit: HudKit, parent: Container, source: EventCommerceSource, side: EventTradeSide, x: number, y: number, size: number) {
  const alias = side.kind === 'blue-cash' ? 'cash-blue' : side.kind === 'gems' ? 'gem' : 'manager-cards';
  const art = kit.icon(parent, alias, x, y, size, 0xffffff);
  setEventShopArt(kit, art, source, alias, size, side.id);
  return art;
}

function sideName(source: EventCommerceSource, side: EventTradeSide) {
  return side.id ? itemName(source, side.id) : side.kind === 'gems' ? t('Gems') : t('Blue cash');
}

/**
 * One side of an open trade: a caps caption, a warm glow behind the art, the name, a cream "×10" chip and the amount
 * owned, red when the player cannot give that many. `reward` is the gold card with sparkles.
 */
export function tradeSide(kit: HudKit, parent: Container, source: EventCommerceSource, side: EventTradeSide,
  x: number, y: number, caption: string, reward: boolean, short = false) {
  const w = tradeSideWidth, center = w / 2;
  const card = parent.addChild(new Container());
  card.position.set(x, y);
  shopCard(card, kit, w, tradeSideHeight);
  if (reward) card.addChild(new Graphics()).roundRect(0, 0, w, tradeSideHeight, 10).fill(rewardFill);
  shopGlow(card, kit, center, 50, 0xffb948, 112, .75);
  const heading = kit.label(card, caption.toLocaleUpperCase(currentLocale()), center, 16, 11, muted, true, .5);
  heading.scale.set(Math.min(1, (w - 16) / Math.max(1, heading.width)));
  const art = sideArt(kit, card, source, side, center, 61, 72);
  if (reward) {
    kit.icon(card, 'offer-sparkle', 16, 32, 13, 0xffffff);
    kit.icon(card, 'offer-sparkle', 115, 71, 11, 0xffffff);
  }
  const name = kit.label(card, sideName(source, side), center, 108, 14, ink, 'black', .5);
  name.scale.set(Math.min(1, (w - 14) / Math.max(1, name.width)));
  const chipBack = card.addChild(new Graphics());
  const count = kit.label(card, '×' + formatRings(side.quantity), center, 128, 11, ink, true, .5);
  count.scale.set(Math.min(1, 96 / Math.max(1, count.width)));
  const chipWidth = Math.max(30, Math.round(count.width + 17));
  drawChip(chipBack, center - chipWidth / 2, 118, chipWidth, 19);
  const owned = kit.label(card, t('You have {amount}', { amount: formatRings(side.owned) }), center, 147, 11,
    short ? shortPrice : muted, true, .5);
  owned.scale.set(Math.min(1, (w - 12) / Math.max(1, owned.width)));
  return art;
}

/**
 * The single card of a finished trade, after Figma "Card/Trade" (29:384): the name, the art, the count in a tan
 * well and the amount now owned.
 */
export function tradeCard(kit: HudKit, parent: Container, source: EventCommerceSource, side: EventTradeSide,
  x: number, y: number, short = false) {
  const center = x + 62;
  const card = parent.addChild(new Container());
  card.position.set(x, y);
  shopCard(card, kit, 124, 185);
  shopGlow(card, kit, 62, 79, 0xffb948, 120, .75);
  const label = kit.label(parent, sideName(source, side), center, y + 21, 16, ink, true, .5);
  label.scale.set(Math.min(1, 106 / Math.max(1, label.width)));
  const art = sideArt(kit, parent, source, side, center, y + 79, 72);
  parent.addChild(new Graphics()).roundRect(center - 48, y + 130, 96, 30, 8).fill(wellTint);
  const count = kit.label(parent, '×' + formatRings(side.quantity), center, y + 146, 18, ink, 'black', .5);
  count.scale.set(Math.min(1, 84 / Math.max(1, count.width)));
  const owned = kit.label(parent, t('You have {amount}', { amount: formatRings(side.owned) }), center, y + 173,
    12, short ? shortOnLight : ink, true, .5);
  owned.scale.set(Math.min(1, 112 / Math.max(1, owned.width)));
  return art;
}
