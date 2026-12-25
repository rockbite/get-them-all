import { t, localeRevision } from '../../localization';
import { BigNumber } from '../../game-data/BigNumber';
import { formatRings } from '../../game-data/formatAmount';
import type { EventEconomy } from '../../lte/economy/EventEconomy';
import type { EventStationView, StationPurchase } from '../../lte/economy/EventReadModel';
import type { EventGoto } from './EventUiTypes';
import { UpgradeHold } from '../UpgradeHold';
import { DockPopout } from '../DockPopout';
import { StationCardFace } from '../StationUpgradeCard';
import type { GameMarkerManager } from '../../game-markers/GameMarkerManager';
import type { HudKit } from '../HudKit';

export class EventStationCard {
  markers?: GameMarkerManager;
  private displayKey = '';
  readonly popout: DockPopout;

  constructor(
    private readonly kit: HudKit,
    private economy: EventEconomy,
    private hold: UpgradeHold,
    private goto: (id: EventGoto) => void,
    private bought: (p: StationPurchase, x: number, y: number) => void,
    private changed: () => void
  ) {
    this.popout = new DockPopout(kit);
  }

  draw(s: EventStationView, name: string, color: number, icon: string | undefined, close: () => void) {
    const locked = s.state === 'locked';
    const next = s.next;
    const displayKey = [localeRevision(), name, s.id, s.level, s.stars.earned, s.stars.progress, s.ringsPerWalker.toSaveString(), s.walkers,
      s.nextWalkers, s.quote.toSaveString(), s.cycleSeconds, next?.price.toSaveString(),
      next?.affordable].join('/');
    if (this.popout.panel.visible && displayKey === this.displayKey) return;
    this.displayKey = displayKey;
    const buy = (x: number, y: number) => {
      const receipt = this.economy.buyStation(s.id, 1);
      if (!receipt) return false;
      this.bought(receipt, x, y);
      this.changed();
      return true;
    };
    const card = new StationCardFace(this.kit, this.popout, this.markers, {
      marker: 'event:station:' + s.slot, key: 'purchase', title: name, cap: s.maxLevel,
      starCount: s.stars.total, color, icon, compact: true,
      buy: {
        hold: this.hold,
        earnRings: () => this.goto('earn-rings'),
        purchase: buy,
      },
    });
    const walkers = locked ? s.nextWalkers : s.walkers;
    const fare = BigNumber.pool(s.ringsPerWalker);
    if (locked && walkers > 0) {
      const count = BigNumber.pool(walkers);
      fare.set(s.quote).div(count).floor();
      count.free();
    }
    card.refresh({
      level: s.level, earned: s.stars.earned, progress: s.stars.progress, nextLevel: s.stars.nextLevel,
      giftIcon: 'box-small-mini', fare: formatRings(fare), walkers, seconds: s.cycleSeconds,
      cost: next?.price, ready: next?.affordable ?? false,
    });
    fare.free();
    this.popout.closeButton(t('Close {name}', { name }), close);
    this.popout.input.end();
  }
}
