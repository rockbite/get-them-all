import { applyConsumable } from '../rewards/Consumables';
import type { PlayerData } from '../../storage/PlayerSave';
import { grantCards, managerDef } from '../managers/ManagerEconomy';
import type { DailyReward } from './DailyQuestData';
import type { AnalyticsParams } from '../../analytics/RockbiteAnalytics';

/** Called inside the inventory transaction; earned boosts have no purchased time-bank cap. */
export function grantDailyReward(data: PlayerData, reward: DailyReward, now: number) {
  switch (reward.kind) {
    case 'manager_cash': data.cash.add(reward.amount).round(); break;
    case 'gems': data.gems.add(reward.amount).round(); break;
    case 'manager_card': grantCards(data, reward.managerId!, 1); break;
    case 'super_door':
    case 'double_income':
    case 'fivefold_income': {
      const id = reward.kind === 'super_door' ? 'superDoor' : reward.kind === 'double_income' ? 'doubleIncome' : 'fivefoldIncome';
      // The authored duration is bounded (300–1200 seconds); currency amounts never narrow.
      applyConsumable(data, { kind: 'consumable', id, count: 1, delivery: 'activate',
        secondsPerUse: Number(reward.amount.toIntegerString()) }, now);
      break;
    }
  }
}
export function dailyCardFields(reward: DailyReward): AnalyticsParams {
  return reward.managerId ? { card_manager_id: reward.managerId, card_rarity: managerDef(reward.managerId).rarity } : {};
}
