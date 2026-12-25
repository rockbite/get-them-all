/** The reference event player shared by the pacing table and the door fit. */
import { loadLteBalance, type LteRuntime, type BigNumber as Decimal } from '../../vendor/lte-runner/src/runtime';
import { levels } from '../../src/game/economy/Balance';
import { eventLoad, eventVenueSeats } from '../../src/lte/economy/WalkerDispatch';
import type { EvacuationTuning } from '../../src/lte/content/evacuationTuning';

export type EventBalance = ReturnType<typeof loadLteBalance>;
export const eventStations = (balance: EventBalance) => balance.businesses
  .filter(b => balance.season.activeBusinessIds.includes(b.active.id))
  .sort((a, b) => a.visualSlot - b.visualSlot);
type Station = ReturnType<typeof eventStations>[number];

/** The campaign venue with as many stations, and the walkers each of its vehicles carries. */
export function eventVenue(stations: readonly Station[], knobs: EvacuationTuning) {
  const venue = levels.find(l => l.stations.length === stations.length);
  if (!venue?.campaign || !venue.layoutId) throw Error('No campaign venue has ' + stations.length + ' stations');
  const seats = knobs.walkers.seats ?? eventVenueSeats(venue);
  const perSecond = seats.map((count, i) => count / venue.stations[i].interval);
  const minimum = knobs.walkers.minDispatchSeconds;
  const tripSeconds = (r: LteRuntime, i: number) => Math.max(minimum, r.getBusinessStats(stations[i].id).durationSeconds);
  function load(r: LteRuntime, i: number) {
    const stats = r.getBusinessStats(stations[i].id);
    return eventLoad(i, r.getBusinessProgress(stations[i].id).level, stats.maxLevel, seats[i], perSecond[i],
      stats.durationSeconds, knobs.walkers, knobs.policy?.openingLoad);
  }
  /** Walkers per second the open stations send when every trip leaves on time. */
  const demand = (r: LteRuntime) => stations.reduce((sum, _, i) => sum + load(r, i) / tripSeconds(r, i), 0);
  return { venue, layoutId: venue.layoutId, seats, minimum, load, demand };
}

/** Collect, claim, automate and upgrade whatever is ready. */
export function tend(r: LteRuntime, stations: readonly Station[]) {
  for (const s of stations) if (r.isBusinessReadyToCollect(s.id)) r.collectAndRestartCycle(s.id);
  for (const lane of ['easy', 'medium', 'hard'] as const) {
    if (r.goals.getActiveGoal(lane)?.claimable && r.claimGoal(lane)?.reward.crateId) r.openNextCrate();
  }
  for (const s of stations)
    if (r.getAutomationStatus(s.id).available && !r.getBusinessProgress(s.id).automated) r.purchaseAutomation(s.id);
  for (const c of r.getCharacters()) if (r.getManagerUpgradeStatus(c.id).canUpgrade) r.upgradeCharacter(c.id);
  for (const s of stations) if (r.getBusinessUpgradeStatus(s.id).canUpgrade) r.upgradeBusinessCard(s.id);
}

/** The cheapest next station level, whether or not the wallet covers it. */
export function cheapestLevel(r: LteRuntime, stations: readonly Station[]) {
  let id: string | undefined, cost: Decimal | undefined;
  for (const s of stations) {
    const next = r.getBusinessStats(s.id).nextLevelCost;
    if (next && (!cost || next.lt(cost))) { id = s.id; cost = next; }
  }
  return id && cost ? { id, cost } : undefined;
}

/** What the most developed open station charges for its next level. A newly opened
 * station's cheap first levels do not lower it. */
export function dearestNextLevel(r: LteRuntime, stations: readonly Station[]) {
  let cost: Decimal | undefined;
  for (const s of stations) {
    const next = r.getBusinessProgress(s.id).level ? r.getBusinessStats(s.id).nextLevelCost : undefined;
    if (next && (!cost || next.gt(cost))) cost = next;
  }
  return cost;
}

/** Buy station levels cheapest first until the wallet is short. */
export function buyLevels(r: LteRuntime, stations: readonly Station[], bought?: () => void) {
  for (;;) {
    const next = cheapestLevel(r, stations);
    if (!next || next.cost.gt(r.cash)) return;
    r.spendCash(next.cost);
    r.advanceBusinessLevels(next.id, 1);
    bought?.();
  }
}
