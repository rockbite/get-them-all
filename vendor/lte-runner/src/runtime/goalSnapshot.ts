import BigNumber from "./LteBigNumber";
import { nonNegativeDecimal } from "./runtimeValues";
import type { LteBalance } from "./types";

const SNAPSHOT_LANES = ["easy", "medium", "hard"] as const;

type SnapshotLane = (typeof SNAPSHOT_LANES)[number];

export interface GoalRuntimeSnapshot {
  version: 1;
  lanes: Record<SnapshotLane, GoalLaneSnapshot>;
}

export interface GoalLaneSnapshot {
  completed: number;
  active: GoalActiveSnapshot | null;
}

export interface GoalActiveSnapshot {
  goalId: string;
  progress: string;
  target: string;
}

export interface GoalRuntimeSnapshotSource {
  getCompletedCount(lane: SnapshotLane): number;
  getActiveGoal(lane: SnapshotLane): {
    poolIndex: number;
    goal: { id: string };
    progress: BigNumber;
    target: BigNumber;
  } | null;
}

export interface RestoredGoalActiveSnapshot {
  poolIndex: number;
  progress: BigNumber;
  target: BigNumber;
}

export interface RestoredGoalRuntimeSnapshot {
  completedGoalCount: number;
  lanes: Record<SnapshotLane, {
    completed: number;
    active: RestoredGoalActiveSnapshot | null;
  }>;
}

export function createGoalRuntimeSnapshot(
  source: GoalRuntimeSnapshotSource,
): GoalRuntimeSnapshot {
  const lanes = {} as GoalRuntimeSnapshot["lanes"];
  for (const lane of SNAPSHOT_LANES) {
    const active = source.getActiveGoal(lane);
    lanes[lane] = {
      completed: source.getCompletedCount(lane),
      active: active ? {
        goalId: active.goal.id,
        progress: active.progress.toFixed(),
        target: active.target.toFixed(),
      } : null,
    };
  }
  return { version: 1, lanes };
}

export function restoreGoalRuntimeSnapshot(
  balance: LteBalance,
  snapshot: unknown,
): RestoredGoalRuntimeSnapshot {
  const root = requiredObject(snapshot, "LTE goal save");
  if (root.version !== 1) throw new Error("LTE goal save has an unsupported version.");
  const savedLanes = requiredObject(root.lanes, "LTE goal save lanes");
  const lanes = {} as RestoredGoalRuntimeSnapshot["lanes"];
  const laneLimit = Math.min(SNAPSHOT_LANES.length, balance.season.maxSimultaneousGoals);
  let completedGoalCount = 0;

  for (let index = 0; index < SNAPSHOT_LANES.length; index += 1) {
    const lane = SNAPSHOT_LANES[index];
    const saved = requiredObject(savedLanes[lane], `LTE goal save lane '${lane}'`);
    const completed = saved.completed;
    const pool = balance.season.goalPools[lane];
    if (!Number.isSafeInteger(completed) || (completed as number) < 0 || (completed as number) > pool.length) {
      throw new Error(`LTE goal save lane '${lane}' has an invalid completed count.`);
    }
    if (index >= laneLimit && completed !== 0) {
      throw new Error(`LTE goal save contains progress for disabled lane '${lane}'.`);
    }

    const completedCount = completed as number;
    const expectedGoalId = index < laneLimit ? pool[completedCount] : undefined;
    const active = restoreActiveGoal(saved.active, lane, completedCount, expectedGoalId);
    lanes[lane] = { completed: completedCount, active };
    completedGoalCount += completedCount;
  }
  return { completedGoalCount, lanes };
}

function restoreActiveGoal(
  value: unknown,
  lane: SnapshotLane,
  poolIndex: number,
  expectedGoalId: string | undefined,
): RestoredGoalActiveSnapshot | null {
  if (expectedGoalId === undefined) {
    if (value !== null) throw new Error(`LTE goal save lane '${lane}' should have no active goal.`);
    return null;
  }

  const active = requiredObject(value, `LTE goal save lane '${lane}' active goal`);
  if (active.goalId !== expectedGoalId) {
    throw new Error(`LTE goal save lane '${lane}' expected goal '${expectedGoalId}'.`);
  }
  const target = nonNegativeDecimal(active.target as BigNumber.Value, `LTE goal save '${expectedGoalId}' target`);
  const progress = nonNegativeDecimal(active.progress as BigNumber.Value, `LTE goal save '${expectedGoalId}' progress`);
  if (!target.isGreaterThan(0)) throw new Error(`LTE goal save '${expectedGoalId}' target must be positive.`);
  if (progress.isGreaterThan(target)) throw new Error(`LTE goal save '${expectedGoalId}' progress exceeds its target.`);
  return { poolIndex, progress, target };
}

function requiredObject(value: unknown, label: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error(`${label} must be an object.`);
  }
  return value as Record<string, unknown>;
}
