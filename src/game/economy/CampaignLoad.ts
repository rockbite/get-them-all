import { BigNumber } from '../../game-data/BigNumber';
import policy from '../data/station-load-policy.json';
import { routeLifetimes as routes } from './CampaignRoutes';
import { crowdBalance } from './CrowdProgression';
import type { LevelDef } from './types';

/** The most walkers a station may release per second, however short its trip gets.
 * It rises from the first station to the tenth and, linearly, from city 1 to the peak
 * city. Later cities keep the peak city's limit. Growth past it goes to rings per walker. */
export function maxWalkersPerSecond(i: number, city: number) {
  const { firstStation, tenthStation, peakCityFactor } = policy.walkersPerSecond;
  const byStation = firstStation + (tenthStation - firstStation) * Math.min(i, 9) / 9;
  const cities = crowdBalance.peakCity - 1;
  return byStation * (1 + (peakCityFactor - 1) * (Math.min(city, crowdBalance.peakCity) - 1) / cities);
}

/** Whole walkers one trip of `seconds` may carry under the per-second limit. */
export const maxTripWalkers = (i: number, city: number, seconds: number) =>
  Math.max(1, Math.floor(maxWalkersPerSecond(i, city) * seconds + 1e-9));

/** The top of each station's curve at its base trip time. Stations share the rate at which
 * full vehicles fill the venue's live-crowd peak from the sketch, so a vehicle that calls
 * less often holds proportionally more. The per-second limit caps each station. */
export function campaignSeats(def: LevelDef, peak: BigNumber, city: number) {
  const seconds = routes[def.id].dense[0].reduce((sum, lifetime) => sum + lifetime, 0);
  const share = BigNumber.pool(peak).div(seconds);
  const top = maxWalkersPerSecond(def.stations.length - 1, city);
  const rate = share.compareToNumber(top) < 0 ? Number(share.toSaveString()) : top;
  share.free();
  return def.stations.map((station, i) => Math.max(policy.openingSeats[i],
    Math.round(Math.min(rate, maxWalkersPerSecond(i, city)) * station.interval)));
}

/** Walkers the curve asks for: the slot's opening load, growing to that station's own
 * seats as `progress` runs from 0 at rank one to 1 at the last rank. Later stations
 * have more seats, so at any rank each station sends more than the one before it. */
export function desiredCampaignLoad(i: number, progress: number, seats: number) {
  const opening = Math.min(seats, policy.openingSeats[i]);
  return opening + Math.round((seats - opening) * progress);
}
