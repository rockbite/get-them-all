import { Container, Graphics, Sprite } from 'pixi.js';
import type { LteBonusLevel } from '../../../vendor/lte-runner/src/runtime/types';
import { cardEffects, cardMultiplierPreview } from './cardMultiplierPreview';
import { t } from '../../localization';
import { inlineX, rightToLeft } from '../../localization/direction';
import type { GameLabel } from '../GameLabel';
import { HudKit, ink, muted, placeInline, shortOnLight } from '../HudKit';
import { managerNext } from '../managers/ManagerDialogArt';

// Figma "Card/Station row" (file Fm6gdzTyeQmDQ9BZUJzUQ4, 1424:117090): a 370-wide cream card, radius 12, with the
// Panel/Card shadow, padded 8 × 12. A 54-unit header (icon, name and level, card count) sits over one yellow line
// per card bonus, 6 below the header and 4 apart.
export const stationRowWidth = 370;
const padX = 12, padY = 8, headerHeight = 54, iconSize = 54, headerGap = 12, bonusGap = 4, sectionGap = 6;
const nameLine = 21, statusCentre = 8, statusGap = 2;
const cardsWidth = 109, barWidth = 84, barHeight = 16, barRadius = 7;
const bonusHeight = 30, bonusRadius = 8, bonusIcon = 26, bonusPad = 6, bonusEnd = 10, bonusLine = 15, bonusInnerGap = 6;
const card = 0xfdf3e8, bonusFill = 0xffdc9c, barTrack = 0x0e0911, barFill = 0x93e343;
/** Room the card-shadow nine-patch leaves around a card for its blur, as `pad` in tools/bake-card-shadow.mjs. */
const shadowPad = 8;
// The upgrade marker's 22-unit Figma body spans 56 of its 66 atlas rows, at the top of the frame; the rest is shadow.
const markerBody = 24, markerArt = markerBody * 66 / 56, markerDrop = markerArt * (33 - 29) / 66;

interface StationRowData {
  name: string; level: number; locked: boolean; cards: number; requiredCards?: number; canUpgrade: boolean;
}

/** Wraps `label` at `width` with Figma's auto line height and returns the lines' total height. */
function wrapLines(label: GameLabel, value: string, width: number, lineHeight: number) {
  label.style.align = rightToLeft() ? 'right' : 'left';
  label.style.lineHeight = lineHeight;
  label.style.wordWrap = true;
  label.style.wordWrapWidth = width;
  label.text = value;
  return Math.max(1, Math.round(label.height / lineHeight)) * lineHeight;
}

/** Lays `items` out from the line's end inwards, mirroring arrows for right-to-left text. */
function placeAtEnd(items: (Sprite | GameLabel)[], end: number, y: number, gap: number, arrows: readonly Sprite[]) {
  const rtl = rightToLeft();
  const width = placeInline(items, rtl ? stationRowWidth - end : end, y, gap, rtl ? 0 : 1);
  for (const arrow of arrows) if (rtl) { arrow.anchor.x = 1; arrow.scale.x *= -1; }
  return width;
}

/**
 * Draws one station card row and returns its height and the spoken bonus lines.
 * A long name or bonus label wraps and the row grows to fit it.
 */
export function drawStationRow(kit: HudKit, row: Container, data: StationRowData, station: { icon: string; tint: number; maxLevel: number },
  bonuses: readonly LteBonusLevel[]) {
  const width = stationRowWidth;
  const x = (start: number, extent = 0) => inlineX(width, start, extent);
  const rtl = rightToLeft();
  const anchor = rtl ? 1 : 0;
  const shadow = kit.panel(row, 'card-shadow-r12', -shadowPad, 2 - shadowPad, width + 2 * shadowPad, 0);
  const surface = row.addChild(new Graphics());

  const required = data.locked ? undefined : data.requiredCards;
  const textX = padX + iconSize + headerGap;
  const textRoom = (required === undefined ? width - padX : width - padX - cardsWidth - headerGap) - textX;
  const title = kit.label(row, '', x(textX), 0, 18, data.locked ? muted : ink, 'black', anchor);
  const nameHeight = wrapLines(title, data.name, textRoom, nameLine);
  const block = nameHeight + statusGap + statusCentre * 2;
  const header = Math.max(headerHeight, block);
  const middle = padY + header / 2;
  const top = middle - block / 2;
  title.y = top + nameHeight / 2;
  const statusY = top + nameHeight + statusGap + statusCentre;
  if (data.locked || required === undefined) {
    const status = kit.label(row, data.locked ? t('Locked') : t('Max level'), x(textX), statusY, 14, data.locked ? muted : ink, true, anchor);
    status.scale.set(Math.min(1, textRoom / Math.max(1, status.width)));
  } else {
    const arrow = kit.icon(row, 'arrow-right', 0, 0, 12, managerNext);
    const parts = [kit.label(row, t('Level {level}', { level: data.level }), 0, 0, 14, ink, true), arrow,
      kit.label(row, String(data.level + 1), 0, 0, 14, managerNext, true)];
    placeInline(parts, x(textX), statusY, 4, anchor);
    if (rtl) { arrow.anchor.x = 1; arrow.scale.x *= -1; }
  }
  const image = kit.icon(row, station.icon, x(padX + iconSize / 2), middle, iconSize, station.tint);
  image.alpha = data.locked ? .5 : 1;

  if (required !== undefined) {
    // Figma's Progress/Bar at 84 × 16: a full green bar once the cards are there, otherwise the bare track with
    // the count in the shortage colour.
    const enough = data.cards >= required;
    const barX = width - padX - barWidth;
    kit.icon(row, 'manager-cards', x(barX - 5 - 10), middle, 20, 0xffffff);
    const bar = row.addChild(new Graphics());
    bar.roundRect(x(barX, barWidth), middle - barHeight / 2, barWidth, barHeight, barRadius).fill({ color: barTrack, alpha: .24 });
    if (enough) bar.roundRect(x(barX, barWidth), middle - barHeight / 2, barWidth, barHeight, barRadius).fill(barFill);
    const count = kit.label(row, data.cards + ' / ' + required, x(barX + barWidth / 2), middle + .5, 11,
      enough ? ink : shortOnLight, true, .5);
    count.scale.set(Math.min(1, (barWidth - 12) / Math.max(1, count.width)));
  }

  const nextRank = data.level < station.maxLevel ? bonuses[data.level] : undefined;
  const effects = cardEffects.filter(([key]) => nextRank ? Number(nextRank[key] ?? 1) !== 1
    : bonuses.slice(0, data.level).some(rank => Number(rank[key] ?? 1) !== 1));
  let y = padY + header + sectionGap;
  const spoken = effects.map(([key, name, icon]) => {
    const preview = cardMultiplierPreview(bonuses, data.level, key);
    const next = nextRank && preview.next;
    const caption = t(name);
    const line = row.addChild(new Container());
    line.alpha = data.locked ? .6 : 1;
    const fill = line.addChild(new Graphics());
    const values: (Sprite | GameLabel)[] = [kit.label(line, preview.current, 0, 0, 15, ink, 'black')];
    const arrows: Sprite[] = [];
    if (next) {
      const arrow = kit.icon(line, 'arrow-right', 0, 0, 12, managerNext);
      arrows.push(arrow);
      values.push(arrow, kit.label(line, next, 0, 0, 15, managerNext, 'black'));
    }
    const valuesWidth = values.reduce((sum, part) => sum + part.width, bonusInnerGap * (values.length - 1));
    const labelX = padX + bonusPad + bonusIcon + bonusInnerGap;
    const label = kit.label(line, '', x(labelX), 0, 13, ink, true, anchor);
    const labelHeight = wrapLines(label, caption, width - padX - bonusEnd - valuesWidth - bonusInnerGap - labelX, bonusLine);
    const height = Math.max(bonusHeight, labelHeight + 4);
    const centre = y + height / 2;
    fill.roundRect(padX, y, width - 2 * padX, height, bonusRadius).fill(bonusFill);
    label.y = centre;
    kit.icon(line, icon, x(padX + bonusPad + bonusIcon / 2), centre, bonusIcon, 0xffffff);
    placeAtEnd(values, width - padX - bonusEnd, centre, bonusInnerGap, arrows);
    y += height + bonusGap;
    return next ? [caption, preview.current, '→', next].join(' ') : [caption, preview.current].join(' ');
  });
  const height = (effects.length ? y - bonusGap : padY + header) + padY;
  surface.roundRect(0, 0, width, height, 12).fill(card);
  shadow.height = height + 2 * shadowPad;
  // Figma's 24-unit marker overlaps the card's top end corner by 20 units.
  if (data.canUpgrade) kit.icon(row, 'upgrade-marker', x(width - 20 + markerBody / 2), -4 + markerBody / 2 + markerDrop, markerArt, 0xffffff);
  return { height, spoken };
}
