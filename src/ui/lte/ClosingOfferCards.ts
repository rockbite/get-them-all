import { Container, FillGradient, Graphics } from 'pixi.js';
import { formatPrice } from '../../game-data/formatAmount';
import { t } from '../../localization';
import { inlineX } from '../../localization/direction';
import type { EventEconomy } from '../../lte/economy/EventEconomy';
import type { OfferSummary } from '../../lte/economy/EventOffers';
import type { EventReward } from '../../lte/economy/EventReadModel';
import type { HudInput } from '../HudInput';
import { HudKit, activeText, ink } from '../HudKit';
import { portrait } from '../managers/ManagerArt';
import { rewardAppearance } from './offerCopy';
import { drawWash } from '../boxes/ShopTile';

export interface ClosingOfferCard {
  offer: OfferSummary;
  rewards: readonly EventReward[];
  claimed: boolean;
  buttonLabel: string;
  disabled: boolean;
}

/** Figma "Final-day sale · Polish D · Soft dusk" (740:87115): a dusk sky from deep blue to warm peach. */
let duskFill: FillGradient | undefined;
export function closingSaleBackground() {
  return duskFill ??= new FillGradient({ type: 'linear', start: { x: 0, y: 0 }, end: { x: 0, y: 1 }, textureSpace: 'local',
    colorStops: [{ offset: 0, color: '#2a417c' }, { offset: .3, color: '#8b68b1' }, { offset: .6, color: '#d58a86' },
      { offset: .84, color: '#efae8c' }, { offset: 1, color: '#f7c899' }] });
}
let shadeFill: FillGradient | undefined;

type Stop = readonly [color: number, alpha: number, offset: number];
// Each column is cream under a coloured wash that fades down the card: blue, purple, then gold for the best value.
const tiers: readonly { wash?: readonly [number, number]; stops: readonly Stop[] }[] = [
  { stops: [[0x186ff0, .16, 0], [0x186ff0, 0, .61]] },
  { stops: [[0xa42dff, .28, 0], [0xa42dff, 0, .66]] },
  { wash: [0xfff7b9, .37], stops: [[0xffab25, .73, 0], [0xffeaaf, 0, 1]] },
];
const gradients = new Map<number, FillGradient>();
function gradient(index: number) {
  let fill = gradients.get(index);
  if (!fill) {
    const rgba = (color: number, alpha: number) => `rgba(${color >> 16},${color >> 8 & 255},${color & 255},${alpha})`;
    fill = new FillGradient({ type: 'linear', start: { x: 0, y: 0 }, end: { x: 0, y: 1 }, textureSpace: 'local',
      colorStops: tiers[index].stops.map(([color, alpha, offset]) => ({ offset, color: rgba(color, alpha) })) });
    gradients.set(index, fill);
  }
  return fill;
}

const width = 116, step = 125, tile = 62, item = 80;
const buttonInset = 5, buttonFace = 42, buttonFoot = 7;
// The best-value column spaces its rows further apart under the purple ribbon.
const rows = (best: boolean) => best ? { first: 53, pitch: 118, gap: 13 } : { first: 44, pitch: 102, gap: 5 };
const cardHeight = (best: boolean, count: number) => {
  const { first, pitch, gap } = rows(best);
  return first + (Math.max(1, count) - 1) * pitch + item + gap + buttonFace + 4 + buttonFoot;
};

// Figma's twinkles and scattered rings: x, y, size, opacity and angle in the 390 by 844 design.
const twinkles = [[34, 118, 10, .5], [90, 200, 7, .35], [350, 216, 9, .45], [300, 108, 7, .35], [60, 330, 7, .3], [372, 380, 8, .3]] as const;
const rings = [[34, 154, 38, .55, -20], [353, 186, 29, .45, 15], [88, 294, 23, .35, 10], [22, 394, 29, .4, -8], [355, 403, 24, .3, -25],
  [190, 226, 16, .3, 0], [43, 756, 40, .5, 12], [147, 802, 27, .4, -15], [304, 764, 38, .5, 20], [372, 826, 20, .35, 0],
  [225, 723, 22, .3, -30]] as const;

/**
 * The dusk backdrop's light: the low sun glowing up from the bottom, faint rays, a dark shade under the title, then
 * the twinkles and scattered rings. Decor below the cards keeps its distance from the bottom edge.
 */
export function drawClosingStars(kit: HudKit, parent: Container, viewWidth: number, viewHeight: number) {
  parent.removeChildren().forEach(child => child.destroy());
  const x = (at: number) => at * viewWidth / 390, y = (at: number) => at > 600 ? viewHeight - 844 + at : at;
  const sun = kit.icon(parent, 'glow-soft', x(195), viewHeight + 56, 760, 0xffb765);
  sun.height = 640; sun.alpha = .8;
  const low = kit.icon(parent, 'glow-soft', x(195), viewHeight + 36, 720, 0xffe2b0);
  low.height = 560; low.alpha = .6;
  kit.icon(parent, 'shop-rays', x(193), y(573), 1436, 0xfff4d6).alpha = .14;
  parent.addChild(new Graphics()).rect(0, 0, viewWidth, 170).fill(shadeFill ??= new FillGradient({ type: 'linear',
    start: { x: 0, y: 0 }, end: { x: 0, y: 1 }, textureSpace: 'local',
    colorStops: [{ offset: 0, color: 'rgba(62,36,66,.45)' }, { offset: 1, color: 'rgba(62,36,66,0)' }] }));
  for (const [tx, ty, size, alpha] of twinkles) kit.icon(parent, 'quest-glint', x(tx), y(ty), size * 1.6, 0xffffff).alpha = alpha;
  for (const [rx, ry, size, alpha, angle] of rings) {
    const ring = kit.icon(parent, 'ring', x(rx), y(ry), size, 0xffffff);
    ring.alpha = alpha; ring.angle = angle;
  }
}

function sparkle(kit: HudKit, parent: Container, x: number, y: number, size: number) {
  // White four-point sparkles with a soft orange glow, as on the Figma ribbon.
  for (const [scale, alpha] of [[2, .22], [1.45, .45]] as const) kit.icon(parent, 'quest-glint', x, y, size * scale, 0xff7931).alpha = alpha;
  kit.icon(parent, 'quest-glint', x, y, size, 0xffffff);
}

function fit<T extends { width: number; scale: { set(value: number): void } }>(label: T, room: number) {
  label.scale.set(Math.min(1, room / Math.max(1, label.width)));
  return label;
}

export function drawClosingOfferCards(kit: HudKit, art: Container, input: HudInput,
  columns: readonly ClosingOfferCard[], economy: EventEconomy, height: number, buy: (id: string) => void) {
  const tallest = Math.max(0, ...columns.map((column, index) => cardHeight(index === tiers.length - 1, column.rewards.length)));
  // Centre the columns and their ribbon below the title, as in the 844-unit design.
  const bottom = Math.min(height - 20, Math.round((82 + height + tallest + 37) / 2));
  const start = (390 - width - step * (columns.length - 1)) / 2;

  columns.forEach(({ offer, rewards, claimed, buttonLabel, disabled }, index) => {
    const tierIndex = Math.min(index, tiers.length - 1), tier = tiers[tierIndex];
    const best = index === tiers.length - 1;
    const { first, pitch } = rows(best);
    const h = cardHeight(best, rewards.length);
    const x = inlineX(390, start + step * index, width);
    const top = bottom - h;
    const card = art.addChild(new Container({ label: offer.id }));
    card.position.set(x, top);
    // A bought column fades into the backdrop; its claimed badge stays at full strength.
    const body = card.addChild(new Container());
    body.alpha = claimed ? .74 : 1;
    // Figma's deep 8-unit plum shadow under each column, and the gold glow around the best value.
    const shadow = body.addChild(new Graphics());
    if (best) for (const [grow, alpha] of [[10, .12], [6, .2], [3, .3]]) {
      shadow.roundRect(-grow, -grow, width + grow * 2, h + grow * 2, 10 + grow).fill({ color: 0xffc84a, alpha });
    }
    for (const [grow, alpha] of [[8, .06], [4, .1]]) shadow.roundRect(-grow, 8 - grow, width + grow * 2, h + grow * 2, 10 + grow).fill({ color: 0x4e2a44, alpha });
    kit.panel(body, 'panel', -5, -5, width + 10, h + 10);
    const wash = body.addChild(new Graphics());
    if (tier.wash) wash.roundRect(0, 0, width, h, 10).fill({ color: tier.wash[0], alpha: tier.wash[1] });
    wash.roundRect(0, 0, width, h, 10).fill(gradient(tierIndex));
    if (best) wash.roundRect(1.5, 1.5, width - 3, h - 3, 8.5).stroke({ color: 0xffd766, width: 3 });

    const value = t('{multiplier}× value', { multiplier: offer.valueMultiplier });
    if (best) {
      // Figma "Value badge": the pink-to-orange pill of the event offers.
      body.addChild(new Graphics().roundRect(5, -21, 106, 37, 18.5).fill({ color: 0x4e2a44, alpha: .35 }));
      body.addChild(drawWash(new Graphics(), 5, -23, 106, 37, 18.5, 0xff4fa3, 0xff8a3d, true));
      fit(kit.label(body, t('Best value'), width / 2, -4.5, 18, 0xffffff, 'shadow', .5), 96);
      sparkle(kit, body, 101.5, -20.5, 20);
      sparkle(kit, body, 111.5, 15.5, 13);
      sparkle(kit, body, 3.5, 61, 11);
    }
    fit(kit.label(body, value, width / 2, best ? 31 : 21, 16, ink, true, .5), width - 12);

    rewards.forEach((reward, row) => {
      const itemTop = first + row * pitch;
      if (row > 0) kit.rule(body, 11, itemTop - (pitch - item) / 2 - 1, 94, 2, 0x150920).alpha = .21;
      kit.panel(body, 'panel', 27 - 5, itemTop - 5, tile + 10, tile + 10);
      const appearance = rewardAppearance(economy, reward);
      if (appearance.portrait) portrait(body, appearance.portrait, width / 2, itemTop + 26, 55);
      else kit.icon(body, appearance.icon, width / 2, itemTop + 25, 48, 0xffffff);
      fit(kit.label(body, '×' + formatPrice(reward.amount), width / 2, itemTop + 54.5, 13, ink, true, .5), tile - 6);
      fit(kit.label(body, appearance.name, width / 2, itemTop + 72, 14, ink, true, .5), width - 6);
    });

    const buttonY = h - buttonFace - 4 - buttonFoot, buttonWidth = width - 2 * buttonInset;
    if (claimed) {
      card.addChild(new Graphics()
        .roundRect(buttonInset, buttonY, buttonWidth, buttonFace + 4, 10).fill({ color: 0xbdff93, alpha: .31 })
        .stroke({ color: 0x8dc36a, width: 1.5, alignment: 1 }));
      fit(kit.label(card, t('Claimed'), width / 2, buttonY + 23, 16, activeText, 'black', .5), buttonWidth - 10);
      kit.icon(card, 'check', width / 2, -3.5, 36, 0xfdf3e8);
      return;
    }
    const button = kit.dialogButton(card, 'buy', buttonInset, buttonY, buttonWidth, buttonFace, disabled);
    // "Buy · $4.99" breaks after the separator, as in the design, where a translation keeps it.
    const caption = kit.label(button.face, buttonLabel.replace(' · ', '\n'), width / 2, buttonY + buttonFace / 2, 15, ink, true, .5);
    caption.style.align = 'center';
    caption.style.lineHeight = 16;
    caption.scale.set(Math.min(1, (buttonFace - 4) / Math.max(1, caption.height), (buttonWidth - 8) / Math.max(1, caption.width)));
    input.set('purchase-' + offer.id, { x: x + buttonInset, y: top + buttonY, width: buttonWidth, height: buttonFace + 4 },
      { label: value + ', ' + buttonLabel, disabled, press: button.press, activate: () => buy(offer.id) });
  });
}
