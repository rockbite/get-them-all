import { Container, Graphics } from 'pixi.js';
import { stationProgress } from '../../analytics/GameAnalyticsRegistry';
import type { HudKit } from '../HudKit';

/**
 * Figma "HUD/main game progress" (1089:135548), 358 × 16 at x 16, 45 under the top bar:
 * a #faefe3 plate with a soft #362e29 shadow, a 350 × 8 track of #0e0911 at 24% and an orange #fe790d fill.
 */
const bar = { x: 16, width: 358, height: 16, inset: 4, plate: 0xfaefe3, shadow: 0x362e29, track: 0x0e0911, fill: 0xfe790d };
const trackWidth = bar.width - bar.inset * 2, trackHeight = bar.height - bar.inset * 2;

export class CampaignProgressBar {
  readonly root = new Container({ label: 'Campaign level progress', eventMode: 'none' });
  private readonly fill = new Graphics();
  private fraction = -1;

  constructor(_kit: HudKit) {
    const plate = new Graphics();
    const radius = bar.height / 2;
    // Drop shadow 0, 2, blur 5 at 24%: a few widening layers under the plate.
    for (const [grow, alpha] of [[2.5, .05], [1.5, .07], [.5, .1]] as const)
      plate.roundRect(-grow, 2 - grow, bar.width + grow * 2, bar.height + grow * 2, radius + grow).fill({ color: bar.shadow, alpha });
    plate.roundRect(0, 0, bar.width, bar.height, radius).fill(bar.plate);
    plate.roundRect(bar.inset, bar.inset, trackWidth, trackHeight, trackHeight / 2).fill({ color: bar.track, alpha: .24 });
    this.root.addChild(plate, this.fill);
    this.root.x = bar.x;
  }

  setProgress(ranks: readonly number[], maxRank: number) {
    const { station_ranks_bought: bought, station_ranks_required: required } = stationProgress(ranks, maxRank);
    const fraction = Math.min(1, required ? bought / required : 1);
    if (fraction === this.fraction) return;
    this.fraction = fraction;
    this.fill.clear();
    if (fraction <= 0) return;
    // The fill keeps its round caps: it is never narrower than the track is tall.
    const width = Math.max(trackHeight, trackWidth * fraction);
    this.fill.roundRect(bar.inset, bar.inset, width, trackHeight, trackHeight / 2).fill(bar.fill);
  }
}
