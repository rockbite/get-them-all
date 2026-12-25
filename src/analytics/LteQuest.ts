import type { ActiveGoal, CrateOpenResult } from '../../vendor/lte-runner/src/runtime';
import { exactToSave } from '../lte/economy/EventAmounts';
import type { QuestClaim } from '../lte/economy/EventReadModel';
import type { AnalyticsParams } from './RockbiteAnalytics';

export type LteQuestClaim = ReturnType<typeof lteQuestClaim>;

/** The goal belongs to the lane before it advanced. Its successor can skip already satisfied objectives. */
export function lteQuestClaim(goal: ActiveGoal, claim: QuestClaim, rolled: CrateOpenResult | null) {
  // opening() maps rewards in order. Keep its game names and the runner's unrounded quantities.
  const items = claim.box && rolled ? claim.box.rewards.map(({ kind, id }, index) => ({
    kind, id, amount: exactToSave(rolled.rewards[index].quantity),
  })) : [];
  if (claim.managerUnlocked) items.push({ kind: 'manager', id: claim.managerUnlocked, amount: '1' });
  // Mirror the main quest's scalar payout when there is one currency alongside any cards.
  const currencies = items.filter(item => item.kind === 'blue-cash' || item.kind === 'event-rings' || item.kind === 'gems');
  return {
    action: 'claimed',
    quest_id: claim.questId,
    quest_lane: claim.lane,
    quest_number: goal.poolIndex + 1,
    quest_type: goal.requirementType,
    quest_subject_id: goal.subjectId,
    quest_target: exactToSave(goal.target),
    ...(currencies.length === 1 && { reward_currency: currencies[0].kind, reward_amount: currencies[0].amount }),
    reward_box_id: claim.box?.boxId ?? null,
    reward_box_kind: claim.box?.boxKind ?? null,
    reward_manager_id: claim.managerUnlocked,
    reward_items: JSON.stringify(items),
  } as const satisfies AnalyticsParams;
}
