import type { BigNumber } from '../game-data/BigNumber';

/**
 * Analytics fields carry plain numbers. A BigNumber holds about twelve digits,
 * so rounding to twelve drops its float noise: 5.999999999999999 is sent as 6.
 */
export function analyticsAmount(amount: BigNumber): number {
  return Number(amount.toNativeFloat().toPrecision(12));
}
