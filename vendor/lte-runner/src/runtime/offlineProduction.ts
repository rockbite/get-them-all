import BigNumber from "./LteBigNumber";
import type { LteRuntime } from "./LteRuntime";
import type { LteRuntimeSnapshot } from "./snapshot";

const ZERO = new BigNumber(0);

/** Applies saved wall-clock time to automated production after a successful restore. */
export function applyOfflineAutomatedProduction(
  runtime: LteRuntime,
  snapshot: LteRuntimeSnapshot,
  nowMs: number,
): BigNumber {
  if (snapshot.version === 1 || snapshot.paused) return ZERO;
  const elapsedSeconds = Math.max(0, nowMs - snapshot.savedAtMs)
    / 1_000
    * snapshot.timeScale;
  if (elapsedSeconds <= 0) return ZERO;
  const earnedBefore = runtime.lifetimeCashEarned;
  runtime.advanceAutomatedProduction(elapsedSeconds);
  return runtime.lifetimeCashEarned.minus(earnedBefore);
}
