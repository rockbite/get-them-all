import { inlineX, rightToLeft } from '../../localization/direction';
import { t } from '../../localization';
import { Graphics, type Container } from 'pixi.js';
import type { BigNumber } from '../../game-data/BigNumber';
import { formatRings } from '../../game-data/formatAmount';
import type { HudDialog } from '../HudDialog';
import { HudKit, ink, itemTintOnPanel, muted, placeInline, shortOnDark } from '../HudKit';
import { buttonHeight, detailCard, detailFrame, detailHeight, detailWell, detailWidth, detailY, heroGlow, infoPill, sparkle } from './OfferDetail';

export interface OfferView {
  title: string;
  icon: string;
  headline: string;
  /** A short line under the headline, inside the hero card. */
  subtitle?: string;
  /** The heading of the odds card when there are rows. */
  detail: string;
  rows: readonly {label: string; value: string; dot?: number}[];
  /** A cream pill under the hero card, such as the current balance. */
  pill?: {icon: string; text: string};
  price: {icon: string; amount: BigNumber; affordable: boolean; missing: BigNumber};
  locked?: string;
  retry?: boolean;
  /**
   * Figma's event offer dialogs: the hero card fades from this tone into cream over a glow of `glow`, and the buy
   * button is the narrower 44-unit one.
   */
  tone?: {wash: number; glow: number};
  /** The panel width, shadow margins included; campaign dialogs by default. */
  width?: number;
  buy(origin: Container): void;
  obtain(): void;
}

/**
 * Campaign and event shops share the same visual and accessible purchase control.
 * Figma "Dialog · Big box" (boxes with odds) and "Dialog · 1K cash" (packs): a tan well holding the hero card,
 * then either the odds card or a balance pill, and the 52-unit buy button below the well.
 */
export function drawOfferView(kit: HudKit, dialog: HudDialog, view: OfferView) {
  const {face, input} = dialog;
  const frame = detailFrame(view.width ?? detailWidth);
  const {cardWidth, cardX, centreX, width} = frame;
  const carton = view.icon.startsWith('box-');
  const odds = view.rows.length > 0;
  // Figma hero cards: 169 tall around 112-unit box art, 155 tall around 84-unit pack art.
  const heroTop = 68, heroHeight = carton ? 169 : 155;
  const artSize = carton ? 112 : 84, artY = heroTop + (carton ? 6 : 14) + artSize / 2;
  const headlineY = heroTop + heroHeight - (carton ? 39 : 43) + (view.subtitle ? 0 : 9);
  const oddsTop = heroTop + heroHeight + 10, oddsHeight = 38 + 23 * view.rows.length;
  const wellBottom = odds ? oddsTop + oddsHeight + 12 : heroTop + heroHeight + (view.pill ? 42 : 12);
  // Figma "B · Event shop": a 246 by 44 button, 13 below the well and 17 above the panel's foot.
  const button = view.tone ? {x: centreX - 123, width: 246, height: 44, gap: 13, foot: 17}
    : {x: frame.buttonX, width: frame.buttonWidth, height: buttonHeight, gap: 12, foot: 16};
  const buttonTop = wellBottom + button.gap, figmaHeight = buttonTop + button.height + button.foot, h = detailHeight(figmaHeight);

  kit.dialogPanel(face, 0, width, h, view.title);
  dialog.closeButton(inlineX(width, frame.closeX), 32, t('Close offer details'), () => dialog.close());
  detailWell(kit, face, 56, wellBottom - 56, frame);
  detailCard(kit, face, heroTop, heroHeight, view.tone?.wash, frame);
  heroGlow(kit, face, centreX, detailY(artY - 12), view.tone?.glow);
  kit.icon(face, view.icon, centreX, detailY(artY), artSize, itemTintOnPanel(view.icon));
  sparkle(kit, face, centreX + 58, detailY(heroTop + 25), 22);
  if (carton) sparkle(kit, face, centreX - 60, detailY(heroTop + 77), 14);
  const headline = kit.label(face, view.headline, centreX, detailY(headlineY), 18, ink, 'black', .5);
  headline.scale.set(Math.min(1, (cardWidth - 24) / Math.max(1, headline.width)));
  if (view.subtitle) {
    const subtitle = kit.label(face, view.subtitle, centreX, detailY(headlineY + (carton ? 19.5 : 21.5)), 12, muted, true, .5);
    subtitle.scale.set(Math.min(1, (cardWidth - 24) / Math.max(1, subtitle.width)));
  }
  if (view.pill && !odds) infoPill(kit, face, centreX, detailY(heroTop + heroHeight + 20), view.pill.icon, view.pill.text, cardWidth);

  if (odds) {
    detailCard(kit, face, oddsTop, oddsHeight, undefined, frame);
    const left = cardX + 14, right = cardX + cardWidth - 14;
    const anchor = rightToLeft() ? 1 : 0;
    const header = kit.label(face, view.detail.toLocaleUpperCase(), inlineX(width, left), detailY(oddsTop + 19), 12, muted, true, anchor);
    header.scale.set(Math.min(1, (cardWidth - 28) / Math.max(1, header.width)));
    const dots = face.addChild(new Graphics());
    view.rows.forEach(({label, value, dot}, i) => {
      const y = detailY(oddsTop + 40.5 + 23 * i);
      if (dot !== undefined) dots.circle(inlineX(width, left + 5), y, 5).fill(dot);
      const name = kit.label(face, label, inlineX(width, dot === undefined ? left : left + 18), y, 15, ink, true, anchor);
      name.scale.set(Math.min(1, 170 / Math.max(1, name.width)));
      kit.label(face, value, inlineX(width, right), y, 15, ink, 'black', rightToLeft() ? 0 : 1);
    });
  }

  const y = detailY(buttonTop), plate = kit.dialogButton(face, 'buy', button.x, y, button.width, button.height, !!view.locked);
  const {price} = view, middle = y + (button.height - 4) / 2;
  const title = view.locked ?? (view.retry ? t('Retry purchase') : price.affordable ? t('Buy for') : t('Get gems'));
  const caption = kit.label(plate.face, title, 0, 0, view.tone ? 17 : 18, plate.color, 'black');
  if (view.locked || view.retry) placeInline([caption], centreX, middle, 0, .5);
  else placeInline([caption, kit.icon(plate.face, price.icon, 0, 0, view.tone ? 21 : 22, 0xffffff),
    kit.label(plate.face, price.affordable ? formatRings(price.amount) : t('{amount} more', { amount: formatRings(price.missing) }), 0, 0,
      view.tone ? 17 : 18, price.affordable ? plate.color : shortOnDark, 'black')], centreX, middle, 6, .5);
  input.set(carton ? 'buy-box' : 'buy-cash', {x: button.x, y, width: button.width, height: button.height}, {
    label: view.locked ?? (price.affordable ? t('Buy {offer} for {price} gems', { offer: view.title, price: formatRings(price.amount) }) : t('Get gems in the shop')),
    disabled: !!view.locked, press: plate.press,
    activate: origin => { if (!dialog.closing) { if (price.affordable) view.buy(origin); else view.obtain(); } },
  });
  return h;
}
