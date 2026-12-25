import { Container } from 'pixi.js';
import { t, type Message } from '../../localization';
import { inlineX, rightToLeft } from '../../localization/direction';
import type { ManagerRarity } from '../../game/managers/ManagerRarity';
import { type HudKit, ink, muted, placeInline } from '../HudKit';
import { managerDialogWidth } from './ManagerDialogArt';

const tiers = {
  common: { name: 'Common', color: 0x63a760 },
  rare: { name: 'Rare', color: 0x5279cf },
  epic: { name: 'Epic', color: 0x7d5f93 },
  legendary: { name: 'Legendary', color: 0x8f6020 },
} as const satisfies Record<ManagerRarity, { name: Message; color: number }>;

function infoLine(kit: HudKit, parent: Container, x: number, y: number, anchor: number, room: number,
  fields: { template: string[]; value: string; color: number }[], locked = false) {
  const row = parent.addChild(new Container());
  row.position.set(x, y);
  const label = (text: string, color = ink) => kit.label(row, text, 0, 0, 14, color, true);
  const parts = [];
  for (const { template, value, color } of fields) {
    if (parts.length) parts.push(label('·'));
    // Each translated field can put the colored value before or after the label.
    const [before, after] = template;
    if (before) parts.push(label(before.trim()));
    parts.push(label(value, color));
    if (after) parts.push(label(after.trim()));
  }
  if (locked) parts.push(label(t('· Locked')));
  row.scale.set(Math.min(1, room / placeInline(parts, 0, 0, 4, anchor)));
}

function rarityField(rarity: ManagerRarity) {
  const tier = tiers[rarity];
  return { template: t('Rarity: {rarity}').split('{rarity}'), value: t(tier.name), color: tier.color };
}

function eventField() {
  return { template: t('Type: {type}').split('{type}'), value: t('Event only'), color: 0xa35c73 };
}

export function drawManagerInfo(kit: HudKit, parent: Container, rarity: ManagerRarity,
  { locked, eventOnly, description }: { locked: boolean; eventOnly: boolean; description: string }) {
  const x = inlineX(managerDialogWidth, 110), anchor = rightToLeft() ? 1 : 0;
  infoLine(kit, parent, x, 86, anchor, 192, [rarityField(rarity)], locked);
  if (eventOnly) infoLine(kit, parent, x, 104, anchor, 192, [eventField()]);
  if (!description) return;
  const bio = kit.label(parent, description, x, eventOnly ? 115 : 97, 14, muted, true, anchor);
  bio.anchor.y = 0;
  bio.style.align = anchor ? 'right' : 'left';
  bio.style.wordWrap = true;
  bio.style.wordWrapWidth = 192;
  bio.scale.set(Math.min(1, (eventOnly ? 49 : 54) / Math.max(1, bio.height)));
}

export function drawEventReceiptInfo(kit: HudKit, parent: Container, rarity: ManagerRarity, x: number, y: number) {
  infoLine(kit, parent, x, y, .5, 292, [rarityField(rarity), eventField()]);
}
