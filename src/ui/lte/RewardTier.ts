import { inlineX, rightToLeft } from '../../localization/direction';
import { t } from '../../localization';
import type { Container } from 'pixi.js';
import { rewardPayload } from '../../game/rewards/RewardPayload';
import type { AwardItem } from '../../game/rewards/RewardItem';
import { formatRings } from '../../game-data/formatAmount';
import type { PreviewPrize } from '../../lte/content/rewardPreview';
import { rewardWidget, bindRewardWidget } from '../rewards/RewardWidget';
import type { HudInput } from '../HudInput';
import { HudKit, ink, muted } from '../HudKit';
import type { EventDialog } from './EventDialog';

export type InspectPrize = (prize: PreviewPrize, source: Container, context: () => string) => void;
export interface RewardRow {
  title: () => string;
  subtitle?: string;
  items?: readonly AwardItem[];
  awardId?: string;
  state?: string;
}

const tierGrid = { left: 20, top: 31, size: 56, columns: 5, stride: 61 };

export function tierHeight(row: RewardRow) {
  return tierGrid.top + Math.max(1, Math.ceil((row.items?.length ?? 0) / tierGrid.columns)) * (tierGrid.size + 23);
}

export function drawRewardTier(panel: EventDialog, row: RewardRow, y: number, inspect: InspectPrize, claim: (id: string) => void) {
  const { kit, face } = panel;
  kit.rule(face, 20, y, 300, 1, 0xd8c4ae);
  const title = kit.label(face, row.title(), inlineX(340, 20), y + 15, 15, ink, true, rightToLeft() ? 1 : 0);
  const subtitle = row.subtitle ? kit.label(face, row.subtitle, inlineX(340, 28 + title.width), y + 15, 12, muted, false, rightToLeft() ? 1 : 0) : undefined;
  if (row.awardId) {
    const id = row.awardId;
    panel.button('claim-' + id, t('Claim'), inlineX(340, 253, 66), y + 3, 66, 27, () => claim(id));
  } else if (row.state) {
    const state = row.state === 'pending' ? t('Syncing') : row.state === 'needs-update' ? t('Update to collect') : row.state === 'claimed' ? t('Claimed') : row.state;
    // The state takes whatever room the title leaves on the row.
    const room = Math.max(92, 318 - (28 + title.width + (subtitle ? subtitle.width + 8 : 0)));
    panel.text(state, inlineX(340, 318 - room, room) + room, y + 15, 12, room, true, muted, 1);
  }
  drawTierItems(kit, face, panel.dialog.input, row.items, row.title, y, tierGrid, inspect);
}

export function drawTierItems(kit: HudKit, face: Container, input: HudInput, items: readonly AwardItem[] | undefined,
  title: () => string, y: number, grid: typeof tierGrid, inspect: InspectPrize,
  scrolling?: { rowY: number; reveal(y: number, height: number): void }) {
  items?.forEach((item, i) => {
    const payload = rewardPayload(item), amount = payload.unavailable ? '?' : formatRings(payload.quantity);
    const tile = rewardWidget(kit, face, payload, amount, grid.size);
    tile.position.set(inlineX(scrolling ? 390 : 340, grid.left + i % grid.columns * grid.stride, grid.size),
      y + grid.top + Math.floor(i / grid.columns) * (grid.size + 23));
    const hitY = (scrolling?.rowY ?? 0) + tile.y;
    bindRewardWidget(input, tile, title() + '-' + (scrolling ? i : payload.key), tile.x, hitY, grid.size,
      title() + ', ' + payload.label, source => inspect({ payload, amount }, source, title),
      scrolling && (() => scrolling.reveal(hitY, grid.size + 18)));
  });
}
