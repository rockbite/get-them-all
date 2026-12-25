import type { LteRuntime } from "./LteRuntime";
import type { CrateRewardApplier } from "./crateRewards";
import { createGoalRuntimeSnapshot } from "./goalSnapshot";
import type { CharacterProgress } from "./ManagerUpgradeRuntime";
import type { GoalWorldState } from "./GoalRuntime";

/** A synchronous external commit can reject a grant without copying production or map state. */
export function withCrateRewardTransaction<T>(
  runtime: LteRuntime,
  inventory: CrateRewardApplier,
  characters: Map<string, CharacterProgress>,
  goalWorld: () => GoalWorldState,
  changed: () => void,
  work: () => T,
  affectedBusiness?: { cardLevel: number },
): T {
  const currencies = {
    cash: runtime.cash, softCurrency: runtime.softCurrency,
    hardCurrency: runtime.hardCurrency, lifetimeCashEarned: runtime.lifetimeCashEarned,
  };
  const cards = inventory.snapshot();
  const businessCardLevel = affectedBusiness?.cardLevel;
  const progress = [...characters.values()].map(character => ({ ...character }));
  const goals = createGoalRuntimeSnapshot(runtime.goals);
  try {
    return work();
  } catch (error) {
    Object.assign(runtime, currencies);
    inventory.restore(cards);
    if (affectedBusiness && businessCardLevel !== undefined) affectedBusiness.cardLevel = businessCardLevel;
    for (const character of progress) Object.assign(characters.get(character.id)!, character);
    runtime.goals.restore(goals, goalWorld());
    changed();
    throw error;
  }
}
