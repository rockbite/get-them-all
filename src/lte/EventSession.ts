import { BigNumber } from '../game-data/BigNumber';
import type { DensePassengers } from '../game/crowd/DensePassengers';
import type { Walker } from '../game/crowd/DoorTraffic';
import type { EventWorldSession } from '../game/WorldSession';
import { eventVenueLevel } from './content/eventVenue';
import type { EventContent } from './content/types';
import type { EventEconomy } from './economy/EventEconomy';
import { EventRun } from './economy/EventRun';
import { WalkerDispatch } from './economy/WalkerDispatch';

export interface WalkerScene {
  departManualTrip?(station: number): void;
  readonly plaza?: { readonly dense?: Pick<DensePassengers, 'canWakeStation' | 'wakeStation'> };
  updateUpgrades(): void;
  releaseWalkers(station: number, walkers: number): void;
  restoreUnpaid(unpaid: readonly number[]): void;
  unpaidWalkers(out: number[]): number[];
}

interface EventSessionDeps {
  economy: EventEconomy;
  content: EventContent;
  scene: WalkerScene;
  canShowBalloon?(): boolean;
  timekeeper: { step(): number; readonly simulationPaused: boolean; readonly away: { recordInput(): void } };
}

export class EventSession implements EventWorldSession {
  readonly ownsFares = true;
  get balloonOfferUntil() { return this.economy.balloon.until; }
  get balloonOfferAmount() { return this.economy.balloon.rings; }
  readonly run: EventRun;
  readonly economy: EventEconomy;
  readonly venue;
  readonly data = { stationCredit: [] as number[] };
  private readonly dispatch: WalkerDispatch;
  private readonly counts: number[];
  private readonly oldest: (number | undefined)[];
  private readonly waitingSince: number[];
  private readonly admittedThrough: number[];
  private wheelRevision = 0;
  private liveSeconds = 0;
  private activeSeconds = 0;
  takeActiveSeconds() { const dt = this.activeSeconds; this.activeSeconds = 0; return dt; }
  private lastAdmission = 0;
  private warned = false;
  onReward?: (x: number, z: number, amount: BigNumber) => void;

  constructor(private readonly deps: EventSessionDeps) {
    this.economy = deps.economy;
    this.venue = eventVenueLevel(deps.content);
    this.run = new EventRun(deps.economy, deps.content);
    this.dispatch = new WalkerDispatch(deps.economy, deps.scene, this.run.minDispatchSeconds);
    deps.economy.canWake = slot => deps.scene.plaza?.dense?.canWakeStation(slot) ?? false;
    deps.economy.onWake = (slot, count) => {
      const dense = deps.scene.plaza?.dense;
      const manual = deps.economy.manualTripProgress(slot) !== undefined;
      const sent = dense?.wakeStation(slot, manual ? count : undefined) ?? 0;
      if (manual && dense) {
        if (sent === count) deps.scene.departManualTrip?.(slot);
      } else if (sent < count) deps.scene.releaseWalkers(slot, count - sent);
    };
    this.counts = this.run.stationLevels.map((_, i) => deps.economy.transit.unpaid(i));
    this.oldest = this.counts.map((_, i) => deps.economy.transit.oldestSequence(i));
    this.waitingSince = this.counts.map(() => 0);
    this.admittedThrough = this.waitingSince.slice();
    deps.scene.restoreUnpaid(this.counts);
  }

  get activeSuperDoor() { return this.economy.miniOffers.boost; }
  get simulationPaused() { return this.deps.timekeeper.simulationPaused; }
  get away() { return this.deps.timekeeper.away; }

  tick() {
    if (this.wheelRevision !== this.economy.wheelRevision) {
      this.deps.scene.updateUpgrades();
      this.wheelRevision = this.economy.wheelRevision;
    }
    this.economy.transit.flush();
    if (import.meta.env?.DEV) {
      this.deps.scene.unpaidWalkers(this.counts);
      for (let i = 0; i < this.counts.length; i++)
        if (this.counts[i] !== this.economy.transit.unpaid(i)) throw new Error('Event scene and ledger disagree at station ' + i);
    }
    const seconds = this.deps.timekeeper.step();
    if (seconds <= 0) return;
    this.activeSeconds += seconds;
    this.economy.advanceLive(seconds);
    if (this.deps.canShowBalloon) this.economy.balloon.tick(seconds, this.deps.canShowBalloon);
    this.run.refresh();
    this.dispatch.step(seconds);
    this.checkStationProgress(seconds);
  }

  private checkStationProgress(seconds: number) {
    this.liveSeconds += seconds;
    if (this.warned) return;
    for (let i = 0; i < this.counts.length; i++) {
      const head = this.economy.transit.oldestSequence(i);
      if (head !== this.oldest[i]) {
        this.oldest[i] = head;
        this.waitingSince[i] = this.liveSeconds;
      }
      const since = Math.max(this.waitingSince[i], this.admittedThrough[i]);
      if (head === undefined || this.liveSeconds - since < 60 || this.lastAdmission <= since) continue;
      // A crowded wheel can take several turns to admit the next rider from this station.
      console.warn('Event station ' + i + ' has waited over 60 live seconds while other stations passed the gate');
      this.warned = true;
      return;
    }
  }

  admit(x: number, z: number, _fling: boolean, person: Walker) {
    const amount = BigNumber.pool(0);
    try {
      this.economy.transit.admit(person.station, person.weight, amount);
      const passengers = BigNumber.pool(person.weight);
      this.economy.doorPassages.add(passengers);
      passengers.free();
      this.admittedThrough[person.station] = this.lastAdmission = this.liveSeconds;
      if (!this.economy.tuning.policy?.distributeWholeRings || amount.compareToNumber(0) > 0) this.onReward?.(x, z, amount);
    } finally { amount.free(); }
  }

  dispose() { this.economy.transit.flush(); this.onReward = this.economy.onWake = this.economy.canWake = undefined; }
}
