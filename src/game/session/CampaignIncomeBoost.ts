import type { GameAnalytics } from '../../analytics/GameAnalytics';
import type { AnalyticsParams } from '../../analytics/RockbiteAnalytics';
import { uniqueId } from '../../platform/UniqueId';
import { remoteConfig } from '../../remote-config/RemoteConfig';
import { campaignRewardedBoostSeconds } from '../../remote-config/rewardedBoostDuration';
import type { GameSession } from '../GameSession';
import { balance } from '../UpgradeCatalog';

export const x2BoostConfigKey = 'x2_boost_config';
const baseIncomeBoostMultiplier = 2;

/** Zero selects the ordinary offer. Duration overrides are in whole minutes. */
export function tutorialBoostSeconds(text: string): number {
  let fields;
  try { fields = JSON.parse(text); } catch { return 0; }
  if (fields?.tutorialEnabled !== true) return 0;
  const minutes = fields.tutorialBoostMinutes;
  return Number.isSafeInteger(minutes) && minutes > 0 && Number.isSafeInteger(Date.now() + minutes * 60_000)
    ? minutes * 60 : balance.incomeBoostSeconds;
}

export class CampaignIncomeBoost {
  private configuredSeconds?: number;

  constructor(private readonly game: GameSession, private readonly telemetry: GameAnalytics) {}

  get tutorialSeconds() {
    // The saved expiry stays positive after any boost, including boosts on older saves.
    if (this.game.data.incomeBoostUntil || !this.game.tutorial.isRevealed('income-boost')) return 0;
    return this.configuredSeconds ??= tutorialBoostSeconds(remoteConfig.string(x2BoostConfigKey));
  }

  get claimSeconds() { return campaignRewardedBoostSeconds(this.game.vault.effect('tv')); }
  get claimMultiplier() { return baseIncomeBoostMultiplier * this.game.vault.effect('remote'); }
  get durationSeconds() { return this.game.data.incomeBoostDurationSeconds ?? balance.incomeBoostSeconds; }

  multiplier(now: number) {
    if (this.game.data.incomeBoostUntil <= now) return 1;
    return (this.game.data.tutorialIncomeBoostUntil ?? 0) > now ? baseIncomeBoostMultiplier : this.claimMultiplier;
  }

  activateTutorial() {
    const seconds = this.tutorialSeconds;
    return seconds > 0 && !this.game.suspended && this.grant(uniqueId(), 'tutorial', seconds);
  }

  grantAd(id: string, origin?: AnalyticsParams, source: 'rewarded_ad' | 'ad_ticket' = 'rewarded_ad') {
    return this.grant(id, source, undefined, origin);
  }

  private grant(id: string, source: 'tutorial' | 'rewarded_ad' | 'ad_ticket', tutorialSeconds?: number, origin?: AnalyticsParams) {
    if (!id) return false;
    const data = this.game.data;
    const receipt = source === 'tutorial' ? undefined : source === 'ad_ticket' ? 'lastTicketGrant' : 'lastAdGrant';
    if (receipt && data[receipt] === id) return true;
    if (this.game.levelFinished) return false;
    this.game.dailyQuests.refresh();
    const previousDaily = data.dailyQuests;
    const seconds = tutorialSeconds ?? this.claimSeconds;
    const previous = data.incomeBoostUntil, previousDuration = data.incomeBoostDurationSeconds;
    const previousTutorial = data.tutorialIncomeBoostUntil;
    const previousReceipt = receipt && data[receipt], pending = data.analytics.pending.length;
    data.incomeBoostUntil = Math.max(previous, Date.now()) + seconds * 1000;
    if (source === 'tutorial') data.tutorialIncomeBoostUntil = data.incomeBoostUntil;
    data.incomeBoostDurationSeconds = seconds;
    if (receipt) data[receipt] = id;
    try {
      this.telemetry.record('reward_claim', { reward_id: 'income_boost', reward_type: 'income_boost', source,
        value: 1, duration_sec: seconds }, 'reward_claim:income_boost:' + id, origin);
      if (source !== 'tutorial') this.game.dailyQuests.stage('ads');
      this.game.flush();
    } catch (error) {
      data.dailyQuests = previousDaily;
      data.incomeBoostUntil = previous;
      data.tutorialIncomeBoostUntil = previousTutorial;
      data.incomeBoostDurationSeconds = previousDuration;
      if (receipt) data[receipt] = previousReceipt;
      data.analytics.pending.length = pending;
      throw error;
    }
    this.game.revision++;
    return true;
  }
}
