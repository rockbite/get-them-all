import BigNumber from "./LteBigNumber";
import { advanceBusinessProduction, type BusinessAdvanceHost } from "./businessRuntime";
import type { LteRuntime } from "./LteRuntime";

export interface RuntimeTickOptions {
  readonly deferCardShop?: boolean;
  readonly deferTrades?: boolean;
  readonly exactBusinessClock?: boolean;
  readonly exactDeltaMilliseconds?: number;
  /** Advance timers and manual cycles after the host's AFK production window fills. */
  readonly skipAutomatedProduction?: boolean;
}

type ClockRuntime = Pick<LteRuntime,
  "balance" | "paused" | "timeScale" | "crates" | "cardShop" | "trades" | "collectors"
>;

/** Owns the event clock and isolated production credits, including read-only previews. */
export class RuntimeProductionClock {
  private exactBusinessClock = false;

  constructor(
    private readonly runtime: ClockRuntime,
    private readonly businesses: BusinessAdvanceHost,
    private readonly changed: () => void,
  ) {}

  setExactBusinessClock(): void {
    this.exactBusinessClock = true;
  }

  tick(realDeltaSeconds: number, options: RuntimeTickOptions): void {
    if (this.runtime.paused) return;
    if (!Number.isFinite(realDeltaSeconds) || realDeltaSeconds < 0) {
      throw new Error("LTE tick delta must be a finite non-negative number.");
    }
    const deltaSeconds = realDeltaSeconds * this.runtime.timeScale;
    if (deltaSeconds === 0) return;
    this.runtime.crates.tick(deltaSeconds);
    let changed = options.deferCardShop ? false : this.runtime.cardShop.tick(deltaSeconds);
    if (!options.deferTrades) changed = this.runtime.trades.tick(deltaSeconds) || changed;
    changed = this.runtime.collectors.tick(deltaSeconds) || changed;
    const exactDelta = options.exactDeltaMilliseconds === undefined ? undefined :
      new BigNumber(options.exactDeltaMilliseconds).dividedBy(1000).times(this.runtime.timeScale);
    changed = advanceBusinessProduction(this.runtime.balance.businesses, deltaSeconds,
      options.skipAutomatedProduction ? "manual" : "active", this.businesses,
      options.exactBusinessClock ?? this.exactBusinessClock, exactDelta) || changed;
    if (changed) this.changed();
  }

  advanceCardShop(realDeltaSeconds: number): void {
    if (!Number.isFinite(realDeltaSeconds) || realDeltaSeconds < 0)
      throw new Error("LTE card shop elapsed time must be finite and non-negative.");
    if (this.runtime.paused || realDeltaSeconds === 0) return;
    if (this.runtime.cardShop.tick(realDeltaSeconds * this.runtime.timeScale)) this.changed();
  }

  advanceAutomatedProduction(deltaSeconds: number): void {
    assertProductionCredit(deltaSeconds);
    if (advanceBusinessProduction(this.runtime.balance.businesses, deltaSeconds, "automated",
      this.businesses, this.exactBusinessClock)) this.changed();
  }

  /** Calculates completed cycles only; no clocks, rewards, or progress are mutated. */
  previewAutomatedProduction(deltaSeconds: number): BigNumber {
    assertProductionCredit(deltaSeconds);
    let amount = new BigNumber(0);
    for (const business of this.runtime.balance.businesses) {
      const progress = this.businesses.getProgress(business.id);
      if (progress.level === 0 || !progress.automated) continue;
      const stats = this.businesses.getStats(business.id);
      const cycles = this.exactBusinessClock
        ? new BigNumber(progress.preciseCycleElapsedSeconds ?? progress.cycleElapsedSeconds)
          .plus(deltaSeconds).dividedToIntegerBy(stats.durationSeconds)
        : Math.floor((progress.cycleElapsedSeconds + deltaSeconds) / stats.durationSeconds);
      amount = amount.plus(stats.payout.times(cycles));
    }
    return amount;
  }
}

function assertProductionCredit(deltaSeconds: number): void {
  if (!Number.isFinite(deltaSeconds) || deltaSeconds <= 0) throw new Error(
    "LTE production time credit must be finite and positive.",
  );
}
