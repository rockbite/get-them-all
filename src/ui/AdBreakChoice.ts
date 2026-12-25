import { t } from '../localization';
import { inlineX } from '../localization/direction';
import type { GameLabel } from './GameLabel';
import { Container, Graphics } from 'pixi.js';
import type { HudDialog } from './HudDialog';
import { HudKit, ink, muted, orange } from './HudKit';
import { cardWidth, cardX, centreX, detailHeight, detailWell, detailWidth, detailY, sparkle } from './boxes/OfferDetail';

export const adPanelWidth = detailWidth;
export const pleaHeight = detailHeight(303);

export function fitAdLabel(label: GameLabel, width: number) {
  if (label.width > width) label.scale.set(width / label.width);
}

export function breakBadge(kit: HudKit, parent: Container, x: number, y: number, size: number, removed: boolean) {
  const badge = parent.addChild(new Container());
  badge.position.set(x, y);
  const r = size / 2;
  badge.addChild(new Graphics()
    .circle(0, 3, r).fill(0xcbbcaa)
    .circle(0, 0, r).fill(0xfff5e8).stroke({color: 0xdeccb7, width: 2})
    .circle(0, 0, r - 6).fill(0xf5e7d4));
  kit.icon(badge, 'boost-video', 0, 0, size * .51);
  if (removed) badge.addChild(new Graphics().moveTo(-r * .49, r * .49).lineTo(r * .49, -r * .49)
    .stroke({width: Math.max(4, size * .09), cap: 'round', color: orange}));
}

/** The rewarded-video clapper with Figma's coral strike from its top right to bottom left. */
export function crossedVideo(kit: HudKit, parent: Container, x: number, y: number, size: number) {
  kit.icon(parent, 'boost-video', x, y, size, 0xffffff);
  const r = size * .47, strike = parent.addChild(new Graphics());
  strike.moveTo(x + r, y - r).lineTo(x - r, y + r).stroke({width: size * .17, cap: 'round', color: 0xffffff})
    .moveTo(x + r, y - r).lineTo(x - r, y + r).stroke({width: size * .11, cap: 'round', color: 0xe5574a});
}

/** An option card: cream, or the warm orange hero surface. */
export function optionCard(kit: HudKit, parent: Container, x: number, y: number, width: number, height: number, hero: boolean) {
  const card = kit.panel(parent, 'panel', x - 5, y - 5, width + 10, height + 10);
  if (hero) card.tint = 0xffd79c;
}

/** Figma "Dialog · Ad breaks": the question in a tan well above two option cards. */
/** Returns the dialog's height. */
export function drawAdBreakChoice(kit: HudKit, dialog: HudDialog, play: () => void, viewOffer: () => void, error: string) {
  const {face, input} = dialog;
  const w = adPanelWidth, h = pleaHeight + (error ? 24 : 0);
  kit.dialogPanel(face, 0, w, h, t('Ad breaks'));
  detailWell(kit, face, 56, 231);
  const question = kit.label(face, t('Ad breaks work for some players. Others prefer to keep the crowd moving. Which suits you?'),
    centreX, detailY(84), 13, ink, true, .5);
  question.style.align = 'center';
  question.style.wordWrap = true;
  question.style.wordWrapWidth = cardWidth;
  question.style.lineHeight = 16;
  if (question.height > 36) question.scale.set(36 / question.height);
  const cw = (cardWidth - 8) / 2, top = detailY(114), height = 161;
  const choices = [
    {left: cardX, id: 'ad-ads', title: t('Play with ads'), caption: t('Ads are okay'), act: play, remove: false},
    {left: cardX + cw + 8, id: 'ad-offer', title: t('View offer'), caption: t('Fewer interruptions'), act: viewOffer, remove: true},
  ];
  for (const choice of choices) {
    const x = inlineX(w, choice.left, cw), center = x + cw / 2;
    optionCard(kit, face, x, top, cw, height, choice.remove);
    if (choice.remove) {
      crossedVideo(kit, face, center, top + 42, 52);
      sparkle(kit, face, x + cw * 114.5 / 149, top + 18.5, 13);
      sparkle(kit, face, x + cw * 21.5 / 149, top + 55.5, 11);
    } else kit.icon(face, 'boost-video', center, top + 42, 52, 0xffffff);
    fitAdLabel(kit.label(face, choice.caption, center, top + 86.5, 15, ink, 'black', .5), cw - 16);
    const action = kit.dialogButton(face, choice.remove ? 'video' : 'continue', x + 12, top + 103, cw - 24, 46, false);
    fitAdLabel(kit.label(action.face, choice.title, center, top + 124, 15, action.color, 'black', .5), cw - 36);
    input.set(choice.id, {x, y: top, width: cw, height}, {label: choice.title, press: action.press, activate: choice.act});
  }
  if (error) fitAdLabel(kit.label(face, error, w / 2, h - 19, 13, muted, false, .5), w - 26);
  return h;
}
