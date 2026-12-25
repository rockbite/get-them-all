import { type Container, Graphics } from 'pixi.js';
import { inlineX, rightToLeft } from '../localization/direction';
import type { GameLabel } from './GameLabel';
import type { HudInput } from './HudInput';
import { type HudKit, ink, muted, placeInline, shortOnDark } from './HudKit';
import { sparkle } from './boxes/OfferDetail';

// Figma "Ad tickets offer" (20:2749), in units of the card's visible body: an orange pill tag centred on the top
// edge, art at the start, a large title over a detail line, and a green button at the end.
export const offerBodyHeight = 71;
const tagColor = 0xff9041, tagHeight = 22;
const artX = 39, artY = 38, textX = 80, titleY = 29.5, detailY = 50;
export const offerButtonSize = {width: 102, height: 38} as const;
const { width: buttonWidth, height: buttonFace } = offerButtonSize;
const buttonTop = 18, buttonEnd = 12;
// The panel art draws five units of shadow outside the body.
const margin = 5;

export interface OfferCardContent {
  tag: string;
  art: string;
  artSize?: number;
  badge?: string;
  /** Figma's three sparkles around the art, as on the ad ticket. */
  sparkles?: boolean;
  title: string;
  detail: string;
  /** A status line inside the card, below the button. */
  note?: string;
  button: {
    key: string;
    caption: string;
    icon?: string;
    /** The player lacks the price: the caption turns red and the button stays live. */
    short?: boolean;
    disabled?: boolean;
    label: string;
    activate: (x: number, y: number) => void;
  };
}

function fit(label: GameLabel, room: number) {
  if (label.width > room) label.scale.set(room / label.width);
  return label;
}

/**
 * Draws the card from the panel's outer edge at (x, y), the same convention as the dialog panels, and returns the
 * panel's outer bottom. `inputX` is that outer edge in the input root, which may differ from the face's.
 */
export function drawOfferCard(kit: HudKit, parent: Container, input: HudInput, x: number, inputX: number, y: number,
  width: number, content: OfferCardContent) {
  const left = x + margin, top = y + margin, body = width - 2 * margin;
  const height = offerBodyHeight + (content.note ? 22 : 0);
  kit.panel(parent, 'panel', x, y, width, height + 2 * margin);

  // The tag grows with longer translations before its text shrinks.
  const pill = parent.addChild(new Graphics());
  const tag = kit.label(parent, content.tag, left + body / 2, top, 14, 0xffffff, false, .5);
  const pillWidth = Math.min(body - 24, Math.max(110, tag.width + 16));
  fit(tag, pillWidth - 12);
  pill.roundRect(left + (body - pillWidth) / 2, top - tagHeight / 2, pillWidth, tagHeight, tagHeight / 2).fill(tagColor);

  const artSize = content.artSize ?? 64;
  kit.icon(parent, content.art, left + inlineX(body, artX), top + artY, artSize, 0xffffff);
  if (content.sparkles) for (const [dx, dy, size] of [[15.5, -20.5, 15], [13, 8, 10], [-27, -13, 10]] as const) {
    sparkle(kit, parent, left + inlineX(body, artX + dx), top + artY + dy, size);
  }
  if (content.badge) kit.icon(parent, content.badge, left + inlineX(body, artX - artSize * .3), top + artY + artSize * .3, 22, 0xffffff);

  const anchor = rightToLeft() ? 1 : 0, textStart = left + inlineX(body, textX);
  const room = body - textX - buttonWidth - buttonEnd - 4;
  const title = fit(kit.label(parent, content.title, textStart, top + titleY, 22, ink, 'black', anchor), room);
  const detail = kit.label(parent, content.detail.replace(/\n/g, ' '), textStart, top + detailY, 14, ink, true, anchor);
  // A long detail wraps onto a second line rather than shrinking below reading size; the title moves up for it.
  if (detail.width > room / .85) {
    detail.style.fontSize = 13;
    detail.style.lineHeight = 14;
    detail.style.wordWrap = true;
    detail.style.wordWrapWidth = room;
    detail.style.breakWords = true;
    detail.style.align = rightToLeft() ? 'right' : 'left';
    title.y = top + 19;
    detail.y = top + 48;
    detail.scale.set(Math.min(1, 30 / Math.max(1, detail.height)));
  } else fit(detail, room);

  const { button } = content;
  const buttonX = inlineX(body, body - buttonEnd - buttonWidth, buttonWidth);
  const clay = kit.dialogButton(parent, 'buy', left + buttonX, top + buttonTop, buttonWidth, buttonFace, !!button.disabled);
  const caption = kit.label(clay.face, button.caption, 0, 0, 18, button.short ? shortOnDark : clay.color, true);
  const icon = button.icon && kit.icon(clay.face, button.icon, 0, 0, 20, 0xffffff);
  fit(caption, buttonWidth - 14 - (icon ? 22 : 0));
  const cx = left + buttonX + buttonWidth / 2, cy = top + buttonTop + buttonFace / 2;
  placeInline(icon ? [icon, caption] : [caption], cx, cy, 2, .5);
  input.set(button.key, { x: inputX + margin + buttonX, y: top + buttonTop, width: buttonWidth, height: buttonFace + 4 }, {
    label: button.label, disabled: button.disabled, press: clay.press, activate: () => button.activate(cx, cy),
  });
  if (content.note) fit(kit.label(parent, content.note, left + body / 2, top + offerBodyHeight + 6, 13, muted, false, .5), body - 18);
  return y + height + 2 * margin;
}
