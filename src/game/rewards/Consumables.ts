import { BigNumber } from '../../game-data/BigNumber';
import { progression as balance } from '../../game-data/balance/runtime';
import { consumableDeliveries, isConsumableId, maxConsumablesPerReward, type ConsumableId, type ConsumableReward, type TimedConsumableReward } from './RewardItem';

export const consumables = {
  doubleIncome: balance.consumables.doubleIncome,
  fivefoldIncome: balance.consumables.fivefoldIncome,
  superDoor: balance.consumables.superDoor,
};

export type ConsumableTimers = Partial<Record<ConsumableId, number>>;
export type ConsumableStock = Partial<Record<ConsumableId, BigNumber>>;

export function remainingSeconds(timers: ConsumableTimers, id: ConsumableId, now: number) {
  return Math.max(0, ((timers[id] ?? 0) - now) / 1000);
}

export function timedIncomeMultiplier(timers: ConsumableTimers, now: number) {
  const double = remainingSeconds(timers, 'doubleIncome', now) > 0 ? consumables.doubleIncome.multiplier : 1;
  const fivefold = remainingSeconds(timers, 'fivefoldIncome', now) > 0 ? consumables.fivefoldIncome.multiplier : 1;
  return double * fivefold;
}

export function addTimedEffect(timers: ConsumableTimers, id: ConsumableId, now: number, seconds: number) {
  const until = Math.max(now, timers[id] ?? 0) + seconds * 1000;
  if (!Number.isSafeInteger(seconds) || seconds < 1 || !Number.isSafeInteger(until)) throw new RangeError('Invalid consumable expiry');
  return { ...timers, [id]: until };
}

export function atTimerLimit(timers: ConsumableTimers, id: ConsumableId, now: number) {
  return remainingSeconds(timers, id, now) + consumables[id].seconds > balance.consumables.maxBankedSeconds;
}

/** Purchases and voluntary uses bank at most two hours per item. */
export function extendTimer(timers: ConsumableTimers, id: ConsumableId, now: number) {
  if (!atTimerLimit(timers, id, now)) return addTimedEffect(timers, id, now, consumables[id].seconds);
}

export interface ConsumableAccount {
  consumableUntil?: ConsumableTimers;
  consumableStock?: ConsumableStock;
}

/** Called inside the source's save transaction. An earned instant grant always receives its full duration. */
export function applyConsumable(account: ConsumableAccount, reward: ConsumableReward | TimedConsumableReward, now: number) {
  const { id, count, delivery } = reward;
  if (!isConsumableId(id) || !consumableDeliveries.includes(delivery) ||
      !Number.isSafeInteger(count) || count < 1 || count > maxConsumablesPerReward) throw Error('Invalid consumable reward');
  if (delivery === 'activate') {
    const seconds = 'secondsPerUse' in reward ? reward.secondsPerUse : consumables[id].seconds;
    account.consumableUntil = addTimedEffect(account.consumableUntil ?? {}, id, now, seconds * count);
  } else account.consumableStock = { ...account.consumableStock,
    [id]: new BigNumber().set(account.consumableStock?.[id] ?? BigNumber.ZERO).add(new BigNumber().set(count)).round() };
}
