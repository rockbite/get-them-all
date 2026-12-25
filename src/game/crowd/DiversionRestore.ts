import type { Passenger } from './StationPassenger';

export interface DivertedLoads { unpaid: number[]; resting: number[] }

/** A resumed trip rebuilds its actual riders over several simulation ticks. Reserve each
 * saved diversion for the same station and payment state until its rider is present. */
export class DiversionRestore {
  readonly reserved = new Set<Passenger>();
  private readonly missing: DivertedLoads;
  private readonly automatedDispatch: number[];
  remaining: number;

  constructor(loads: DivertedLoads) {
    this.missing = { unpaid: loads.unpaid.slice(), resting: loads.resting.slice() };
    this.automatedDispatch = loads.unpaid.map(() => 0);
    this.remaining = [...loads.unpaid, ...loads.resting].reduce((sum, count) => sum + count, 0);
  }

  reserve(p: Passenger, regularDispatch = false) {
    const counts = regularDispatch ? this.automatedDispatch : p.restSpot ? this.missing.resting : this.missing.unpaid;
    if (counts[p.station] > 0) {
      counts[p.station]--;
      this.reserved.add(p);
    }
  }

  wake(slot: number, automated: boolean) {
    // Automating a station sends unspawned group members through its normal transport dispatch.
    const awaiting = automated ? this.automatedDispatch : this.missing.unpaid;
    awaiting[slot] += this.missing.resting[slot];
    this.missing.resting[slot] = 0;
  }

  take() {
    const p = this.reserved.values().next().value;
    if (p) this.remove(p);
    return p;
  }

  remove(p: Passenger) {
    if (this.reserved.delete(p)) this.remaining--;
  }

  loads(): DivertedLoads {
    const loads = { unpaid: this.missing.unpaid.map((n, i) => n + this.automatedDispatch[i]), resting: this.missing.resting.slice() };
    for (const p of this.reserved) (p.restSpot ? loads.resting : loads.unpaid)[p.station]++;
    return loads;
  }
}
