import type { LteRuntime } from '../../../vendor/lte-runner/src/runtime';
import { lteRewardedBoostSeconds } from '../../remote-config/rewardedBoostDuration';

export interface EventVideoSave {
  adBoostSecondsLeft: number;
  blueCashAdSecondsLeft: number;
  lastAdBoostGrant?: string;
  lastBlueCashAdGrant?: string;
  earlierAdGrants?: readonly string[];
}

type Placement = 'boost' | 'blue';

/** The existing event receipts also count successful blue-cash claims across re-entry and retries. */
export class EventVideoRewards {
  readonly boostDuration: number;
  readonly boostMultiplier: number;
  state: EventVideoSave;
  private blueClaims = 0;

  constructor(private readonly runtime: LteRuntime, saved?: EventVideoSave) {
    this.boostDuration = lteRewardedBoostSeconds();
    this.boostMultiplier = runtime.evaluate('AdBonusMultiplier').toNumber();
    this.state = {
      adBoostSecondsLeft: saved?.adBoostSecondsLeft ?? 0,
      blueCashAdSecondsLeft: saved?.blueCashAdSecondsLeft ?? 0,
      lastAdBoostGrant: saved?.lastAdBoostGrant,
      lastBlueCashAdGrant: saved?.lastBlueCashAdGrant,
      ...(saved?.earlierAdGrants?.length ? { earlierAdGrants: saved.earlierAdGrants } : {}),
    };
    if (![this.state.adBoostSecondsLeft, this.state.blueCashAdSecondsLeft].every(v => Number.isFinite(v) && v >= 0))
      throw new Error('Invalid saved event ad duration');
    this.restore(this.state);
    runtime.setAdBoost(this.state.adBoostSecondsLeft > 0);
  }

  restore(saved: EventVideoSave) {
    this.state = saved;
    this.blueClaims = Number(!!saved.lastBlueCashAdGrant) + (saved.earlierAdGrants?.filter(id => id.startsWith('blue/')).length ?? 0);
  }

  get blueCashLock() {
    const rule = this.runtime.balance.settings.softCurrencyVideoAdProgression;
    return rule && this.runtime.getBusinessProgress(rule.requiredBusinessId).level < rule.requiredBusinessLevel
      ? { stationId: rule.requiredBusinessId, level: rule.requiredBusinessLevel } : undefined;
  }

  get blueCashReward() {
    const settings = this.runtime.balance.settings, rule = settings.softCurrencyVideoAdProgression;
    if (!rule) return settings.softCurrencyVideoAdReward;
    const tier = Math.min(rule.subsequentRewards.length, Math.floor(this.blueClaims / rule.claimsPerLevel));
    return tier === 0 ? settings.softCurrencyVideoAdReward : rule.subsequentRewards[tier - 1];
  }

  private nextBlueCooldown() {
    const { softCurrencyVideoAdIntervalSeconds: interval, softCurrencyVideoAdProgression: rule } = this.runtime.balance.settings;
    if (!rule) return interval.min;
    if (this.blueClaims % rule.claimsPerLevel === 0) return rule.levelCooldownSeconds;
    const tier = Math.min(rule.subsequentRewards.length, Math.floor(this.blueClaims / rule.claimsPerLevel));
    return Math.floor(interval.min + (interval.max - interval.min) * tier / rule.subsequentRewards.length);
  }

  hasReceipt(receipt: string) { return this.state.earlierAdGrants?.includes(receipt) ?? false; }

  addReceipt(receipt: string) { this.state.earlierAdGrants = [...(this.state.earlierAdGrants ?? []), receipt]; }

  alreadyGranted(placement: Placement, id: string) {
    const latest = placement === 'blue' ? this.state.lastBlueCashAdGrant : this.state.lastAdBoostGrant;
    return id === latest || this.hasReceipt(placement + '/' + id);
  }

  grant(placement: Placement, id: string) {
    const state = this.state;
    if (placement === 'boost') {
      if (state.lastAdBoostGrant) this.addReceipt('boost/' + state.lastAdBoostGrant);
      state.lastAdBoostGrant = id;
      state.adBoostSecondsLeft += this.boostDuration;
      this.runtime.setAdBoost(true);
    } else {
      if (state.blueCashAdSecondsLeft > 0 || this.blueCashLock) return false;
      const amount = this.blueCashReward;
      if (state.lastBlueCashAdGrant) this.addReceipt('blue/' + state.lastBlueCashAdGrant);
      state.lastBlueCashAdGrant = id;
      this.blueClaims++;
      state.blueCashAdSecondsLeft = this.nextBlueCooldown();
      this.runtime.collectSoftCurrency(amount);
    }
    return true;
  }
}
