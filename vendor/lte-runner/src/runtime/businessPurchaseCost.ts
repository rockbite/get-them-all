import BigNumber from "./LteBigNumber";
import { decimal } from "./runtimeValues";
import type { LteBusiness } from "./types";

/** Calculates the already-bounded station purchase batch cost. */
export function calculateBusinessPurchaseCost(
  business: LteBusiness,
  currentLevel: number,
  count: number,
  discount: BigNumber,
): BigNumber {
  let level = currentLevel;
  let remaining = count;
  let total = new BigNumber(0);
  if (level === 0) {
    total = decimal(business.buyingCost, `${business.id}.buyingCost`);
    level = 1;
    remaining -= 1;
  }
  if (remaining <= 0) return total;

  const formula = business.upgradeCostFormula;
  if (formula) {
    const ramp = decimal(business.rampingCoefficient, `${business.id}.rampingCoefficient`);
    const first = decimal(formula.a, `${business.id}.upgradeCostFormula.a`)
      .multipliedBy(ramp.exponentiatedBy(level + formula.levelOffset));
    const variableCost = ramp.isEqualTo(1)
      ? first.multipliedBy(remaining)
      : first.multipliedBy(ramp.exponentiatedBy(remaining).minus(1)).dividedBy(ramp.minus(1));
    const fixedCost = decimal(formula.b, `${business.id}.upgradeCostFormula.b`)
      .multipliedBy(remaining);
    return total.plus(variableCost.plus(fixedCost)
      .multipliedBy(decimal(formula.c, `${business.id}.upgradeCostFormula.c`))
      .multipliedBy(discount));
  }

  const base = decimal(
    business.baseUpgradeCost,
    `${business.id}.baseUpgradeCost`,
  ).multipliedBy(discount);
  const ramp = decimal(business.rampingCoefficient, `${business.id}.rampingCoefficient`);
  const first = base.multipliedBy(ramp.exponentiatedBy(level));
  const upgrades = ramp.isEqualTo(1)
    ? first.multipliedBy(remaining)
    : first.multipliedBy(ramp.exponentiatedBy(remaining).minus(1)).dividedBy(ramp.minus(1));
  return total.plus(upgrades);
}
