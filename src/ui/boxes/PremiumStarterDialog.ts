import type { Container } from 'pixi.js';
import { premiumStarterPack, starterPack } from '../../game/boxes/StarterPack';
import { currentLocale, plural, t, type Message } from '../../localization';
import { inlineX } from '../../localization/direction';
import type { HudDialog } from '../HudDialog';
import { HudKit, ink, muted } from '../HudKit';
import { portrait } from '../managers/ManagerArt';
import { wrapToFit } from '../twoLines';

export const premiumDialogWidth = 352;
const honey = 0xffe4b7;
const x = (start: number) => inlineX(premiumDialogWidth, start);
const profit = () => t('{multiplier}× profit forever', { multiplier: premiumStarterPack.profitMultiplier });

function caption(kit: HudKit, parent: Container, title: string, at: number, y: number,
  size: number, space: number, color = ink, wrap = false) {
  const label = kit.label(parent, title, x(at), y, size, color, true, .5);
  label.style.align = 'center';
  if (wrap) wrapToFit(label, title, space);
  else label.scale.set(Math.min(1, space / Math.max(1, label.getLocalBounds().width)));
}

function badge(kit: HudKit, face: Container, at: number, y: number, width: number) {
  kit.panel(face, 'panel', x(at) - width / 2, y - 14, width, 30).tint = 0xffca71;
  caption(kit, face, t('Best deal'), at, y, 12, width - 15);
}

function multiplierBadge(kit: HudKit, face: Container, at: number, multiplier: number) {
  kit.panel(face, 'panel', x(at) - 25, 265, 50, 26);
  kit.icon(face, 'ring', x(at - 11), 277, 14);
  caption(kit, face, t('{multiplier}×', { multiplier }), at + 8, 277, 14, 23);
}

export function drawStarterChooser(kit: HudKit, dialog: HudDialog, classicPrice: string, premiumPrice: string,
  feedback: Message | undefined, select: (pick: 'classic' | 'premium') => void) {
  const { face, input } = dialog;
  const height = feedback ? 432 : 406;
  kit.panel(face, 'panel', -4, -4, premiumDialogWidth + 8, height + 8);
  caption(kit, face, t('Choose your pack'), 112, 29, 25, 205);
  dialog.closeButton(x(325), 28, t('Close'), () => dialog.close());

  for (const pick of ['classic', 'premium'] as const) {
    const premium = pick === 'premium';
    const at = premium ? 262 : 90;
    const title = premium ? t('Premium Pack') : t('Starter Pack');
    const price = premium ? premiumPrice : classicPrice;
    const panel = kit.panel(face, 'panel', x(at) - 85, 54, 170, 344);
    if (premium) {
      panel.tint = honey;
      badge(kit, face, at + 33, 70, 82);
    }
    caption(kit, face, title, at, 98, 20, 150);
    if (premium) {
      portrait(face, premiumStarterPack.manager, x(at - 33), 178, 134);
      kit.icon(face, 'premium-door', x(at + 28), 211, 100, 0xffffff);
      caption(kit, face, t('Nasser'), at - 42, 257, 13, 66);
      caption(kit, face, t('Golden Door'), at + 33, 257, 13, 85);
      multiplierBadge(kit, face, at - 42, 6);
      multiplierBadge(kit, face, at + 33, premiumStarterPack.profitMultiplier);
      kit.icon(face, 'gem', x(at - 21), 304, 26, 0xffffff);
      kit.icon(face, 'ad-ticket', x(at + 20), 304, 27, 0xffffff);
    } else {
      portrait(face, starterPack.manager, x(at), 183, 145);
      kit.icon(face, 'box-big', x(at - 33), 244, 44, 0xffffff);
      kit.icon(face, 'gem', x(at + 39), 246, 31, 0xffffff);
      caption(kit, face, t('President'), at, 279, 17, 150);
    }
    caption(kit, face, price, at, 333, 21, 147);
    const button = kit.dialogButton(face, 'buy', x(at) - 72, 352, 144, 36, false);
    caption(kit, button.face, t('Choose'), at, 368, 17, 135, ink);
    input.set('starter-pack-choose-' + pick, { x: x(at) - 80, y: 58, width: 160, height: 334 }, {
      label: t('Choose {pack} · {price}', { pack: title, price }), press: button.press, activate: () => select(pick),
    });
  }
  if (feedback) caption(kit, face, t(feedback), 176, 412, 13, 310, muted);
  return height;
}

export function drawPremiumStarterOffer(kit: HudKit, dialog: HudDialog, price: string | undefined,
  busy: boolean, feedback: Message | undefined, buy: (source: Container) => void) {
  const { face, input } = dialog;
  const height = feedback ? 506 : 478;
  kit.panel(face, 'panel', -4, -4, premiumDialogWidth + 8, height + 8);
  const title = t('Premium Pack');
  dialog.root.label = title;
  caption(kit, face, title, 106, 30, 25, 182);
  dialog.closeButton(x(325), 28, t('Close'), () => dialog.close());

  kit.panel(face, 'panel', 5, 54, 342, 257).tint = honey;
  badge(kit, face, 297, 72, 81);
  portrait(face, premiumStarterPack.manager, x(92), 143, 175);
  kit.icon(face, 'premium-door', x(254), 158, 155, 0xffffff);
  caption(kit, face, t('Nasser'), 92, 239, 20, 150);
  caption(kit, face, t('Legendary manager'), 92, 258, 13, 153, muted);
  caption(kit, face, t('Every eighth passenger pays a 6× fare.'), 92, 283, 13, 145, ink, true);
  caption(kit, face, t('Golden Door'), 254, 235, 20, 152);
  caption(kit, face, profit(), 254, 260, 15, 151, ink, true);
  caption(kit, face, t('Change in Settings'), 254, 289, 13, 148, muted, true);

  premiumRewards().forEach(([alias, text], index) => {
    const at = 63 + 113 * index;
    kit.panel(face, 'panel', x(at) - 57, 313, 114, 91);
    kit.icon(face, alias, x(at), 345, 46, 0xffffff);
    caption(kit, face, text, at, 381, 14, 97, ink, true);
  });
  const action = t('Get premium pack · {price}', { price: price ?? '' });
  const disabled = busy || !price;
  const button = kit.dialogButton(face, 'buy', 14, 415, 324, 48, disabled);
  caption(kit, button.face, action, 176, 438, 19, 307, button.color);
  input.set('premium-starter-pack-buy',
    { x: 14, y: 415, width: 324, height: 48 },
    { label: action, disabled, press: button.press, activate: buy });
  if (feedback) caption(kit, face, t(feedback), 176, 483, 13, 310, muted);
  return height;
}

export function premiumRewards() {
  const grouped = new Intl.NumberFormat(currentLocale());
  return [
    ['gem', t('{amount} gems', { amount: grouped.format(BigInt(premiumStarterPack.gems.toIntegerString())) })],
    ['ad-ticket', t('{amount} ad tickets', { amount: grouped.format(BigInt(premiumStarterPack.tickets.toIntegerString())) })],
    ['box-big', plural('{count} big box', '{count} big boxes', premiumStarterPack.boxes)],
  ] as const;
}
