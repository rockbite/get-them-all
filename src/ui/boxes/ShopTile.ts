import { inlineX, rightToLeft } from '../../localization/direction';
import { refreshCopy } from './refreshCopy';
import { Container, Graphics } from 'pixi.js';
import { HudKit, ink, placeInline } from '../HudKit';
import { drawChip } from '../UpgradeCardControls';
import type { GameLabel } from '../GameLabel';

/** Figma's shop banners and the "Remove ad breaks" card stand 12 units apart; each banner is 151 units tall. */
export const shopBannerHeight = 151, shopBannerGap = 12;
/** The first section heading's pill starts 20 units below the last top row; the pill sits 3 units into its section. */
export const shopSectionGap = 17;
/** Figma's card surfaces end in this cream; a tone fades into it from the top. */
export const shopCream = 0xfdf2e6;

/**
 * A Figma shop card body at (0, 0, width, height). The cream panel's soft shadow falls outside the body.
 * `wash` is the colour at the top of Figma's vertical gradient: one white fade nine-slice tinted to it.
 */
export function shopCard(parent: Container, kit: HudKit, width: number, height: number, wash?: number) {
  kit.panel(parent, 'panel', -5, -5, width + 10, height + 10);
  if (wash !== undefined) kit.panel(parent, 'wash', 0, 0, width, height).tint = wash;
}

/** How strong the shop cards' FX/Glow is; the sprite itself peaks at full opacity. */
export const shopGlowAlpha = .26;

/** Figma's FX/Glow: one white radial glow tinted to the card's tone, centred behind the art. */
export function shopGlow(parent: Container, kit: HudKit, x: number, y: number, tint: number, extent = 128, alpha = shopGlowAlpha) {
  const glow = kit.icon(parent, 'glow-soft', x, y, extent, tint);
  glow.alpha = alpha;
  return glow;
}

/**
 * A Figma shop card: a cream panel with a green buy button along the bottom. `back` holds the surface, so glows
 * added to it stay under the art and the button. `buttonCenter` is the button face's middle.
 */
export function shopTile(parent: Container, kit: HudKit, id: string, x: number, y: number, width: number, height: number,
  button = { inset: 10, height: 40, bottom: 10 }, wash?: number) {
  const card = parent.addChild(new Container({ label: id }));
  card.pivot.set(width / 2, height / 2);
  card.y = y + card.pivot.y;
  refreshCopy(card, () => { card.x = inlineX(390, x, width) + card.pivot.x; });
  const back = card.addChild(new Container());
  shopCard(back, kit, width, height, wash);
  const buttonY = height - button.bottom - button.height;
  const plate = kit.dialogButton(card, 'buy', button.inset, buttonY, width - button.inset * 2, button.height, false);
  return { card, back, buttonY, buttonCenter: buttonY + (button.height - 4) / 2, button: plate };
}

/** Linear blend of two colours. */
export function mixColor(from: number, to: number, amount: number) {
  const channel = (shift: number) => {
    const a = from >> shift & 255, b = to >> shift & 255;
    return Math.round(a + (b - a) * amount) << shift;
  };
  return channel(16) | channel(8) | channel(0);
}

/** How far a rounded corner of radius `r` pulls the edge in at distance `d` from the straight side. */
const cornerDip = (r: number, d: number) => d >= r ? 0 : r - Math.sqrt(r * r - (r - d) * (r - d));

/**
 * Figma's two-stop linear gradient on a rounded rect, as thin bands that follow its corners: top to bottom, or left to
 * right when `across`. Plain colour fills keep it free of the canvas a FillGradient needs.
 */
export function drawWash(graphic: Graphics, x: number, y: number, width: number, height: number, radius: number,
  from: number, to: number, across = false) {
  const length = across ? width : height, step = across ? 2 : .5;
  graphic.clear();
  for (let at = 0; at < length; at += step) {
    const middle = at + step / 2, amount = middle / length;
    // Rows dip at the top and bottom corners; columns at the left and right ones.
    const dip = cornerDip(radius, Math.min(middle, length - middle));
    const color = mixColor(from, to, amount);
    if (across) graphic.rect(x + at, y + dip, Math.min(step, length - at), height - 2 * dip).fill(color);
    else graphic.rect(x + dip, y + at, width - 2 * dip, Math.min(step, length - at)).fill(color);
  }
  return graphic;
}

/** Figma's "Section/Header row": a fully rounded pill that fades from its tone at the top into cream. */
export function drawPillWash(graphic: Graphics, x: number, y: number, width: number, height: number, top: number, bottom = shopCream) {
  return drawWash(graphic, x, y, width, height, height / 2, top, bottom);
}

/**
 * Figma's "Owned: 200" chip at the inline end of a section heading: a cream 24-unit chip with the currency
 * icon and the balance. Returns a setter for the text.
 */
export function ownedChip(parent: Container, kit: HudKit, icon: string, y: number) {
  const root = parent.addChild(new Container());
  root.y = y;
  const back = root.addChild(new Graphics());
  const glyph = kit.icon(root, icon, 0, 12, 16, 0xffffff);
  const label: GameLabel = kit.label(root, '', 0, 12, 12, ink, true);
  let shown = '';
  function set(text: string) {
    if (text === shown) return;
    shown = text;
    label.text = text;
    label.scale.set(Math.min(1, 78 / Math.max(1, label.getLocalBounds().width)));
    const width = Math.round(7 + 16 + 4 + label.width + 9);
    drawChip(back.clear(), 0, 0, width, 24);
    root.x = inlineX(390, 375 - width, width);
    placeInline([glyph, label], width / 2 - 1, 12, 4, .5);
  }
  return { icon: glyph, set };
}

/** The round back button, mirrored to point right in right-to-left languages. */
export function shopBack(parent: Container, kit: HudKit) {
  const button = parent.addChild(new Container());
  kit.art(button, 'back-button', 0, 0);
  refreshCopy(button, () => {
    button.position.set(inlineX(390, 33), 31);
    button.scale.x = rightToLeft() ? -1 : 1;
  });
}

