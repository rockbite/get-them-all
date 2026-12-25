import type { LevelDef, ReferenceServiceDef, UpgradeDef } from './types';

export function campaignWorkerRole(service: ReferenceServiceDef, area: number) {
  if (service.workerAreas.length === 1) return 'shared';
  if (area !== service.workerAreas[0]) return 'route';
  return service.stationAreas.includes(area) ? 'front-and-route' : 'front';
}

/** Transport service projection. Count the recovered staff, guests and installed preparation
 * positions independently. Share scarce positions evenly between routes that can use them. */
export class CampaignService {
  private readonly crew: number[];
  private readonly pace: number[];
  private readonly tierSlots: number[][];
  private readonly tripSlots: number[][];
  private guests = 0;
  private cars = 0;

  /** Physical routes unlock service positions by rank and share the fully developed
   * venue's budget. Buying a wheel part never changes trip supply or passenger fares. */
  static forStations(venue: LevelDef, ranks: readonly number[]) {
    return venue.referenceService
      ? new CampaignService(venue.referenceService, ranks, venue.upgrades.filter(row => row.wheelPart))
      : undefined;
  }

  constructor(readonly def: ReferenceServiceDef, private readonly ranks: readonly number[],
    private readonly capacityBudget: readonly UpgradeDef[] = []) {
    const areas = Math.max(...def.workerAreas) + 1;
    this.crew = Array(areas).fill(0);
    this.pace = Array(areas).fill(1);
    this.tierSlots = ranks.map((_, i) => Array(def.stationSlots[i]).fill(1));
    this.tripSlots = this.tierSlots.map(slots => slots.slice());
    this.reset();
    this.refresh();
  }

  reset() {
    for (const area of this.def.workerAreas) {
      this.crew[area] = 1;
      this.pace[area] = 1;
    }
    // FirstCustomerSpawnSystem chooses a pedestrian when the venue has a walking
    // entrance; only a vehicle-only restaurant starts with a car.
    this.guests = this.def.customerSlots > 0 ? 1 : 0;
    this.cars = this.def.driveThru && !this.guests ? 1 : 0;
    for (const row of this.capacityBudget) this.apply(row);
  }

  apply(row: UpgradeDef) {
    const area = row.workerArea ?? this.def.workerAreas[0];
    if (row.crew) this.crew[area] += row.crew;
    if (row.walkSpeedIncrease) this.pace[area] += row.walkSpeedIncrease;
    this.guests += (row.customers ?? 0) + (row.tableSeats ?? 0);
    this.cars += row.cars ?? 0;
  }

  get frontPace() { return this.pace[this.def.workerAreas[0]]; }
  get frontCrew() { return this.crew[this.def.workerAreas[0]]; }
  routePace(i: number) { return this.pace[this.def.stationAreas[i]]; }
  private get pedestrians() { return Math.min(this.def.customerSlots, this.guests); }
  get party() { return this.pedestrians + (this.def.driveThru ? this.cars : 0); }
  /** When a worker serves multiple routes, each trip takes its turn at the full dish value. */
  dispatchShare(i: number) { return Math.min(1, this.tierSlots[i][0]); }
  slotsPerTrip(i: number) { return this.tripSlots[i]; }

  private share(i: number, tier: number, workers: number, area?: number) {
    let share = 0;
    for (let k = 0; k <= tier; k++) {
      let routes = 0;
      for (let j = 0; j < this.ranks.length; j++) {
        if (area !== undefined && this.def.stationAreas[j] !== area) continue;
        const rank = j === i ? this.def.slotUnlockRanks[tier] : this.ranks[j];
        if (this.def.stationSlots[j] > k && rank >= this.def.slotUnlockRanks[k]) routes++;
      }
      if (workers < routes) return share + workers / routes;
      workers -= routes;
      share++;
    }
    return share;
  }

  refresh() {
    let open = 0;
    for (const rank of this.ranks) if (rank > 0) open++;
    for (let i = 0; i < this.ranks.length; i++) {
      const n = open + Number(this.ranks[i] === 0);
      // Cars order between min(2,n) and min(4,n) different dishes, inclusive.
      // Some drive-throughs also have counter customers and tables.
      const carOrders = this.def.driveThru ? this.cars * (Math.min(2, n) + Math.min(4, n)) / 2 : 0;
      const demand = this.pedestrians + carOrders;
      const area = this.def.stationAreas[i];
      const shared = Math.min(demand, this.frontCrew);
      const slots = this.tierSlots[i];
      for (let k = 0; k < slots.length; k++) {
        slots[k] = Math.min(this.share(i, k, shared), this.share(i, k, this.crew[area], area));
        this.tripSlots[i][k] = slots[k] / this.dispatchShare(i);
      }
    }
  }

  slotsAt(i: number, rank: number) {
    const slots = this.tierSlots[i], thresholds = this.def.slotUnlockRanks;
    let k = 0;
    while (k + 1 < slots.length && rank >= thresholds[k + 1]) k++;
    return slots[k];
  }
}
