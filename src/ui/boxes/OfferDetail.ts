import { Container, Graphics } from 'pixi.js';
import { currentLocale } from '../../localization';
import { inlineX } from '../../localization/direction';
import { HudKit, ink, itemTintOnPanel } from '../HudKit';
import { shopGlowAlpha } from './ShopTile';

/**
 * Figma's offer detail dialogs ("Dialog · Big box", "Dialog · 1K cash", "Dialog · ×2 ring income"): a tan inset well
 * holding cream cards, the hero card with a soft orange glow and sparkles behind its art.
 * Coordinates follow Figma's dialog, moved inside the panel art's five-unit shadow margin.
 */
const edge = 5;

/** The columns of one detail dialog: Figma's 10-unit well inset, 12-unit card inset and 24-unit button inset. */
export interface DetailFrame {
  width: number; wellX: number; wellWidth: number; cardX: number; cardWidth: number;
  buttonX: number; buttonWidth: number; centreX: number; closeX: number;
}

/** The columns for a panel `width` wide, shadow margins included. */
export function detailFrame(width: number): DetailFrame {
  const wellX = edge + 10, cardX = wellX + 12, buttonX = edge + 24;
  return { width, wellX, wellWidth: width - 2 * wellX, cardX, cardWidth: width - 2 * cardX, buttonX,
    buttonWidth: width - 2 * buttonX, centreX: width / 2, closeX: width - 34 };
}

/** Figma "A · Main shop" and "C · HUD offers": campaign dialogs are 350 wide, so the card is 306 and the button 302. */
export const campaignDetail = detailFrame(360);
/** Figma "B · Event shop": the event's purchase and trade dialogs are 330 wide. */
export const eventDetail = detailFrame(340);

export const detailWidth = campaignDetail.width;
/** A Figma y inside the dialog, in the game panel's coordinates. */
export const detailY = (figmaY: number) => figmaY + edge;
/** The panel height for a Figma dialog height. */
export const detailHeight = (figmaHeight: number) => figmaHeight + 2 * edge;
export const { wellX, wellWidth, cardX, cardWidth, buttonX, buttonWidth, closeX } = campaignDetail;
export const buttonHeight = 52;
/** Figma's dialog centre, x 175, is this centre; art offsets from it are kept. */
export const centreX = campaignDetail.centreX;

/** Figma's "Inset" well: #E8DDD0. */
export function detailWell(kit: HudKit, parent: Container, figmaY: number, height: number, frame = campaignDetail) {
  const well = kit.panel(parent, 'well', frame.wellX, detailY(figmaY), frame.wellWidth, height);
  well.tint = 0xe8ddd0;
  return well;
}

/**
 * A cream card; the panel art carries the soft drop shadow in its margin. `wash` is the top of Figma's tinted hero
 * gradient, which fades into the cream.
 */
export function detailCard(kit: HudKit, parent: Container, figmaY: number, height: number, wash?: number, frame = campaignDetail) {
  kit.panel(parent, 'panel', frame.cardX - edge, detailY(figmaY) - edge, frame.cardWidth + 2 * edge, height + 2 * edge);
  if (wash !== undefined) kit.panel(parent, 'wash', frame.cardX, detailY(figmaY), frame.cardWidth, height).tint = wash;
}

/**
 * The blurred 91 by 40 ellipse behind hero art, centred on (x, y): Figma's #FFB948 by default, or one white glow
 * tinted to the offer's tone.
 */
export function heroGlow(kit: HudKit, parent: Container, x: number, y: number, tint?: number) {
  if (tint === undefined) { kit.icon(parent, 'offer-glow', x, y, 219, 0xffffff); return; }
  const glow = kit.icon(parent, 'glow-soft', x, y, 219, tint);
  glow.height = 168;
  glow.alpha = shopGlowAlpha;
}

/**
 * Figma's "Rays" behind hero art: the shop rays centred on (x, y), clipped to a `width` by `height` window centred on
 * x from `top`, so they stop above the hero card's text.
 */
export function heroRays(kit: HudKit, parent: Container, x: number, y: number, extent: number, top: number, width: number, height: number) {
  const rays = parent.addChild(new Container());
  rays.mask = kit.rule(parent, x - width / 2, top, width, height, 0xffffff);
  kit.icon(rays, 'shop-rays', x, y, extent, 0xffffff);
  return rays;
}

/**
 * Figma "Badge · FOREVER" and "Badge · LIMITED": a gold 29-unit pill with an orange rim and 15-unit black caps,
 * overhanging the hero card's top corner at the inline end. `right` and `top` are its outer edges.
 */
export function cornerBadge(kit: HudKit, parent: Container, right: number, top: number, text: string, frame = campaignDetail) {
  const badge = parent.addChild(new Container());
  const back = badge.addChild(new Graphics());
  const label = kit.label(badge, text.toLocaleUpperCase(currentLocale()), 0, top + 14, 15, ink, 'black', .5);
  label.scale.set(Math.min(1, 120 / Math.max(1, label.width)));
  const width = Math.round(label.width + 24), left = inlineX(frame.width, right - width, width);
  back.roundRect(left, top + 1.5, width, 29, 14.5).fill({ color: 0x362e29, alpha: .12 })
    .roundRect(left + .75, top + .75, width - 1.5, 27.5, 13.75).fill(0xffdb99).stroke({ width: 1.5, color: 0xe67614 });
  label.x = left + width / 2;
  return badge;
}

/** Figma's white four-point "Star 6" with its orange glow. `size` is the Figma instance size; the art adds the glow. */
export function sparkle(kit: HudKit, parent: Container, x: number, y: number, size: number) {
  kit.icon(parent, 'offer-sparkle', x, y, size * 27 / 22, 0xffffff);
}

/** A 20-unit pill, lighter than the cream cards, with an optional 14-unit icon and 12-unit bold text, centred on (x, y). */
export function infoPill(kit: HudKit, parent: Container, x: number, y: number, icon: string | undefined, text: string, maxWidth = 230) {
  const pill = parent.addChild(new Container());
  const back = pill.addChild(new Graphics());
  const glyph = icon ? kit.icon(pill, icon, 0, 0, 14, icon === 'clock' ? ink : itemTintOnPanel(icon)) : undefined;
  const label = kit.label(pill, text, 0, 0, 12, ink, true, 0);
  const lead = glyph ? 7 + 14 + 4 : 9;
  label.scale.set(Math.min(1, (maxWidth - lead - 9) / Math.max(1, label.getLocalBounds().width)));
  const width = Math.round(lead + label.width + 9);
  const left = x - width / 2;
  back.roundRect(left, y - 9, width, 20, 10).fill({ color: 0x362e29, alpha: .1 })
    .roundRect(left, y - 10, width, 20, 10).fill(0xfffcf8);
  glyph?.position.set(left + 14, y);
  label.position.set(left + lead, y);
  return pill;
}

/** A whole number with the language's digit grouping, as in Figma's "1,000 cash". */
export function groupedInteger(digits: string) {
  const group = new Intl.NumberFormat(currentLocale()).formatToParts(1000).find(part => part.type === 'group')?.value ?? ',';
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, group);
}
