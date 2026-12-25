import { BigNumber } from '../../game-data/BigNumber';
import type { CampaignInventory } from '../session/CampaignInventory';
import { rescueLayout, rescueMaximumReward } from './RescueLayout';

/** Highest gem total already credited for each puzzle, stored as lossless BigNumber save text. */
export type RescueRewardClaims = Record<string, string>;

export function readRescueRewardClaims(value: unknown): RescueRewardClaims {
  // Saves from before campaign puzzle rewards have no claims.
  if (value === undefined) return {};
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('Invalid saved puzzle rewards');
  const claims: RescueRewardClaims = {};
  for (const [id, amount] of Object.entries(value)) {
    if (!/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(Number(id)) || typeof amount !== 'string'
      || BigNumber.fromSaveString(amount).compareTo(BigNumber.ZERO) < 0) throw Error('Invalid saved puzzle reward');
    // Keep historical IDs and totals even if a future catalog removes a board or lowers its reward.
    claims[id] = amount;
  }
  return claims;
}

/** Puzzle retries and reopened boards can only raise a player's permanently credited best. */
export class RescueRewards {
  constructor(private readonly inventory: CampaignInventory) {}

  best(id: number, out: BigNumber) {
    const saved = this.inventory.data.puzzleRewards[id];
    return out.set(saved === undefined ? BigNumber.ZERO : BigNumber.fromSaveString(saved));
  }

  claim(id: number, total: BigNumber, onCredit?: (extra: BigNumber) => void) {
    const layout = rescueLayout(id);
    if (total.compareTo(BigNumber.ZERO) < 0) throw Error('Invalid puzzle reward');
    const previous = this.best(id, BigNumber.pool());
    const extra = BigNumber.pool();
    try {
      if (total.compareTo(previous) <= 0) return false;
      if (total.compareTo(rescueMaximumReward(layout)) > 0) throw Error('Invalid puzzle reward');
      extra.set(total).sub(previous);
      this.inventory.commitPermanent(data => {
        data.gems.add(extra);
        data.puzzleRewards = { ...data.puzzleRewards, [id]: total.toSaveString() };
        this.inventory.recordGemReward(extra, 'puzzle:' + id);
        onCredit?.(extra);
      });
      return true;
    } finally { previous.free(); extra.free(); }
  }
}
