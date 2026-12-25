import { BigNumber } from '../../src/game-data/BigNumber';
import { LevelRun } from '../../src/game/economy/LevelRun';
import { doorUpgradeIds } from '../../src/game/economy/types';
import { config } from './config';
import { available, buy, priceOf, type Purchase } from './purchases';

/** Rings per second the player counts on from a run in this state. */
export type Income = (run: LevelRun, out: BigNumber) => BigNumber;

/** A gain this small beside the income is arithmetic noise, not a gain. */
const noise = 1e-9;

const copyOf = (run: LevelRun) => new LevelRun(run.def, run.snapshot());

interface Option {
  purchase: Purchase;
  price: BigNumber;
  /** Income it adds by itself. */
  gain: BigNumber;
  /** Income added per ring spent: its own, or that of the pair it opens if that is better. Zero when it adds nothing. */
  value: BigNumber;
}

/**
 * The "best value" player. The goal is the purchase that adds the most income per ring spent, of
 * the options in the player's saving horizon. The caller waits until the returned purchase can be paid for.
 *
 * - A door upgrade that opens another one is also judged as the pair, so gear is bought for the
 *   motor it leads to.
 * - When nothing adds income, the goal is the cheapest station step: every station must reach
 *   max level to finish. Once they all have, the goal is the finish price.
 * - On the way to the goal the player buys anything that brings the goal closer: a purchase that
 *   pays for itself before the goal would otherwise be reached. `rings` is what the wallet holds.
 *   With `config.buysOnTheWay` off, the player does this only on the way to the finish price.
 */
export function choose(run: LevelRun, income: Income, rings: BigNumber): Purchase {
  const now = income(run, new BigNumber()), least = new BigNumber().set(now).mul(noise);
  const after = new BigNumber(), cost = new BigNumber(), pair = new BigNumber();

  /** The income `state` adds, or zero when it adds none. */
  function gained(state: LevelRun, out: BigNumber) {
    // Subtracting can leave a remainder that is not normalized; dividing normalizes it.
    income(state, out).sub(now).div(1);
    return least.lessThen(out) ? out : out.set(0);
  }

  let offers = available(run);
  if (config.buysOnTheWay && run.def.campaign && !run.stationsMaxed) {
    // While ranks remain, an active buyer reviews goals within a medium beat. A required
    // rank is always in scope, even if its own save takes longer. Without that floor a
    // zero-gain rank before a star or transport change can strand the buyer on an optional
    // shop entry whose seemingly best ROI requires several weeks of uninterrupted saving.
    const budget = new BigNumber().set(now).mul(config.beatTargets.medium).add(rings);
    let cheapestRank: BigNumber | undefined;
    for (const offer of offers) {
      if (offer.kind !== 'station') continue;
      const price = priceOf(run, offer);
      if (!cheapestRank || price.lessThen(cheapestRank)) cheapestRank = price;
    }
    if (cheapestRank && budget.lessThen(cheapestRank)) budget.set(cheapestRank);
    offers = offers.filter(offer => !budget.lessThen(priceOf(run, offer)));
  }
  const options = offers.map((purchase): Option => {
    const next = copyOf(run), price = new BigNumber().set(priceOf(run, purchase));
    buy(next, purchase);
    const gain = gained(next, new BigNumber()), value = new BigNumber().set(gain).div(price);
    if (purchase.kind === 'door') {
      for (const id of doorUpgradeIds) {
        if (run.doorOffered(id) || !next.doorOffered(id)) continue;
        const second: Purchase = { kind: 'door', id }, then = copyOf(next);
        buy(then, second);
        gained(then, pair).div(cost.set(price).add(priceOf(next, second)));
        if (value.lessThen(pair)) value.set(pair);
      }
    }
    return { purchase, price, gain, value };
  });

  let goal: Purchase = { kind: 'finish' }, goalPrice = run.finishPrice;
  if (!run.stationsMaxed) {
    let best: Option | undefined;
    for (const option of options) if (option.value.compareToNumber(0) > 0 && (!best || best.value.lessThen(option.value))) best = option;
    if (!best) {
      for (const option of options) {
        if (option.purchase.kind === 'station' && (!best || option.price.lessThen(best.price))) best = option;
      }
    }
    if (!best) throw new Error(`${run.def.id}: no station can be upgraded, yet not every station is at max level`);
    goal = best.purchase;
    goalPrice = best.price;
  }
  if (!config.buysOnTheWay && !run.stationsMaxed) return goal;

  // Seconds until the goal is paid for, going straight to it and going by way of each other purchase.
  const seconds = (amount: BigNumber, rate: BigNumber) =>
    amount.compareToNumber(0) <= 0 ? 0 : rate.compareToNumber(0) <= 0 ? Infinity : pair.set(amount).div(rate).toNativeFloat();
  const straight = seconds(cost.set(goalPrice).sub(rings).div(1), now);
  let detour: Option | undefined;
  for (const option of options) {
    if (option.purchase === goal || option.gain.compareToNumber(0) <= 0 || (detour && !detour.value.lessThen(option.value))) continue;
    // Wait for the detour, pay for it, then save for the goal at the higher income.
    const first = seconds(cost.set(option.price).sub(rings).div(1), now);
    const left = cost.set(rings).sub(option.price).div(1);
    if (left.compareToNumber(0) < 0) left.set(0);
    const rest = seconds(left.negate().add(goalPrice).div(1), after.set(now).add(option.gain));
    if (first + rest < straight) detour = option;
  }
  return detour ? detour.purchase : goal;
}
