import { defaultInterstitialConfig, type InterstitialTrigger } from './InterstitialConfig';

const shortResumeGraceSeconds = 30;

export function reachedAdBreakMilestone(venue: number, ranks: readonly number[], maxRank: number, start = defaultInterstitialConfig.start) {
  if (venue !== start.campaignVenue) return venue > start.campaignVenue;
  let purchased = -1; // The first station's free starting rank is not progress.
  for (let i = 0; i < ranks.length; i++) purchased += ranks[i];
  const required = ranks.length * maxRank - 1;
  return (required ? Math.floor(100 * purchased / required) : 100) >= start.stationProgressPercent;
}

export interface AdBreakState {
  introducedAt: number;
  spacingSource?: 'rewarded' | 'interstitial';
  /** The player has explicitly chosen Play with Ads. Older saves called this choiceShown. */
  choiceShown: boolean;
  /** The combined early game passed its scavenger or level-3 fallback milestone. */
  earlyGameUnlocked?: boolean;
  playSeconds: number;
  purchaseProtectedUntil?: number;
}

/** Called inside the same save as the first grant for a verified purchase. */
export function protectAdBreaksAfterPurchase(state: AdBreakState, now = Date.now(), days = defaultInterstitialConfig.cooldowns.afterPurchaseDays) {
  state.purchaseProtectedUntil = Math.max(state.purchaseProtectedUntil ?? 0, Math.min(Number.MAX_SAFE_INTEGER, now + Math.round(days * 86_400_000)));
  state.playSeconds = 0;
  state.spacingSource = 'interstitial';
}

/** An eligible timer permits one break at the next qualifying gameplay transition. */
export class AdBreakPolicy {
  private grace: number;
  private backgroundAt?: number;
  private readonly introduceThisSession: boolean;
  constructor(private readonly state: AdBreakState, private readonly save: () => void,
    private readonly reachedMilestone: () => boolean, private readonly config = defaultInterstitialConfig,
    introduceAtMilestone = false) {
    this.grace = config.sessionGrace.activeSeconds;
    // Older saves can lack spacingSource even after a completed interstitial.
    this.introduceThisSession = introduceAtMilestone && !state.choiceShown;
  }

  private get spacingSeconds() {
    return this.state.spacingSource === 'rewarded' ? this.config.cooldowns.afterRewardedAdSeconds
      : this.config.cooldowns.afterInterstitialSeconds;
  }

  private get protectedUntil() {
    return this.state.purchaseProtectedUntil ?? 0;
  }

  /** Read-only diagnostics for the local ad-break console command. */
  get status() {
    return { graceSeconds: this.grace, cooldownSeconds: this.spacingSeconds,
      background: this.backgroundAt !== undefined, ...this.state };
  }

  tick(seconds: number, now: number) {
    if (this.backgroundAt !== undefined || !Number.isFinite(seconds) || seconds <= 0) return;
    this.grace = Math.max(0, this.grace - seconds);
    const unprotected = Math.min(seconds, Math.max(0, (now - this.protectedUntil) / 1000));
    this.state.playSeconds = Math.min(this.spacingSeconds, this.state.playSeconds + unprotected);
  }

  background(now: number) {
    this.backgroundAt ??= now;
    this.save();
  }

  foreground(now: number) {
    if (this.backgroundAt === undefined) return;
    const { activeSeconds, reapplyAfterBackgroundSeconds } = this.config.sessionGrace;
    const fullGrace = now - this.backgroundAt >= reapplyAfterBackgroundSeconds * 1000;
    this.grace = Math.max(this.grace, fullGrace ? activeSeconds : Math.min(activeSeconds, shortResumeGraceSeconds));
    this.backgroundAt = undefined;
  }

  eligible(now: number) {
    // Only the introduction and its immediate attempt can skip initial spacing.
    const firstBreak = this.introduceThisSession && this.state.spacingSource === undefined;
    return this.backgroundAt === undefined && this.grace === 0 && now >= this.protectedUntil &&
      (firstBreak || this.state.playSeconds >= this.spacingSeconds) && this.reachedMilestone();
  }

  /** Called only when gameplay is clear; the first choice does not need an upgrade visit. */
  introduce(now: number, showChoice: () => void) {
    if (this.introduceThisSession && !this.state.choiceShown && this.eligible(now)) showChoice();
  }

  trigger(trigger: InterstitialTrigger, now: number): 'choice' | 'ad' | undefined {
    if (!this.config.triggers[trigger] || !this.eligible(now)) return;
    return this.state.choiceShown ? 'ad' : 'choice';
  }

  playWithAds() {
    if (this.state.choiceShown) return false;
    const { playSeconds, spacingSource } = this.state;
    this.state.choiceShown = true;
    try {
      if (this.config.showImmediatelyAfterPlayWithAds) this.save();
      else this.resetSpacing('interstitial');
      return this.config.showImmediatelyAfterPlayWithAds;
    } catch (error) {
      Object.assign(this.state, { choiceShown: false, playSeconds, spacingSource });
      throw error;
    }
  }

  resetSpacing(source: 'rewarded' | 'interstitial') {
    this.state.playSeconds = 0;
    this.state.spacingSource = source;
    this.save();
  }
}
