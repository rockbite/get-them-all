import { BigNumber } from '../game-data/BigNumber';
import type { EventReward, StationPurchase } from './economy/EventReadModel';

export function mergeStarRewards(stars: StationPurchase['stars']): EventReward[] {
  const merged = new Map<string, EventReward>();
  for (const { box } of stars)
    for (const reward of box.rewards) {
      const key = reward.kind + '/' + (reward.id ?? '');
      const prior = merged.get(key);
      if (prior) prior.amount.add(reward.amount);
      else merged.set(key, { ...reward, amount: new BigNumber().set(reward.amount) });
    }
  return [...merged.values()];
}
