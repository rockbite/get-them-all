import BigNumber from "./LteBigNumber";

/** Source formulas must produce positive prices at every purchased station level. */
export function validateBusinessUpgradeCostFormula(
  value: unknown,
  rampingCoefficient: unknown,
  label: string,
): void {
  if (value === undefined) return;
  const formula = object(value, label);
  const a = amount(formula.a, `${label}.a`);
  const b = amount(formula.b, `${label}.b`);
  const c = amount(formula.c, `${label}.c`);
  const ramp = amount(rampingCoefficient, `${label} rampingCoefficient`);
  if (a.isZero() && b.isZero()) fail(`${label} must have a positive a or b.`);
  if (c.isZero()) fail(`${label}.c must be positive.`);
  if (ramp.isZero()) fail(`${label} rampingCoefficient must be positive.`);
  if (!Number.isSafeInteger(formula.levelOffset) || (formula.levelOffset as number) < -1) {
    fail(`${label}.levelOffset must be an integer >= -1.`);
  }
}

/** An explicit override is complete; missing rows never fall back to shared rarity costs. */
export function validateCharacterUpgradeCosts(
  value: unknown,
  maximumLevel: number,
  label: string,
): void {
  if (!Array.isArray(value)) fail(`${label} must be an array.`);
  if (value.length !== Math.max(0, maximumLevel - 1)) {
    fail(`${label} must cover every upgrade through level ${maximumLevel}.`);
  }
  for (let index = 0; index < value.length; index += 1) {
    const rowLabel = `${label}[${index}]`;
    const cost = object(value[index], rowLabel);
    if (cost.level !== index + 2) fail(`${label} levels must be consecutive from level 2.`);
    const cards = amount(cost.cards, `${rowLabel}.cards`);
    if (!cards.isInteger() || cards.isZero()) fail(`${rowLabel}.cards must be a positive integer.`);
    amount(cost.softCurrency, `${rowLabel}.softCurrency`);
  }
}

function object(value: unknown, label: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    fail(`${label} must be an object.`);
  }
  return value as Record<string, unknown>;
}

function amount(value: unknown, label: string): BigNumber {
  if (typeof value !== "string" || value.length === 0) fail(`${label} must be a decimal string.`);
  const parsed = new BigNumber(value);
  if (!parsed.isFinite() || parsed.isNegative()) fail(`${label} must be a finite non-negative amount.`);
  return parsed;
}

function fail(message: string): never {
  throw new Error(`Invalid LTE balance: ${message}`);
}
