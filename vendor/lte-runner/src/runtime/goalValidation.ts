import { nonNegativeDecimal } from "./runtimeValues";
import BigNumber from "./LteBigNumber";
import type { GoalRuntimeEvent, GoalWorldState } from "./GoalRuntime";

export function validateGoalWorld(world: GoalWorldState): void {
  nonNegativeDecimal(world.idleCurrency, "goal world idle currency");
  nonNegativeDecimal(world.cashPerSecond, "goal world cash per second");
  if (!Array.isArray(world.businesses)) throw new Error("Goal world businesses must be an array.");
  if (!Array.isArray(world.characters)) throw new Error("Goal world characters must be an array.");
}

export function validateGoalEvent(event: GoalRuntimeEvent): void {
  if ("amount" in event) nonNegativeDecimal(event.amount, `goal event '${event.type}' amount`);
  if ("count" in event && event.count !== undefined) {
    if (!Number.isSafeInteger(event.count) || event.count <= 0) {
      throw new Error(`Goal event '${event.type}' count must be a positive safe integer.`);
    }
  }
  if (event.type === "idle-currency-collected") {
    nonNegativeDecimal(event.balanceAfter, "goal event idle currency balance");
    if (event.collections !== undefined && (!new BigNumber(event.collections).isInteger() || new BigNumber(event.collections).lte(0) ||
        (typeof event.collections === "number" && !Number.isSafeInteger(event.collections)))) {
      throw new Error("Goal idle currency collection count must be a positive exact integer.");
    }
  }
}
