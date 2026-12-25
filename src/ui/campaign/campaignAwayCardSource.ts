import type { GameSession } from '#rules/GameSession';
import { balance } from '#rules/UpgradeCatalog';
import type { RewardedAds } from '../../app/RewardedAds';
import type { TicketPackStore } from '../../platform/billing/TicketPackStore';
import type { AwayCardSource } from '../AwayCard';

export function campaignAwayCardSource(game: GameSession, ads: () => RewardedAds | undefined, ticketStore?: TicketPackStore): AwayCardSource {
  let plainOfflineClaim = false;
  return {
    multiplier: balance.awayAdMultiplier, placement: 'away-earnings', ads, ticketStore,
    report: () => game.away.cardReport,
    shown() {
      if (game.away.report) game.showAwayReport(game.away.report);
    },
    async reward(provider) {
      game.away.adInFlight = true;
      try { return await provider.show('away-earnings'); }
      finally { game.away.adInFlight = false; }
    },
    collect(report, result) {
      const current = game.away.report;
      if (current?.id === report.id) {
        plainOfflineClaim = game.finishAwayReport(current, result === 'rewarded', result === 'granted') === 'plain-offline';
      }
    },
    closed() {
      if (plainOfflineClaim) game.onInterstitialTrigger?.('offlineEarningsCollected');
      plainOfflineClaim = false;
    },
  };
}
