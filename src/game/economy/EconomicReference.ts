import { balanceAmount } from '../../game-data/balance/amount';
import { BigNumber } from '../../game-data/BigNumber';
import { normalDifficulty } from '../../lte/contract/difficultyVariant';
import { economy, bindBalance } from '../../game-data/balance/runtime';

let tierLevels = economy.tierLevels;
const unlock = new BigNumber(), firstRank = new BigNumber(), earlyDish = new BigNumber(), dish = new BigNumber();
let standGrowth = 0, rankGrowth = 0, earlyDishGrowth = 0, dishGrowth = 0;
bindBalance(() => {
  for (const [key, value] of Object.entries(economy))
    if (typeof value === 'number' && (!Number.isFinite(value) || value <= 0)) throw Error('Invalid city economy field: ' + key);
  if (!economy.tierLevels.length || economy.tierLevels.some((n, i) => !Number.isSafeInteger(n) || n <= (economy.tierLevels[i - 1] ?? 0)))
    throw Error('Economy tier levels must be increasing positive integers.');
  tierLevels = economy.tierLevels;
  unlock.set(balanceAmount(economy.stationUnlock));
  firstRank.set(balanceAmount(economy.firstRankPrice));
  earlyDish.set(balanceAmount(economy.earlyDishValue));
  dish.set(balanceAmount(economy.dishValue));
  standGrowth = Math.fround(economy.standRankGrowth); rankGrowth = Math.fround(economy.rankGrowth);
  earlyDishGrowth = Math.fround(economy.earlyDishGrowth); dishGrowth = Math.fround(economy.dishGrowth);
});

/** Displayed absolute city, with San Francisco / the first city numbered 1. */
export function cityPriceMultiplier(displayedCity: number, out = new BigNumber()) {
  if (!Number.isSafeInteger(displayedCity) || displayedCity < 1) throw new RangeError('City must be a positive integer');
  out.set(displayedCity);
  return displayedCity <= economy.lastEarlyCity ? out.sub(1).mul(economy.earlyPriceStep).add(1)
    : out.sub(economy.latePriceOffset);
}

/** Zero-based venue and station. Current rank 0 opens a station; current rank 1 buys rank 2. */
export function referenceRankPrice(levelIndex: number, station: number, currentRank: number, displayedCity: number, out: BigNumber,
  difficulty = normalDifficulty, stationGrowth?: number) {
  const multiplier = cityPriceMultiplier(displayedCity, BigNumber.pool());
  out.set(levelIndex === 1 ? economy.secondVenuePriceStep : economy.stationPriceStep).pow(station)
    .mul(currentRank === 0 ? unlock : firstRank).mul(multiplier);
  multiplier.free();
  if (difficulty.priceMultiplier !== 1) {
    const factor = BigNumber.pool(difficulty.priceMultiplier);
    out.mul(factor);
    factor.free();
  }
  if (currentRank > 1) {
    const rate = stationGrowth === undefined ? (levelIndex === 0 ? standGrowth : rankGrowth) : Math.fround(stationGrowth);
    const growth = BigNumber.pool(rate).pow(currentRank - 1);
    if (difficulty.smoothEarlyRanks && station === 0) {
      const endPrice = BigNumber.pool(out).mul(growth);
      if (endPrice.compareToNumber(10) <= 0) {
        // Interpolate from rank one's price to the first geometric price above ten.
        let steps = currentRank - 1;
        while (endPrice.compareToNumber(10) <= 0) {
          endPrice.mul(rate);
          steps++;
        }
        out.add(endPrice.sub(out).mul(currentRank - 1).div(steps));
        endPrice.free();
        growth.free();
        return out;
      }
      endPrice.free();
    }
    out.mul(growth);
    growth.free();
  }
  return out;
}

export function referenceFinishPrice(levelIndex: number, lastStation: number, rankCap: number, displayedCity: number, out: BigNumber) {
  return referenceRankPrice(levelIndex, lastStation, rankCap, displayedCity, out).mul(economy.finishPriceFactor);
}

/** Neutral world dish, before the reference restaurant's purchased upgrades or permanent player power. */
export function referenceDishValue(levelIndex: number, station: number, rank: number, out: BigNumber) {
  if (rank === 0) return out.set(0);
  const early = station === 0 && rank <= economy.firstStationEarlyRanks;
  let tiers = 0;
  while (tiers < tierLevels.length && rank >= tierLevels[tiers]) tiers++;
  const stationFactor = BigNumber.pool(levelIndex === 1 ? economy.secondVenueValueStep : economy.stationValueStep).pow(station);
  out.set(early ? earlyDishGrowth : dishGrowth).pow(rank - 1).mul(early ? earlyDish : dish)
    .mul(stationFactor).mul(economy.tierValueFactor ** tiers);
  stationFactor.free();
  return out;
}

/** Preparation seconds for one worker, with uninterrupted orders and no purchased speed upgrades. */
export function referencePrepSeconds(station: number) {
  return economy.prepSecondsPerStation * (station + 1);
}
