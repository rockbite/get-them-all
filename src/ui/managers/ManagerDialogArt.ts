import { Container, NineSliceSprite, Sprite } from 'pixi.js';
import { inlineX, rightToLeft } from '../../localization/direction';
import { managerDialogCardTexture, managerDialogStatTexture } from './ManagerDialogCards';
import type { ManagerRarity } from '../../game/managers/ManagerEconomy';
import type { GameLabel } from '../GameLabel';
import { HudKit, ink, muted, placeInline, shortOnLight } from '../HudKit';
import { twoLines, wrapToFit } from '../twoLines';

export const managerDialogWidth = 330;
export const managerNext = 0xff580d;
const inset = 8;
const currentColumn = 209, nextColumn = 279;
const comparisonWidth = 54;
// A stat plate's body is 43 tall at its base size. Copy that needs more room grows it, keeping this inner margin.
const statHeight = 43, statMargin = 6.5, hintGap = 1.2;

export function managerPanel(kit: HudKit, parent: Container, height: number, title: string) {
  const panel = kit.panel(parent, 'panel', -5, -5, managerDialogWidth + 10, height + 10);
  const heading = kit.label(parent, title, 165, 27, 21, ink, 'black', .5);
  heading.scale.set(Math.min(1, 220 / Math.max(1, heading.width)));
  return { resize: (next: number) => { panel.height = next + 10; } };
}

export function managerPortraitPlate(parent: Container, rarity: ManagerRarity) {
  const x = inlineX(managerDialogWidth, inset, 94);
  const plate = parent.addChild(new Sprite(managerDialogCardTexture(rarity)));
  plate.position.set(x - 5, 52);
  plate.width = 104;
  plate.height = 114;
  return x + 47;
}

export function managerWell(kit: HudKit, parent: Container, y: number, height: number, purchase = false) {
  const color = purchase ? 0xe8ddd0 : 0xf0e6d9;
  const well = kit.panel(parent, { radius: 10, color }, inset, y, 312, height);
  return { resize: (next: number) => { well.clear().roundRect(0, 0, 312, next, 10).fill(color); } };
}

export function managerLevel(kit: HudKit, parent: Container, y: number, current: string, next?: string,
  nextColor = managerNext) {
  columnLabel(kit, parent, current, next === undefined ? nextColumn : currentColumn, y, 15, ink, true, 68);
  if (next !== undefined) columnLabel(kit, parent, next, nextColumn, y, 15, nextColor, true, 68);
}

function columnLabel(kit: HudKit, parent: Container, text: string, x: number, y: number,
  size: number, color: number, weight: true | 'black', room: number) {
  const label = kit.label(parent, text, inlineX(managerDialogWidth, x), y, size, color, weight, .5);
  label.scale.set(Math.min(1, room / Math.max(1, label.width)));
  return label;
}

/** The plate is one flat colour inside rounded, shadowed edges, so its middle stretches without distorting them. */
export function managerStatPlate(parent: Container, x: number, y: number, compact = false) {
  const plate = parent.addChild(new NineSliceSprite({ texture: managerDialogStatTexture(compact),
    leftWidth: 40, topHeight: 40, rightWidth: 40, bottomHeight: 40 }));
  plate.scale.set(.5);
  plate.position.set(x - 5, y - 4);
  plate.width = (compact ? 204 : 310) * 2;
  plate.height = (statHeight + 10) * 2;
  return plate;
}

/**
 * A stat row whose base centre is `y`. Its copy wraps at the room left of the values and the plate grows to fit it,
 * with the icon, values and arrow centred on the taller plate. Returns how much taller than the base row it grew.
 */
export function managerStat(kit: HudKit, parent: Container, y: number, icon: string, name: string,
  current: string, next?: string, hint?: string, currentInComparison = false, reservedEnd = 0) {
  const leading = rightToLeft() ? 1 : 0;
  const top = y - statHeight / 2;
  const plate = managerStatPlate(parent, 14, top);
  const centred: Container[] = [kit.icon(parent, icon, inlineX(managerDialogWidth, 36), y, 32, 0xffffff)];
  const compare = next !== undefined || currentInComparison;
  const valueX = compare ? currentColumn : nextColumn;
  const value = current && columnLabel(kit, parent, current, valueX, y, 14, ink, 'black', comparisonWidth);
  if (value) centred.push(value);
  // `reservedEnd` keeps room at the end of the plate for a value the caller draws, such as a countdown.
  let textEnd = value ? valueX - value.width / 2 - 8 : reservedEnd ? 302 - reservedEnd - 8 : 292;
  if (next !== undefined) {
    const arrowX = (currentColumn + nextColumn) / 2;
    const arrow = kit.icon(parent, 'arrow-right', inlineX(managerDialogWidth, arrowX), y, 11, managerNext);
    if (leading) arrow.scale.x *= -1;
    centred.push(arrow, columnLabel(kit, parent, next, nextColumn, y, 14, managerNext, 'black', comparisonWidth));
    textEnd = Math.min(textEnd, arrowX - arrow.width / 2 - 8);
  }
  const room = textEnd - 59;
  const copy = [wrapStatCopy(kit.label(parent, '', inlineX(managerDialogWidth, 59), top, 13, ink, true, leading), name, room)];
  if (hint) copy.push(wrapStatCopy(kit.label(parent, '', inlineX(managerDialogWidth, 59), top, 11, muted, true, leading), hint, room));
  const block = copy.reduce((sum, label) => sum + label.height, (copy.length - 1) * hintGap);
  const height = Math.max(statHeight, Math.ceil(block + statMargin * 2));
  const centre = top + height / 2;
  plate.height = (height + 10) * 2;
  for (const item of centred) item.y = centre;
  let lineTop = centre - block / 2;
  for (const label of copy) {
    label.y = lineTop;
    lineTop += label.height + hintGap;
  }
  // A row that keeps its base height keeps the approved centres: the name 7 above the hint's 8 below.
  if (hint && height === statHeight) {
    copy[0].y = centre - 7 - copy[0].height / 2;
    copy[1].y = centre + 8 - copy[1].height / 2;
  }
  return height - statHeight;
}

/** Copy that fits on two lines keeps the balanced break; longer copy wraps line by line at the same size. */
function wrapStatCopy(label: GameLabel, message: string, width: number) {
  label.anchor.y = 0;
  label.style.align = rightToLeft() ? 'right' : 'left';
  label.text = message;
  if (label.width <= width) return label;
  label.text = twoLines(message);
  if (label.width <= width) return label;
  label.style.wordWrap = true;
  label.style.wordWrapWidth = width;
  label.text = '';
  label.text = message;
  return label;
}

export function fitManagerCopy(label: GameLabel, message: string, width: number) {
  wrapToFit(label, message, width);
  label.scale.set(Math.min(1, width / Math.max(1, label.width)));
}

interface Cost {
  icon: string;
  value: string;
  short: boolean;
}

export function managerPurchase(kit: HudKit, parent: Container, top: number, label: string, costs: readonly Cost[]) {
  managerWell(kit, parent, top, 79, true);
  const line = parent.addChild(new Container());
  const chips = costs.map(cost => {
    const icon = kit.icon(line, cost.icon, 0, 0, 18, 0xffffff);
    const amount = kit.label(line, cost.value, 0, 0, 14, cost.short ? shortOnLight : ink, 'black');
    return { icon, amount, width: icon.width + 3 + amount.width };
  });
  if (rightToLeft()) chips.reverse();
  const width = chips.reduce((sum, chip) => sum + chip.width, 18 * (chips.length - 1));
  line.position.set(165, top + 15);
  line.scale.set(Math.min(1, 278 / Math.max(1, width)));
  let x = -width / 2;
  for (const chip of chips) {
    placeInline([chip.icon, chip.amount], x, 0, 3, 0);
    x += chip.width + 18;
  }
  return {
    ...kit.finishButton(parent, label, 41, top + 28, 246, 44, 18),
    bounds: { x: 41, y: top + 28, width: 246, height: 44 },
  };
}
