import { DensePassengers } from '../crowd/DensePassengers';
import type { DoorTraffic } from '../crowd/DoorTraffic';
import type { Gate } from '../Gate';
import { Vector3 } from 'three/webgpu';
import type { PassengerFare, PassengerFares, SavedPassengerFares } from '../economy/PassengerFares';
import type { SceneRun } from '../economy/SceneRun';
import type { TransportStop } from './TransportStop';
import { StandingPlaza, type PlazaSpot } from './StandingPlaza';
import { ENTRY_ANGLE, gateAxis, wrapAngle } from '../gate/GateContact';
import { entryPressureDepth } from '../crowd/walkingPace';
import { advanceWalkPhase, WALK_CYCLE } from '../crowd/bakedWalk';
import { subway, subwayWalkHeight, type BoardingPath, type StationPlace } from './StationLayout';

/** Only passengers due at the rim within this many seconds reserve space in the next boarding wave. */
const boardingLookahead = .12;

export interface PlazaSnapshot {
  stationDispatch?: import('./WalkerStations').StationDispatchSnapshot;
  /** Includes unpaid people walking to, waiting at, or already inside the wheel. */
  queued: number[];
  /** Unpaid counts by station, locked fare and VIP role. */
  fares?: SavedPassengerFares;
  slotRemainders: number[];
  /** Already assembled, unpaid groups are included in queued. Their wheel credit was spent. */
  wheelGroups?: number[][];
}

/** A passenger follows the modeled exit, then fans across the plaza without wheel collision physics. */
class Traveller {
  fare?: PassengerFare;
  station = 0;
  x = 0; z = 0; floorY = 0;
  previousX = 0; previousZ = 0; previousFloorY = 0;
  startX = 0; startZ = 0; endX = 0; endZ = 0;
  startAngle = 0; sweep = 0; startRadius = 0; endRadius = 0;
  spot?: PlazaSpot;
  age = 0; exitSeconds = 0; walkSeconds = 0; seed = 0;
  walkTime = 0; speed = 0; phase = 0;
  boardingPath?: BoardingPath;
  headingToMouth = false;
  atOpening = false;
  reachedAt = 0;
  localStep = false;
  consumed = false;
  radiusOnDeparture = 0; routeRadius = 0; routeLength = 0;
  tangentX = 0; tangentZ = 0; tangentEndX = 0; tangentEndZ = 0;
  firstLeg = 0; arcLength = 0;
  lateral = 0;
  returning = false;
}

/** One entry in each light-weight travel stream is one actual passenger. The physical
 * wheel receives whole groups only after those passengers have crossed the plaza. */
export class PlazaQueue {
  readonly people: Traveller[] = [];
  private readonly pool: Traveller[] = [];
  private readonly waiting: number[];
  private readonly onTheWay: number[];
  private readonly released: number[];
  private readonly front: Traveller[] = [];
  private readonly mouthCounts: number[];
  private nearFront = 0;
  private onFinalWalk = 0;
  private opened = false;
  private backedUp = false;
  private readonly restoredGroups: number[][];
  private readonly entering: Traveller[] = [];
  private serving = false;
  entryHalfGap = .55;
  private capacity = 0;
  private capacityRevision = -1;
  private readonly remainders: number[];
  private readonly probe = new Vector3();
  readonly standing: StandingPlaza;
  private readonly savedWaiting: number[];
  private readonly returnCredit: number[];
  private elapsed = 0;
  private movingNearWheel = 0;
  private seed = 1709;
  radius = 3;

  constructor(private readonly run: SceneRun, readonly places: StationPlace[], saved?: PlazaSnapshot, private readonly startup = false) {
    this.waiting = places.map(() => 0);
    this.savedWaiting = places.map((_, i) => saved?.queued[i] ?? 0);
    this.returnCredit = places.map((place, i) => startup && place.exit && this.savedWaiting[i] > 0 ? 1 : 0);
    this.standing = new StandingPlaza(places);
    this.remainders = places.map((_, i) => saved?.slotRemainders[i] ?? 0);
    this.onTheWay = places.map(() => 0);
    this.released = places.map(() => 0);
    this.mouthCounts = places.map(() => 0);
    this.restoredGroups = places.map((_, i) => saved?.wheelGroups?.[i]?.slice() ?? []);
  }

  private random() {
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0;
    return this.seed / 4294967296;
  }

  get held() { return this.waiting.reduce((sum, n, i) => sum + n + this.onTheWay[i] + this.mouthCounts[i] + this.savedWaiting[i] + (this.dense?.unpaidByStation[i] ?? 0), 0); }
  get nearbyWalkers() { return this.movingNearWheel + this.standing.nearbyWalkers + (this.dense?.nearbyWalkers ?? 0); }
  get waitingAtDoor() { return this.front.length + this.standing.occupied.length + (this.dense?.waiting ?? 0); }
  travellingAt(i: number) { return this.onTheWay[i]; }
  unpaidAt(i: number) { return this.waiting[i] + this.onTheWay[i] + this.mouthCounts[i] + this.savedWaiting[i] + (this.dense?.unpaidByStation[i] ?? 0); }
  queuedAt(i: number) { return this.waiting[i]; }
  releasedAt(i: number) { return this.released[i]; }
  snapshot(): PlazaSnapshot {
    const saved: PlazaSnapshot = {
      queued: this.waiting.map((_, i) => this.unpaidAt(i)),
      slotRemainders: [...this.remainders],
    };
    if (this.restoredGroups.some(groups => groups.length)) saved.wheelGroups = this.restoredGroups.map(groups => groups.slice());
    return saved;
  }

  // Campaign passengers use individual pavement bodies at every station rank.
  dense?: DensePassengers;
  private fares?: PassengerFares;
  get usingDenseTraffic() { return !!this.dense && !!this.run.def.campaign; }

  bindWheel(gate: Gate, traffic: DoorTraffic) {
    this.fares = traffic.fares;
    traffic.managerClearance = this.standing.managers;
    this.dense = new DensePassengers(this.run, this.places, gate, traffic);
  }

  private get frontRoom() {
    const width = 2 * this.radius * Math.sin(this.entryHalfGap);
    return Math.max(32, Math.ceil(width / .5) * 5);
  }

  unload(i: number, count: number) {
    const sent = this.usingDenseTraffic ? this.dense!.unload(i, count, this.run.denseTraffic) :
      this.launch(i, Math.min(count, this.freePavement), false);
    this.released[i] += sent;
    return sent;
  }

  private get freePavement() {
    if (this.capacityRevision !== this.run.revision) {
      this.capacity = this.places.reduce((total, _, i) => total + (this.run.stationLevels[i] ?
        Math.max(this.run.outingCount(i), Math.floor(this.run.crowdSeconds * this.run.walkersPerSecond(i))) : 0), 0);
      this.capacityRevision = this.run.revision;
    }
    return Math.max(0, this.capacity - this.people.length - this.standing.occupied.length);
  }

  private launch(i: number, count: number, returning: boolean, restoring = false) {
    let launched = 0;
    const place = this.places[i], burst = this.run.outingCount(i);
    for (let n = 0; n < count; n++) {
      const p = this.pool.pop() ?? new Traveller();
      p.station = i;
      p.headingToMouth = p.atOpening = p.consumed = false;
      p.lateral = 0; p.localStep = false;
      p.returning = returning;
      p.age = p.walkTime = p.speed = 0; p.seed = this.random();
      p.phase = p.seed * WALK_CYCLE;
      const lane = this.random() * 2 - 1;
      p.boardingPath = !returning && place.boardingExits ? place.nextBoardingPath() : undefined;
      if (returning) {
        // Saved totals contain no positions. Rejoin on foot from either side of the
        // forecourt over time rather than materialising a prearranged crowd.
        const side = (4 + 5 * this.random()) * (lane < 0 ? -1 : 1);
        const depth = this.radius + 7 + 5 * this.random();
        p.x = p.startX = gateAxis.x * depth + gateAxis.z * side;
        p.z = p.startZ = gateAxis.z * depth - gateAxis.x * side;
        p.floorY = p.exitSeconds = 0;
      } else if (p.boardingPath) {
        const path = p.boardingPath;
        p.x = path.v0.x; p.z = path.v0.z; p.floorY = path.v0.y;
        p.startX = path.v3.x; p.startZ = path.v3.z;
        p.exitSeconds = (path.duration ?? .64) / (.92 + .16 * p.seed);
      } else if (place.exit) {
        const exit = place.exit, width = lane * exit.width * .5;
        p.x = exit.x + exit.acrossX * width;
        p.z = exit.z + exit.acrossZ * width;
        p.floorY = subwayWalkHeight(subway.spawnZ);
        const length = subway.spawnZ + subway.halfLength;
        p.startX = p.x + exit.acrossZ * length;
        p.startZ = p.z - exit.acrossX * length;
        p.exitSeconds = length / (1.35 * (.92 + .16 * p.seed));
      } else {
        p.x = p.startX = place.center.x + lane;
        p.z = p.startZ = place.center.z + p.seed;
        p.floorY = p.exitSeconds = 0;
      }
      p.previousX = p.x; p.previousZ = p.z; p.previousFloorY = p.floorY;
      // An empty opening always gets the first wave directly from the exit.
      // Reserve a place on the street only once people are physically backed up.
      if (this.serving && !this.backedUp && !this.standing.occupied.length && this.onFinalWalk + this.front.length < this.frontRoom) {
        this.aimAtMouth(p);
        // On a busy approach, spread across the pavement while continuing toward
        // the same open mouth. Sideways motion leaves the forward depth unchanged.
        const clearDepth = Math.min(p.startX * gateAxis.x + p.startZ * gateAxis.z,
          p.endX * gateAxis.x + p.endZ * gateAxis.z);
        const depthRun = (p.startX-p.endX) * gateAxis.x + (p.startZ-p.endZ) * gateAxis.z;
        if (this.nearbyWalkers > this.radius * 4 && clearDepth > this.radius * .92 && depthRun > 0 && !p.arcLength) {
          p.lateral = (this.random() * 2 - 1) * Math.min(this.radius, depthRun * .45);
          p.walkSeconds *= Math.hypot(1, 2 * p.lateral / p.routeLength);
        }
      } else {
        const normal = this.standing.wallAngle + Math.PI/2;
        const relative = wrapAngle(Math.atan2(p.startZ, p.startX) - normal);
        const direct = Math.max(.01, Math.min(.99, .5 + relative / Math.PI));
        const spread = .14 + .86 * Math.min(1, burst / 65);
        const sector = direct + (this.random() - direct) * spread;
        p.spot = this.standing.reserve(sector, p.startX, p.startZ, this.radius);
        if (!p.spot) { this.pool.push(p); break; }
        const end = this.standing.point(p.spot, this.radius, this.probe);
        this.walkTo(p, end.x, end.z);
      }
      this.fares?.track(p, i, restoring);
      launched++;
      this.people.push(p);
    }
    this.onTheWay[i] += launched;
    return launched;
  }

  private walkTo(p: Traveller, x: number, z: number) {
    p.endX = x; p.endZ = z;
    p.radiusOnDeparture = this.radius;
    p.startRadius = Math.hypot(p.startX, p.startZ);
    p.endRadius = Math.hypot(x, z);
    const start = Math.atan2(p.startZ, p.startX);
    const turn = wrapAngle(Math.atan2(z, x) - start);
    // Most people can walk straight across open ground. Only a line cutting
    // through the drum needs a tangent on each side of a short walk along its rim.
    p.routeRadius = Math.min(this.radius + .34, p.startRadius, p.endRadius);
    const firstAngle = Math.acos(p.routeRadius / p.startRadius);
    const lastAngle = Math.acos(p.routeRadius / p.endRadius);
    const arc = Math.abs(turn) - firstAngle - lastAngle;
    p.arcLength = Math.max(0, arc * p.routeRadius);
    if (p.arcLength > 0) {
      const direction = Math.sign(turn);
      p.startAngle = start + direction * firstAngle;
      p.sweep = direction * arc;
      p.tangentX = p.routeRadius * Math.cos(p.startAngle);
      p.tangentZ = p.routeRadius * Math.sin(p.startAngle);
      p.tangentEndX = p.routeRadius * Math.cos(p.startAngle + p.sweep);
      p.tangentEndZ = p.routeRadius * Math.sin(p.startAngle + p.sweep);
      p.firstLeg = Math.hypot(p.tangentX-p.startX, p.tangentZ-p.startZ);
      p.routeLength = p.firstLeg + p.arcLength + Math.hypot(p.endX-p.tangentEndX, p.endZ-p.tangentEndZ);
    } else p.routeLength = Math.hypot(x-p.startX, z-p.startZ);
    p.walkSeconds = Math.max(.4, p.routeLength / (1.8 + p.seed * .85));
  }

  private walkAcross(p: Traveller, t: number) {
    const distance = p.routeLength * t;
    if (!p.arcLength) {
      p.x = p.startX + (p.endX - p.startX) * t;
      p.z = p.startZ + (p.endZ - p.startZ) * t;
    } else if (distance < p.firstLeg) {
      const u = distance / p.firstLeg;
      p.x = p.startX + (p.tangentX - p.startX) * u;
      p.z = p.startZ + (p.tangentZ - p.startZ) * u;
    } else if (distance < p.firstLeg + p.arcLength) {
      const angle = p.startAngle + p.sweep * (distance - p.firstLeg) / p.arcLength;
      p.x = p.routeRadius * Math.cos(angle);
      p.z = p.routeRadius * Math.sin(angle);
    } else {
      const lastLeg = p.routeLength - p.firstLeg - p.arcLength;
      const u = lastLeg > 0 ? 1 - (p.routeLength - distance) / lastLeg : 1;
      p.x = p.tangentEndX + (p.endX - p.tangentEndX) * u;
      p.z = p.tangentEndZ + (p.endZ - p.tangentEndZ) * u;
    }
    if (p.lateral) {
      const bend = 4 * t * (1 - t);
      const offset = p.lateral * bend * bend;
      p.x += gateAxis.z * offset;
      p.z -= gateAxis.x * offset;
    }
    if (this.radius !== p.radiusOnDeparture) {
      const scale = 1 + t * (this.radius - p.radiusOnDeparture) / Math.max(.1, Math.hypot(p.x, p.z));
      p.x *= scale; p.z *= scale;
    }
  }

  private aimAtMouth(p: Traveller, fromQueue = false) {
    this.onFinalWalk++;
    p.headingToMouth = true;
    p.spot = undefined;
    const from = wrapAngle(Math.atan2(p.startZ, p.startX) - ENTRY_ANGLE);
    const spread = this.entryHalfGap * .85;
    const lane = fromQueue ? Math.max(-spread, Math.min(spread, from)) : (p.seed * 2 - 1) * spread;
    const angle = ENTRY_ANGLE + lane;
    const radius = this.radius + .23 + .16 * this.random();
    this.walkTo(p, radius * Math.cos(angle), radius * Math.sin(angle));
  }

  private readonly stepFromSpot = (spot: PlazaSpot, destination?: PlazaSpot) => {
    const station = spot.station;
    if (spot.distance - spot.radiusAtBirth < entryPressureDepth) this.movingNearWheel++;
    const start = this.standing.point(spot, this.radius, this.probe);
    const p = this.pool.pop() ?? new Traveller();
    p.station = station;
    p.fare = spot.fare;
    p.x = p.previousX = p.startX = start.x;
    p.z = p.previousZ = p.startZ = start.z;
    p.floorY = p.previousFloorY = p.exitSeconds = p.age = 0;
    p.boardingPath = undefined;
    p.seed = this.random();
    p.returning = p.atOpening = p.consumed = false;
    p.lateral = 0; p.localStep = false;
    p.walkTime = p.speed = 0; p.phase = p.seed * WALK_CYCLE;
    if (destination) {
      p.spot = destination;
      p.headingToMouth = false;
      const end = this.standing.point(destination, this.radius, this.probe);
      this.walkTo(p, end.x, end.z);
      p.localStep = p.routeLength <= 1.2;
    } else this.aimAtMouth(p, true);
    this.people.push(p);
    this.waiting[station]--;
    this.onTheWay[station]++;
  };

  /** When a newcomer catches a standing passenger on the way forward, the person
   * in front takes the forward walk. The newcomer steps into the vacated spot. */
  private yieldToWaiter(p: Traveller) {
    if (p.localStep || !this.standing.occupied.length) return false;
    const ahead = this.standing.contact(p.x, p.z, .44);
    if (!ahead) return false;
    const dx = p.x - p.previousX, dz = p.z - p.previousZ;
    if ((ahead.worldX-p.previousX)*dx + (ahead.worldZ-p.previousZ)*dz <= 0) return false;
    // Two people walking toward different flanks do not trade places. Only
    // pass a forward destination to a waiter if it brings them closer to entry.
    if (p.spot && this.standing.distanceToOpening(p.spot) >= ahead.toOpening - .12) return false;
    this.standing.leave(ahead, false);
    if (p.headingToMouth) this.onFinalWalk--;
    this.stepFromSpot(ahead, p.spot);
    p.spot = ahead; p.localStep = true; p.headingToMouth = false;
    p.lateral = 0; p.exitSeconds = p.walkTime = 0;
    p.startX = p.x = p.previousX;
    p.startZ = p.z = p.previousZ;
    this.walkTo(p, ahead.worldX, ahead.worldZ);
    return true;
  }

  restoringSubway(i: number) {
    return !!this.places[i].exit && this.savedWaiting[i] > 0;
  }

  restoredVehicleLoad(i: number) {
    if (!this.savedWaiting[i] || this.run.dispatch !== 'clock' || !this.usingDenseTraffic) return 0;
    const place = this.places[i];
    if (!place.boardingExits || (!this.startup && place.type !== 'bus')) return 0;
    return Math.min(this.savedWaiting[i], this.run.outingCount(i));
  }

  advance(dt: number, restoreRoom = Infinity, services?: ReadonlyMap<number, TransportStop>) {
    this.standing.setOpening(this.radius, this.entryHalfGap);
    this.elapsed += dt;
    if (this.run.restingLoads) this.dense?.unloadResting(services);
    this.dense?.tick(dt);
    for (let i = 0; i < this.savedWaiting.length; i++) {
      if (!this.savedWaiting[i] || !this.run.stationLevels[i]) continue;
      const dense = this.usingDenseTraffic;
      // A restored sparse wheel party rejoins the individual lanes under its original fares.
      // Its former shared-seat reservation no longer describes any of these passengers.
      if (dense) this.restoredGroups[i].length = 0;
      const vehicle = this.restoredVehicleLoad(i) ? services?.get(i) : undefined;
      let count = Math.min(restoreRoom, this.savedWaiting[i]);
      if (vehicle) {
        count = vehicle.available(count, 1);
      } else {
        const rate = this.places[i].exit ? this.run.walkersPerSecond(i) : dense ? Math.max(36, this.run.walkersPerSecond(i) * 1.5) :
          Math.min(36, Math.max(2, this.run.walkersPerSecond(i) * .4));
        this.returnCredit[i] += dt * rate * Math.min(1, this.elapsed / 2);
        count = Math.min(count, Math.floor(this.returnCredit[i]));
      }
      if (!count) continue;
      // LTE transit is already awake. Restore those riders on the gate approach so they
      // cannot look like a second, free station dispatch alongside the sleeping batch.
      const approach = this.run.restingLoads ? this.probe.set(gateAxis.x * (this.radius + 3), 0, gateAxis.z * (this.radius + 3)) : undefined;
      const sent = dense ? this.dense!.unload(i, count, vehicle ? this.run.denseTraffic : !this.places[i].exit, approach, undefined, true) :
        this.launch(i, Math.min(count, this.freePavement), !this.places[i].exit, true);
      if (vehicle) vehicle.take(sent, 1);
      else this.returnCredit[i] = Math.min(1, this.returnCredit[i] - sent);
      this.savedWaiting[i] -= sent;
      restoreRoom -= sent;
    }
    const people = this.people;
    const oldFront = this.front.length;
    const pace = this.run.walkSpeed;
    const bandSquared = (this.radius + entryPressureDepth) ** 2;
    this.movingNearWheel = 0;
    this.nearFront = 0;
    for (let k = people.length - 1; k >= 0; k--) {
      const p = people[k], place = this.places[p.station];
      if (p.consumed) {
        people[k] = people[people.length - 1];
        people.pop();
        this.pool.push(p);
        continue;
      }
      p.previousX = p.x; p.previousZ = p.z; p.previousFloorY = p.floorY;
      if (p.atOpening) { p.speed = 0; this.movingNearWheel++; continue; }
      p.age += dt;
      // Vehicle exits have choreographed timing. Stairs and pavement use the current
      // purchased pace, including a purchase made while this passenger is on foot.
      const stationPace = this.run.stationWalkSpeeds?.[p.station] ?? pace;
      // At split-area venues station workers cover the outlet. The front crew
      // covers the public approach and wheel. Preserve the authored vehicle motion.
      const service = this.run.def.referenceService;
      const separateCrew = service && service.stationAreas[p.station] !== service.workerAreas[0];
      const outletPace = p.boardingPath && !separateCrew ? (this.run.def.baseWalkSpeed ?? 1) : stationPace;
      const inOutlet = p.walkTime < p.exitSeconds;
      p.walkTime += dt * (inOutlet ? outletPace : pace);
      if (p.walkTime < p.exitSeconds) {
        const t = p.walkTime / p.exitSeconds;
        if (p.boardingPath) {
          const v = p.boardingPath.getPoint(t * (1.8 - .8*t), this.probe);
          p.x = v.x; p.z = v.z; p.floorY = v.y;
        } else if (place.exit) {
          const length = (subway.spawnZ + subway.halfLength) * (1 - t);
          p.x = p.startX - place.exit.acrossZ * length;
          p.z = p.startZ + place.exit.acrossX * length;
          p.floorY = subwayWalkHeight(length - subway.halfLength);
        }
        const path = p.boardingPath;
        this.standing.managers.detour(p, path?.v0.x ?? place.exit?.x ?? p.startX,
          path?.v0.z ?? place.exit?.z ?? p.startZ, p.startX, p.startZ);
      } else {
        if (inOutlet) p.walkTime = p.exitSeconds + (p.walkTime - p.exitSeconds) * pace / outletPace;
        p.boardingPath = undefined;
        const t = Math.min(1, (p.walkTime - p.exitSeconds) / p.walkSeconds);
        this.walkAcross(p, t);
        p.floorY = 0;
        this.standing.managers.detour(p, p.startX, p.startZ, p.endX, p.endZ);
        if (this.yieldToWaiter(p)) continue;
      }
      if (p.walkTime < p.exitSeconds + p.walkSeconds) {
        const dx = p.x - p.previousX, dz = p.z - p.previousZ;
        p.speed = Math.sqrt(dx * dx + dz * dz) / dt;
        p.phase = advanceWalkPhase(p.phase, p.speed, dt);
        if (p.walkTime >= p.exitSeconds && p.x * p.x + p.z * p.z < bandSquared) this.movingNearWheel++;
        if (p.headingToMouth && p.exitSeconds + p.walkSeconds - p.walkTime <= pace * boardingLookahead) this.nearFront++;
        continue;
      }
      // On the very first approach the wheel is empty. A passenger reaching a
      // staging spot before the first admission keeps walking through it.
      if (this.serving && !this.opened && p.spot) {
        this.standing.release(p.spot);
        p.startX = p.x; p.startZ = p.z;
        p.lateral = p.walkTime = p.exitSeconds = 0;
        p.localStep = false;
        this.aimAtMouth(p, true);
        continue;
      }
      this.onTheWay[p.station]--;
      if (p.headingToMouth) {
        this.opened = true;
        this.onFinalWalk--;
        p.atOpening = true;
        this.mouthCounts[p.station]++;
        p.reachedAt = this.elapsed - (p.walkTime - p.exitSeconds - p.walkSeconds) / pace;
        this.front.push(p);
        this.movingNearWheel++;
        continue;
      }
      this.waiting[p.station]++;
      p.spot!.fare = p.fare;
      this.standing.enter(p.station, p.spot!);
      p.spot = undefined;
      people[k] = people[people.length - 1];
      people.pop();
      this.pool.push(p);
    }
    // The travel pool is unordered. People reaching the front within this tick
    // join in crossing-time order, independent of their pool index or station.
    for (let i = oldFront + 1; i < this.front.length; i++) {
      const arrival = this.front[i];
      let at = i;
      while (at > oldFront && this.front[at-1].reachedAt > arrival.reachedAt) {
        this.front[at] = this.front[at-1]; at--;
      }
      this.front[at] = arrival;
    }
  }

  /** The shared front boards in arrival order. Only adjacent neighbours from the
   * same station share a fare group. Previously authorised fares survive a reload. */
  feedWheel(free: number, spawn: (station: number, weight: number, x: number, z: number, members: readonly {x: number; z: number}[]) => void,
    accepts: (weight: number) => boolean = () => true) {
    this.serving = true;
    this.standing.setOpening(this.radius, this.entryHalfGap);
    let served = 0;
    while (free > 0) {
      const lead = this.front[served];
      const i = lead?.station ?? this.standing.occupied[0]?.station;
      if (i === undefined) break;
      const manifest = this.restoredGroups[i];
      const entitlement = this.remainders[i] + this.run.passengersPerSlot(i);
      const groupSize = manifest[0] ?? Math.floor(entitlement + 1e-10);
      let whole = 0;
      while (whole < groupSize && this.front[served + whole]?.station === i) whole++;
      if (groupSize && !whole) break;
      // A short window lets neighbours share a physical slot. A passenger at the
      // door never waits for a new load from their station. A saved wheel group
      // already owns its slot and can finish reassembling on its way back in.
      if (whole < groupSize && served + whole === this.front.length &&
        (manifest.length || (this.nearFront > 0 && this.elapsed - lead.reachedAt < .3))) break;
      if (!accepts(whole)) break;
      this.entering.length = 0;
      for (let n = 0; n < whole; n++) {
        const p = this.front[served++];
        p.consumed = true;
        this.entering.push(p);
      }
      this.mouthCounts[i] -= whole;
      this.movingNearWheel -= whole;
      if (manifest.length) {
        manifest[0] -= whole;
        if (!manifest[0]) manifest.shift();
      } else this.remainders[i] = Math.max(0, entitlement - groupSize);
      spawn(i, whole, lead?.x ?? this.radius * Math.cos(ENTRY_ANGLE), lead?.z ?? this.radius * Math.sin(ENTRY_ANGLE), this.entering);
      free--;
    }
    if (served) this.front.splice(0, served);
    // Share the space before the entrance across the entire crowd. A newly
    // opened station cannot send a wave through people already standing here.
    const frontRoom = this.frontRoom;
    this.backedUp = this.front.length > 0 && (this.backedUp || !free || this.front.length >= frontRoom || !accepts(2));
    // Refill the five entrance rows over eight fixed ticks. People still circling the rim
    // reserve their places only once they're close enough to board in this wave.
    const refill = Math.min(this.standing.occupied.length, Math.ceil(frontRoom / 8),
      frontRoom - this.front.length - this.nearFront);
    for (let n = 0; n < refill; n++) this.stepFromSpot(this.standing.leaveNearest());
    this.standing.fillGaps(this.stepFromSpot);
  }
}
