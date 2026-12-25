import BigNumber from "./LteBigNumber";
import type { LteBalanceExpressions } from "./balanceExpressions";
import type {
  BusinessLevelAdvanceResult,
  BusinessProgress,
  BusinessStats,
} from "./businessTypes";
import { calculateBusinessPurchaseCost } from "./businessPurchaseCost";
import type { CrateOpenResult } from "./CrateRuntime";
import { setBusinessLevelProgress } from "./progressionMutations";
import type { LteBalance, LteBusiness } from "./types";

export type BusinessAdvanceMode = "active" | "automated" | "manual";

export interface BusinessAdvanceHost {
  getProgress(id: string): BusinessProgress;
  getStats(id: string): BusinessStats;
  collect(amount: BigNumber, businessId: string, collections: BigNumber.Value): void;
}

export function purchaseCostAtBusinessProgress(
  business: LteBusiness,
  progress: BusinessProgress,
  requestedCount: number,
  discount: BigNumber,
): BigNumber {
  if (!Number.isInteger(requestedCount) || requestedCount <= 0) {
    throw new Error("LTE purchase count must be a positive integer.");
  }
  const maxLevel = business.active.breakpoints.at(-1)?.level ?? 3000;
  const count = Math.min(requestedCount, maxLevel - progress.level);
  return count <= 0
    ? discount.multipliedBy(0)
    : calculateBusinessPurchaseCost(business, progress.level, count, discount);
}

export function maxAffordableBusinessLevels(
  availableLevels: number,
  canAfford: (count: number) => boolean,
): number {
  let low = 0;
  let high = availableLevels;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (canAfford(middle)) low = middle;
    else high = middle - 1;
  }
  return low;
}

export function advanceBusinessLevelProgress(
  business: LteBusiness,
  progress: BusinessProgress,
  requestedCount: number,
): { readonly levelsAdded: number; readonly crossedBreakpointCount: number } {
  if (!Number.isInteger(requestedCount) || requestedCount <= 0) {
    throw new Error("LTE business level advance must be a positive integer.");
  }
  const previousLevel = progress.level;
  const maxLevel = business.active.breakpoints.at(-1)?.level ?? 3000;
  const nextLevel = Math.min(maxLevel, previousLevel + requestedCount);
  const levelsAdded = nextLevel - previousLevel;
  if (levelsAdded === 0) return { levelsAdded: 0, crossedBreakpointCount: 0 };
  setBusinessLevelProgress(business.id, progress, nextLevel, maxLevel);
  let crossedBreakpointCount = 0;
  for (const breakpoint of business.active.breakpoints) {
    if (breakpoint.level > nextLevel) break;
    if (breakpoint.level > previousLevel) crossedBreakpointCount += 1;
  }
  return { levelsAdded, crossedBreakpointCount };
}

export function advanceBusinessLevelsWithRewards(
  business: LteBusiness,
  progress: BusinessProgress,
  requestedCount: number,
  grantCrate: (crateId: string) => CrateOpenResult,
  onLevelsAdded: (count: number) => void,
): BusinessLevelAdvanceResult {
  const previousLevel = progress.level;
  const advance = advanceBusinessLevelProgress(business, progress, requestedCount);
  const openedBreakpointCrates: CrateOpenResult[] = [];
  const sequence = business.active.breakpointRewardCrateIds;
  const crateId = business.active.breakpointCrateId;
  if (sequence) {
    for (let index = 0; index < business.active.breakpoints.length; index += 1) {
      const breakpoint = business.active.breakpoints[index]!;
      if (breakpoint.level > progress.level) break;
      if (breakpoint.level <= previousLevel) continue;
      const rewardId = sequence[(index + 1) % sequence.length];
      if (!rewardId) throw new Error(`LTE business '${business.id}' has an empty breakpoint reward sequence.`);
      openedBreakpointCrates.push(grantCrate(rewardId));
    }
  } else {
    for (let index = 0; crateId && index < advance.crossedBreakpointCount; index += 1) {
      openedBreakpointCrates.push(grantCrate(crateId));
    }
  }
  if (advance.levelsAdded > 0) onLevelsAdded(advance.levelsAdded);
  return { levelsAdded: advance.levelsAdded, openedBreakpointCrates };
}

/** Advances retained business cycles without advancing shop, crate, or trade clocks. */
export function advanceBusinessProduction(
  businesses: readonly LteBusiness[],
  deltaSeconds: number,
  mode: BusinessAdvanceMode,
  host: BusinessAdvanceHost,
  exactTime = false,
  exactDeltaSeconds?: BigNumber,
): boolean {
  let changed = false;
  for (const business of businesses) {
    const progress = host.getProgress(business.id);
    if (
      progress.level === 0 ||
      (mode === "automated" && !progress.automated) ||
      (mode === "manual" && progress.automated) ||
      (mode !== "automated" && !progress.automated && !progress.running)
    ) {
      continue;
    }

    const stats = host.getStats(business.id);
    if (exactTime) {
      const total = new BigNumber(progress.preciseCycleElapsedSeconds ?? progress.cycleElapsedSeconds).plus(exactDeltaSeconds ?? deltaSeconds);
      const duration = new BigNumber(stats.durationSeconds);
      let remainder: BigNumber;
      if (progress.automated) {
        const cycles = total.dividedToIntegerBy(duration);
        remainder = total.minus(cycles.times(duration));
        if (cycles.gt(0)) host.collect(stats.payout.times(cycles), business.id, cycles);
      } else if (total.gte(duration)) {
        remainder = duration;
        progress.running = false;
      } else remainder = total;
      progress.preciseCycleElapsedSeconds = remainder.toFixed();
      progress.cycleElapsedSeconds = remainder.toNumber();
      changed = true;
      continue;
    }
    const total = progress.cycleElapsedSeconds + deltaSeconds;
    if (progress.automated) {
      const cycles = Math.floor(total / stats.durationSeconds);
      progress.cycleElapsedSeconds = total - cycles * stats.durationSeconds;
      if (cycles > 0) {
        host.collect(stats.payout.multipliedBy(cycles), business.id, cycles);
      }
    } else if (total >= stats.durationSeconds) {
      progress.cycleElapsedSeconds = stats.durationSeconds;
      progress.running = false;
    } else {
      progress.cycleElapsedSeconds = total;
    }
    changed = true;
  }
  return changed;
}

/** Builds one business's balance context from authored breakpoint and ad modifiers. */
export function createBusinessEconomyContext(
  balance: LteBalance,
  business: LteBusiness,
  level: number,
  economyDefaults: Readonly<Record<string, BigNumber>>,
  formulas: LteBalanceExpressions,
  adBoostEnabled: boolean,
): Record<string, BigNumber> {
  const context: Record<string, BigNumber> = { ...economyDefaults };
  for (const breakpoint of business.active.breakpoints) {
    if (breakpoint.level > level) break;
    for (const modifier of breakpoint.modifiers) {
      context[modifier.target] = formulas.evaluate(modifier.expression, context);
    }
  }
  if (adBoostEnabled) {
    const modifier = balance.monetization.adBonus.modifier;
    context[modifier.target] = formulas.evaluate(modifier.expression, context);
  }
  return context;
}
