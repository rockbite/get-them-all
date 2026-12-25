import { inlineX, rightToLeft } from '../../localization/direction';
import { twoLines as splitLines } from '../twoLines';
import { currentLocale, t } from '../../localization';
import { Container, Sprite, type Texture } from 'pixi.js';
import type { ManagerRarity } from '../../game/managers/ManagerEconomy';
import { HudKit, ink, itemTintOnPanel, muted } from '../HudKit';
import { managerCollectionCardTexture, type CollectionCardState } from './ManagerDialogCards';
import { managerAssignment, type ManagerBadge } from './ManagerBadge';

/** Figma Card/Manager (15:205): a 112 × 134 card. Event rosters add a two-line ability caption underneath. */
export const cardWidth = 112, cardHeight = 134;
export const cardColumnStep = 124, cardRowStep = 163, captionedRowStep = 168;
// Figma's count on an unaffordable card. The surface, chip, bar and shadow come from the exported card art.
const countShort = 0xb13333;

interface CardProgress {
  level: number; cards: number; requiredCards?: number; canUpgrade: boolean; locked: boolean;
}

export function inventoryTile(kit: HudKit, tile: Container, data: CardProgress & {
  name: string; rarity: ManagerRarity; texture?: Texture;
  /** The level chip's icon: the station the manager works at, or its scope. */
  stationIcon: string | { icon: string; tint: number };
  /** Shown under the card, as in Figma's event roster. */
  badge?: ManagerBadge;
  eventExclusive?: boolean;
  /**
   * A box reward: the count bar shows what was received instead of progress, and the chip shows the station alone
   * while the manager is not yet owned (level 0).
   */
  reward?: string;
}) {
  const card = tile.addChild(new Container({ label: 'Manager card' }));
  const surface = card.addChild(new Sprite());
  // The art is symmetric apart from the level chip, which follows the reading direction.
  surface.scale.set(rightToLeft() ? -.5 : .5, .5);
  surface.position.set(rightToLeft() ? cardWidth + 5 : -5, -3);

  const photo = data.texture && card.addChild(new Sprite(data.texture));
  if (photo) {
    photo.anchor.set(.5);
    photo.width = photo.height = 68;
  }
  const level = kit.label(card, '', inlineX(cardWidth, 20), 12.5, 11, ink, true, .5);
  const chipIcon = typeof data.stationIcon === 'string'
    ? { icon: data.stationIcon, tint: itemTintOnPanel(data.stationIcon) } : data.stationIcon;
  const station = kit.icon(card, chipIcon.icon, inlineX(cardWidth, 19), 29, 20, chipIcon.tint);
  const name = kit.label(card, data.name, 56, 103.6, 15, ink, true, .5);
  const twoLines = name.width > cardWidth * 15 / 12;
  if (twoLines) {
    name.style.fontSize = 12;
    name.style.align = 'center';
    name.style.lineHeight = 12;
    // Balanced at a word boundary: greedy wrapping left long names on three lines.
    name.text = splitLines(data.name);
  }
  name.scale.set(Math.min(1, 106 / Math.max(1, name.width), (twoLines ? 24 : 17.25) / Math.max(1, name.height)));
  const count = kit.label(card, '', 56, 121.5, 11, ink, true, .5);
  const status = kit.label(card, t('Locked'), 56, 121, 12, muted, false, .5);
  status.scale.set(Math.min(1, 106 / Math.max(1, status.width)));
  const marker = kit.icon(card, 'upgrade-marker', inlineX(cardWidth, 100), 13, 16, 0xffffff);

  if (data.badge) {
    // Figma: Asap Bold 12 in the muted ink, centred under the card in at most two lines of 110.
    const caption = kit.label(tile, '', 56, cardHeight + 1, 12, muted, false, .5);
    caption.anchor.y = 0;
    caption.style.align = 'center';
    caption.style.lineHeight = 13.8;
    caption.text = managerAssignment(data.badge);
    if (caption.width > 110) {
      caption.text = data.badge.effects?.length
        ? data.badge.title + ' ·\n' + data.badge.effects.join(' · ') : splitLines(caption.text);
    }
    caption.scale.set(Math.min(1, 110 / Math.max(1, caption.width), 28 / Math.max(1, caption.height)));
  }

  let previous: CardProgress | undefined;
  function refresh(next: CardProgress) {
    marker.visible = !next.locked && next.canUpgrade;
    if (previous && previous.level === next.level && previous.cards === next.cards && previous.canUpgrade === next.canUpgrade &&
        previous.requiredCards === next.requiredCards && previous.locked === next.locked) return;
    const max = next.requiredCards === undefined;
    const state: CollectionCardState = next.locked ? 'locked' : next.canUpgrade && !max ? 'ready' : 'progress';
    surface.texture = managerCollectionCardTexture(data.rarity, state);
    if (photo) {
      photo.alpha = next.locked ? .45 : 1;
      // Figma places the 68 × 90 portrait one unit lower and to the right on a ready card.
      photo.position.set(inlineX(cardWidth, state === 'ready' ? 57 : 56), state === 'locked' ? 49 : state === 'ready' ? 67 : 65);
    }
    level.visible = !next.locked && (data.reward === undefined || next.level > 0);
    if (level.visible) {
      level.text = t('Lv. {level}', { level: next.level });
      level.scale.set(Math.min(1, 30 / Math.max(1, level.getLocalBounds().width)));
    }
    // A locked card keeps a shorter, faded chip with the station icon alone.
    station.y = next.locked ? 20 : level.visible ? 29 : 22.5;
    station.alpha = next.locked ? .6 : 1;
    // Two units above Figma's box, to leave a gap over the count bar.
    name.y = next.locked ? 102.6 : 103.6;
    status.visible = next.locked;
    count.visible = !next.locked;
    // At the maximum level the card keeps its rarity and count bar, with MAX in place of the count.
    count.text = data.reward !== undefined ? data.reward : max ? t('Max').toLocaleUpperCase(currentLocale())
      : data.eventExclusive ? t('Event') : next.cards + ' / ' + next.requiredCards;
    count.tint = state === 'progress' && !max && !data.eventExclusive && data.reward === undefined ? countShort : ink;
    count.scale.set(Math.min(1, 88 / Math.max(1, count.getLocalBounds().width)));
    // Figma fades a locked card as one layer. Caching it keeps overlapping art from showing through.
    card.alpha = next.locked ? .7 : 1;
    if (!next.locked) card.cacheAsTexture(false);
    else if (card.isCachedAsTexture) card.updateCacheTexture();
    else card.cacheAsTexture({ resolution: 2 });
    previous = next;
  }
  refresh(data);
  return refresh;
}
