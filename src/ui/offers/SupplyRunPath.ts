import { Container, Graphics } from 'pixi.js';
import type { SupplyStep } from '../../game/offers/SupplyRunData';
import { t } from '../../localization';
import { ShopScroll } from '../boxes/ShopScroll';
import { drawWash, shopGlow } from '../boxes/ShopTile';
import { sparkle } from '../boxes/OfferDetail';
import type { HudInput } from '../HudInput';
import { HudKit, ink, muted, placeInline } from '../HudKit';

/**
 * Figma "Special Delivery · Polish v2" (782:90956): two columns of 138 by 132 cards snaking down the dusk well,
 * 15 units in from its sides and 39 below its top, so the countdown pill sits above the first row.
 */
export const pathWidth = 330, pathTop = 39;
const cardWidth = 138, cardHeight = 132, gap = 22, column = 15, bottomPad = 15;
const pitch = cardHeight + gap;
const claimBeat = .14, slideTime = .32;
const rowsHeight = (count: number) => Math.ceil(count / 2) * pitch - gap;
const contentHeight = (count: number) => pathTop + rowsHeight(count) + bottomPad;

/** Figma's step tones: the card's top and bottom fill and its glow, by reward. The current step is gold. */
const tones = {
  current: { top: 0xfff5de, bottom: 0xffe2a0, glow: 0xffc53d },
  cash: { top: 0xecf8e2, bottom: 0xd9f1c8, glow: 0x8fe06e },
  gems: { top: 0xf3eaff, bottom: 0xe6d8ff, glow: 0xb79cff },
  box: { top: 0xe6f2ff, bottom: 0xd3e8ff, glow: 0x7db8ff },
} as const;

// Figma's rings and sparkles above the first row: x, y, size, opacity and angle in the well.
const rings = [[30.5, 14, 22, .75, -20], [56.5, 34, 13, .5, 10], [298.5, 30, 14, .55, 15]] as const;
const sparkles = [[85, 22, 8, .6], [281, 24, 7, .5], [23, 56, 6, .4]] as const;

export interface SupplyCard {
  id: string; claim: SupplyStep['claim']; tone: Exclude<keyof typeof tones, 'current'>; icon: string; label: string; action: string;
}

/**
 * Figma "Path arrow": a 28 by 16 triangle on a darker base two units lower, pointing `angle` radians from the right.
 * The arrow leaving the current step is orange on red; the rest are cream on tan.
 */
function pathArrow(parent: Container, x: number, y: number, angle: number, active: boolean) {
  const arrow = parent.addChild(new Graphics({ label: 'path-arrow' }));
  arrow.position.set(x, y);
  const cos = Math.cos(angle), sin = Math.sin(angle);
  const shape = (dy: number) => ([[-8, -14], [8, 0], [-8, 14]] as const)
    .map(([px, py]) => ({ x: px * cos - py * sin, y: px * sin + py * cos + dy }));
  arrow.roundShape(shape(2), 2).fill(active ? 0xb13333 : 0xb58c74);
  arrow.roundShape(shape(0), 2).fill(active ? 0xfe9a0d : 0xfff1df);
  return arrow;
}

export class SupplyRunPath {
  readonly scroll;
  private readonly slots: { card: Container; x: number; y: number }[] = [];
  private readonly links: Container[] = [];
  private readonly reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  private elapsed?: number;
  private readonly claimed;
  readonly rewardIcon;

  /** The well's height: two and a third rows at most, so a longer path shows that it scrolls. */
  static height(count: number) { return Math.min(378, contentHeight(count)); }
  static scrolls(count: number) { return contentHeight(count) > SupplyRunPath.height(count); }

  constructor(kit: HudKit, cards: readonly SupplyCard[], face: Container, input: HudInput, disabled: boolean, claim: () => void) {
    const scroll = this.scroll = new ShopScroll(contentHeight(cards.length), false, undefined, pathWidth);
    face.addChild(scroll.root);
    for (const [x, y, size, alpha, angle] of rings) {
      const ring = kit.icon(scroll.content, 'ring', x, y, size, 0xffffff);
      ring.alpha = alpha; ring.angle = angle;
    }
    for (const [x, y, size, alpha] of sparkles) {
      const glint = scroll.content.addChild(new Container());
      glint.alpha = alpha;
      sparkle(kit, glint, x, y, size);
    }
    for (const [index, item] of cards.entries()) {
      const row = Math.floor(index / 2), backward = row % 2 === 1;
      const right = backward ? index % 2 === 0 : index % 2 === 1;
      const x = right ? pathWidth - column - cardWidth : column, y = pathTop + row * pitch;
      const card = scroll.content.addChild(new Container({ label: 'supply-card-' + item.id }));
      card.position.set(x, y);
      this.slots.push({ card, x, y });
      const current = index === 0, tone = tones[current ? 'current' : item.tone];
      const back = card.addChild(new Graphics());
      // The current step's gold halo, then the panel art's soft drop shadow under the tinted surface.
      if (current) for (const [grow, alpha] of [[9, .1], [6, .18], [3, .3]]) {
        back.roundRect(-grow, -grow, cardWidth + grow * 2, cardHeight + grow * 2, 12 + grow).fill({ color: 0xffc84a, alpha });
      }
      kit.panel(card, 'panel', -5, -5, cardWidth + 10, cardHeight + 10);
      const surface = card.addChild(drawWash(new Graphics(), 0, 0, cardWidth, cardHeight, 12, tone.top, tone.bottom));
      if (current) surface.roundRect(1.25, 1.25, cardWidth - 2.5, cardHeight - 2.5, 10.75).stroke({ color: 0xffb547, width: 2.5 });
      // Figma's FX/Glow: white at the centre, fading through the step's tone.
      shopGlow(card, kit, cardWidth / 2, 36, tone.glow, 84, current ? .45 : .3);
      shopGlow(card, kit, cardWidth / 2, 36, 0xffffff, 44, .85);
      const icon = kit.icon(card, item.icon, cardWidth / 2, 37, item.tone === 'box' ? 62 : 54, 0xffffff);
      const reward = kit.label(card, item.label, cardWidth / 2, 75, 16, ink, 'black', .5);
      reward.scale.set(Math.min(1, (cardWidth - 18) / Math.max(1, reward.width)));
      // The reskin's claim colours: free and paid steps are green clay, videos yellow; later steps are gray.
      const kind = item.claim === 'ad' ? 'video' : 'buy';
      const gray = !current || disabled;
      const bounds = { x: 10, y: 86, width: cardWidth - 20, height: 42 };
      const button = kit.dialogButton(card, kind, bounds.x, bounds.y, bounds.width, bounds.height, gray);
      const label = kit.label(button.face, item.action, cardWidth / 2, 106, 15, gray ? muted : button.color, true, .5);
      const video = item.claim === 'ad' ? kit.icon(button.face, 'rewarded-video', 0, 106, 18, 0xffffff) : undefined;
      const fitAction = () => {
        label.scale.set(1);
        label.scale.set(Math.min(1, (bounds.width - 16 - (video ? 22 : 0)) / Math.max(1, label.getLocalBounds().width)));
        if (video) placeInline([video, label], cardWidth / 2, 106, 4, .5);
      };
      fitAction();
      if (video && gray) video.alpha = .6;
      if (current) {
        this.rewardIcon = icon;
        sparkle(kit, card, 119, 17, 14);
        sparkle(kit, card, 20.5, 44.5, 9);
        const claimMarker = item.claim !== 'iap' && !disabled
          ? kit.icon(button.face, 'upgrade-marker', bounds.x + bounds.width - 8, bounds.y + 6, 18, 0xffffff) : undefined;
        if (claimMarker) claimMarker.eventMode = 'none';
        this.claimed = () => {
          claimMarker?.destroy();
          video?.destroy();
          label.text = t('Claimed');
          label.x = cardWidth / 2;
          label.anchor.set(.5, .5);
          label.scale.set(Math.min(1, (bounds.width - 16) / Math.max(1, label.getLocalBounds().width)));
          kit.icon(card, 'check', cardWidth - 17, 17, 20, 0x387535);
        };
        card.addChild(input.root);
        input.set('supply-run-action', bounds, { label: item.action, disabled, press: button.press, activate: claim,
          focus: () => scroll.reveal(0, pathTop + cardHeight) });
      } else kit.icon(card, 'lock', cardWidth - 17, 17, 18, ink).alpha = .75;
      if (index === cards.length - 1) continue;
      const down = index % 2 === 1;
      this.links.push(pathArrow(scroll.content, down ? x + cardWidth / 2 : pathWidth / 2,
        down ? y + cardHeight + gap / 2 : y + cardHeight / 2, down ? Math.PI / 2 : backward ? Math.PI : 0, current));
    }
  }

  /** Move the existing cards into their predecessors' slots before binding the next claim. */
  advance(dt: number) {
    if (this.reduced.matches) return true;
    if (this.elapsed === undefined) {
      this.elapsed = 0;
      this.claimed?.();
      this.scroll.stop();
      this.scroll.root.eventMode = 'none';
    }
    this.elapsed += dt;
    const progress = Math.max(0, Math.min(1, (this.elapsed - claimBeat) / slideTime));
    const eased = progress * progress * (3 - 2 * progress);
    const first = this.slots[0];
    first.card.alpha = 1 - Math.min(1, 2 * progress);
    first.card.scale.set(1 - .15 * eased);
    first.card.position.set(first.x + cardWidth * .075 * eased, first.y + cardHeight * .075 * eased);
    for (let i = 1; i < this.slots.length; i++) {
      const slot = this.slots[i], previous = this.slots[i - 1];
      slot.card.position.set(slot.x + (previous.x - slot.x) * eased, slot.y + (previous.y - slot.y) * eased);
    }
    for (const arrow of this.links) arrow.alpha = first.card.alpha;
    return progress === 1;
  }
}
