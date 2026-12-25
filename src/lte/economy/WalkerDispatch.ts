import { campaignSeats, desiredCampaignLoad } from '../../game/economy/CampaignLoad';
import { levelCrowdPeak } from '../../game/economy/CrowdProgression';
import type { LevelDef } from '../../game/economy/types';
import type { EventEconomy } from './EventEconomy';
import type { EvacuationPolicy, EvacuationTuning } from '../content/evacuationTuning';

/** An event is played in a campaign venue. It gets that venue's vehicles and station
 * limits from the campaign's opening city. */
export function eventVenueSeats(def: LevelDef) {
  return campaignSeats(def, levelCrowdPeak(1, def.campaign!.levelIndex + 1), 1);
}

export function validateRestingLoad(count: number, seats: number, emptyPot: boolean) {
  if (!Number.isSafeInteger(count) || count < 0 || count > seats || (count && emptyPot))
    throw Error('Invalid resting event load');
}

/** Whole passengers per vehicle, bounded by its seat count and the station's passenger rate. */
export function eventLoad(slot: number, level: number, maxLevel: number, seats: number, perSecond: number,
  duration: number, tuning: EvacuationTuning['walkers'], opening?: EvacuationPolicy['openingLoad']) {
  if (level < 1) return 0;
  const fullAtLevel = tuning.fullAtLevel ?? maxLevel;
  const tripLimit = perSecond * Math.max(tuning.minDispatchSeconds, duration);
  const limit = Math.min(seats, Math.max(1, Math.floor(tripLimit + 1e-9)));
  if (opening?.slot === slot && level <= opening.throughLevel) return Math.min(opening.passengers, limit);
  const progress = fullAtLevel > 1 ? (Math.min(level, fullAtLevel) - 1) / (fullAtLevel - 1) : 1;
  return desiredCampaignLoad(slot, progress, limit);
}
export class WalkerDispatch {
  private readonly elapsed: number[];
  constructor(
    private readonly economy: EventEconomy,
    private readonly scene: { releaseWalkers(i: number, walkers: number): void },
    private readonly minimum: number,
  ) {
    this.elapsed = Array(economy.stationCount).fill(Infinity);
  }
  step(seconds: number) {
    if (seconds <= 0) return;
    const ledger = this.economy.transit;
    for (let i = 0; i < this.elapsed.length; i++) {
      this.elapsed[i] += seconds;
      if (this.economy.restingLoads[i] || this.elapsed[i] < this.minimum || ledger.potIsEmpty(i) ||
          !this.economy.runtime.getBusinessProgress(this.economy.stationIds[i]).automated) continue;
      const load = this.economy.walkers(i);
      const room = Math.max(0, this.economy.tuning.walkers.unpaidVehicles * load - ledger.unpaid(i));
      const count = ledger.maxDispatch(i, Math.min(load, room));
      ledger.dispatch(i, count);
      if (count > 0) this.scene.releaseWalkers(i, count);
      this.elapsed[i] = 0;
    }
  }
}
