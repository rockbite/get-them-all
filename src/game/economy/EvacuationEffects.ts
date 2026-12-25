/** Chances and value bonuses are additive fractions (0.2 = 20%). Empty transports means every station. */
export interface EvacuationBonuses {
  transports?: readonly string[];
  instantArrival?: number;
  doubleGroup?: number;
  highValueChance?: number;
  highestValueChance?: number;
  highValueBonus?: number;
  highestValueBonus?: number;
  outbreakBonus?: number;
  eighthPassengerFare?: number;
  fourthTripFareBonus?: number;
  deepLevelDiscount?: number;
  postUpgradeFareBonus?: number;
  expressTripTimeReduction?: number;
  expressTripFareBonus?: number;
}

function total(sources: readonly EvacuationBonuses[], key: Exclude<keyof EvacuationBonuses, 'transports'>) {
  let sum = 0;
  for (const source of sources) {
    const value = source[key] ?? 0;
    if (!Number.isFinite(value) || value < 0) throw new RangeError('Invalid evacuation bonus: ' + key);
    sum += value;
  }
  if (!Number.isFinite(sum)) throw new RangeError('Evacuation bonus overflow: ' + key);
  return sum;
}

function combine(sources: readonly EvacuationBonuses[]) {
  return {
    instant: Math.min(1, total(sources, 'instantArrival')),
    double: Math.min(1, total(sources, 'doubleGroup')),
    high: Math.min(1, total(sources, 'highValueChance')),
    highest: Math.min(1, total(sources, 'highestValueChance')),
    highMultiplier: 6 * (1 + total(sources, 'highValueBonus')),
    highestMultiplier: 26 * (1 + total(sources, 'highestValueBonus')),
    outbreakBonus: total(sources, 'outbreakBonus'),
    eighthPassengerFare: total(sources, 'eighthPassengerFare'),
    fourthTripFareBonus: total(sources, 'fourthTripFareBonus'),
    deepLevelDiscount: Math.min(1, total(sources, 'deepLevelDiscount')),
    postUpgradeFareBonus: total(sources, 'postUpgradeFareBonus'),
    expressTripTimeReduction: Math.min(.99, total(sources, 'expressTripTimeReduction')),
    expressTripFareBonus: total(sources, 'expressTripFareBonus'),
  };
}

export class EvacuationEffects {
  private stats = combine([]);
  private readonly scoped = new Map<string, ReturnType<typeof combine>>();
  private managers: readonly EvacuationBonuses[] = [];
  private extras: readonly EvacuationBonuses[] = [];
  circleBonus = 0;
  constructor(private readonly random: () => number = Math.random) {}

  replaceSources(sources: readonly EvacuationBonuses[]) {
    this.extras = sources;
    this.rebuild();
  }

  replaceManagers(sources: readonly EvacuationBonuses[], circleBonus: number) {
    this.managers = sources;
    this.circleBonus = circleBonus;
    this.rebuild();
  }

  private rebuild() {
    const all = [...this.managers, ...this.extras];
    this.stats = combine(all.filter(s => !s.transports?.length));
    this.scoped.clear();
    for (const id of new Set(all.flatMap(s => s.transports ?? []))) {
      this.scoped.set(id, combine(all.filter(s => !s.transports?.length || s.transports.includes(id))));
    }
  }

  private forStation(id?: string) { return (id && this.scoped.get(id)) || this.stats; }

  get eighthPassengerFare() { return this.stats.eighthPassengerFare; }
  get outbreakBonus() { return this.stats.outbreakBonus; }
  get fourthTripFareBonus() { return this.stats.fourthTripFareBonus; }
  get deepLevelDiscount() { return this.stats.deepLevelDiscount; }
  get postUpgradeFareBonus() { return this.stats.postUpgradeFareBonus; }
  get needsDoorQueueCapacity() {
    return this.stats.expressTripTimeReduction > 0 || this.stats.expressTripFareBonus > 0;
  }

  tripTimeFactor(waiting: number, seatsPerTurn: number) {
    return 2 * waiting < seatsPerTurn ? 1 - this.stats.expressTripTimeReduction : 1;
  }

  expressFareFactor(waiting: number, seatsPerTurn: number) {
    return 2 * waiting < seatsPerTurn ? 1 + this.stats.expressTripFareBonus : 1;
  }

  private hits(chance: number) {
    return chance === 1 || (chance > 0 && this.random() < chance);
  }

  changesTripsAt(id: string) {
    const { instant, double } = this.forStation(id);
    return instant > 0 || double > 0;
  }
  get changesTrips() { return this.scoped.size > 0 || this.stats.instant > 0 || this.stats.double > 0; }
  get changesValue() { return this.stats.high > 0 || this.stats.highest > 0; }
  instantArrival(id?: string) { return this.hits(this.forStation(id).instant); }
  groupSize(normal: number, id?: string, capacity = Infinity) {
    return this.hits(this.forStation(id).double) ? Math.min(normal * 2, capacity) : normal;
  }

  private groupMultiplier(chance: number, load: number, capacity: number) {
    return load > 0 ? 1 + chance * Math.min(1, (capacity - load) / load) : 1;
  }

  /** Spread the expected value of bonus seats beyond capacity across the riders who can board. */
  overflowFareMultiplier(id: string, load: number, capacity: number) {
    const chance = this.forStation(id).double;
    return (1 + chance) / this.groupMultiplier(chance, load, capacity);
  }

  /** Immediate outings roll again when complete. At 100% the simulation step is the shortest possible trip. */
  expectedPassengers(id: string, seconds: number, load = 1, capacity = Infinity) {
    const stats = this.forStation(id);
    return this.groupMultiplier(stats.double, load, capacity) / (1 - stats.instant + stats.instant * Math.min(1, 1 / (60 * seconds)));
  }

  get expectedQuality() {
    const { highest, highestMultiplier, high, highMultiplier } = this.stats;
    return highest * highestMultiplier + (1 - highest) * (high * highMultiplier + 1 - high);
  }

  /** A live-income forecast uses ten independent quality rolls at the same base fare.
   * Actual outbreak bonuses use the paid fares, including variations between stations and trips. */
  get expectedCampaignFareFactor() {
    const { highest, high, highMultiplier, highestMultiplier, outbreakBonus, fourthTripFareBonus } = this.stats;
    const floor = this.eighthPassengerFare || 1;
    const regularChance = (1 - highest) * (1 - high);
    const guaranteedQuality = highest * Math.max(highestMultiplier, floor) +
      (1 - highest) * high * Math.max(highMultiplier, floor) + regularChance * floor;
    let quality = this.expectedQuality + (guaranteedQuality - this.expectedQuality) / 8;
    if (outbreakBonus) {
      const lower = Math.min(highMultiplier, highestMultiplier), upper = Math.max(highMultiplier, highestMultiplier);
      // Every ten paid fares include at least one guaranteed eighth passenger.
      const upperChance = highestMultiplier >= highMultiplier ? highest : (1 - highest) * high;
      const peak = floor + Math.max(0, lower - floor) * (1 - regularChance ** 10) + Math.max(0, upper - Math.max(lower, floor)) * (1 - (1 - upperChance) ** 10);
      quality += outbreakBonus * peak / 10;
    }
    return quality * (1 + fourthTripFareBonus / 4);
  }

  circleMultiplier() {
    if (this.hits(this.stats.highest)) return this.stats.highestMultiplier;
    return this.hits(this.stats.high) ? this.stats.highMultiplier : 1;
  }
}
