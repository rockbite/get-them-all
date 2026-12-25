import { BigNumber } from '../../game-data/BigNumber';
import type { GameSession } from '../GameSession';
import type { GameAnalytics } from '../../analytics/GameAnalytics';
import type { AnalyticsParams } from '../../analytics/RockbiteAnalytics';
import { analyticsAmount } from '../../analytics/AnalyticsAmount';
import type { BalloonCurrency, BalloonOffer } from './BalloonOffer';
import type { CampaignRewardRequest } from '../../app/RewardedAds';
import { awayAdBonus, type AwayReport } from '../AwayEarnings';

type RewardSource = 'rewarded_ad' | 'ad_ticket';

export class CampaignAdGrants {
  constructor(private game: GameSession, private telemetry: GameAnalytics, private balloon: BalloonOffer,
    private recordAway: (action: 'bonus_claim', report: AwayReport, bonus: BigNumber, id: string, origin?: AnalyticsParams, source?: RewardSource) => void) {}
  grantTicketReward(id: string, reserved: boolean, request: CampaignRewardRequest) {
    const game = this.game;
    if (id && game.data.lastTicketGrant === id) return true;
    if (game.levelFinished || game.suspended || (!reserved && game.data.adTickets.compareToNumber(1) < 0)) return false;
    if (request[0] === 'mini-offer' && request[1] !== game.inventory.miniOffers.active?.quote) return false;
    game.dailyQuests.refresh();
    const previous = game.data.adTickets;
    const previousReceipt = game.data.lastLegacyTicketGrant;
    if (reserved) game.data.lastLegacyTicketGrant = id;
    else game.data.adTickets = new BigNumber().set(previous).sub(1).round();
    let granted = false;
    try {
      const [placement, amount] = request;
      switch (placement) {
        case 'mini-offer':
          granted = game.inventory.miniOffers.claim(amount, id, 'ad_ticket');
          break;
        case 'daily-quest-reroll':
          granted = game.dailyQuests.reroll(id, amount, 'ad_ticket');
          break;
        case 'immediate-upgrade':
          granted = game.grantUpgradeAd(id, amount, 'ad_ticket');
          break;
        case 'income-boost':
          granted = game.incomeBoost.grantAd(id, undefined, 'ad_ticket');
          break;
        case 'daily-cash':
          granted = game.inventory.dailyCash.grantAd(id, amount, undefined, 'ad_ticket');
          break;
        case 'away-earnings': {
          const report = game.away.report;
          granted = !!report && !report.bonusClaimed && this.grantAwayAd(id,
            awayAdBonus(report, new BigNumber()), report, undefined, 'ad_ticket');
          break;
        }
        case 'balloon-offer':
          granted = amount === this.balloon.rewardAmount &&
            this.grantBalloonOfferAd(id, amount, undefined, this.balloon.until, 'ad_ticket', this.balloon.currency);
          break;
      }
      return granted;
    } finally {
      if (!granted) {
        game.data.adTickets = previous;
        game.data.lastLegacyTicketGrant = previousReceipt;
      }
    }
  }

  grantAwayAd(id: string, bonus: BigNumber, report?: AwayReport, origin?: AnalyticsParams, source: RewardSource = 'rewarded_ad') {
    const receipt = source === 'ad_ticket' ? 'lastTicketGrant' : 'lastAdGrant';
    if (this.game.data[receipt] === id && id) return true;
    const offer = this.game.data.offlineOffer;
    // The SDK can deliver a persisted receipt before the popup is constructed.
    const ownsOffer = !!offer && offer.id === report?.id;
    if (report?.capSeconds && !ownsOffer) return false;
    const total = ownsOffer ? new BigNumber().set(offer.rings).add(bonus) : bonus;
    if (ownsOffer) this.game.data.offlineOffer = undefined;
    let granted: boolean;
    try {
      granted = this.grantCurrency('rings', receipt, id, total, () => {
        if (report) this.recordAway('bonus_claim', report, bonus, 'away_report:bonus_claim:' + id, origin, source);
      });
    } finally {
      if (ownsOffer && this.game.data[receipt] !== id) this.game.data.offlineOffer = offer;
    }
    if (!granted) return false;
    const visible = this.game.away.report;
    if (visible && visible.id === report?.id) {
      visible.bonusClaimed = true;
      if (ownsOffer && !this.game.away.adInFlight) this.game.away.report = undefined;
    }
    return true;
  }

  grantBalloonOfferAd(id: string, amount: BigNumber, origin: AnalyticsParams | undefined, offerUntil: number | undefined,
    source: RewardSource, currency: BalloonCurrency) {
    const receipt = source === 'ad_ticket' ? 'lastTicketGrant' : 'lastBalloonOfferAd';
    if (id && this.game.data[receipt] === id) return true;
    const offer = this.balloon.take(amount, currency, offerUntil);
    if (!offer && this.balloon.until && this.balloon.until === offerUntil) return false;
    try {
      const granted = this.grantCurrency(currency, receipt, id, amount, () => {
        this.telemetry.record('reward_claim', { reward_id: 'balloon_offer', reward_type: currency, source,
          value: analyticsAmount(amount) }, 'reward_claim:balloon_offer:' + id, origin);
        if (currency === 'gems') this.telemetry.gems('source', source === 'rewarded_ad' ? 'rv' : 'reward', 'balloon_offer', amount, origin);
      }, true);
      if (!granted && offer) this.balloon.putBack(offer);
      return granted;
    } catch (error) {
      if (offer) this.balloon.putBack(offer);
      throw error;
    }
  }

  private grantCurrency(currency: BalloonCurrency, receipt: 'lastAdGrant' | 'lastBalloonOfferAd' | 'lastTicketGrant', id: string, bonus: BigNumber, record: () => void, liveRings = false) {
    if (!id || bonus.compareToNumber(0) <= 0) return false;
    if (this.game.data[receipt] === id) return true;
    if (this.game.levelFinished) return false;
    this.game.dailyQuests.refresh();
    const previousDaily = this.game.data.dailyQuests;
    const previous = this.game.data[receipt], pending = this.game.data.analytics.pending.length;
    const previousGems = this.game.data.gems;
    if (currency === 'gems') this.game.data.gems = new BigNumber().set(previousGems).add(bonus);
    else this.game.wallet.earn(bonus);
    this.game.data[receipt] = id;
    try {
      this.game.dailyQuests.stage('ads');
      if (liveRings && currency === 'rings') this.game.dailyQuests.stage('rings', bonus);
      record(); this.game.flush();
    }
    catch (error) {
      this.game.data.dailyQuests = previousDaily;
      if (currency === 'gems') this.game.data.gems = previousGems;
      else this.game.wallet.spend(bonus);
      this.game.data[receipt] = previous; this.game.data.analytics.pending.length = pending;
      throw error;
    }
    this.game.revision++;
    return true;
  }

}
