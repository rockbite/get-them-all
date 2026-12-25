import { BigNumber } from '../../game-data/BigNumber';
import type { LevelRun } from './LevelRun';

export interface Flow {
  /** Walkers per second let through, for each station. */
  admitted: number[];
  /** Walkers per second let through in total. */
  walkers: number;
  /** The stations send more than the door passes. */
  doorLimited: boolean;
}

/** Estimate a shared queue without simulating positions. In steady traffic each
 * station contributes its share of arrivals, at its own per-passenger fare. */
export function steadyFlow(run: LevelRun, doorCapacity: number, out: Flow, rings: BigNumber): void {
  const demand = run.totalSlotsPerSecond;
  const sparse = demand <= doorCapacity;
  const arrivals = sparse ? demand / run.effects.tripTimeFactor(0, 1) : demand;
  const share = demand > 0 ? Math.min(arrivals, doorCapacity) / demand : 1;
  out.doorLimited = arrivals > doorCapacity;
  out.admitted.length = run.stationLevels.length;
  out.walkers = 0;
  rings.set(0);
  const part = BigNumber.pool();
  for (let i = 0; i < out.admitted.length; i++) {
    const through = run.walkersPerSecond(i) * share;
    out.admitted[i] = through;
    out.walkers += through;
    rings.add(part.set(run.stationValue(i)).mul(through));
  }
  const expressFare = sparse ? run.effects.expressFareFactor(0, 1) : 1;
  rings.mul(part.set(expressFare * run.effects.expectedCampaignFareFactor));
  part.free();
}
