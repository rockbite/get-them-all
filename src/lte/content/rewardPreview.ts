import { BigNumber } from '../../game-data/BigNumber';
import { formatRings } from '../../game-data/formatAmount';
import { rewardPayload, type RewardPayload } from '../../game/rewards/RewardPayload';
import type { AwardItem } from '../contract/awards';

export interface PreviewPrize {
  payload: RewardPayload;
  amount: string;
}
export function rewardPreview(tiers: readonly { items: readonly AwardItem[] }[], track: 'stages' | 'ranks'): PreviewPrize[] {
  const grouped = new Map<string, { payload: RewardPayload; low: BigNumber; high: BigNumber }>();
  for (const tier of tiers) for (const item of tier.items) {
    const payload = rewardPayload(item), qty = payload.quantity;
    const group = grouped.get(payload.key);
    if (!group) grouped.set(payload.key, { payload, low: new BigNumber().set(qty), high: new BigNumber().set(qty) });
    else if (track === 'stages') group.high.add(qty).round();
    else {
      if (qty.compareTo(group.low) < 0) group.low.set(qty);
      if (qty.compareTo(group.high) > 0) group.high.set(qty);
    }
  }
  return Array.from(grouped.values(), ({ payload, low, high }) => ({
    payload, amount: payload.unavailable ? '?' : track === 'ranks' && low.compareTo(high) !== 0
      ? formatRings(low) + '-' + formatRings(high) : formatRings(high),
  }));
}
