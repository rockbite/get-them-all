import { levels } from '../../game/economy/Balance';
import { denseThreshold, sparseWheelCapacity } from '../../game/economy/DoorCapacity';
import { EvacuationEffects } from '../../game/economy/EvacuationEffects';
import type { SceneRun } from '../../game/economy/SceneRun';
import type { DoorLevels, LevelDef } from '../../game/economy/types';
import type { EventContent } from '../content/types';
import type { EventEconomy } from './EventEconomy';

// The switch to dense traffic was calibrated to these wheels in the original seven layouts.
const dispatchSize: Record<string, number> = {
  subway:0, 'bus-interchange':1, 'ambulance-bay':3, 'commuter-hub':4,
  'ferry-terminal':5, heliport:6, 'international-airport':6,
};

export function eventDispatchWheel(layout: string): DoorLevels {
  const size = dispatchSize[layout];
  if (size === undefined) throw new Error('Missing event dispatch wheel for ' + layout);
  return {gear:4, flywheel:4, motor:size ? 7 : 4, size, blade:size ? 1 : 0};
}

export class EventRun implements SceneRun {
  readonly dispatch = 'external';
  readonly def: LevelDef;
  readonly door: DoorLevels;
  readonly transportKinds: string[];
  readonly effects = new EvacuationEffects();
  readonly walkSpeed: number;
  readonly motorMultiplier = 1;
  readonly flingPay = 1;
  readonly liveWalkerLimit = Infinity;
  readonly stationLevels: number[];
  readonly minDispatchSeconds: number;
  private readonly threshold: number;
  private readonly passengers: number[];
  private readonly periods: number[];
  private readonly seats: readonly number[];
  revision = 0;
  denseTraffic = false;

  constructor(private readonly economy: EventEconomy, content: EventContent) {
    this.walkSpeed = 1.15 ** economy.tuning.walkers.walkPacePurchases;
    const def = levels.find(level => level.layoutId === content.venue.layoutId);
    if (!def?.campaign || def.stations.length !== content.venue.stations.length)
      throw new Error('Event venue requires a matching campaign wheel and station count');
    this.def = def;
    this.transportKinds = content.venue.stations.map(station => station.type);
    this.stationLevels = content.venue.stations.map(() => 0);
    this.seats = economy.seats;
    this.passengers = this.stationLevels.slice();
    this.periods = this.stationLevels.slice();
    this.door = economy.wheel;
    const dispatchDesignWheel = eventDispatchWheel(content.venue.layoutId);
    this.threshold = denseThreshold(def,dispatchDesignWheel);
    if (sparseWheelCapacity(def, dispatchDesignWheel) < this.threshold) throw new Error('Event wheel cannot reach dense traffic');
    // Each station's walkers per second is limited, so shorter trips only carry smaller loads.
    this.minDispatchSeconds = economy.tuning.walkers.minDispatchSeconds;
    this.refresh();
  }

  refresh() {
    let changed = false, demand = 0;
    for (let i = 0; i < this.stationLevels.length; i++) {
      const level = this.economy.stationLevel(i);
      const period = level ? Math.max(this.minDispatchSeconds, this.economy.cycleSeconds(i)) : this.minDispatchSeconds;
      if (this.stationLevels[i] !== level || period !== this.periods[i]) {
        this.passengers[i] = this.economy.walkers(i, level);
        changed = true;
      }
      this.periods[i] = period;
      this.stationLevels[i] = level;
      if (!this.denseTraffic && level > 0) demand += this.walkersPerSecond(i);
    }
    if (!this.denseTraffic && demand >= this.threshold) { this.denseTraffic = true; changed = true; }
    if (changed) this.revision++;
  }

  get restingLoads() { return this.economy.restingLoads; }
  get crowdSeconds() { return this.def.crowdSeconds; }
  outingCount(i: number) { return this.passengers[i]; }
  outingCapacity(i: number) { return this.seats[i]; }
  outingSeconds(i: number) { return this.periods[i]; }
  walkersPerSecond(i: number) { return this.stationLevels[i] ? this.outingCount(i) / this.outingSeconds(i) : 0; }
  passengersPerSlot() { return 1; }
  groupSize() { return 1; }
}
