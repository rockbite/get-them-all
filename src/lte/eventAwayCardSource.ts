import { deliverEventAd } from '../app/RewardedAds';
import { BigNumber } from '../game-data/BigNumber';
import type { GameCommerce } from '../platform/GamePlatform';
import { uniqueId } from '../platform/UniqueId';
import type { AwayCardReport, AwayCardSource } from '../ui/AwayCard';
import { eventAwayAdMultiplier } from './economy/EventEconomy';
import type { EventHudVisit } from './LtePresentation';
import type { EventAwayReport } from './save/EventSave';

export function eventAwayCardSource(visit: Pick<EventHudVisit, 'occurrence' | 'away' | 'dismissAway'>, commerce?: Pick<GameCommerce, 'rewarded' | 'ticketStore'>): AwayCardSource {
  let saved: EventAwayReport | undefined;
  let view: AwayCardReport | undefined;
  const placement = 'event-away-earnings';
  return {
    placement, multiplier: eventAwayAdMultiplier, ads: () => commerce?.rewarded, ticketStore: commerce?.ticketStore,
    report() {
      const report = visit.away();
      if (report !== saved) {
        saved = report;
        view = report && { id: report.id, rings: BigNumber.fromSaveString(report.rings), seconds: report.seconds,
          offline: true, bonusClaimed: report.ended };
      }
      return view;
    },
    async reward(ads, report) {
      const id = visit.occurrence.id;
      const quote = { reportId: report.id, rings: report.rings.toSaveString() };
      const result = await ads.show(placement, id, quote);
      if (result !== 'rewarded') return result;
      return await deliverEventAd(id, placement, uniqueId(), quote) ? 'granted' : 'unavailable';
    },
    collect(report, result) {
      if (!result) visit.dismissAway(report.id);
    },
  };
}
