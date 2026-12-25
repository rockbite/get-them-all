import BigNumber from "./LteBigNumber";
import type { BusinessProgress, BusinessStats } from "./businessTypes";
import type { CharacterProgress } from "./ManagerUpgradeRuntime";
import { bonusValue, decimal } from "./runtimeValues";
import type { LteBusiness, LteCharacter } from "./types";

const ONE = new BigNumber(1);

export type LevelPayoutAdjustment = (business: LteBusiness, level: number, durationSeconds: number, payout: BigNumber) => BigNumber;

export interface BusinessStatsSource {
  readonly adjustLevelPayout?: LevelPayoutAdjustment;
  readonly business: LteBusiness;
  readonly progress: Readonly<BusinessProgress>;
  readonly context: Readonly<Record<string, BigNumber>>;
  readonly profitMultiplier?: number;
  readonly characters: readonly LteCharacter[];
  getCharacterProgress(id: string): Readonly<CharacterProgress>;
  purchaseCost(count: number, discount: BigNumber): BigNumber;
}

/** Calculates one business read model without owning mutable runtime state. */
export function calculateBusinessStats(source: BusinessStatsSource): BusinessStats {
  const { business, progress, context } = source;
  const breakpointMultiplier = context[business.economyVariables.payoutBonus] ?? ONE;
  const timerVariable = context[business.economyVariables.timerReduction] ?? ONE;
  const discountVariable = context[business.economyVariables.upgradeDiscount] ?? ONE;

  let payoutMultiplier = breakpointMultiplier
    .multipliedBy(context.BusinessGlobalBonus ?? ONE)
    .multipliedBy(context.GlobalBonus ?? ONE)
    .multipliedBy(source.profitMultiplier ?? 1);
  let speedMultiplier = timerVariable.multipliedBy(context.GlobalBusinessTimerReduction ?? ONE);
  let discountMultiplier = discountVariable.multipliedBy(context.GlobalBusinessDiscount ?? ONE);

  // TPB Business.GetBusinessPayoutMultiplier / GetBusinessTimerReductionMultiplier
  // multiply all earned rows, just like character perks (see renovation research).
  const businessBonusCount = Math.min(progress.cardLevel, business.cardBonuses.length);
  for (let index = 0; index < businessBonusCount; index += 1) {
    const bonus = business.cardBonuses[index]!;
    payoutMultiplier = payoutMultiplier.multipliedBy(bonusValue(bonus.payoutMultiplier));
    speedMultiplier = speedMultiplier.multipliedBy(bonusValue(bonus.speedMultiplier));
    discountMultiplier = discountMultiplier.multipliedBy(bonusValue(bonus.discountMultiplier));
  }

  for (const character of source.characters) {
    if (character.kind === "repeater") continue;
    if (character.upgradeBusinessId !== business.id && character.businessInfluence !== 2) continue;
    const characterState = source.getCharacterProgress(character.id);
    if (!characterState.owned || characterState.level <= 0) continue;
    // TPB's AbstractCharacterData.GetUpgradePerkMultiplier multiplies each earned row.
    const bonusCount = Math.min(characterState.level, character.cardBonuses.length);
    for (let index = 0; index < bonusCount; index += 1) {
      const bonus = character.cardBonuses[index]!;
      payoutMultiplier = payoutMultiplier.multipliedBy(bonusValue(bonus.payoutMultiplier));
      speedMultiplier = speedMultiplier.multipliedBy(bonusValue(bonus.speedMultiplier));
      discountMultiplier = discountMultiplier.multipliedBy(bonusValue(bonus.discountMultiplier));
    }
  }

  if (!speedMultiplier.isFinite() || speedMultiplier.isLessThanOrEqualTo(0)) {
    throw new Error(`Business '${business.id}' has invalid speed multiplier '${speedMultiplier.toFixed()}'.`);
  }
  if (!discountMultiplier.isFinite() || discountMultiplier.isLessThanOrEqualTo(0)) {
    throw new Error(`Business '${business.id}' has invalid discount multiplier '${discountMultiplier.toFixed()}'.`);
  }

  const durationSeconds = business.baseTimerSeconds / speedMultiplier.toNumber();
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) {
    throw new Error(`Business '${business.id}' has invalid duration '${String(durationSeconds)}'.`);
  }

  const customerCount = Math.max(1, progress.level);
  const standardPayout = decimal(business.basePayout, `${business.id}.basePayout`)
    .multipliedBy(customerCount)
    .multipliedBy(payoutMultiplier);
  const payout = source.adjustLevelPayout?.(business, progress.level, durationSeconds, standardPayout) ?? standardPayout;
  const maxLevel = business.active.breakpoints.at(-1)?.level ?? 3000;
  const nextBreakpoint = business.active.breakpoints.find((breakpoint) => breakpoint.level > progress.level) ?? null;

  return {
    payout,
    payoutPerSecond: payout.dividedBy(durationSeconds),
    payoutMultiplier,
    breakpointMultiplier,
    speedMultiplier,
    discountMultiplier,
    durationSeconds,
    nextLevelCost: progress.level < maxLevel ? source.purchaseCost(1, discountMultiplier) : null,
    nextBreakpointLevel: nextBreakpoint?.level ?? null,
    nextBreakpointMultiplier: nextBreakpoint?.modifiers[0]?.expression ?? null,
    maxLevel,
  };
}
