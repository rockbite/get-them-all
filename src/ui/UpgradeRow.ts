import { inlineX, rightToLeft } from '../localization/direction';
import { Container } from 'pixi.js';
import type { HudInput } from './HudInput';
import { HudKit, ink, muted, shortOnDark, placeInline } from './HudKit';

export const upgradeRowButtonSize = {width: 83, height: 44} as const;

interface UpgradeRowContent {
  key: string;
  icon: string;
  badge?: string;
  title: string;
  description: string;
  button: {
    caption: string;
    icon?: string;
    iconSize?: number;
    accessibleLabel: string;
    affordable: boolean;
    focus?(): void;
    activate(x: number, y: number): void;
  };
}

/** Row art and its hit area share the dialog's coordinate system. */
export function drawUpgradeRow(kit: HudKit, parent: Container, input: HudInput, x: number, y: number, row: UpgradeRowContent) {
  const face = parent.addChild(new Container());
  face.position.set(x, y);
  // A raised cream card; the panel art adds five units of shadow around it.
  const plate = kit.panel(face, 'panel', -5, -5, 328, 68);
  // The sprites include optical padding within a common square.
  const art = kit.icon(face, row.icon, inlineX(318, 26), row.badge ? 26 : 29, 38, 0xffffff);
  const badge = row.badge && kit.icon(face, row.badge, inlineX(318, 38), 39, 15, 0xffffff);
  const title = kit.label(face, row.title, inlineX(318, 50), 21, 15, ink, true, rightToLeft() ? 1 : 0);
  const detail = kit.label(face, row.description, inlineX(318, 50), 39, 12, muted, false, rightToLeft() ? 1 : 0);
  if (rightToLeft()) title.style.align = detail.style.align = 'right';
  const textWidth = 169;
  if (title.width > textWidth * 1.25) {
    title.style.fontSize = 13;
    title.style.wordWrap = true;
    title.style.wordWrapWidth = textWidth;
    title.style.breakWords = true;
  } else if (title.width > textWidth) title.scale.set(textWidth / title.width);
  if (detail.width > textWidth || row.description.includes('\n')) {
    detail.style.wordWrap = true;
    detail.style.wordWrapWidth = textWidth;
    detail.style.breakWords = true;
  }

  // Allow another line before squeezing translated stat descriptions below their reading size.
  const rowHeight = Math.max(58, Math.ceil(title.height + detail.height + 12));
  plate.height = rowHeight + 10;
  if (rowHeight > 58 || title.style.wordWrap || detail.style.wordWrap) {
    const copyTop = (rowHeight - title.height - detail.height - 2) / 2;
    title.y = copyTop + title.height / 2;
    detail.y = copyTop + title.height + 2 + detail.height / 2;
  }
  const extra = (rowHeight - 58) / 2;
  art.y += extra;
  if (badge) badge.y += extra;
  const button = row.button;
  const { width, height } = upgradeRowButtonSize;
  const left = inlineX(318, 228, width), top = 7 + extra;
  const cx = left + width / 2, cy = top + height / 2;
  const action = kit.clay(face, 'green', left, top, width, height);
  const color = button.affordable ? ink : shortOnDark;
  const label = kit.label(face, button.caption, cx, cy - 2, 16, color, true, .5);
  if (button.icon) {
    const icon = kit.icon(face, button.icon, 0, 0, button.iconSize ?? 15, 0xffffff);
    placeInline([icon, label], cx, cy - 2, 4, .5);
  }

  input.set(row.key, { x: x + left, y: y + top, width, height }, {
    label: button.accessibleLabel, focus: button.focus,
    press: down => { action.tint = down ? 0xe4e0dc : 0xffffff; },
    activate: () => button.activate(x + cx, y + cy),
  });
  return { face, height: rowHeight };
}
