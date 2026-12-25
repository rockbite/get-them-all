import { BigNumber } from '../../game-data/BigNumber';
import type { VipManifest } from '../economy/PassengerFares';
import { gateAxis } from '../gate/GateContact';
import definitions from '../data/stations.json';
import type { SceneRun } from '../economy/SceneRun';

/** Number of individually positioned slots before the alternating layout continues. */
export const stationSlots = definitions.length;
export const innerRadius = .95, outerRadius = 2.3;
/** How far from the door's centre a level with `count` stations reaches. */
export const stationReach = (radius: number, count: number) => radius + 4 + 6.5 * (count - 1) + outerRadius;

export const isRightStation = (index: number) => index % 2 === 0;

export function stationCenter(index: number, radius: number, out: { x: number; z: number } = { x: 0, z: 0 }) {
  const depth = radius + 4 + 6.5 * index;
  const { sideOffset, offsetX, offsetZ } = definitions[index] ?? definitions[definitions.length - 1];
  const side = sideOffset * (isRightStation(index) ? 1 : -1);
  out.x = gateAxis.x * depth + gateAxis.z * side + offsetX;
  out.z = gateAxis.z * depth - gateAxis.x * side + offsetZ;
  return out;
}

/** Seconds between dispatches, and the most figures one station sends in one of them. */
const dispatchInterval = .12, dispatchFigures = 3;

export interface SavedVipManifest { fraction: number; releasedValue: string }

export interface StationDispatchSnapshot {
  /** Fractions of a vehicle period; ready passengers are already counted in stationCredit. */
  phases: number[];
  /** Remaining passengers in each effect-enabled trip, oldest first. */
  trips?: number[][];
  /** Fare multiplier of each outstanding manifest, including partially released loads. */
  tripFares?: number[][];
  /** Successful rolls aligned with trips. Preserve partial unloads across restarts. */
  tripVips?: (SavedVipManifest | null)[][];
  /** Completed loads since the last fourth-departure bonus at each station. */
  fourthTripProgress?: number[];
  /** Interval factor committed at the start of the current station trip. */
  tripTimeFactors?: number[];
  /** Speed and fare committed together, one entry per station with an express trip underway. */
  expressTrips?: ({ seconds: number; fare: number } | null)[];
  /** Locked when last simulated, including an unlock saved before the next tick. */
  openingDue?: boolean[];
  rollOnStart?: boolean[];
  ready: number[];
  subwayRemainders: number[];
  nextDispatch: number;
  firstOutlet: number;
}

export function readStationDispatch(value: StationDispatchSnapshot | undefined, held: readonly number[]) {
  if (!value) return undefined;
  const fraction = (n: number) => Number.isFinite(n) && n >= 0 && n < 1;
  if (![value.phases, value.ready, value.subwayRemainders].every(a => Array.isArray(a) && a.length === held.length)
    || !value.phases.every(fraction) || !value.subwayRemainders.every(fraction)
    || !value.ready.every((n, i) => Number.isSafeInteger(n) && n >= 0 && n <= held[i] + 1e-7)
    || !Number.isFinite(value.nextDispatch) || value.nextDispatch < 0 || value.nextDispatch > dispatchInterval
    || !Number.isInteger(value.firstOutlet) || value.firstOutlet < 0 || value.firstOutlet >= held.length) return undefined;
  if (value.trips && (!Array.isArray(value.trips) || value.trips.length !== held.length ||
      !value.trips.every((trips, i) => Array.isArray(trips) && trips.every(n => Number.isSafeInteger(n) && n > 0) &&
        trips.reduce((sum, n) => sum + n, 0) <= value.ready[i]))) return undefined;
  if (value.openingDue !== undefined && (!Array.isArray(value.openingDue) || value.openingDue.length !== held.length ||
      !value.openingDue.every(v => typeof v === 'boolean'))) return undefined;
  if (value.rollOnStart && (!Array.isArray(value.rollOnStart) || value.rollOnStart.length !== held.length ||
      !value.rollOnStart.every(v => typeof v === 'boolean'))) return undefined;
  if (value.tripFares && (!Array.isArray(value.tripFares) || value.tripFares.length !== held.length ||
      !value.tripFares.every((row, i) => Array.isArray(row) && row.length === (value.trips?.[i]?.length ?? 0) &&
        row.every(n => Number.isFinite(n) && n >= 1)))) return undefined;
  if (value.tripVips && (!Array.isArray(value.tripVips) || value.tripVips.length !== held.length ||
      !value.tripVips.every((row, i) => Array.isArray(row) && row.length === (value.trips?.[i]?.length ?? 0) &&
        row.every(v => {
          if (v === null) return true;
          if (!v || !Number.isFinite(v.fraction) || v.fraction <= 0 || typeof v.releasedValue !== 'string') return false;
          try { return BigNumber.fromSaveString(v.releasedValue).compareTo(BigNumber.ZERO) >= 0; } catch { return false; }
        })))) return undefined;
  if (value.fourthTripProgress && (!Array.isArray(value.fourthTripProgress) || value.fourthTripProgress.length !== held.length ||
      !value.fourthTripProgress.every(n => Number.isInteger(n) && n >= 0 && n < 4))) return undefined;
  if (value.tripTimeFactors && (!Array.isArray(value.tripTimeFactors) || value.tripTimeFactors.length !== held.length ||
      !value.tripTimeFactors.every(n => Number.isFinite(n) && n > 0 && n <= 1))) return undefined;
  if (value.expressTrips && (!Array.isArray(value.expressTrips) || value.expressTrips.length !== held.length ||
      !value.expressTrips.every(trip => trip === null || (trip && Number.isFinite(trip.seconds) && trip.seconds > 0 &&
        Number.isFinite(trip.fare) && trip.fare >= 1)))) return undefined;
  return value;
}

/**
 * The stations of one level sending walkers toward the door. Each earns walkers at the
 * run's rate for it and holds them while the door has no room, up to the level's
 * `crowdSeconds` of its own production. What it would earn beyond that is lost.
 */
export class WalkerStations {
  /** Stations in this level. */
  readonly count: number;
  /** Walkers each station is holding, with the fraction of the one it is making. */
  private readonly waiting: number[];
  /** Completed outings still waiting for a free place, including credit restored from a save. */
  private readonly ready: number[];
  /** Whole walkers each station holds that the door had no place for at the last dispatch. */
  private readonly stuck: number[];
  /** Give the next available pavement to the following outlet when several are ready. */
  private firstOutlet = 0;
  private nextDispatch = 0;
  /** Fraction of the next person due to emerge from each hidden train. */
  private readonly subwayRemainder: number[];
  private readonly phases: number[];
  private readonly trips: number[][];
  private readonly tripFares: number[][];
  private readonly tripVips: (VipManifest | null)[][];
  private readonly fourthTripProgress: number[];
  private readonly tripTimeFactors: number[];
  private readonly expressTrips: NonNullable<StationDispatchSnapshot['expressTrips']>;
  private readonly tracked: number[];
  private readonly rollOnStart: boolean[];
  private readonly openingDue: boolean[];

  /** `credit` is the walkers each station starts out holding, one entry per station. */
  constructor(private readonly run: SceneRun, credit?: readonly number[], private readonly subways: readonly boolean[] = [],
    dispatch?: StationDispatchSnapshot, private readonly onOpeningLoad?: (i: number, count: number) => void,
    private readonly rollVip?: () => VipManifest | null) {
    const { id, stations } = run.def;
    this.count = stations.length;
    if (credit && credit.length !== this.count) {
      throw new Error(`Station credit has ${credit.length} entries and ${id} has ${this.count} stations`);
    }
    this.waiting = stations.map((_, i) => {
      const held = credit ? credit[i] : 0;
      if (!Number.isFinite(held) || held < 0) throw new Error(`Station ${i} of ${id} cannot hold ${held} walkers`);
      return held;
    });
    const saved = readStationDispatch(dispatch, this.waiting);
    this.ready = saved?.ready.slice() ?? this.waiting.map(held => Math.floor(held + 1e-9));
    if (run.def.campaign) this.waiting = this.ready.slice();
    this.phases = saved?.phases.slice() ?? stations.map(() => 0);
    this.subwayRemainder = saved?.subwayRemainders.slice() ?? stations.map(() => 0);
    this.firstOutlet = saved?.firstOutlet ?? 0;
    this.trips = stations.map((_, i) => saved?.trips?.[i].slice() ?? []);
    this.tripFares = this.trips.map((trips, i) => saved?.tripFares?.[i].slice() ?? trips.map(() => 1));
    this.tripVips = this.trips.map((trips, i) => trips.map((_, k) => {
      const v = saved?.tripVips?.[i][k];
      return v ? { fraction: v.fraction, releasedValue: BigNumber.fromSaveString(v.releasedValue) } : null;
    }));
    this.fourthTripProgress = saved?.fourthTripProgress?.slice() ?? stations.map((_, i) =>
      !saved && run.def.campaign && run.effects.fourthTripFareBonus > 0 && this.ready[i] > 0 ? 1 : 0);
    this.tripTimeFactors = saved?.tripTimeFactors?.slice() ?? stations.map(() => 1);
    this.expressTrips = stations.map((_, i) => saved?.expressTrips?.[i] ? { ...saved.expressTrips[i]! } : null);
    this.tracked = this.trips.map(trips => trips.reduce((sum, n) => sum + n, 0));
    this.openingDue = saved?.openingDue?.slice() ?? run.stationLevels.map(level => !level);
    this.rollOnStart = saved?.rollOnStart?.slice() ?? this.phases.map(phase => phase === 0);
    this.nextDispatch = saved?.nextDispatch ?? 0;
    this.stuck = stations.map(() => 0);
  }

  /** Bring the first trip forward on launch. Saved riders already supply that burst. */
  prepareFirstTrip(i: number, delay: number, inTransit: number) {
    if (!this.ready[i] && !inTransit) {
      // This trip is already underway when the game opens. Commit its effects
      // before shortening the wait, and roll the next trip normally.
      if (this.rollOnStart[i]) this.startTrip(i, 0, 1);
      this.rollOnStart[i] = false;
      const seconds = this.currentTripSeconds(i);
      this.phases[i] = Math.max(0, 1 - Math.max(1 / 60, delay) / seconds);
    }
    this.openingDue[i] = false;
    if (this.subways[i]) {
      this.subwayRemainder[i] = 1 - Number.EPSILON;
      this.nextDispatch = 0;
    }
  }

  /**
   * One fixed step. `room` is asked once per dispatch for the free places at the door.
   * `spawn` puts figures of one station into the world, each standing for `weight`
   * walkers, and returns how many it placed.
   */
  tick(dt: number, room: () => number, spawn: (index: number, figures: number, weight: number, fareMultiplier: number, vip: VipManifest | null, remaining: number) => number,
    services?: ReadonlyMap<number, { readonly dispatchLimit: number }>, doorQueue = 0, seatsPerTurn = 1) {
    const { run, waiting } = this;
    this.nextDispatch -= dt;
    const regular = this.nextDispatch <= 0;
    if (!regular && !services?.size && !this.subways.length) {
      this.accrue(dt, doorQueue, seatsPerTurn);
      return;
    }
    if (regular) this.nextDispatch = dispatchInterval;
    const first = this.firstOutlet;
    let free = regular ? Math.floor(room()) : undefined;
    for (let k = 0; k < this.count && free !== 0; k++) {
      const i = (first + k) % this.count;
      const party = run.outingCount(i);
      let batch: number;
      if (this.subways[i] && party > 5) {
        if (!this.ready[i]) continue;
        // One completed train walks up the stairs while the next loads. Carry the
        // fractional person across frames, without banking a rush during a blockage.
        const rate = this.tracked[i] ? Math.max(run.walkersPerSecond(i), this.readyAt(i) / run.outingSeconds(i)) : run.walkersPerSecond(i);
        const due = this.subwayRemainder[i] + rate * dt;
        batch = Math.floor(due + 1e-9);
        this.subwayRemainder[i] = Math.max(0, due - batch);
      } else {
        batch = services?.get(i)?.dispatchLimit ?? (regular ? (run.def.campaign ? this.readyAt(i) : Math.max(dispatchFigures, Math.ceil(party))) : 0);
      }
      if (!batch) continue;
      const held = Math.floor(waiting[i] + 1e-9);
      free ??= Math.floor(room());
      if (!this.ready[i] || run.stationLevels[i] === 0) continue;
      // One walker to a figure while the station holds no more than its limit, so a full door
      // passes one walker per place. Walkers beyond the limit, which a save returned from the
      // way to the door, share the door's free places, and never fewer figures than the limit.
      const limit = this.holdLimit(i);
      const weight = run.def.campaign ? 1 : Math.max(1, Math.ceil((held - limit) / Math.max(free, limit)));
      const untracked = this.ready[i] - this.tracked[i];
      // Vehicles and subway stairs can release a load across several ticks.
      // Keep one fare per callback and leave the rest of that manifest at the station.
      if (this.tripFares[i].length && (run.effects.fourthTripFareBonus || this.tripFares[i].some(n => n !== 1) || this.tripVips[i].some(Boolean))) {
        batch = Math.min(batch, (untracked || this.trips[i][0]) / weight);
      }
      const released = spawn(i, Math.min(batch, Math.floor(this.ready[i] / weight), free), weight,
        untracked ? 1 : (this.tripFares[i][0] ?? 1), untracked ? null : this.tripVips[i][0] ?? null,
        untracked || this.trips[i][0] || 0);
      if (released) this.firstOutlet = (i + 1) % this.count;
      if (released && this.tracked[i]) {
        const fromTrip = Math.max(0, released * weight - (this.ready[i] - this.tracked[i]));
        let left = fromTrip;
        while (left > 0) {
          const trips = this.trips[i], take = Math.min(left, trips[0]);
          trips[0] -= take;
          if (!trips[0]) { trips.shift(); this.tripFares[i].shift(); this.tripVips[i].shift(); }
          left -= take;
        }
        this.tracked[i] -= fromTrip;
      }
      this.ready[i] -= released * weight;
      waiting[i] = Math.max(0, waiting[i] - released * weight);
      free -= released;
    }
    // A station sends a few figures per dispatch, so walkers can be left while the door still has
    // places. Those places are theirs at the coming dispatches, in the same order. Only the
    // walkers beyond them are waiting for the door.
    if (regular && free !== undefined) {
      for (let k = 0; k < this.count; k++) {
        const i = (this.firstOutlet + k) % this.count, left = Math.floor(waiting[i] + 1e-9), placed = Math.min(left, free);
        this.stuck[i] = left - placed;
        free -= placed;
      }
    }
    // Leave at the start of the step so a full opening train frees space for this step's arrivals.
    this.accrue(dt, doorQueue, seatsPerTurn);
  }

  currentTripSeconds(i: number) {
    return this.expressTrips[i]?.seconds ?? this.run.outingSeconds(i) * this.tripTimeFactors[i];
  }

  private startTrip(i: number, doorQueue: number, seatsPerTurn: number) {
    const effects = this.run.effects;
    const factor = effects.tripTimeFactor(doorQueue, seatsPerTurn);
    const fare = effects.expressFareFactor(doorQueue, seatsPerTurn);
    this.tripTimeFactors[i] = factor;
    this.expressTrips[i] = factor < 1 || fare > 1 ? { seconds: this.run.outingSeconds(i) * factor, fare } : null;
  }

  private accrue(dt: number, doorQueue: number, seatsPerTurn: number) {
    if (this.run.dispatch === 'external') return;
    for (let i = 0; i < this.count; i++) {
      const rate = this.run.walkersPerSecond(i), limit = this.holdLimit(i);
      if (!rate) continue;
      const kind = this.run.transportKinds[i];
      const fourthBonus = this.run.effects.fourthTripFareBonus;
      if (this.rollOnStart[i] && this.run.def.campaign) this.startTrip(i, doorQueue, seatsPerTurn);
      const expressFare = this.expressTrips[i]?.fare ?? 1;
      const effectTrips = this.run.def.campaign && (this.run.effects.changesTripsAt(kind) || fourthBonus > 0 || expressFare > 1 || this.tracked[i] > 0);
      // At most one immediate outing per simulation step. At 100% chance the
      // platform, vehicle and door still limit how many people can be evacuated.
      const opening = this.run.def.campaign && this.openingDue[i];
      const instant = !opening && effectTrips && this.rollOnStart[i] && this.run.effects.instantArrival(kind);
      this.rollOnStart[i] = false;
      this.phases[i] += instant ? 1 : dt / this.currentTripSeconds(i);
      const timed = Math.floor(this.phases[i] + 1e-10);
      this.phases[i] = Math.max(0, this.phases[i] - timed);
      const completed = timed + (opening ? 1 : 0);
      if (this.run.def.campaign) {
        // Complete whole manifests. A full platform holds its load until it has space again.
        const batch = this.run.outingCount(i);
        const roomForLoads = Math.max(0, Math.floor((limit - this.waiting[i]) / batch));
        if (effectTrips || this.rollVip) {
          for (let trip = 0; trip < Math.min(completed, roomForLoads); trip++) {
            if (this.waiting[i] + batch > limit) break;
            const vip = this.rollVip?.() ?? null;
            if (!vip && !effectTrips && !this.tracked[i]) {
              this.waiting[i] += batch;
              continue;
            }
            const passengers = this.run.effects.groupSize(batch, kind, this.run.outingCapacity(i));
            this.tripVips[i].push(vip);
            // Allow the last vehicle to finish unloading its full bonus group.
            this.trips[i].push(passengers);
            if (fourthBonus > 0) this.fourthTripProgress[i] = (this.fourthTripProgress[i] + 1) % 4;
            const fourthFare = this.fourthTripProgress[i] === 0 ? 1 + fourthBonus : 1;
            this.tripFares[i].push(fourthFare * expressFare);
            this.tracked[i] += passengers;
            this.waiting[i] += passengers;
          }
        } else this.waiting[i] += Math.min(completed, roomForLoads) * batch;
      } else if (this.waiting[i] < limit) {
        this.waiting[i] = Math.min(limit, this.waiting[i] + rate * dt);
      }
      if (completed) {
        this.ready[i] = Math.floor(this.waiting[i] + 1e-9);
        this.rollOnStart[i] = true;
        if (opening) {
          this.openingDue[i] = false;
          this.onOpeningLoad?.(i, this.readyAt(i));
        }
      }
    }
  }

  /** The most walkers a station keeps of its own production. It can always finish the one it is making. */
  private holdLimit(i: number) {
    return Math.max(Math.ceil(this.run.outingCount(i)), this.run.crowdSeconds * this.run.walkersPerSecond(i));
  }

  heldAt(index: number) { return this.waiting[index]; }

  readyAt(index: number) {
    if (!this.run.def.campaign) return this.ready[index];
    const normal = this.ready[index] - this.tracked[index];
    return normal ? Math.min(normal, this.run.outingCount(index)) : Math.min(this.trips[index][0] ?? 0, this.run.outingCapacity(index));
  }

  /** Whole walkers all stations are holding. */
  get held() {
    let total = 0;
    for (let i = 0; i < this.count; i++) total += Math.floor(this.waiting[i] + 1e-9);
    return total;
  }

  /**
   * People standing in the waiting crowd: the walkers the door has no place for, counted at each
   * dispatch, each standing for its station's group. A walker that has a place is not among them
   * while its station still holds it, or it would be drawn by the door for an instant before it
   * sets off from its station.
   */
  get heldPeople() {
    let total = 0;
    for (let i = 0; i < this.count; i++) total += this.stuck[i] * this.run.groupSize(i);
    return Math.round(total);
  }

  /** Gives a station back walkers it sent that never reached the door. */
  returnWalkers(index: number, weight: number) {
    this.waiting[index] += weight;
    this.ready[index] += weight;
  }

  dispatchSnapshot(): StationDispatchSnapshot {
    return { phases: this.phases.slice(), ready: this.ready.slice(), subwayRemainders: this.subwayRemainder.slice(),
      nextDispatch: this.nextDispatch, firstOutlet: this.firstOutlet,
      ...(this.tracked.some(n => n > 0) && { trips: this.trips.map(trips => trips.slice()) }),
      ...(this.tripFares.some(row => row.some(n => n !== 1)) && { tripFares: this.tripFares.map(row => row.slice()) }),
      ...(this.tripVips.some(row => row.some(Boolean)) && { tripVips: this.tripVips.map(row => row.map(v =>
        v && { fraction: v.fraction, releasedValue: v.releasedValue.toSaveString() })) }),
      ...(this.fourthTripProgress.some(n => n !== 0) && { fourthTripProgress: this.fourthTripProgress.slice() }),
      ...(this.tripTimeFactors.some(n => n !== 1) && { tripTimeFactors: this.tripTimeFactors.slice() }),
      ...(this.expressTrips.some(trip => trip !== null) && { expressTrips: this.expressTrips.map(trip => trip ? { ...trip } : null) }),
      openingDue: this.openingDue.slice(), rollOnStart: this.rollOnStart.slice() };
  }

  /** Walkers each station is holding, for the save. */
  snapshot() {
    return [...this.waiting];
  }

}
