import type { GameAnalytics } from '../../analytics/GameAnalytics';
import type { AnalyticsParams } from '../../analytics/RockbiteAnalytics';
import { dailyTemplate, type DailyQuest, type DailyQuestState } from './DailyQuestData';

export function dailyQuestDate(day: number) {
  const date = new Date(day);
  return date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0') + '-' + String(date.getDate()).padStart(2, '0');
}
export function recordDailyQuest(analytics: GameAnalytics, state: DailyQuestState, quest: DailyQuest, action: string, extra?: AnalyticsParams) {
  const row = dailyTemplate(quest.id);
  analytics.record('daily_quest', { action, quest_day: dailyQuestDate(state.day), quest_day_number: state.dayNumber,
    quest_slot: quest.slot, quest_id: quest.id, quest_type: row.type, quest_difficulty: row.difficulty,
    quest_target: quest.target.toSaveString(), quest_progress: quest.progress.toSaveString(),
    reward_type: quest.reward.kind, reward_amount: quest.reward.amount.toSaveString(), from_reroll: quest.fromReroll, ...extra });
}
