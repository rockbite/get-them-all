import { t } from '../localization';
import { inlineX } from '../localization/direction';
import { crossedVideo, fitAdLabel, optionCard } from './AdBreakChoice';
import type { HudDialog } from './HudDialog';
import { dialogTitleY, HudKit, ink, muted, placeInline } from './HudKit';
import {
  buttonHeight, buttonWidth, buttonX, cardWidth, cardX, centreX, closeX, cornerBadge, detailHeight, detailWell, detailWidth, detailY, heroGlow, heroRays, sparkle,
} from './boxes/OfferDetail';

export const adBreakOfferWidth = detailWidth;

/** Figma "Dialog · Remove ad breaks": the struck clapper on a warm hero card, the ticket note, then the price button. */
export function drawAdBreakOffer(kit: HudKit, dialog: HudDialog, price: string | undefined, loading: boolean,
  pending: boolean, message: string, buy: () => void, close: () => void, fromChoice: boolean) {
  const { face, input } = dialog;
  const w = adBreakOfferWidth, height = detailHeight(386) + (message ? 24 : 0);
  kit.dialogPanel(face, 0, w, height, t('Remove ad breaks'));
  dialog.closeButton(inlineX(w, closeX), dialogTitleY, t(fromChoice ? 'Back to choices' : 'Close offer'), close, pending);

  detailWell(kit, face, 56, 250);
  optionCard(kit, face, cardX, detailY(68), cardWidth, 196, true);
  heroRays(kit, face, centreX, detailY(159), 230, detailY(82), 168, 110);
  heroGlow(kit, face, centreX, detailY(122));
  cornerBadge(kit, face, cardX + cardWidth + 5, detailY(61), t('Forever'));
  crossedVideo(kit, face, centreX, detailY(132), 84);
  sparkle(kit, face, centreX - 106, detailY(101), 14);
  sparkle(kit, face, centreX + 105, detailY(160), 16);
  fitAdLabel(kit.label(face, t('No more ad breaks'), centreX, detailY(198), 20, ink, 'black', .5), cardWidth - 24);
  const body = kit.label(face, t('One purchase removes automatic ad breaks forever.'), centreX, detailY(232), 13, ink, true, .5);
  body.style.align = 'center';
  body.style.wordWrap = true;
  body.style.wordWrapWidth = cardWidth - 40;
  body.style.lineHeight = 16;
  if (body.height > 34) body.scale.set(34 / body.height);

  const ticket = kit.icon(face, 'ad-ticket', 0, 0, 20, 0xffffff);
  const note = kit.label(face, t('For extra rewards, watch a video or use 1 ticket.'), 0, 0, 11, muted, true);
  fitAdLabel(note, cardWidth - 30);
  placeInline([ticket, note], centreX, detailY(284), 6, .5);

  const buttonY = detailY(318), disabled = pending || !price;
  const control = kit.dialogButton(face, 'video', buttonX, buttonY, buttonWidth, buttonHeight, disabled);
  const caption = price ? t('Remove ads · {price}', { price }) : t(loading ? 'Loading price...' : 'Store unavailable');
  fitAdLabel(kit.label(control.face, caption, centreX, buttonY + buttonHeight / 2 - 2, 18, control.color, 'black', .5), buttonWidth - 24);
  input.set('ad-buy', { x: buttonX, y: buttonY, width: buttonWidth, height: buttonHeight }, {
    label: t('Remove ad breaks, {price}', { price: price ?? t('Unavailable') }), disabled, press: control.press, activate: buy,
  });
  if (message) fitAdLabel(kit.label(face, message, centreX, height - 19, 13, muted, false, .5), w - 26);
  return height;
}
