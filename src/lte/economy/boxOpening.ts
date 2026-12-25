import type { CrateOpenResult } from '../../../vendor/lte-runner/src/runtime';
import { BigNumber } from '../../game-data/BigNumber';
import { toGame } from './EventAmounts';
import type { BoxOpening, EventReward } from './EventReadModel';

export function opening(crate: CrateOpenResult): BoxOpening {
  return {
    boxId: crate.crateId,
    boxKind: crate.displayType,
    rewards: crate.rewards.map((reward): EventReward => {
      const amount = toGame(reward.quantity, new BigNumber());
      if (reward.kind === 'card')
        return { amount, id: reward.assetId, kind: reward.cardKind === 'business' ? 'station-card' : 'manager-card' };
      if (reward.kind === 'character') return { amount, id: reward.characterId, kind: 'manager' };
      return {
        amount,
        kind: reward.kind === 'idle-currency' ? 'event-rings' : reward.kind === 'soft-currency' ? 'blue-cash' : 'gems',
      };
    }),
  };
}
