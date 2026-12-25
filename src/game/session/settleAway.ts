import { BigNumber } from '../../game-data/BigNumber';
import type { PlayerSave } from '../../storage/PlayerSave';
import type { GameSession } from '../GameSession';
import { uniqueId } from '../../platform/UniqueId';
import type { AwayReport, AwaySource } from '../AwayEarnings';
import type { World } from '../World';
import { balance } from '../UpgradeCatalog';
import { PassengerFares, settleFareGroup } from '../economy/PassengerFares';
import type { LevelRun } from '../economy/LevelRun';
import type { SavedVipManifest, StationDispatchSnapshot } from '../stations/WalkerStations';
import { awayHoursCap, secondsPerAwayCash } from '../managers/ManagerEconomy';

export interface AwayPayout {
  rings: BigNumber;
  cash: BigNumber;
  waiting: number;
  offer?: AwayReport;
}

/** Price platform riders in boarding order. Their quality hasn't rolled yet, but
 * a completed fourth-trip manifest already owns its bonus before it reaches the plaza. */
export function platformFare(run: LevelRun, dispatch: StationDispatchSnapshot | undefined, i: number, count: number, out: BigNumber, cadence: { progress: number }) {
  const manifests = dispatch?.trips?.[i];
  const fares = dispatch?.tripFares?.[i];
  const vips = dispatch?.tripVips?.[i];
  let triage = run.triageRemainingAt(i);
  if (!fares && !triage && !vips) {
    out.set(0);
    settleFareGroup(run, count, run.stationValue(i), out, cadence);
    return out;
  }
  const part = BigNumber.pool(), factor = BigNumber.pool(), unit = run.stationValue(i);
  out.set(0);
  const groupFare = BigNumber.pool();
  const group = (people: number, multiplier: number, vip?: SavedVipManifest | null) => {
    groupFare.set(0);
    const boosted = Math.min(people, triage);
    triage -= boosted;
    const pay = (count: number, multiplier: number) => {
      if (!count) return;
      part.set(unit).mul(factor.set(multiplier)).round();
      settleFareGroup(run, count, part, out, cadence);
      if (vip) groupFare.add(part.mul(factor.set(count)));
    };
    pay(boosted, multiplier * (1 + run.effects.postUpgradeFareBonus));
    pay(people - boosted, multiplier);
    // Previously released fares have already been paid or belong to the plaza ledger.
    // Only their share of this unfinished trip’s rescue bonus is still on the platform.
    if (vip) out.add(groupFare.add(BigNumber.fromSaveString(vip.releasedValue)).mul(vip.fraction));
  };
  group(count - (manifests?.reduce((sum, n) => sum + n, 0) ?? 0), 1);
  manifests?.forEach((n, k) => group(n, fares?.[k] ?? 1, vips?.[k]));
  groupFare.free();
  part.free();
  factor.free();
  return out;
}

/** Clear settled passengers, bank manager cash and save the offline claim together. */
export function settleAway(game: Pick<GameSession, 'data' | 'run' | 'wallet' | 'away' | 'offlineCapSeconds' | 'vault' | 'ringShop'>, save: PlayerSave,
  elapsed: number, capBonus: number, source: AwaySource, world?: World): AwayPayout {
  const { data, run, wallet } = game;
  const terms = source === 'startup' ? data.offlineBalance : undefined;
  const plaza = world ? world.plazaSnapshot?.() : data.plaza;
  const stationCredit = world ? world.stationCredit(plaza) : data.stationCredit;
  const cashPeriod = terms?.cashPeriodSeconds ?? secondsPerAwayCash;
  const seconds = Math.min(Math.floor(elapsed + 1e-8), terms?.cashCapSeconds ?? awayHoursCap * 3600 * (1 + capBonus)) + data.awayCashSeconds;
  const remainder = seconds % cashPeriod;
  const cash = new BigNumber().set(seconds - remainder).div(new BigNumber().set(cashPeriod)).round();
  const rings = new BigNumber();
  const permanentMultiplier = new BigNumber().set(game.ringShop.permanentMultiplier);
  const snapshot = run.snapshot();
  const cadence = { ...run.guestFares };
  let waiting = 0;
  const offline = source !== 'idle';
  const previous = data.offlineOffer;
  const eligible = offline ? !game.away.adInFlight && (!!previous || elapsed > (terms?.minimumSeconds ?? balance.offlineMinimumSeconds))
    : elapsed + 1e-8 >= balance.awayReportSeconds;
  if (eligible && stationCredit.some(n => n >= 1)) {
    const queued = plaza?.queued ?? stationCredit.map(() => 0);
    const fares = new PassengerFares(run, queued, plaza?.fares);
    const part = new BigNumber();
    stationCredit.forEach((credit, i) => {
      const people = Math.floor(credit + 1e-9);
      const held = people - queued[i];
      waiting += people;
      if (queued[i]) rings.add(fares.settle(i, queued[i], 1, part, cadence));
      rings.add(platformFare(run, plaza?.stationDispatch, i, held, part, cadence));
      if (snapshot.triageRemaining) snapshot.triageRemaining[i] = Math.max(0, snapshot.triageRemaining[i] - held);
    });
    if (cadence.progress) snapshot.guestFareProgress = cadence.progress;
    else delete snapshot.guestFareProgress;
    rings.mul(.5).mul(permanentMultiplier);
    if (terms) rings.set(BigNumber.fromSaveString(terms.waitingRings));
  }
  let offer = previous;
  if (offline && eligible) {
    const capSeconds = terms?.capSeconds ?? game.offlineCapSeconds;
    const priorSeconds = previous?.seconds ?? 0;
    const totalSeconds = priorSeconds + elapsed;
    const rate = terms ? BigNumber.fromSaveString(terms.rate)
      : run.offlineProductionPerSecond(new BigNumber()).mul(balance.offlineProductionFraction * game.vault.effect('knife'));
    // Round the cumulative production once, even when the player reopens an uncollected offer.
    const production = new BigNumber().set(rate).mul(Math.min(totalSeconds, capSeconds)).round();
    production.sub(rate.mul(Math.min(priorSeconds, capSeconds)).round());
    rings.add(production.mul(permanentMultiplier));
    if (previous) rings.add(previous.rings);
    if (rings.compareToNumber(0) > 0) {
      offer = { id: previous?.id ?? uniqueId(), seconds: totalSeconds, capSeconds, rings,
        adMultiplier: previous?.adMultiplier ?? terms?.adMultiplier ?? balance.awayAdMultiplier,
        cash: new BigNumber().set(cash).add(previous?.cash ?? BigNumber.ZERO),
        waiting: (previous?.waiting ?? 0) + waiting, people: 0, bought: 0, shown: previous?.shown };
    }
  }
  const creditedBalance = wallet.balance(new BigNumber());
  if (!offline) creditedBalance.add(rings);
  const empty = stationCredit.map(() => 0);
  const dispatch = plaza?.stationDispatch;
  // Clearing the queue pays all outstanding manifests. Preserve the cadence toward
  // the next marked departure, even across a long absence.
  const pendingOpening = dispatch?.openingDue?.some((due, i) => due && snapshot.stations[i] > 0);
  const cleared = dispatch && (pendingOpening || dispatch.fourthTripProgress || dispatch.tripTimeFactors || dispatch.expressTrips) ? {
    queued: empty.slice(), slotRemainders: empty.slice(), stationDispatch: {
      openingDue: dispatch.openingDue?.slice(), phases: dispatch.phases.slice(), ready: empty.slice(), subwayRemainders: empty.slice(),
      nextDispatch: dispatch.nextDispatch, firstOutlet: dispatch.firstOutlet, rollOnStart: dispatch.rollOnStart?.slice(),
      fourthTripProgress: dispatch.fourthTripProgress?.slice(), tripTimeFactors: dispatch.tripTimeFactors?.slice(),
      expressTrips: dispatch.expressTrips?.map(trip => trip ? { ...trip } : null),
    },
  } : undefined;
  const next = { ...data, run: snapshot, savedAt: Date.now(), offlineOffer: offer, awayCashSeconds: remainder,
    cash: new BigNumber().set(data.cash).add(cash).round(), rings: creditedBalance.toSaveString(),
    stationCredit: waiting ? empty : stationCredit, plaza: waiting ? cleared : plaza };
  save.write(next);
  run.guestFares.progress = cadence.progress;
  snapshot.triageRemaining?.forEach((n, i) => run.consumeTriagePassengers(i, run.triageRemainingAt(i) - n));
  Object.assign(data, next);
  if (waiting && !offline) wallet.setBalance(creditedBalance);
  return { rings, cash, waiting, offer };
}
