export const PROG_LEVEL_THRESHOLDS: readonly number[] = [
  2, 3, 4, 5, 6, 7, 10, 12, 16, 19, 23, 29, 34, 38, 41, 47,
];

export const RV_COUNT_THRESHOLDS: readonly number[] = [5, 10, 20, 30, 40, 50, 60];

export const REVENUE_MILESTONES_USD: readonly number[] = [2, 5, 10, 15];

export function crossedThresholds(
  thresholds: readonly number[],
  value: number,
  fired: readonly number[],
): number[] {
  return thresholds.filter((threshold) => value >= threshold && !fired.includes(threshold));
}
