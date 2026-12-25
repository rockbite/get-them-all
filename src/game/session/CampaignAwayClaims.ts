import type { GameSession } from '../GameSession';
import type { GameAnalytics } from '../../analytics/GameAnalytics';
import type { AnalyticsParams } from '../../analytics/RockbiteAnalytics';
import { analyticsAmount } from '../../analytics/AnalyticsAmount';
import { BigNumber } from '../../game-data/BigNumber';
import { awayAdBonus, type AwayReport } from '../AwayEarnings';

/** Offline grants deliberately bypass live ring earnings collectors. */
export class CampaignAwayClaims {
  constructor(private readonly game: GameSession, private readonly telemetry: GameAnalytics) {}
  showAwayReport(report: AwayReport) {
    if (this.game.away.report !== report || report.shown) return;
    report.shown = true;
    this.recordAway('shown', report);
    this.game.flush();
  }

  finishAwayReport(report: AwayReport, rewarded: boolean, granted = false) {
    if (this.game.away.report !== report) return;
    const offer = this.game.data.offlineOffer;
    const before = this.game.wallet.balance(new BigNumber());
    const pending = this.game.data.analytics.pending.length;
    try {
      if (offer === report) {
        this.game.wallet.earn(offer.rings);
        this.game.data.offlineOffer = undefined;
      }
      if (rewarded && !report.bonusClaimed) {
        const bonus = awayAdBonus(report, new BigNumber());
        this.game.wallet.earn(bonus);
        this.recordAway('bonus_claim', report, bonus);
      } else if (!granted && !report.bonusClaimed) this.recordAway('continue', report);
      this.game.flush();
    } catch (error) {
      this.game.wallet.setBalance(before);
      this.game.data.offlineOffer = offer;
      this.game.data.analytics.pending.length = pending;
      throw error;
    }
    this.game.revision++;
    this.game.away.report = undefined;
    if (report.capSeconds !== undefined) {
      this.game.onOfflineCollected?.();
      if (!rewarded && !granted && !report.bonusClaimed) return 'plain-offline' as const;
    }
  }

  recordAway(action: 'shown' | 'continue' | 'bonus_claim', report: AwayReport, bonus?: BigNumber, id?: string, origin?: AnalyticsParams, source?: string) {
    this.telemetry.record('away_report', { action, report_id: report.id, idle_seconds: report.seconds, ...(source ? {source} : {}),
      base_rings: analyticsAmount(report.rings), bonus_rings: bonus ? analyticsAmount(bonus) : 0 }, id, origin);
  }

}
