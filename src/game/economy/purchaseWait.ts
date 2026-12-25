import { BigNumber } from '../../game-data/BigNumber';
import type { GameSession } from '../GameSession';
import { doorUpgradeIds } from './types';

/** Seconds until production covers the cheapest currently unfunded campaign purchase. */
export function secondsToNextPurchase(game: GameSession) {
  const cheaperWait = (price: BigNumber | undefined, best: BigNumber | undefined) =>
    price && !game.wallet.canAfford(price) && (!best || price.lessThen(best)) ? price : best;
  const { run } = game, { upgrades } = game.level;
  let next: BigNumber | undefined;
  for (let i = 0; i < run.stationLevels.length; i++) next = cheaperWait(run.stationCost(i), next);
  for (let k = 0; k < upgrades.length; k++) {
    if (!upgrades[k].gemOffer && run.upgradeOffered(upgrades[k])) next = cheaperWait(run.upgradePrice(upgrades[k].id), next);
  }
  for (let k = 0; k < doorUpgradeIds.length; k++) {
    if (run.doorOffered(doorUpgradeIds[k])) next = cheaperWait(run.doorPrice(doorUpgradeIds[k]), next);
  }
  if (!next) return Infinity;
  const missing = BigNumber.pool(next).sub(game.wallet.rings), income = run.productionPerSecond(BigNumber.pool());
  const multiplier = BigNumber.pool(game.doorIncomeMultiplier);
  income.mul(multiplier); multiplier.free();
  const seconds = income.compareToNumber(0) > 0 ? missing.div(income).toNativeFloat() : Infinity;
  missing.free();
  income.free();
  return seconds;
}
