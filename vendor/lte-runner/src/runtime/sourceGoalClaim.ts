import type { CrateOpenResult } from "./CrateRuntime";
import type { GoalLane } from "./GoalRuntime";
import type { LteRuntime } from "./LteRuntime";

/** Source quest rewards arrive before activating the next quest in that track. */
export function grantSourceGoalReward(
  runtime: LteRuntime, lane: GoalLane, onOpened?: (result: CrateOpenResult) => void,
): void {
  const crateId = runtime.goals.getActiveGoal(lane)?.goal.reward.crateId;
  if (!crateId) return;
  const result = runtime.grantCrate(crateId);
  onOpened?.(result);
}
