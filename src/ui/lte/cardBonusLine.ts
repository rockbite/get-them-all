import type { Container, Sprite } from 'pixi.js';
import { rightToLeft } from '../../localization/direction';
import type { GameLabel } from '../GameLabel';
import { HudKit, ink, muted, placeInline } from '../HudKit';

export interface CardBonusLine {
  label: string; icon: string; current: string; next?: string;
}

export function drawCardBonusLine(kit: HudKit, face: Container, { label, icon, current, next }: CardBonusLine,
  center: number, y: number, maxWidth: number, size: number) {
  const symbol = kit.icon(face, icon, 0, 0, size, 0xffffff);
  const name = kit.label(face, label, 0, 0, Math.min(17, size), ink, true);
  const value = kit.label(face, current, 0, 0, next ? size * .9 : size, next ? muted : ink, !next);
  const parts: (GameLabel | Sprite)[] = [symbol, name, value];
  const arrow = next ? kit.icon(face, 'arrow-right', 0, 0, size * .58, muted) : undefined;
  if (next && arrow) parts.push(arrow, kit.label(face, next, 0, 0, size, ink, true));

  const gap = Math.round(size / 4);
  const width = parts.reduce((sum, part) => sum + part.width, gap * (parts.length - 1));
  const fit = Math.min(1, maxWidth / width);
  for (const part of parts) part.scale.set(part.scale.x * fit, part.scale.y * fit);
  placeInline(parts, center, y, gap * fit, .5);
  if (arrow && rightToLeft()) {
    arrow.anchor.x = 1;
    arrow.scale.x *= -1;
  }
}
