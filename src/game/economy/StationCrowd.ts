import { BigNumber } from '../../game-data/BigNumber';
import { preCampaignLevels } from './Balance';
import rankPaths from '../data/crowd-rank-path.json';
import purchaseOrders from '../data/crowd-rank-order.json';
import { routeLifetimes as lifetimes, sixRouteId } from './CampaignRoutes';
import { calibratedCrowdStep, crowdAtStep, crowdBalance, levelCrowdPeak } from './CrowdProgression';
import { denseThreshold } from './DoorCapacity';
import { referencePrepSeconds } from './EconomicReference';
import type { LevelDef } from './types';

interface PurchaseAnchor {
  ranks: number[];
  sales: number[];
  upgrades: string[];
}

interface RankTarget { rank: number; population: BigNumber }
const orders: Record<string, string> = { ...purchaseOrders, [sixRouteId]: purchaseOrders['level-6'].replaceAll('g', '') };
export const campaignRankPaths: Readonly<Record<string, PurchaseAnchor[]>> = {
  ...rankPaths,
  [sixRouteId]: rankPaths['level-6'].map(sample => ({
    ranks: sample.ranks.slice(0, 6), sales: sample.sales.slice(0, 6), upgrades: sample.upgrades,
  })),
};
const cache = new WeakMap<LevelDef, StationCrowd>();

/** One independent nondecreasing live population contribution per station rank. Calibrate at
 * the reference buyer's twelve plateaus; a different purchase order reads the same
 * local rows. An unlock never takes passengers away from an existing station. */
export class StationCrowd {
  readonly peak: BigNumber;
  readonly denseThreshold: number;
  private readonly targets: RankTarget[][];
  /** Global crowd step where the reference buyer reached each local station rank. */
  readonly purchaseSteps: number[][];
  private readonly referenceSales: number[][] = [];
  /** Highest ranks attained by the reference policy while each global plateau was active. */
  private readonly ceilings: BigNumber[][] = [];

  static for(def: LevelDef) {
    if (!def.campaign) return undefined;
    let curve = cache.get(def);
    if (!curve) { curve = new StationCrowd(def); cache.set(def, curve); }
    return curve;
  }

  private constructor(private readonly def: LevelDef) {
    const { displayedCity, levelIndex } = def.campaign!;
    this.peak = levelCrowdPeak(displayedCity, levelIndex + 1);
    this.denseThreshold = denseThreshold(def);
    this.targets = def.stations.map(() => []);
    this.purchaseSteps = def.stations.map(() => []);
    const normalized = def.stations.map(() => new BigNumber());
    const snapshots = campaignRankPaths[def.id], order = orders[def.id];
    // The recorded paths bought the original transport pace upgrades in 15% increments.
    const paceRows = preCampaignLevels[def.campaign!.layoutIndex ?? levelIndex].upgrades.filter(u => u.walkSpeed !== undefined);
    const ranks = def.stations.map((_, i) => i ? 0 : 1);
    const indices = new Map(def.stations.map((s, i) => [s.id, i]));
    const lastRanks = ranks.map(() => 0);
    const startRanks: number[][] = [], endRanks: number[][] = [];
    let lastStep = 0, snapshot = 0;
    if (!snapshots?.length || order?.length !== def.maxStationLevel * ranks.length - 1) {
      throw new Error(`Missing station purchase path for ${def.id}`);
    }
    const boughtAt = snapshots.map(s => s.ranks.reduce((sum, rank) => sum + rank, -1));
    for (let bought = 0; bought <= order.length; bought++) {
      const buyer = bought ? indices.get(order[bought - 1])! : 0;
      if (bought) ranks[buyer]++;
      const step = calibratedCrowdStep(def.id, bought, order.length);
      this.purchaseSteps[buyer][ranks[buyer]] = step;
      if (step === lastStep) {
        if (bought) {
          const buyer = indices.get(order[bought - 1])!;
          endRanks[step][buyer] = ranks[buyer];
        }
        continue;
      }
      startRanks[step] = ranks.slice();
      endRanks[step] = ranks.slice();
      const previousTarget = crowdAtStep(this.peak, lastStep);
      lastStep = step;
      while (snapshot + 1 < snapshots.length && boughtAt[snapshot + 1] <= bought) snapshot++;
      const reference = snapshots[snapshot];
      const pace = paceRows.filter(u => reference.upgrades.includes(u.id)).length;
      const adjustable = ranks.map((rank, i) => rank > lastRanks[i]);
      const sales = ranks.map((rank, i) => rank ? reference.sales[i] || 1 / referencePrepSeconds(i) : 0);
      this.referenceSales[step] = sales;
      const dense = this.useDense(step, pace);
      const seconds = ranks.map((_, i) => this.lifetime(i, pace, dense));
      // Keep each table row in figure-seconds on the measured dense route. This
      // common unit makes the emitted rate independent of another station's rank
      // or a global lane change. Convert to the actual route for the fit only.
      const ratios = seconds.map((tau, i) => tau / this.lifetime(i, pace, true));
      const current = normalized.map((value, i) => new BigNumber().set(value).mul(ratios[i]));
      const weights = sales.map((q, i) => q * seconds[i]);
      const target = crowdAtStep(this.peak, step), available = new BigNumber().set(target);
      for (let i = 0; i < current.length; i++) {
        if (ranks[i] && !current[i].compareToNumber(0)) {
          // A newly opened outlet has a positive service rate even before its
          // first fitted rank, including on a rush path that unlocks it early.
          current[i].set(seconds[i] / referencePrepSeconds(i));
          if (target.lessThen(current[i])) current[i].set(target);
          this.targets[i].push({ rank: 1, population: new BigNumber().set(current[i]).div(ratios[i]) });
        }
        if (!adjustable[i]) available.sub(current[i]);
      }
      // Fit sales-share demand where possible. Outlets unchanged since the last
      // anchor stay fixed; a lower fitted share may never reverse a rank purchase.
      const proposed = new BigNumber();
      let weight = weights.reduce((sum, w, i) => sum + (adjustable[i] ? w : 0), 0);
      for (;;) {
        const pinned = adjustable.findIndex((canMove, i) => canMove &&
          proposed.set(available).mul(weights[i] / weight).lessThen(current[i]));
        if (pinned < 0) break;
        adjustable[pinned] = false;
        available.sub(current[pinned]);
        weight -= weights[pinned];
      }
      // Some outlets acquired their anchor rank many purchases before the step.
      // Limit that early population growth, then let the actual threshold purchase deliver
      // the rest. Otherwise an on-path rank can show the following plateau early.
      const headroom = previousTarget.mul(1 + crowdBalance.maxPlateauLeadFraction);
      const early = new BigNumber();
      const gains = current.map((amount, i) => {
        headroom.sub(amount);
        if (i === buyer || !adjustable[i]) return new BigNumber();
        const gain = new BigNumber().set(available).mul(weights[i] / weight).sub(amount);
        early.add(gain);
        return gain;
      });
      if (headroom.compareToNumber(0) < 0) headroom.set(0);
      const earlyFraction = early.lessThen(headroom) ? new BigNumber().set(1) : headroom.div(early);
      for (let i = 0; i < current.length; i++) {
        if (i === buyer) continue;
        if (gains[i].compareToNumber(0) > 0 && earlyFraction.compareToNumber(0) > 0) {
          current[i].add(gains[i].mul(earlyFraction));
          this.targets[i].push({ rank: ranks[i], population: new BigNumber().set(current[i]).div(ratios[i]) });
        }
        target.sub(current[i]);
      }
      if (current[buyer].lessThen(target)) current[buyer].set(target);
      this.targets[buyer].push({ rank: ranks[buyer], population: new BigNumber().set(current[buyer]).div(ratios[buyer]) });
      for (let i = 0; i < ranks.length; i++) {
        normalized[i].set(current[i]).div(ratios[i]);
        lastRanks[i] = ranks[i];
      }
    }
    for (let i = 0; i < this.targets.length; i++) {
      if (!this.targets[i].length) this.targets[i].push({ rank: 1, population: new BigNumber().set(this.lifetime(i, 0, true) / referencePrepSeconds(i)) });
    }
    for (const step of startRanks.keys()) {
      if (startRanks[step]) this.ceilings[step] = this.stepCeilings(step, startRanks[step], endRanks[step]);
    }
  }

  /** Spend at most the authored lead on early ranks already reached in this plateau,
   * using the current plateau’s lifetimes and every purchasable walking pace.
   * A change of route can affect the next plateau. */
  private stepCeilings(step: number, startRanks: number[], endRanks: number[]) {
    const starts = startRanks.map((r, i) => this.normalizedAt(i, r, new BigNumber()));
    const gains = endRanks.map((r, i) => this.normalizedAt(i, r, new BigNumber()).sub(starts[i]));
    const share = new BigNumber().set(1);
    const budget = crowdAtStep(this.peak, step).mul(1 + crowdBalance.maxPlateauLeadFraction);
    const paceCount = lifetimes[this.def.id].sparse.length - 1;
    for (let pace = 0; pace <= paceCount; pace++) {
      const dense = this.useDense(step, pace);
      const spare = new BigNumber().set(budget), totalGains = new BigNumber(), part = new BigNumber();
      for (let i = 0; i < starts.length; i++) {
        const ratio = this.lifetime(i, pace, dense) / this.lifetime(i, pace, true);
        spare.sub(part.set(starts[i]).mul(ratio));
        totalGains.add(part.set(gains[i]).mul(ratio));
      }
      if (totalGains.compareToNumber(0) > 0) {
        const allowed = spare.div(totalGains);
        if (allowed.compareToNumber(0) < 0) allowed.set(0);
        if (allowed.lessThen(share)) share.set(allowed);
      }
    }
    return starts.map((start, i) => {
      const cap = start.add(gains[i].mul(share));
      const opening = this.normalizedAt(i, 1, new BigNumber());
      return cap.lessThen(opening) ? opening : cap;
    });
  }

  useDense(step: number, pace: number) {
    const sales = this.referenceSales[step];
    const sum = sales.reduce((v, q) => v + q, 0);
    const mean = sales.reduce((v, q, i) => v + q * this.lifetime(i, pace), 0) / sum;
    const target = crowdAtStep(this.peak, step);
    if (target.compareToNumber(this.denseThreshold * mean) >= 0) return true;
    if (step >= crowdBalance.stepsPerLevel || this.peak.compareToNumber(this.denseThreshold * mean) < 0) return false;
    // Enter the longer packed route before its extra time alive would overshoot
    // the next population step at the emission rate the player already earned.
    const lifetimeGain = Math.max(...this.def.stations.map((_, i) => this.lifetime(i, pace, true) / this.lifetime(i, pace)));
    return target.mul(lifetimeGain).compareTo(crowdAtStep(this.peak, step + 1)) > 0;
  }

  /** Mean time from release to retirement, including the entire off-camera journey. */
  lifetime(i: number, pacePurchases: number, dense = false) {
    const samples = lifetimes[this.def.id][dense ? 'dense' : 'sparse'];
    const seconds = samples[Math.min(pacePurchases, samples.length - 1)]?.[i];
    if (!(seconds > 0)) throw new Error(`Missing walker lifetime for ${this.def.id} station ${i} pace ${pacePurchases}`);
    return seconds;
  }

  private normalizedAt(i: number, rank: number, out: BigNumber) {
    const targets = this.targets[i];
    for (let k = targets.length - 1; k >= 0; k--) {
      if (rank >= targets[k].rank) return out.set(targets[k].population);
    }
    return out.set(0);
  }

  rateAt(i: number, rank: number, pacePurchases: number, out: BigNumber, step = crowdBalance.stepsPerLevel) {
    // Respect early investment on a rush, paying its full reference income already.
    // The station deploys its later loads as the global staircase reaches them.
    // Both the local rank and the available load are nondecreasing on a purchase.
    this.normalizedAt(i, rank, out);
    const cap = this.ceilings[step][i];
    if (cap.lessThen(out)) out.set(cap);
    return out.div(this.lifetime(i, pacePurchases, true));
  }
}
