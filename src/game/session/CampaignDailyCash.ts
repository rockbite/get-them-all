import type { BigNumber } from '../../game-data/BigNumber';
import { analyticsAmount } from '../../analytics/AnalyticsAmount';
import type { GameAnalytics } from '../../analytics/GameAnalytics';
import type { AnalyticsParams } from '../../analytics/RockbiteAnalytics';
import type { GameSession } from '../GameSession';
import { dailyCashRewards } from '../managers/ManagerEconomy';
import { upgradeResetDay } from './ImmediateUpgrade';

export type DailyCashStep = 'free' | 'ad' | 'done';
export const dailyCashId = 'daily_free_cash';

/** The start of the claim day. It shares the local reset hour of the other daily limits. */
export const dailyCashDay = upgradeResetDay;

export function nextDailyCashDay(now: number, resetHour?: number) {
  const next = new Date(dailyCashDay(now, resetHour));
  next.setDate(next.getDate() + 1);
  return next.getTime();
}

/**
 * The shop gives manager cash once per reset day, then once more for a rewarded ad.
 * Missed days do not stack. A saved day ahead of the clock keeps its claims, so turning
 * the clock back does not reopen them.
 */
export class CampaignDailyCash {
  constructor(private readonly game: GameSession, private readonly telemetry: GameAnalytics,
    private readonly requireCurrent: () => void) {}

  private claimsOn(day: number) {
    const saved = this.game.data.dailyCash;
    if (!saved || saved.day < day) return 0;
    return saved.day === day ? saved.claims : 2;
  }

  step(now = Date.now()): DailyCashStep {
    const claims = this.claimsOn(dailyCashDay(now));
    return claims === 0 ? 'free' : claims === 1 ? 'ad' : 'done';
  }

  claimFree() {
    const day = dailyCashDay(Date.now());
    if (this.claimsOn(day) !== 0) return false;
    this.grant(day, 1, dailyCashRewards.free, 'free', 'reward_claim:' + dailyCashId + ':free:' + day);
    return true;
  }

  /** `day` is the claim day when the video started, so a video that ends after the reset still pays once. */
  grantAd(id: string, day: number, origin?: AnalyticsParams, source: 'rewarded_ad' | 'ad_ticket' = 'rewarded_ad') {
    const receipt = source === 'ad_ticket' ? 'lastTicketGrant' : 'lastAdGrant';
    if (!id) return false;
    if (this.game.data[receipt] === id) return true;
    if (this.claimsOn(day) !== 1) return false;
    this.grant(day, 2, dailyCashRewards.ad, source, 'reward_claim:' + dailyCashId + ':' + id, origin, receipt, id);
    return true;
  }

  /** One `offer` row per claim day, the first time the shop shows the row. False when it could not be saved. */
  recordShown() {
    const data = this.game.data, day = dailyCashDay(Date.now());
    if (data.dailyCash?.shownDay === day) return true;
    this.requireCurrent();
    const previous = data.dailyCash, pending = data.analytics.pending.length;
    data.dailyCash = { day: previous?.day ?? 0, claims: previous?.claims ?? 0, shownDay: day };
    try {
      this.telemetry.record('offer', { action: 'shown', offer_id: dailyCashId, offer_instance_id: dailyCashId + ':' + day,
        claim_step: this.step() }, 'offer-shown:' + dailyCashId + ':' + day);
      this.game.savePlayerData();
      return true;
    } catch (error) {
      data.dailyCash = previous;
      data.analytics.pending.length = pending;
      console.warn('Daily cash impression will be recorded when the row is next shown.', error);
      return false;
    }
  }

  /** Debug: make today's claims available again. */
  resetToday() {
    const previous = this.game.data.dailyCash;
    try { this.game.inventory.commitPermanent(data => { data.dailyCash = undefined; }); }
    catch (error) { this.game.data.dailyCash = previous; throw error; }
  }

  private grant(day: number, claims: number, amount: BigNumber, source: string, eventId: string,
    origin?: AnalyticsParams, receipt?: 'lastAdGrant' | 'lastTicketGrant', id?: string) {
    const data = this.game.data;
    const previous = data.dailyCash, previousReceipt = receipt && data[receipt], pending = data.analytics.pending.length;
    try {
      this.game.inventory.commitPermanent(next => {
        next.cash.add(amount).round();
        next.dailyCash = { ...next.dailyCash, day, claims };
        if (receipt) next[receipt] = id;
        if (source !== 'free') this.game.dailyQuests.stage('ads');
        this.telemetry.record('reward_claim', { reward_id: dailyCashId, reward_type: 'manager_cash', source,
          value: analyticsAmount(amount) }, eventId, origin);
      });
    } catch (error) {
      data.dailyCash = previous;
      if (receipt) data[receipt] = previousReceipt;
      data.analytics.pending.length = pending;
      throw error;
    }
  }
}
