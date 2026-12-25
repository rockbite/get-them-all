import { t, plural } from '../../localization';
import { inlineX, rightToLeft } from '../../localization/direction';
import { Container, Sprite, type Texture } from 'pixi.js';
import type { ManagerRarity } from '../../game/managers/ManagerEconomy';
import { HudKit, ink, placeInline, pressedTint, shortOnDark } from '../HudKit';
import { placeDialogPortrait } from './ManagerDialogPortrait';
import { managerNext, managerPortraitPlate, managerStatPlate, managerWell } from './ManagerDialogArt';

export const offerWidth = 330, offerHeight = 298;

export function managerOfferFace(kit: HudKit, face: Container, options: {
  icon?: Texture; liveIcon?: boolean; rarity: ManagerRarity; level: number; cards: number; cash?: string; cashIcon: string;
  price: string; short: boolean; notes: string[]; saveError?: boolean;
}) {
  const info = [...options.notes];
  if (options.saveError) info.push(t('Could not save. Tap to retry.'));
  const note = info.length ? kit.label(face, info.join('\n'), 165, 229, 13, ink, false, .5) : undefined;
  if (note) {
    note.anchor.y = 0;
    note.style.align = 'center';
    note.style.wordWrap = true;
    note.style.wordWrapWidth = 272;
  }
  const extra = note ? Math.ceil(note.height) + 8 : 0;
  const height = offerHeight + extra;
  const chrome = kit.panel(face, 'panel', 0, 0, offerWidth, height);
  face.setChildIndex(chrome, 0);
  kit.label(face, t('Upgrade?'), 165, 27, 21, ink, 'black', .5);

  const center = managerPortraitPlate(face, options.rarity);
  const portrait = face.addChild(new Sprite(options.icon));
  placeDialogPortrait(portrait, center, options.liveIcon);
  managerStatPlate(face, inlineX(offerWidth, 120, 194), 85, true);
  const level = kit.label(face, t('Lvl {level}', { level: options.level }), inlineX(offerWidth, 165), 106, 15, ink, true, .5);
  const arrow = kit.icon(face, 'arrow-right', inlineX(offerWidth, (165 + 264) / 2), 106, 11, managerNext);
  if (rightToLeft()) arrow.angle = 180;
  const next = kit.label(face, t('Lvl {level}', { level: options.level + 1 }), inlineX(offerWidth, 264), 106, 15, managerNext, true, .5);
  level.scale.set(Math.min(1, 75 / Math.max(1, level.width)));
  next.scale.set(Math.min(1, 75 / Math.max(1, next.width)));

  managerWell(kit, face, 170, 110 + extra, true);
  if (note) face.setChildIndex(note, face.children.length - 1);
  kit.label(face, t('Buy missing?'), 165, 187, 15, ink, true, .5);
  const items = [];
  const amounts = [];
  if (options.cards) {
    items.push(kit.icon(face, 'manager-cards', 0, 0, 18, 0xffffff), kit.label(face, String(options.cards), 0, 0, 15, ink, 'black'));
    amounts.push(plural('{count} card', '{count} cards', options.cards));
  }
  if (options.cash !== undefined) {
    items.push(kit.icon(face, options.cashIcon, 0, 0, 18, 0xffffff), kit.label(face, options.cash, 0, 0, 15, ink, 'black'));
    amounts.push(t(options.cashIcon === 'cash-blue' ? '{amount} blue cash' : '{amount} cash', { amount: options.cash }));
  }
  placeInline(items, 165, 211, 5, .5);

  const y = 229 + extra, w = 144, h = 42;
  const cancelX = inlineX(offerWidth, 16, w), buyX = inlineX(offerWidth, 170, w);
  const cancel = kit.dialogButton(face, 'continue', cancelX, y, w, h, false);
  kit.label(cancel.face, t('Cancel'), cancelX + w / 2, y + 19, 15, ink, true, .5);
  const buy = face.addChild(new Container());
  const plate = kit.clay(buy, options.short ? 'gray' : 'green', buyX, y, w, h);
  placeInline([kit.icon(buy, 'gem', 0, 0, 19, 0xffffff),
    kit.label(buy, options.price, 0, 0, 15, options.short ? shortOnDark : ink, 'black')], buyX + w / 2, y + 19, 3, .5);
  const press = (down: boolean) => {
    buy.y = down ? 2 : 0;
    plate.tint = down ? pressedTint : 0xffffff;
  };
  return { cancel, buy: { press }, amounts, height,
    cancelBounds: { x: cancelX, y, width: w, height: h }, buyBounds: { x: buyX, y, width: w, height: h } };
}
