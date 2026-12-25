import type { AwardItem } from '../../lte/contract/awards';
import { rewardPayload } from '../../game/rewards/RewardPayload';
import { formatRings } from '../../game-data/formatAmount';

export function rewardItemView(item: AwardItem) {
  const reward = rewardPayload(item);
  return { icon: reward.icon, quantity: reward.unavailable ? '?' : formatRings(reward.quantity), label: reward.label };
}
