import BigNumber from "./LteBigNumber";
import type { LteBonusLevel } from "./types";

const ONE = new BigNumber(1);

export function decimal(value: BigNumber.Value, label: string): BigNumber {
  const parsed = new BigNumber(value);
  if (!parsed.isFinite() || parsed.isNaN()) {
    throw new Error(`${label} must be a finite decimal value.`);
  }
  return parsed;
}

export function nonNegativeDecimal(
  value: BigNumber.Value,
  label: string,
): BigNumber {
  const parsed = decimal(value, label);
  if (parsed.isNegative()) throw new Error(`${label} cannot be negative.`);
  return parsed;
}

export function bonusAtLevel(
  levels: readonly LteBonusLevel[],
  level: number,
): LteBonusLevel | null {
  if (levels.length === 0 || level <= 0) return null;
  return levels[Math.min(level, levels.length) - 1] ?? null;
}

export function bonusValue(value: string | null | undefined): BigNumber {
  return value === null || value === undefined
    ? ONE
    : decimal(value, "bonus multiplier");
}

export function uniqueSnapshotRows<T extends { id: string }>(
  rows: readonly T[],
  label: string,
): Map<string, T> {
  if (!Array.isArray(rows)) throw new Error(`Save ${label} must be an array.`);
  const out = new Map<string, T>();
  for (const row of rows) {
    if (!row || typeof row.id !== "string" || !row.id) {
      throw new Error(`Save ${label} contains an invalid id.`);
    }
    if (out.has(row.id)) {
      throw new Error(`Save ${label} contains duplicate id '${row.id}'.`);
    }
    out.set(row.id, row);
  }
  return out;
}
