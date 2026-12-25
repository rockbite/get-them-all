import { bindBalance } from '../../game-data/balance/runtime';
import { balanceAmount } from '../../game-data/balance/amount';
import { BigNumber } from '../../game-data/BigNumber';

export const firstCadenceVisit = 4;
export const questGemInterval = 10;
export const campaignQuestCash = new BigNumber('2');

export interface QuestPayoutState {
  /** First one-based career visit with the ten-claim schedule. */
  fromVisit: number;
  /** Number of ordinary receipts since the last cadence gem. */
  position: number;
}

export interface QuestPayout {
  currency: 'cash' | 'gems';
  amount: BigNumber;
}

/** Older accounts finish their active venue at its quoted prices. Fresh accounts start at visit four. */
export function readQuestPayouts(saved: Partial<QuestPayoutState> | undefined, legacyVisit?: number): QuestPayoutState {
  const fromVisit = saved?.fromVisit;
  if (typeof fromVisit === 'number' && Number.isSafeInteger(fromVisit) && fromVisit >= firstCadenceVisit) {
    const position = saved?.position;
    return { fromVisit, position: typeof position === 'number' && Number.isInteger(position)
      && position >= 0 && position < questGemInterval ? position : 0 };
  }
  return { fromVisit: Math.max(firstCadenceVisit, (legacyVisit ?? 0) + 1), position: 0 };
}

bindBalance(data => { campaignQuestCash.set(balanceAmount(data.rewards.questCash)); });
