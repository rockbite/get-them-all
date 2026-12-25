import { Container, Graphics, type NineSliceSprite } from 'pixi.js';
import { inlineX, rightToLeft } from '../../localization/direction';
import { t } from '../../localization';
import type { AwardItem } from '../../game/rewards/RewardItem';
import { rewardPayload } from '../../game/rewards/RewardPayload';
import { formatRings } from '../../game-data/formatAmount';
import type { HudInput } from '../HudInput';
import { HudKit, ink, muted, placeInline } from '../HudKit';
import { rewardWidget } from '../rewards/RewardWidget';
import type { InspectPrize } from './RewardTier';

/**
 * Figma "Stage rewards" (23:4895): one compact row per stage. Reached stages sit on a raised cream card,
 * later ones are sunken, and the event's last stage is a gold card pinned under the scrolling list.
 */
export const stageRowWidth = 328, stageRowHeight = 54, stageRowStep = 60, finalRowHeight = 59;

export interface StageRow {
  stage: number;
  /** The ring goal, such as "500M rings". */
  goal: string;
  items: readonly AwardItem[];
  /** claimed: collected. ready: can be claimed. waiting: reached, not yet claimable. current: the next goal. locked: later. */
  state: 'claimed' | 'ready' | 'waiting' | 'current' | 'locked';
  /** Why a reached stage cannot be claimed yet, shown in place of its bar. */
  note?: string;
  awardId?: string;
}

export interface StageRowActions {
  inspect: InspectPrize;
  claim(id: string): void;
  /** Keeps a row that takes keyboard focus inside the scrolling list. */
  reveal?(): void;
}

const tile = 44, tileStep = 47, edge = 5, wellLeft = 55, wellTop = 9, wellHeight = 37, claimWidth = 72;
const raised = 0xfdf3e8, sunken = 0xe6dbcf, gold = 0xffd16d, wellInk = 0xb79d82, done = 0x61ad2f;

function mix(base: number, over: number, alpha: number) {
  const channel = (shift: number) => Math.round(((base >> shift) & 255) * (1 - alpha) + ((over >> shift) & 255) * alpha);
  return (channel(16) << 16) | (channel(8) << 8) | channel(0);
}

/** Figma's soft inner shadow, built from a few faint inset outlines. */
function innerShadow(g: Graphics, x: number, y: number, width: number, height: number, radius: number, strength: number) {
  for (let k = 0; k < 3; k++)
    g.roundRect(x + .5 + k, y + .5 + k, width - 1 - 2 * k, height - 1 - 2 * k, Math.max(1, radius - k))
      .stroke({ color: 0x150606, alpha: strength * (3 - k) / 6, width: 1 });
}

function card(parent: Container, row: StageRow, final: boolean) {
  const g = parent.addChild(new Graphics());
  if (final) {
    // A deep orange lip under a gold face, lit from above (Figma 242:52847 and 242:52848).
    g.roundRect(0, 2, stageRowWidth, finalRowHeight, 10).fill({ color: 0x000000, alpha: .18 })
      .roundRect(0, 0, stageRowWidth, finalRowHeight, 10).fill(0xd76122)
      .roundRect(0, 0, stageRowWidth, 56, 10).fill(gold).stroke({ color: 0xff9335, width: 1.5, alignment: 1 })
      .roundRect(3, 3, stageRowWidth - 6, 20, 8).fill({ color: 0xfffdc5, alpha: .45 })
      .roundRect(3, 47, stageRowWidth - 6, 6, 3).fill({ color: 0xff381d, alpha: .12 });
    return gold;
  }
  if (row.state === 'locked') {
    g.roundRect(0, 0, stageRowWidth, stageRowHeight, 8).fill(sunken);
    innerShadow(g, 0, 0, stageRowWidth, stageRowHeight, 8, .34);
    return sunken;
  }
  g.roundRect(0, 1.5, stageRowWidth, stageRowHeight, 8).fill({ color: 0x000000, alpha: .07 })
    .roundRect(0, 1, stageRowWidth, stageRowHeight, 8).fill({ color: 0x000000, alpha: .1 })
    .roundRect(0, 0, stageRowWidth, stageRowHeight, 8).fill(raised);
  return raised;
}

function sparkle(kit: HudKit, parent: Container, x: number, y: number, size: number) {
  kit.icon(parent, 'quest-glint', x, y, size * 1.7, 0xff7931).alpha = .45;
  kit.icon(parent, 'quest-glint', x, y, size, 0xffffff);
}

/**
 * Draws one stage at (x, y) of `parent` and registers its controls on `input`, whose root shares the parent's frame.
 * Returns the bar fill so the caller can follow the live score on the current stage.
 */
export function drawStageRow(kit: HudKit, parent: Container, input: HudInput, row: StageRow, x: number, y: number,
  final: boolean, actions: StageRowActions) {
  const root = parent.addChild(new Container());
  root.position.set(x, y);
  const base = card(root, row, final);
  const width = stageRowWidth;
  const at = (left: number, size: number) => inlineX(width, left, size);

  // Stage number, or Figma's green check once the prize is collected.
  if (row.state === 'claimed') kit.icon(root, 'check', at(11, 33) + 16.5, 27, 31, done);
  else {
    const word = kit.label(root, t('Stage'), at(0, 55) + 27.5, 17, 15, ink, true, .5);
    word.scale.set(Math.min(1, 52 / Math.max(1, word.width)));
    kit.label(root, String(row.stage), at(0, 55) + 27.5, 36, 24, ink, true, .5);
  }
  if (final) {
    sparkle(kit, root, at(45, 0) + 9, 10, 13);
    sparkle(kit, root, at(45, 0) + 5, 23, 7);
  }

  // Prizes line up from the right edge; a claim button, when there is one, stands just inside them.
  const tilesLeft = width - edge - tile - (row.items.length - 1) * tileStep;
  const claimLeft = tilesLeft - edge - claimWidth;
  const wellRight = (row.awardId ? claimLeft : tilesLeft) - edge;
  const wellWidth = Math.max(40, wellRight - wellLeft);
  const context = () => t('Stage {stage}', { stage: row.stage });
  row.items.forEach((item, i) => {
    const payload = rewardPayload(item), amount = payload.unavailable ? '?' : formatRings(payload.quantity);
    const left = at(tilesLeft + i * tileStep, tile);
    const prize = rewardWidget(kit, root, payload, amount, tile, false);
    prize.position.set(left, 4);
    input.set('stage-' + row.stage + '-' + i, { x: x + left, y: y + 4, width: tile, height: tile + 1 }, {
      label: context() + ', ' + payload.label,
      activate: source => actions.inspect({ payload, amount }, source, context),
      focus: actions.reveal,
      press: down => { prize.alpha = down ? .72 : 1; },
    });
  });

  // The well holds the ring goal above the stage's bar.
  const well = root.addChild(new Graphics());
  const wellX = at(wellLeft, wellWidth);
  well.roundRect(wellX, wellTop, wellWidth, wellHeight, 8).fill(mix(base, wellInk, .27));
  innerShadow(well, wellX, wellTop, wellWidth, wellHeight, 8, .2);
  const ring = kit.icon(root, 'ring', 0, 0, 15);
  const goal = kit.label(root, row.goal, 0, 0, 12, ink, true);
  goal.scale.set(Math.min(1, (wellWidth - 30) / Math.max(1, goal.width)));
  placeInline([ring, goal], wellX + wellWidth / 2, 19, 3, .5);
  const barX = wellX + 5, barWidth = wellWidth - 10;
  let fill: NineSliceSprite | undefined;
  if (row.note) {
    const note = kit.label(root, row.note, wellX + wellWidth / 2, 36, 11, muted, true, .5);
    note.scale.set(Math.min(1, barWidth / Math.max(1, note.width)));
  } else {
    kit.panel(root, 'bar-track', barX, 28, barWidth, 14);
    fill = kit.panel(root, 'bar-green', barX, 28, barWidth, 14);
    fill.visible = row.state !== 'locked' && row.state !== 'current';
  }

  if (row.awardId) {
    const id = row.awardId, left = at(claimLeft, claimWidth);
    const control = kit.dialogButton(root, 'buy', left, wellTop, claimWidth, wellHeight - 2, false);
    const label = kit.label(control.face, t('Claim'), left + claimWidth / 2, wellTop + (wellHeight - 6) / 2, 14, control.color, true, .5);
    label.scale.set(Math.min(1, (claimWidth - 10) / Math.max(1, label.width)));
    kit.icon(control.face, 'upgrade-marker', at(claimLeft + claimWidth - 3, 0), wellTop + 2, 14, 0xffffff);
    input.set('claim-' + id, { x: x + left, y: y + wellTop, width: claimWidth, height: wellHeight }, {
      label: context() + ', ' + t('Claim'), activate: () => actions.claim(id), press: control.press, focus: actions.reveal,
    });
  }
  return { root, bar: fill && row.state === 'current' ? { fill, x: barX, width: barWidth } : undefined };
}

export type StageBar = { fill: NineSliceSprite; x: number; width: number };

/** Fills a share of the bar from its start, keeping the rounded ends whole. */
export function setStageFill(bar: StageBar, share: number) {
  const width = bar.width * Math.max(0, Math.min(1, share)), shown = Math.max(14, width);
  bar.fill.visible = width > 0;
  bar.fill.width = shown;
  bar.fill.x = rightToLeft() ? bar.x + bar.width - shown : bar.x;
}
