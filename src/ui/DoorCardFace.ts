import { t, type Message } from '../localization';
import { rightToLeft } from '../localization/direction';
import type { BigNumber } from '../game-data/BigNumber';
import type { GameMarkerManager } from '../game-markers/GameMarkerManager';
import type { StatLine } from '../game/UpgradeCatalog';
import type { DockPopout } from './DockPopout';
import { type HudKit, ink, muted, orange, placeInline } from './HudKit';
import {
  cardInset, cardWellTint, cardWidth, flatChip, levelHeading, nameLine, popoutFoot, priceButton, priceHeight, type CardPurchase,
} from './UpgradeCardControls';

// Figma "Door upgrade card · All states" (624:8892), in panel units: the panel's body starts 5 units in.
const center = cardWidth / 2, inner = cardWidth - 2 * cardInset;
const partY = 53.5, descriptionY = 79;
const rowStep = 58, pillHeight = 30, pillWidth = 186;

export interface DoorCardOptions {
  title: string;
  part: string;
  /** Campaign doors show "Level 3 / 9"; event doors only the level, and their part's description. */
  cap?: number;
  description?: string;
  rows: number;
  markers?: GameMarkerManager;
  marker: string;
  key: string;
  buy: CardPurchase;
  maxLabel?: Message;
}

/**
 * The door part's card: the level, the part's icon and name, a light tan well with each stat's name over a flat cream pill
 * holding its value, an arrow and the next value in orange, then the ring-price button.
 */
export function doorCardFace(kit: HudKit, popout: DockPopout, options: DoorCardOptions) {
  const { title, part, cap, description, rows, buy } = options;
  const panel = popout.content;
  const wellY = description ? 96 : 78;
  const wellHeight = 8 + rows * rowStep;
  const buttonY = wellY + wellHeight + 8;
  popout.frame(title, cardWidth, buttonY + priceHeight + popoutFoot);
  const setLevel = levelHeading(kit, popout, cap);
  nameLine(kit, popout, kit.icon(panel, 'door-' + part, 0, partY, 29, 0xffffff), title, partY);
  if (description) {
    const note = kit.label(panel, description, center, descriptionY, 12, muted, true, .5);
    if (note.width > inner) note.scale.set(inner / note.width);
  }
  kit.panel(panel, 'well', cardInset, wellY, inner, wellHeight).tint = cardWellTint;

  const stats = Array.from({ length: rows }, (_, index) => {
    const top = wellY + index * rowStep;
    const caption = kit.label(panel, '', center, top + 15, 12, muted, 'black', .5);
    flatChip(panel, center - pillWidth / 2, top + 28, pillWidth, pillHeight);
    const mid = top + 28 + pillHeight / 2;
    const current = kit.label(panel, '', 0, mid, 18, ink, 'black');
    const arrow = kit.icon(panel, 'arrow-right', 0, mid, 16, orange);
    const next = kit.label(panel, '', 0, mid, 18, orange, 'black');
    return (stat: StatLine, hasNext: boolean) => {
      caption.text = stat.name;
      caption.scale.set(Math.min(1, (inner - 12) / Math.max(1, caption.getLocalBounds().width)));
      current.text = stat.value;
      next.text = stat.next;
      arrow.visible = next.visible = hasNext && stat.value !== stat.next;
      current.scale.set(1);
      next.scale.set(1);
      const room = pillWidth - 24 - (next.visible ? arrow.width + 16 : 0);
      const width = current.width + (next.visible ? next.width : 0);
      if (width > room) {
        current.scale.set(room / width);
        next.scale.set(room / width);
      }
      placeInline(next.visible ? [current, arrow, next] : [current], center, mid, 8, .5);
      arrow.scale.x = Math.abs(arrow.scale.x) * (rightToLeft() ? -1 : 1);
      if (rightToLeft()) arrow.x += arrow.width;
    };
  });

  const setPrice = priceButton(kit, popout, options.markers, options.marker, options.key, title, buttonY, buy, options.maxLabel);
  return {
    buttonY,
    refresh(level: number, values: readonly StatLine[], price: BigNumber | undefined, ready: boolean) {
      setLevel(level);
      values.forEach((row, i) => stats[i]?.(row, !!price));
      setPrice(price, ready);
      const summary = values.map(row => price && row.value !== row.next
        ? t('{name} {value} to {next}', { name: row.name, value: row.value, next: row.next })
        : t('{name} {value}', { name: row.name, value: row.value })).join(', ');
      return summary;
    },
  };
}
