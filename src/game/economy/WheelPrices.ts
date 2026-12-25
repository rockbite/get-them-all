import { balanceAmount } from '../../game-data/balance/amount';
import { BigNumber } from '../../game-data/BigNumber';
import { wheel as book, earlyWheel as v9Prices } from '../../game-data/balance/runtime';
import { doorUpgradeIds, type DoorUpgrade } from './types';

export function campaignWheelPrices(city: number, level: number, earlyV9Wheel = false, earlyGameEnabled = false) {
  // City one of Android 0.1.9 (495efe5); the combined treatment also covers level 3.
  const v9 = city === 1 && (earlyGameEnabled ? level < 3 : earlyV9Wheel && level < 2);
  const prices = v9 ? v9Prices : book.prices;
  const caps = book.cities[Math.min(city, book.cities.length) - 1][level];
  const door = {} as Record<DoorUpgrade, BigNumber[]>;
  for (const key of doorUpgradeIds) {
    door[key] = prices[key].slice(0, caps[key]).map(text => balanceAmount(text));
  }
  return {door};
}
