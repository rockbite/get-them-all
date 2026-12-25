import { BigNumber } from '../../src/game-data/BigNumber';
import { awayHoursCap, dailyCashRewards, secondsPerAwayCash } from '../../src/game/managers/ManagerEconomy';
import { supplyRunRules } from '../../src/game/offers/SupplyRunData';

export interface RecurringOptions {
  /** Hours elapsed between leaving and returning to the campaign each day. */
  awayHours: number;
  dailyClaim: boolean;
  rewardedAds: boolean;
  /** First day on which the shop (venue 2) and Supply Run (venue 5) can be visited. */
  shopDay?: number;
  supplyRunDay?: number;
}

/** Daily visits, with one modeled absence ending on each day after installation. */
export function recurringRewards(day: number, options: RecurringOptions) {
  if (!Number.isSafeInteger(day) || day < 1 || !Number.isFinite(options.awayHours)
      || options.awayHours < 0 || options.awayHours > 24) throw new RangeError('Invalid daily attendance');

  // A partial banknote persists across returns. Only settled away intervals accrue cash.
  const away = new BigNumber();
  const elapsed = Math.floor(Math.min(options.awayHours, awayHoursCap) * 3600);
  if (day > 1) {
    const carriedSeconds = ((day - 2) * elapsed) % secondsPerAwayCash;
    const seconds = elapsed + carriedSeconds;
    away.set(seconds - seconds % secondsPerAwayCash).div(new BigNumber().set(secondsPerAwayCash)).round();
  }

  const daily = new BigNumber(), dailyAd = new BigNumber();
  if (options.dailyClaim && day >= (options.shopDay ?? 1)) {
    daily.set(dailyCashRewards.free);
    if (options.rewardedAds) dailyAd.set(dailyCashRewards.ad);
  }

  const supplyRun = new BigNumber(), gems = new BigNumber();
  const runAgeHours = (day - (options.supplyRunDay ?? 1)) * 24;
  if (runAgeHours >= 0 && runAgeHours % supplyRunRules.recurrenceHours === 0) {
    for (const step of supplyRunRules.steps) {
      if (step.claim === 'iap' || (step.claim === 'ad' && !options.rewardedAds)) break;
      const reward = step.reward;
      if (reward.kind === 'box') throw new Error('Supply Run now grants a pre-purchase box; include its manager draw');
      (reward.kind === 'cash' ? supplyRun : gems).add(new BigNumber(reward.amount));
    }
  }
  return { away, daily, dailyAd, supplyRun, gems };
}
