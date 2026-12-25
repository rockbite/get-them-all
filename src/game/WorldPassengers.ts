import { BigNumber } from '../game-data/BigNumber';
import type { Gate } from './Gate';
import type { WorldSession } from './World';
import type { DoorTraffic } from './crowd/DoorTraffic';
import { PassengerFares } from './economy/PassengerFares';
import { PlazaQueue, type PlazaSnapshot } from './stations/PlazaQueue';
import type { StationMarkers } from './stations/StationMarkers';
import { WalkerStations } from './stations/WalkerStations';

export function restorePassengers(session: WorldSession, unpaid: readonly number[] | undefined,
  markers: StationMarkers, traffic: DoorTraffic, gate: Gate, startup: boolean) {
  traffic.resize(0, gate.radius);
  for (const service of markers.services.values()) service.resetTrip();
  if (session.ownsFares && unpaid?.length !== session.run.def.stations.length) throw new Error('Event walker restore count differs from venue');
  const data = session.ownsFares ? { stationCredit: unpaid!, plaza: { queued: [...unpaid!], slotRemainders: unpaid!.map(() => 0) } satisfies PlazaSnapshot } : session.data;
  const queued = data.plaza?.queued ?? data.stationCredit.map(() => 0);
  // Old saves may have a large backlog recorded at the station. Put its overflow in the plaza.
  const stationCredit = data.stationCredit.map((total, i) => {
    const held = total - queued[i];
    if (data.plaza) return Math.max(0, held);
    return held - Math.max(0, Math.floor(held) - Math.max(64, Math.ceil(session.run.outingCount(i))));
  });
  const subways = markers.places.map(place => place.type === 'subway');
  const inTransit = data.stationCredit.map((total, i) => Math.round(total - stationCredit[i]));
  traffic.fares = undefined;
  let fares: PassengerFares | undefined;
  if (session.ownsFares) {
    traffic.onAdmission = (x, z, fling, person) => session.admit(x, z, fling, person);
  } else {
    const campaignFares = traffic.fares = fares = new PassengerFares(session.run, inTransit, data.plaza?.fares, session.vault);
    const payment = new BigNumber();
    traffic.onAdmission = (x, z, fling, person) => {
      campaignFares.settleAtDoor(person.station, person.weight, fling ? session.run.flingPay : 1, payment, session.doorIncomeMultiplier, person);
      session.admit(x, z, fling, person, payment);
    };
  }
  const stations = new WalkerStations(session.run, stationCredit, subways, data.plaza?.stationDispatch,
    (i, count) => markers.services.get(i)?.unloadAtOpening(count), fares ? fares.rollVip.bind(fares) : undefined);
  const plaza = new PlazaQueue(session.run, markers.places, {
    queued: inTransit.map((n,i) => session.ownsFares && !session.run.stationLevels[i] ? 0 : n),
    slotRemainders: data.plaza?.slotRemainders ?? queued.map(() => 0),
    wheelGroups: data.plaza?.wheelGroups,
  }, startup);
  if (startup) {
    let delay = 0;
    for (const [i, level] of session.run.stationLevels.entries()) {
      if (!level) continue;
      stations.prepareFirstTrip(i, delay, inTransit[i]);
      markers.services.get(i)?.startAtPlatform(delay);
      delay += .4;
    }
  }
  plaza.bindWheel(gate, traffic);
  // Package-spawned walkers can belong to an unopened station. Restore them directly to the approach.
  if (session.ownsFares) inTransit.forEach((n,i) => {
    if (n && !session.run.stationLevels[i]) plaza.dense!.unload(i,n,false,{x:-2,z:gate.radius+4},undefined,true);
  });
  return { stations, plaza, fares };
}
