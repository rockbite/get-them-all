import type BigNumber from "./LteBigNumber";
import type { CrateOpenResult } from "./CrateRuntime";

export interface BusinessProgress {
  readonly id: string;
  level: number;
  cardLevel: number;
  automated: boolean;
  running: boolean;
  cycleElapsedSeconds: number;
  /** Transient exact phase for deterministic authority ticks; native adapters encode it numerically. */
  preciseCycleElapsedSeconds?: string;
}

export interface BusinessStats {
  payout: BigNumber;
  payoutPerSecond: BigNumber;
  payoutMultiplier: BigNumber;
  breakpointMultiplier: BigNumber;
  speedMultiplier: BigNumber;
  discountMultiplier: BigNumber;
  durationSeconds: number;
  nextLevelCost: BigNumber | null;
  nextBreakpointLevel: number | null;
  nextBreakpointMultiplier: string | null;
  maxLevel: number;
}

export interface BusinessLevelAdvanceResult {
  readonly levelsAdded: number;
  readonly openedBreakpointCrates: readonly CrateOpenResult[];
}

export interface AutomationStatus {
  available: boolean;
  purchased: boolean;
  cost: BigNumber;
  reason: string | null;
}
