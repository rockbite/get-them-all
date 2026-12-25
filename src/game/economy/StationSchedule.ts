import { BigNumber } from '../../game-data/BigNumber';
import loadPolicy from '../data/station-load-policy.json';
import schedule from '../data/station-schedule.json';
import { routeLifetimes as routes } from './CampaignRoutes';
import { crowdBalance, levelCrowdPeak } from './CrowdProgression';
import { referenceDishValue, referencePrepSeconds } from './EconomicReference';
import { campaignSeats, desiredCampaignLoad, maxTripWalkers } from './CampaignLoad';
import { stationLoad } from './StationLoad';
import type { LevelDef } from './types';

interface Venue { shape: number; endpoints: number[][]; dense: number[][][]; protectedRanks: number[][][] }
const data = schedule as unknown as { cities: number[]; venues: Venue[] };

interface FareRow { key: string; rank: number; fare: BigNumber; lastLoad: number }
/** Reuse a station's successive quotes across previews. Only the latest shop
 * configuration of a visited station is retained, one cached quote per station. */
const fareCache = new WeakMap<LevelDef, FareRow[]>();

interface Quote { walkers: number; fare: BigNumber }
interface QuoteTable { key: string; rows: Quote[] }
const campaignCache = new WeakMap<LevelDef, QuoteTable[]>();

export class StationSchedule {
  readonly peak: BigNumber;
  private readonly venue: Venue;
  private readonly endpoints: number[];
  private readonly masks: number[];
  private readonly fares: FareRow[];
  private readonly quotes: QuoteTable[];

  constructor(private readonly def: LevelDef) {
    const { displayedCity, levelIndex } = def.campaign!;
    this.venue = data.venues[def.campaign!.layoutIndex ?? levelIndex];
    this.peak = levelCrowdPeak(displayedCity, levelIndex + 1);
    const [first, last] = data.cities, fraction = (Math.min(displayedCity, last) - first) / (last - first);
    const [start, finish] = this.venue.endpoints;
    this.endpoints = def.stations.length > 1 ? campaignSeats(def, this.peak, displayedCity)
      : start.map((batch, i) => batch + fraction * (finish[i] - batch));
    this.masks = this.venue.dense.map(bands => {
      let mask = bands[0][1];
      for (const [city, value] of bands) {
        if (city > displayedCity) break;
        mask = value;
      }
      return mask;
    });
    this.quotes = campaignCache.get(def) ?? [];
    campaignCache.set(def, this.quotes);
    this.fares = fareCache.get(def) ?? [];
    fareCache.set(def, this.fares);
  }

  lifetime(i: number, pace: number, dense = false) {
    const samples = routes[this.def.id][dense ? 'dense' : 'sparse'];
    return samples[Math.min(pace, samples.length - 1)][i];
  }

  useDense(step: number, pace: number) {
    return Boolean(this.masks[Math.min(pace, this.masks.length - 1)] & 2 ** (step - 1));
  }

  capacity(i: number, seconds: number) {
    const seats = Math.round(this.endpoints[i]);
    // The tutorial is always a single outlet. Its faster timetable keeps the original live budget.
    if (this.def.stations.length === 1) {
      const tau = this.lifetime(i, 0, this.useDense(crowdBalance.stepsPerLevel, 0));
      return Math.min(seats, Math.max(1, Math.round(crowdBalance.singleStationCap * seconds / tau)));
    }
    return Math.min(seats, maxTripWalkers(i, this.def.campaign!.displayedCity, seconds));
  }

  /** Whole walkers and whole rings per walker for one rank. A trip lasts the reference
   * preparation time, so walkers × fare tracks the reference dish value. Walkers come from
   * the curve and the fare is the dish value shared among them. Neither ever drops. When a
   * rank would leave both unchanged, it adds one walker or one ring, whichever keeps the
   * trip closer to the dish value, so every purchase shows. At the station's limit of
   * walkers per second, all further growth goes to the fare. */
  quote(i: number, rank: number, seconds: number, extra: number, percent: number, slots?: readonly number[], partyMultiplier = extra + 1) {
    const key = [seconds, extra, percent, slots?.join(','), partyMultiplier].join('/');
    let table = this.quotes[i];
    if (table?.key !== key) table = this.quotes[i] = { key, rows: [{ walkers: 0, fare: new BigNumber() }] };
    const rows = table.rows, seats = Math.round(this.endpoints[i]), cap = this.def.maxStationLevel;
    // A faster trip carries fewer walkers, so the station never exceeds its walkers per second.
    const limit = this.capacity(i, seconds);
    const { staircaseBase } = crowdBalance;
    const venueIndex = this.def.campaign!.levelIndex;
    for (let r = rows.length; r <= rank; r++) {
      // The sketch's staircase, read over rank: each rank multiplies the growth so far.
      const progress = (staircaseBase ** ((r - 1) / (cap - 1)) - 1) / (staircaseBase - 1);
      const party = desiredCampaignLoad(i, progress, seats) + extra;
      const prev = rows[r - 1];
      const rankLimit = r === 1 ? limit : Math.min(limit,
        prev.walkers + Math.ceil(prev.walkers * loadPolicy.rankCurve.maximumRankGainFraction));
      let walkers = Math.max(prev.walkers, Math.min(rankLimit, party + Math.floor(party * percent / 100)));
      const service = slots ? this.serviceAt(slots, r) : 1;
      const dish = referenceDishValue(venueIndex, i, r, BigNumber.pool()).mul(service * partyMultiplier);
      // Keep the earned fare when the population curve grows faster than the dish budget.
      // This quotient is converted only when it is a bounded count of physical seats.
      if (r > 1 || service * partyMultiplier !== extra + 1) {
        const seatsAtPreviousFare = BigNumber.pool(dish).div(r > 1 ? prev.fare : 1).round();
        if (seatsAtPreviousFare.compareToNumber(walkers) < 0) {
          walkers = Math.max(1, prev.walkers, Number(seatsAtPreviousFare.toIntegerString()));
        }
        seatsAtPreviousFare.free();
      }
      const fare = new BigNumber().set(dish).div(walkers).round();
      if (fare.lessThen(prev.fare)) fare.set(prev.fare);
      if (fare.compareToNumber(1) < 0) fare.set(1);
      if (walkers === prev.walkers && fare.compareTo(prev.fare) === 0) {
        // Compare the two one-step raises by their distance from the dish value.
        const byWalker = BigNumber.pool(fare).mul(walkers + 1).sub(dish), byRing = BigNumber.pool(fare).add(1).mul(walkers).sub(dish);
        const zero = BigNumber.pool(0);
        if (byWalker.lessThen(zero)) byWalker.mul(-1);
        if (byRing.lessThen(zero)) byRing.mul(-1);
        if (walkers < rankLimit && !byRing.lessThen(byWalker)) walkers++;
        else fare.add(1);
        byWalker.free(); byRing.free(); zero.free();
      }
      dish.free();
      rows.push({ walkers, fare });
    }
    return rows[rank];
  }

  private serviceAt(slots: readonly number[], rank: number) {
    const thresholds = this.def.referenceService!.slotUnlockRanks;
    let k = 0;
    while (k + 1 < slots.length && rank >= thresholds[k + 1]) k++;
    return slots[k];
  }

  load(i: number, rank: number, seconds: number, extra: number, percent: number) {
    return stationLoad(rank, this.def.maxStationLevel, this.capacity(i, seconds),
      crowdBalance.openingLoadUpgrades, this.venue.shape, extra, percent);
  }

  fare(i: number, rank: number, seconds: number, extra: number, percent: number, boost: number, out: BigNumber, slots?: readonly number[]) {
    const terminal = this.capacity(i, seconds);
    const key = [terminal, seconds, extra, percent, boost, slots?.join(',')].join('/');
    let row = this.fares[i];
    if (row?.key === key && row.rank === rank) return out.set(row.fare);
    const range = this.venue.protectedRanks[i].find(([start, end]) => rank >= start && rank <= end);
    let first = range ? range[0] - 1 : rank;
    let lastLoad = 0;
    const previous = BigNumber.pool(0);
    if (row?.key === key && row.rank >= first && row.rank < rank) {
      first = row.rank + 1;
      previous.set(row.fare);
      lastLoad = row.lastLoad;
    }
    for (let r = first; r <= rank; r++) {
      const load = stationLoad(r, this.def.maxStationLevel, terminal, crowdBalance.openingLoadUpgrades, this.venue.shape, extra, percent);
      referenceDishValue(this.def.campaign!.levelIndex, i, r, out)
        .mul(boost * (slots ? this.serviceAt(slots, r) : 1) / referencePrepSeconds(i)).mul(seconds).div(load).round();
      if (!previous.lessThen(out)) {
        out.set(previous);
        if (load === lastLoad || r === 1) {
          out.add(1);
          if (!previous.lessThen(out)) out.mul(1.000000001).round();
        }
      }
      previous.set(out);
      lastLoad = load;
    }
    previous.free();
    if (!row) row = this.fares[i] = { key, rank, fare: new BigNumber(), lastLoad };
    row.key = key;
    row.rank = rank;
    row.lastLoad = lastLoad;
    row.fare.set(out);
    return out;
  }
}
