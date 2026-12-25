import { rewardPayload, type AwardAccount, type AppliedItem } from '../../game/rewards/RewardPayload';
import type { AwardItem } from '../contract/awards';

export type { AwardAccount, AppliedItem } from '../../game/rewards/RewardPayload';

export function unsupportedItem(items: readonly AwardItem[]) {
  for (const item of items) {
    const reason = rewardPayload(item).unavailable;
    if (reason) return reason;
  }
}

export function applyAwardItems(account: AwardAccount, items: readonly AwardItem[],
  position: { city: number; clearedVenues: number }, random = Math.random): AppliedItem[] {
  const grants = items.map(item => {
    const grant = rewardPayload(item).grant;
    if (!grant) throw new Error('Unsupported award');
    return grant;
  });
  return grants.map(grant => grant(account, position, random));
}
