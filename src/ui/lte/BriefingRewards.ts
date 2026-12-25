import { inlineX, rightToLeft } from '../../localization/direction';
import { t, plural } from '../../localization';
import { Container } from 'pixi.js';
import { rewardPreview, type PreviewPrize } from '../../lte/content/rewardPreview';
import type { AwardItem } from '../../lte/contract/awards';
import { ink, muted, placeInline } from '../HudKit';
import type { EventDialog } from './EventDialog';
import { bindRewardWidget, rewardWidget } from '../rewards/RewardWidget';
import { RewardStrip } from './RewardStrip';

export function briefingRewards(panel: EventDialog, track: 'stages' | 'ranks', tiers: readonly { items: readonly AwardItem[] }[],
  breakdown: () => void, inspect: (prize: PreviewPrize, source: Container) => void) {
  const { kit } = panel, stages = track === 'stages';
  const root = new Container();
  const title = stages ? t('Stage rewards') : t('Leaderboard rewards');
  const heading = kit.label(root, title, inlineX(300, 0), 10, 17, ink, true, rightToLeft() ? 1 : 0);
  const more = root.addChild(new Container());
  const link = kit.label(more, stages ? t('By stage') : t('By rank'), 0, 0, 13, ink, true);
  const arrow = kit.icon(more, 'arrow-right', 0, 0, 10, ink);
  const linkWidth = placeInline([link, arrow], inlineX(300, 300), 11, 5, rightToLeft() ? 0 : 1);
  if (rightToLeft()) { arrow.anchor.x = 1; arrow.scale.x *= -1; }
  const headingWidth = 300 - linkWidth - 12;
  heading.scale.set(Math.min(1, headingWidth / Math.max(1, heading.width)));
  const prizes = rewardPreview(tiers, track);
  // Give the event's unique campaign card the first visible slot on both prize tracks.
  prizes.sort((a, b) => Number(!!b.payload.manager?.eventExclusive) - Number(!!a.payload.manager?.eventExclusive));
  const summary = !prizes.length ? t('Loading rewards...') : stages
    ? plural('Total across {count} stage', 'Total across {count} stages', tiers.length) : t('Reach stage 1 to earn a rank prize');
  const summaryLabel = kit.label(root, summary, inlineX(300, 0), 30, 12, muted, false, rightToLeft() ? 1 : 0);
  summaryLabel.scale.set(Math.min(1, 300 / Math.max(1, summaryLabel.width)));
  // One row that scrolls sideways. The stride leaves the fifth tile half cut at the clip, so a row with more
  // rewards visibly continues past the edge.
  const size = 56, stride = 68, rowHeight = 78, rowY = 43;
  const strip = new RewardStrip(300, rowHeight, size, prizes.length ? (prizes.length - 1) * stride + size : 0);
  strip.root.y = rowY;
  root.addChild(strip.root);
  const hits = prizes.map((prize, i) => {
    const tile = rewardWidget(kit, strip.content, prize.payload, prize.amount, size);
    tile.position.set(inlineX(300, i * stride, size), 0);
    const id = track + '-' + prize.payload.key;
    strip.add(id, tile.x);
    return { tile, prize, id };
  });
  return {
    height: rowY + (prizes.length ? rowHeight : 0),
    get scroll() { return strip.scroll; },
    update(dt: number) { strip.update(dt); },
    mount(top: number, scroll = 0) {
      root.position.set(20, top);
      panel.face.addChild(root);
      panel.dialog.input.set('breakdown-' + track, { x: root.x + inlineX(300, 292 - linkWidth, linkWidth + 16), y: top - 4, width: linkWidth + 16, height: 34 }, {
        label: stages ? t('View all stage rewards') : t('View all leaderboard rewards'), activate: breakdown, press: down => { more.alpha = down ? .72 : 1; },
      });
      for (const { tile, prize, id } of hits) {
        bindRewardWidget(panel.dialog.input, tile, id, root.x + tile.x, top + rowY, size,
          title + ', ' + prize.payload.name + ', ' + prize.amount, source => inspect(prize, source), () => strip.reveal(id));
      }
      strip.attach(panel.dialog.input, root.x, scroll);
    },
  };
}
