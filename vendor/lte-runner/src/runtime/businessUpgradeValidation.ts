import BigNumber from "./LteBigNumber";

/** Missing tables preserve old balances; an authored table must cover every station level. */
export function validateBusinessUpgradeCosts(value: unknown, businesses: readonly unknown[]): void {
  if (value === undefined) return;
  const root = object(value, "businessUpgrades");
  if (!Array.isArray(root.costs)) throw new Error("businessUpgrades.costs must be an array.");
  const levelsByRarity = new Map<number, Set<number>>();
  root.costs.forEach((raw: unknown, index: number) => {
    const label = `businessUpgrades.costs[${index}]`;
    const table = object(raw, label);
    const rarity = integer(table.rarity, `${label}.rarity`, 0);
    if (levelsByRarity.has(rarity)) throw new Error(`Duplicate business upgrade rarity '${rarity}'.`);
    if (!Array.isArray(table.levels)) throw new Error(`${label}.levels must be an array.`);
    const levels = new Set<number>();
    table.levels.forEach((rawCost: unknown, costIndex: number) => {
      const costLabel = `${label}.levels[${costIndex}]`;
      const cost = object(rawCost, costLabel);
      const level = integer(cost.level, `${costLabel}.level`, 2);
      if (levels.has(level)) throw new Error(`Duplicate business upgrade level '${rarity}:${level}'.`);
      if (level !== costIndex + 2) throw new Error(`${label} levels must be consecutive from level 2.`);
      levels.add(level);
      amount(cost.cards, `${costLabel}.cards`, true);
      amount(cost.softCurrency, `${costLabel}.softCurrency`, false);
    });
    levelsByRarity.set(rarity, levels);
  });
  for (const raw of businesses) {
    const business = object(raw, "business");
    const rarity = integer(business.rarity, `business '${String(business.id)}' rarity`, 0);
    if (!Array.isArray(business.cardBonuses)) throw new Error("Business cardBonuses must be an array.");
    for (let level = 2; level <= business.cardBonuses.length; level += 1) {
      if (!levelsByRarity.get(rarity)?.has(level)) {
        throw new Error(`Business '${String(business.id)}' is missing upgrade costs: rarity ${rarity} upgrade cost for level ${level}.`);
      }
    }
  }
}

function object(value: unknown, label: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error(`${label} must be an object.`);
  }
  return value as Record<string, unknown>;
}

function integer(value: unknown, label: string, minimum: number): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < minimum) {
    throw new Error(`${label} must be an integer >= ${minimum}.`);
  }
  return value;
}

function amount(value: unknown, label: string, positiveInteger: boolean): void {
  if (typeof value !== "string") throw new Error(`${label} must be a decimal string.`);
  const parsed = new BigNumber(value);
  if (!parsed.isFinite() || parsed.isNegative()
    || (positiveInteger && (!parsed.isInteger() || parsed.isZero()))) {
    throw new Error(`${label} must be ${positiveInteger ? "a positive integer" : "a non-negative amount"}.`);
  }
}
