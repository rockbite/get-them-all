import { t, type Message } from '../localization';
import { Container, Graphics, type Sprite } from 'pixi.js';
import { playSound } from '../audio/GameSound';
import type { BigNumber } from '../game-data/BigNumber';
import type { GameMarkerManager } from '../game-markers/GameMarkerManager';
import { registerUpgradeAlert } from './hud/doorDockArt';
import { formatPrice } from '../game-data/formatAmount';
import type { DockPopout } from './DockPopout';
import { type HudKit, ink, lockedText, muted, placeInline } from './HudKit';
import type { UpgradeHold } from './UpgradeHold';

// Figma "Station upgrade card" and "Door upgrade card" (612:7937, 624:8892): a 220-unit body (230 with the panel's
// five-unit shadow margins), 202-unit wells and a 48-unit button, all 9 units in from the body's edge.
export const cardWidth = 230, cardInset = 14, priceHeight = 48;
/** The panel below the button: Figma's 12-unit margin plus the panel's 5-unit shadow. */
export const popoutFoot = 17;
/** Where the title sits, measured from the panel's top. */
export const popoutTitleY = 29;
/** Figma's tan inset well and the cream of its chips, pills and tracks. */
export const wellTint = 0xdecab6, chipFill = 0xfdf3e8;
/** The upgrade cards' lighter well (Figma "Inset" override #E8DDD0). */
export const cardWellTint = 0xe8ddd0;
/** Figma "Status/Short on light": the amount the player is short on. */
export const shortPrice = 0xb13333;
const center = cardWidth / 2, inner = cardWidth - 2 * cardInset;

/** A cream chip with Figma's soft drop shadow, as on the stat pills and star rewards. */
export function chip(parent: Container, x: number, y: number, width: number, height: number) {
  return parent.addChild(drawChip(new Graphics(), x, y, width, height));
}

/** A flat cream pill with no shadow, as on the upgrade cards' stats, rewards and values. */
export function flatChip(parent: Container, x: number, y: number, width: number, height: number) {
  return parent.addChild(drawFlatChip(new Graphics(), x, y, width, height));
}

export function drawFlatChip(graphic: Graphics, x: number, y: number, width: number, height: number) {
  return graphic.roundRect(x, y, width, height, height / 2).fill(chipFill);
}

/** Draws a chip into an existing graphic, for chips that resize. */
export function drawChip(graphic: Graphics, x: number, y: number, width: number, height: number) {
  const radius = height / 2;
  return graphic
    .roundRect(x, y + 1, width, height + 1.5, radius).fill({ color: 0x362e29, alpha: .09 })
    .roundRect(x, y + .5, width, height + .5, radius).fill({ color: 0x362e29, alpha: .08 })
    .roundRect(x, y, width, height, radius).fill(chipFill);
}

export function levelHeading(kit: HudKit, popout: DockPopout, cap?: number) {
  // Figma: "Level 12 / 25" in one 18-unit black line; event cards leave out the cap.
  const heading = kit.label(popout.content, '', 0, 0, 18, ink, 'black');
  const limit = cap === undefined ? undefined : kit.label(popout.content, '/ ' + cap, 0, 0, 18, ink, 'black');
  const room = cardWidth - 2 * 52;
  return (level: number | 'Locked') => {
    if (limit) limit.visible = level !== 'Locked';
    heading.text = level === 'Locked' ? t('Locked') : t('Level {level}', { level });
    heading.scale.set(1);
    if (limit?.visible) {
      limit.scale.set(1);
      const fit = Math.min(1, room / (heading.width + 5 + limit.width));
      heading.scale.set(fit);
      limit.scale.set(fit);
      placeInline([heading, limit], center, popoutTitleY, 5, .5);
    } else {
      heading.scale.set(Math.min(1, room / Math.max(1, heading.width)));
      placeInline([heading], center, popoutTitleY, 0, .5);
    }
  };
}

/** Figma's part or station line under the title: a 29-unit icon and the name in muted 17-unit type. */
export function nameLine(kit: HudKit, popout: DockPopout, icon: Sprite, title: string, y: number) {
  const name = kit.label(popout.content, title, 0, y, 17, muted, 'black');
  const room = inner - 8 - icon.width;
  if (name.width > room) name.scale.set(room / name.width);
  placeInline([icon, name], center, y, 3, .5);
  return name;
}

export interface CardPurchase {
  hold?: UpgradeHold;
  keepPressedOnDrag?: boolean;
  stayOnUpgradeShortfall?: boolean;
  earnRings(): void;
  purchase(x: number, y: number): boolean;
}

/** One ring-price button for both kinds of upgrade. Art, hit area, and feedback share its bounds. */
export function priceButton(kit: HudKit, popout: DockPopout, markers: GameMarkerManager | undefined, marker: string,
  key: string, title: string, y: number, buy: CardPurchase, maxLabel: Message = 'Max level') {
  const panel = popout.content, mid = y + priceHeight / 2;
  const rect = { x: cardInset, y, width: inner, height: priceHeight };
  // Figma: a green clay button; gray with a red price when this card keeps the player on a shortfall; the flat Max plate
  // at the top level. "Upgrade", the ring and the price share one 18-unit black line on the face.
  const action = kit.clay(panel, 'green', rect.x, y, inner, priceHeight);
  const short = kit.clay(panel, 'gray', rect.x, y, inner, priceHeight);
  const max = kit.clay(panel, 'max', rect.x, y + 2, inner, priceHeight - 2);
  const face = mid - 2; // The clay face sits above its four-unit edge.
  const verb = kit.label(panel, '', 0, 0, 18, ink, 'black');
  const ring = kit.icon(panel, 'ring', 0, 0, 20);
  const price = kit.label(panel, '', 0, 0, 18, ink, 'black');
  if (markers) registerUpgradeAlert(markers, marker, kit, panel, cardWidth - cardInset - 7, y + 5);
  const plates = [action, short];
  const press = (down: boolean) => {
    for (const plate of plates) { plate.tint = down ? 0xe4e0dc : 0xffffff; plate.y = y + (down ? 2 : 0); }
  };
  const activate = () => buy.purchase(center, mid);
  return (cost: BigNumber | undefined, ready: boolean, opening = false) => {
    const stayHere = !!cost && !ready && !opening && buy.stayOnUpgradeShortfall === true;
    action.visible = !!cost && !stayHere;
    short.visible = stayHere;
    max.visible = !cost;
    verb.tint = !cost ? muted : stayHere ? lockedText : ink;
    price.tint = ready ? ink : shortPrice;
    ring.visible = price.visible = !!cost;
    verb.text = !cost ? t(maxLabel) : opening ? t('Open') : t('Upgrade');
    price.text = cost ? formatPrice(cost) : '';
    verb.scale.set(1);
    price.scale.set(1);
    const parts = cost ? [verb, ring, price] : [verb];
    const room = inner - 24 - (cost ? ring.width + 14 : 0);
    const textWidth = verb.width + (cost ? price.width : 0);
    if (textWidth > room) { verb.scale.set(room / textWidth); price.scale.set(room / textWidth); }
    placeInline(parts, center, cost ? face : mid + 1, 7, .5);
    const actionLabel = cost
      ? t(opening ? 'Open {title} for {price} rings' : 'Upgrade {title} for {price} rings', { title, price: price.text })
      : t('{title} at maximum level', { title });
    popout.purchaseButton(key, rect, {
      label: cost && !ready && !stayHere ? t('{action}. Go earn rings', { action: actionLabel }) : actionLabel,
      disabled: !cost, press, ...(ready ? { hold: buy.hold, keepPressedOnDrag: buy.keepPressedOnDrag, activate }
        : { activate: () => { playSound('short'); if (!stayHere) buy.earnRings(); } }),
    });
  };
}
