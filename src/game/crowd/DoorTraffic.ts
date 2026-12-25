import type { HarborGround } from '../layouts/HarborGround';
import { exitFadeLength, exitFadeStart } from './exitFade';
import { Box3, Vector3 } from 'three/webgpu';
import { readGroundMotion, movementStride } from './wheelMovementData';
import type { WheelMovement } from './WheelMovement';
import type { Gate } from '../Gate';
import { ENTRY_ANGLE, EXIT_ANGLE, wrapAngle } from '../gate/GateContact';
import { drumPace, entrancePace, entryPressureDepth } from './walkingPace';
import { WALK_CYCLE } from './bakedWalk';
import { dockDistance, dockLane, keepOnPavement, terminalScale } from '../arrivals/TerminalLayout';
import { balance } from '#rules/UpgradeCatalog';
import { Visitor } from '#rules/arrivals/Visitors';
import type { ManagerClearance } from '../managers/ManagerClearance';
import { subway, subwayWalkHeight, type StationExit, type StationPlace } from '../stations/StationLayout';
import { innerRadius, outerRadius } from '../stations/WalkerStations';
import { Tumble } from './Tumble';
import { WheelPassengers } from './WheelPassengers';
import type { FareCarrier, PassengerFares } from '../economy/PassengerFares';
import { Walker } from './Walker';
export { Walker } from './Walker';
import { WheelIntake } from './WheelIntake';

const APPEAR_TICKS = 36;
const R = .22, DIAMETER = 2 * R;
const entryX = Math.cos(ENTRY_ANGLE), entryZ = Math.sin(ENTRY_ANGLE);
const exitX = Math.cos(EXIT_ANGLE), exitZ = Math.sin(EXIT_ANGLE);

export type TrafficGate = Pick<Gate,'radius'|'angle'|'previousAngle'|'entryHalfGap'|'exitHalfGap'|'offsetX'|'offsetZ'|'contact'>;

/** Fixed-tick simulation of the people who can reach the door. */
export class DoorTraffic {
  movement?: WheelMovement;
  fares?: PassengerFares;
  managerClearance?: ManagerClearance;
  outsideGuests = 0;
  waitingOutside = 0;
  /** Arrivals already near the wheel, excluding people still travelling from stations. */
  waitingAtDoor = 0;
  /** Walkers still approaching the door; with `waitingOutside` this gives the people they carry. */
  waitingFigures = 0;
  /** Walkers approaching the door or riding in the drum; admitted people are not counted. */
  approaching = 0;
  readonly people: Walker[] = [];
  liveWalkers = 0;
  readonly wheelPassengers = new WheelPassengers();
  readonly bounds = new Box3();
  private readonly corner = new Vector3();
  load = 0;
  walkMultiplier = 1;
  terminalOpen = false;
  riderTipLeft = 0;
  onAdmission?: (x: number, z: number, fling: boolean, person: Walker) => void;
  /** Physical presentation events, independent of grouped fare settlement. */
  onExit?: (point: { x: number; z: number }, kind: Visitor, flung: boolean) => void;
  onLanding?: (person: Walker) => void;
  /** Crowding just outside the mouth, 0–1: the reference door's entry pressure. */
  private pressure = 0;
  entrancePull = 1;
  get approachPace() { return entrancePace(this.pressure) * this.entrancePull; }
  /** Distance to the edge of the view, beyond which arrivals walk at their quickest. */
  private viewReach = 30;
  /** Street side of the facade: n·p ≥ c, with n pointing away from the building. */
  private facadeX = 0;
  private facadeZ = 1;
  private facadeC = 0;
  radius = 3;
  private seed = 314159;
  private readonly intake = new WheelIntake();
  quay?: HarborGround;

  prepareWheelApproach(gate: Gate) {
    this.radius = gate.radius;
    this.intake.begin(gate);
    if (this.quay) this.reserveIntake();
  }

  /** A synthetic supply creates new bodies and needs to reserve their spawn space. */
  prepareWheelIntake(gate: Gate) {
    this.radius = gate.radius;
    this.intake.begin(gate);
    this.reserveIntake();
  }

  private reserveIntake() {
    for (const p of this.people) if (!p.retired && !p.tumble && !p.boardingPath) this.intake.include(p);
    for (const p of this.wheelPassengers.people) this.intake.include(p);
  }

  tryEnterWheel(station: number, x: number, z: number, vx: number, vz: number, phase: number, yaw: number, pace?: number, approaching = false) {
    if (!(approaching ? this.intake.acceptsApproach(x,z,!!this.quay) : this.intake.accepts(x,z))) return;
    const p = this.addAtWheel(station,1,x,z,this.radius);
    p.wheelGroup = false;
    if (pace !== undefined) p.pace = pace;
    p.vx = vx; p.vz = vz; p.setPoseVelocity(vx, vz);
    p.phase = phase; p.previousYaw = p.yaw = yaw;
    if (!approaching || this.quay) this.intake.include(p);
    return p;
  }

  private readonly spareWalkers: Walker[] = [];
  private readonly spareFalls: Tumble[] = [];
  constructor() {
    this.wheelPassengers.onExit = (point, kind) => this.onExit?.(point, kind, false);
  }
  private heads = new Int32Array(64);
  private cellMask = 7;
  private keys = new Int32Array(1);
  private next = new Int32Array(0);
  private readonly random = () => {
    let x = this.seed;
    x ^= x << 13; x ^= x >>> 17; x ^= x << 5;
    this.seed = x;
    return (x >>> 0) / 4294967296;
  };

  setFacade(wallAngle: number, wallOffset: number) {
    this.facadeX = -Math.sin(wallAngle);
    this.facadeZ = Math.cos(wallAngle);
    this.facadeC = wallOffset * Math.cos(wallAngle);
  }

  /** Arrivals per minute set how widely walk-ins fan out across the street side. */
  setArrivalRate(perMinute: number) {
    const t = Math.max(0, Math.min(1, (perMinute - 600) / 5400));
    this.fan = t * t * (3 - 2 * t) * 80 * Math.PI / 180;
    this.band = Math.max(8, Math.min(420, 1.2 * Math.sqrt(perMinute) + 6));
  }
  private fan = 0;
  private band = 8;

  /**
   * A walk-in just beyond `distance`: a band across the approach, turned up to ±80° as
   * arrivals grow, so a busy gate is reached from every direction on the street side.
   */
  private placeStreet(p: Walker, distance: number) {
    const lateral = (this.random() - .5) * this.band, depth = distance + 2.5 * this.random();
    const a = Math.asin(Math.sin(this.fan) * (2 * this.random() - 1));
    const c = Math.cos(a), s = Math.sin(a);
    // Rotate the approach axis and the band across it by the fan angle.
    const fx = entryX * c - entryZ * s, fz = entryX * s + entryZ * c;
    this.place(p, 0, 0);
    let x = fx * depth + fz * lateral, z = fz * depth - fx * lateral;
    // Never start on the lobby side of the facade.
    const inside = this.facadeC + .8 - (this.facadeX * x + this.facadeZ * z);
    if (inside > 0) { x += this.facadeX * inside; z += this.facadeZ * inside; }
    p.x = p.previousX = x;
    p.z = p.previousZ = z;
    p.yaw = p.previousYaw = Math.atan2(x, z);
  }

  resize(count: number, radius: number, spawn?: number, kind = Visitor.Walker, weight = 1, laneOffset = 0, spread = 3, street = false) {
    this.movement?.flush();
    this.radius = radius;
    if (count === 0) {
      this.wheelPassengers.clear();
      this.waitingAtDoor = 0;
      this.approaching = this.load = this.pressure = this.riderTipLeft = 0;
    }
    if (count === this.people.length) return;
    while (this.people.length > count) {
      const p = this.people.pop()!;
      if (p.weight > 0 && !p.retired) this.liveWalkers--;
      if (p.tumble) this.spareFalls.push(p.tumble);
      p.tumble = undefined;
      this.spareWalkers.push(p);
    }
    if (count > this.next.length) {
      const capacity = 2 ** Math.ceil(Math.log2(count));
      this.next = new Int32Array(capacity);
      const side = 2 ** Math.min(8, Math.max(3, Math.ceil(Math.log2(4 * capacity) / 2)));
      this.cellMask = side - 1;
      this.heads = new Int32Array(side * side);
      this.keys = new Int32Array(capacity);
    }
    const initialLayout = this.people.length === 0;
    while (this.people.length < count) {
      const i = this.people.length;
      const p = this.spareWalkers.pop() ?? new Walker(this.random() * 2 - 1, .87 + this.random() * .26);
      p.phase = this.random() * WALK_CYCLE; p.pace = p.naturalPace;
      this.people.push(p);
      const row = i < 5 ? i : Math.floor((i - 5) / 7) + 3;
      const lane = i < 5 ? p.lane * .3 : ((i - 5) % 7 - 3) * .55;
      p.fare = undefined; p.farePaid = false;
      if (p.additionalFares) p.additionalFares.length = 0;
      p.station = -1; p.wheelGroup = false; p.entryLane = undefined; p.wheelMembers = 0; p.unpaidAtExit = false;
      p.stairs = undefined;
      p.boardingPath = undefined;
      p.floorY = p.previousFloorY = 0;
      p.kind = kind; p.weight = weight; p.retired = false; p.travelTime = 0;
      if (weight > 0) this.liveWalkers++;
      if (street && spawn !== undefined) this.placeStreet(p, spawn + this.random() * spread);
      else this.place(p, spawn === undefined ? radius + row * .69 + .18 : spawn + this.random() * Math.min(1.8, spread),
        spawn === undefined ? lane : laneOffset + (this.random() - .5) * spread);
      if (spawn !== undefined) continue;
      if (initialLayout) {
        p.age = APPEAR_TICKS;
        p.previousAppearance = p.appearance = 1;
      }
      if (i === 0) {
        p.state = 'drum';
        p.x = Math.cos(ENTRY_ANGLE - .7) * radius * .73;
        p.z = Math.sin(ENTRY_ANGLE - .7) * radius * .73;
      } else if (i === 4) {
        p.state = 'leaving'; p.x = (radius + 1) * exitX; p.z = (radius + 1) * exitZ;
      }
      p.previousX = p.x; p.previousZ = p.z;
    }
    if (spawn !== undefined) return; // The same fixed tick rebuilds the bounds after steering.
    this.bounds.makeEmpty();
    for (const p of this.people) this.includeWalker(p);
    this.bounds.expandByScalar(2);
  }

  addFromStation(index: number, center: { x: number; z: number }, count: number, weight: number, radius: number, exit?: StationExit, transport?: StationPlace) {
    this.movement?.flush();
    const first = this.people.length;
    this.resize(first + count, radius, 0, Visitor.Walker, weight);
    for (let i = first; i < this.people.length; i++) {
      const p = this.people[i];
      if (exit) {
        const lane = ((i - first + this.random()) / count - .5) * exit.width;
        p.x = p.previousX = exit.x + lane * exit.acrossX;
        p.z = p.previousZ = exit.z + lane * exit.acrossZ;
        p.yaw = p.previousYaw = Math.atan2(-exit.acrossZ, exit.acrossX);
        p.stairs = exit;
        p.floorY = p.previousFloorY = subwayWalkHeight(subway.spawnZ);
        p.age = APPEAR_TICKS;
        p.appearance = p.previousAppearance = 1;
      } else if (transport) {
        const path = transport.nextBoardingPath();
        p.x = p.previousX = path.v0.x;
        p.z = p.previousZ = path.v0.z;
        p.floorY = p.previousFloorY = path.v0.y;
        p.boardingPath = path;
        p.boardingProgress = 0;
        p.yaw = p.previousYaw = Math.atan2(path.v0.x - path.v1.x, path.v0.z - path.v1.z);
        p.age = APPEAR_TICKS;
        p.appearance = p.previousAppearance = 1;
      } else {
        const angle = this.random() * 2 * Math.PI;
        const r = Math.sqrt(innerRadius ** 2 + this.random() * (outerRadius ** 2 - innerRadius ** 2));
        p.x = p.previousX = center.x + r * Math.cos(angle);
        p.z = p.previousZ = center.z + r * Math.sin(angle);
        p.yaw = p.previousYaw = Math.atan2(p.x, p.z);
      }
      p.station = index;
      this.fares?.track(p, index, false, weight);
    }
  }

  addAtWheel(index: number, weight: number, x: number, z: number, radius: number,
    members?: readonly ({ x: number; z: number } & FareCarrier)[]) {
    this.movement?.flush();
    this.resize(this.people.length + 1, radius, 0, Visitor.Walker, weight);
    const p = this.people[this.people.length - 1];
    p.x = p.previousX = members?.[0]?.x ?? x;
    p.z = p.previousZ = members?.[0]?.z ?? z;
    p.wheelGroup = true;
    p.entryLane = wrapAngle(Math.atan2(p.z, p.x) - ENTRY_ANGLE);
    p.age = APPEAR_TICKS;
    p.appearance = p.previousAppearance = 1;
    p.station = index;
    if (members?.[0]?.fare) {
      p.fare = members[0].fare;
      for (let i = 1; i < weight; i++) (p.additionalFares ??= []).push(members[i].fare!);
    }
    if (weight > 1) this.wheelPassengers.add(p, members);
    this.approaching++;
    return p;
  }

  private includeWalker(p: Walker) {
    const { min, max } = this.bounds, fall = p.tumble;
    min.x = Math.min(min.x, p.previousX, p.x);
    max.x = Math.max(max.x, p.previousX, p.x);
    min.z = Math.min(min.z, p.previousZ, p.z);
    max.z = Math.max(max.z, p.previousZ, p.z);
    const previousY = fall?.previousY ?? (p.previousFloorY + .68);
    const y = fall?.y ?? (p.floorY + .68);
    min.y = Math.min(min.y, previousY, fall ? Math.min(0, y) : y);
    max.y = Math.max(max.y, previousY, fall ? Math.max(0, y) : y);
  }

  private place(p: Walker, distance: number, lane: number) {
    p.x = p.previousX = entryX * distance + entryZ * lane;
    p.z = p.previousZ = entryZ * distance - entryX * lane;
    p.vx = p.vz = p.struckTicks = 0;
    p.setPoseVelocity(0, 0);
    p.yaw = p.previousYaw = Math.atan2(entryX, entryZ);
    p.state = 'arrival';
    p.goldenExit = false;
    p.age = p.leaveFrom = 0;
    p.previousAppearance = p.appearance = 0;
  }

  private steer(p: Walker, gate: TrafficGate, tip: number, dt: number) {
    if (p.boardingPath) {
      const t = p.boardingProgress = Math.min(1, p.boardingProgress + dt * p.pace / (p.boardingPath.duration ?? .64));
      // Decelerate into the plaza so the handoff preserves a walking velocity.
      p.boardingPath.getPoint(t * (1.8 - .8 * t), this.corner);
      p.x = this.corner.x;
      p.z = this.corner.z;
      p.floorY = this.corner.y;
      if (t === 1) p.boardingPath = undefined;
      return;
    }
    if (p.stairs) {
      // The flight already supplies a unit direction. Gate steering starts at the landing.
      const speed = 1.35 * this.walkMultiplier * p.pace;
      this.walk(p, p.stairs.acrossZ * speed, -p.stairs.acrossX * speed, dt);
      return;
    }
    const r = Math.sqrt(p.x*p.x + p.z*p.z);
    const radius = gate.radius, lane = p.lane;
    let tx: number, tz: number, pace: number;
    let minDirectionLength = 0;
    if (p.state === 'arrival' && r < radius - R * 1.5) p.state = 'drum';
    // A blade can push a rider back out through the entrance.
    if (p.state === 'drum' && r >= radius && p.x * entryX + p.z * entryZ > 0) p.state = 'arrival';

    if (p.state === 'arrival') {
      // Street traffic converges on the mouth. Groups delivered from the plaza keep their lane.
      tx = entryX * radius * .35 - p.x;
      tz = entryZ * radius * .35 - p.z;
      if (p.entryLane !== undefined) {
        // Preserve the lane where this party reached the open arc.
        const target = ENTRY_ANGLE + Math.max(-.89 * gate.entryHalfGap, Math.min(.89 * gate.entryHalfGap, p.entryLane));
        tx = radius * .42 * Math.cos(target) - p.x;
        tz = radius * .42 * Math.sin(target) - p.z;
      }
      pace = 1;
      const offset = wrapAngle(Math.atan2(p.z,p.x) - ENTRY_ANGLE);
      if (r < radius + entryPressureDepth && Math.abs(offset) <= .85 * gate.entryHalfGap) {
        // A packed approach squeezes the front of the crowd through the mouth.
        pace = this.approachPace;
      }
      if (r >= radius && Math.abs(offset) > .85 * gate.entryHalfGap) {
        const side = Math.sign(offset);
        if (r < radius + 1.6) {
          // Against the ring, slide round it to the mouth. Farther out, walk straight to the
          // mouth's corner: a wide slide band turns the approach into a slow spiral.
          const radial = .5 * Math.max(-1, Math.min(1, radius + .8 - r));
          tx = radial * p.x + side * p.z;
          tz = radial * p.z - side * p.x;
        } else {
          const approach = ENTRY_ANGLE + side * .7 * gate.entryHalfGap;
          tx = (radius + 1.2) * Math.cos(approach) - p.x;
          tz = (radius + 1.2) * Math.sin(approach) - p.z;
        }
      }
      // People far behind the horde hurry to catch up with it.
      const near = 1.25 * radius + 6, far = Math.max(near + 5, this.viewReach);
      pace *= 1 + .5 * Math.max(0, Math.min(1, (r - near) / (far - near)));
    } else if (p.state === 'leaving') {
      const reach = Math.max(radius + 12, r + 4);
      const spread = Math.min(14, Math.max(.2, (r - radius) * 1.1));
      tx = reach * exitX + exitZ * lane * spread - p.x;
      tz = reach * exitZ - exitX * lane * spread - p.z;
      pace = 2.2;
    } else {
      // Walk toward the lobby throughout the turn, with clearance around the hub.
      tx = (radius + 2) * exitX - p.x;
      tz = (radius + 2) * exitZ - p.z;
      const distance = Math.sqrt(tx*tx + tz*tz) || 1;
      const rx = p.x / Math.max(.001, r), rz = p.z / Math.max(.001, r);
      tx /= distance; tz /= distance;
      // Stay in the outer passage while a wing carries us around. Cutting across the
      // hub on the street half can undo an entire opening's outward progress each turn.
      const preferredRadius = p.entryLane !== undefined ? .65 + .20 * lane : .85;
      const radialGoal = Math.min(1, (radius * preferredRadius - r) / Math.max(1, radius * .15));
      const outward = Math.max(0, radialGoal - (tx * rx + tz * rz));
      tx += rx * outward; tz += rz * outward;
      const entryOffset = Math.abs(wrapAngle(Math.atan2(p.z,p.x) - ENTRY_ANGLE));
      if (entryOffset < gate.entryHalfGap) {
        // Ease into the compartment. At rest against a wing, the radial forces
        // must be able to balance without turning a tiny correction into a full stride.
        const mouthWeight = Math.min(1, (gate.entryHalfGap - entryOffset) / (.25 * gate.entryHalfGap));
        const inward = this.entrancePull * mouthWeight * Math.max(0, Math.min(1, (r / radius - .75) / .1));
        tx -= rx * inward; tz -= rz * inward;
        minDirectionLength = mouthWeight;
      }
      if (Math.abs(wrapAngle(Math.atan2(p.z,p.x) - EXIT_ANGLE)) < Math.max(.18, gate.exitHalfGap * (.42 / .44))) {
        tx = .25 * tx + rx;
        tz = .25 * tz + rz;
      }
      pace = drumPace(tip);
    }
    const speed = 1.35 * this.walkMultiplier * p.pace * (p.kind === Visitor.Rider ? 1.65 : 1) * pace / (Math.max(minDirectionLength, Math.sqrt(tx*tx + tz*tz)) || 1);
    this.walk(p, tx * speed, tz * speed, dt);
  }

  private walk(p: Walker, vx: number, vz: number, dt: number) {
    const k = Math.min(1, dt * 5 * (p.state === 'drum' ? 2.5 : 1));
    p.vx += (vx - p.vx) * k; p.vz += (vz - p.vz) * k;
    p.x += p.vx * dt; p.z += p.vz * dt;
  }

  private climb(p: Walker, stairs: StationExit) {
    const dx = p.x - stairs.x, dz = p.z - stairs.z;
    const along = Math.min(subway.spawnZ, subway.spawnZ - dx * stairs.acrossZ + dz * stairs.acrossX);
    const limit = subway.halfWidth - subway.rim - R;
    const across = Math.max(-limit, Math.min(limit, dx * stairs.acrossX + dz * stairs.acrossZ));
    p.x = stairs.x + across * stairs.acrossX - (along - subway.spawnZ) * stairs.acrossZ;
    p.z = stairs.z + across * stairs.acrossZ + (along - subway.spawnZ) * stairs.acrossX;
    p.floorY = subwayWalkHeight(along);
    if (along < -subway.halfLength) p.stairs = undefined;
  }

  private separate(radius: number, people = this.people, stiffness = .85) {
    this.heads.fill(-1);
    const mask = this.cellMask, side = mask + 1;
    let overlap = 0;
    for (let i = 0; i < people.length; i++) {
      const p = people[i];
      if (p.tumble || p.boardingPath || p.retired) continue;
      const cx = Math.floor(p.x / DIAMETER), cz = Math.floor(p.z / DIAMETER);
      // Spend one candidate budget across the whole neighbourhood.
      let budget = p.x * p.x + p.z * p.z < (radius + 3) ** 2 ? 96 : 32;
      for (let x = cx - 1; x <= cx + 1; x++) for (let z = cz - 1; z <= cz + 1; z++) {
        for (let j = this.heads[(x & mask) + (z & mask)*side]; j >= 0 && budget > 0; j = this.next[j]) {
          // Wrapped cells can share a bucket in a very large plaza.
          if (this.keys[j] !== x + z * 65536) continue;
          budget--;
          const q = people[j];
          let dx = p.x - q.x, dz = p.z - q.z;
          const squared = dx * dx + dz * dz;
          if (squared >= DIAMETER * DIAMETER) continue;
          const d = Math.sqrt(squared);
          if (d < .000001) { dx = Math.cos(i + j); dz = Math.sin(i + j); }
          overlap = Math.max(overlap, DIAMETER-d);
          const correction = .5 * stiffness * (DIAMETER - d) / (d < .000001 ? 1 : d);
          p.x += dx * correction; p.z += dz * correction;
          q.x -= dx * correction; q.z -= dz * correction;
        }
      }
      const key = cx + cz * 65536;
      const slot = (cx & mask) + (cz & mask)*side;
      this.next[i] = this.heads[slot];
      this.keys[i] = key;
      this.heads[slot] = i;
    }
    return overlap;
  }

  private readonly drumBodies: Walker[] = [];

  /** A moving blade can bring previously separated walkers into contact.
   * Recheck those neighbours at the final blade pose. Walls and the actual
   * exit crossing continue to own every correction, including crowd pushes. */
  private settleDrum(gate: TrafficGate) {
    const bodies = this.drumBodies;
    if (bodies.length < 2) return;
    for (let pass=0; pass<12; pass++) {
      for (const p of bodies) { p.contactX = p.x; p.contactZ = p.z; }
      const overlap = this.separate(gate.radius,bodies,1.5);
      if (!overlap) break;
      for (const p of bodies) {
        if (p.x === p.contactX && p.z === p.contactZ) continue;
        if (gate.contact.bladesAt(p,R,gate.angle,0,0)) p.hitBlade = true;
        if (gate.contact.wallsAt(p,R,p.contactX,p.contactZ,p.state) && p.state === 'drum')
          this.crossExit(p,gate);
      }
      if (overlap < .008) break;
    }
  }

  private crossExit(p: Walker, gate: TrafficGate) {
    const crossing = gate.contact.exitCrossing;
    p.exitX = gate.offsetX + crossing.x; p.exitZ = gate.offsetZ + crossing.z;
    p.crossedExit = true; p.unpaidAtExit = p.weight > 0; p.state = 'leaving';
  }

  private advanceFall(p: Walker, gate: Gate, pivot: number, dt: number) {
    const fall = p.tumble!, landed = fall.landed;
    const recovered = fall.step(p, gate.contact, pivot, dt);
    if (!landed && fall.landed) this.onLanding?.(p);
    return recovered;
  }

  step(gate: Gate, dt: number, pivot: number, minSpawnDistance: number, nearbyPlazaWalkers = 0) {
    this.entrancePull = gate.entrancePull;
    this.viewReach = minSpawnDistance;
    this.radius = gate.radius;
    // Station passengers keep pressing into an open compartment until they cross the exit.
    let near = nearbyPlazaWalkers + this.wheelPassengers.beforeExit;
    const band = gate.radius + entryPressureDepth;
    this.waitingAtDoor = 0;
    for (const p of this.people) {
      if (p.weight > 0 && !p.retired && !p.tumble && (p.state === 'arrival' || (p.state === 'drum' && p.station >= 0)) &&
          p.x * p.x + p.z * p.z < band * band) {
        if (p.state === 'arrival') this.waitingAtDoor += p.weight;
        near++;
      }
      if (p.retired) continue;
      p.hitBlade = p.crossedExit = false;
      p.previousX = p.x; p.previousZ = p.z; p.previousYaw = p.yaw;
      p.previousFloorY = p.floorY;
      if (p.kind === Visitor.Rider) p.travelTime += dt;
      p.previousAppearance = p.appearance;
    }
    const density = near / (Math.PI / 2 * (band * band - gate.radius * gate.radius));
    this.pressure = Math.max(0, Math.min(1, (density - .8) / 1.7));
    const turn = gate.angle - gate.previousAngle;
    const tip = Math.abs(turn) * gate.contact.tipRadius / dt;
    if (this.movement?.schedule(this, gate, dt, tip, this.pressure, minSpawnDistance, this.cellMask,
        result => this.finishStep(gate, dt, tip, pivot, minSpawnDistance, result, true))) {
      // Airborne passengers are absent from the ground solver. Advance them while it runs.
      for (const p of this.people) {
        if (p.tumble && !p.retired) p.recovered = this.advanceFall(p, gate, pivot, dt);
      }
      return;
    }
    this.moveGround(gate, dt, tip, this.pressure, minSpawnDistance, this.cellMask);
    this.finishStep(gate, dt, tip, pivot, minSpawnDistance);
  }

  /** The fixed tick's steering, shoulder separation and swept door contacts form one job. */
  moveGround(gate: TrafficGate, dt: number, tip: number, pressure: number, viewReach: number, mask: number) {
    this.pressure = pressure;
    this.viewReach = viewReach;
    const bladeSweep = gate.contact.beginSweep(gate.previousAngle, gate.angle, this.people.length);
    const turn = gate.angle - gate.previousAngle;
    const sweeps = Math.min(32, Math.max(1, Math.ceil(tip * dt / (.5 * R))));
    for (const p of this.people) if (!p.retired && !p.tumble) this.steer(p, gate, tip, dt);
    if (bladeSweep) bladeSweep.contacts(this.people,mask,false,gate.offsetX,gate.offsetZ);
    else this.separate(gate.radius);
    const scale = terminalScale(gate.radius), stop = dockDistance(gate.radius), lane = dockLane(gate.radius);
    this.drumBodies.length = 0;
    for (const p of this.people) {
      if (p.retired || p.tumble) continue;
      if (p.stairs) this.climb(p, p.stairs);
      if (p.state === 'arrival') this.managerClearance?.detour(p, p.previousX, p.previousZ, p.x, p.z);
      if (this.terminalOpen && p.state === 'arrival') keepOnPavement(p, scale, stop, lane);

      // Only people within reach of the blades need the swept contact; the rest meet the walls once.
      const reach = gate.contact.tipRadius + 1, r2 = p.x * p.x + p.z * p.z;
      if (r2 > reach * reach && p.previousX ** 2 + p.previousZ ** 2 > reach * reach) {
        if (gate.contact.wallsAt(p,R,p.previousX,p.previousZ,p.state) && p.state === 'drum') this.crossExit(p,gate);
      } else if (!gate.contact.clearSweep(p.previousX,p.previousZ,p.x,p.z,R)) {
        // A blade sweeps more slowly near the hub, so inner people need fewer sub-steps.
        const steps = Math.min(sweeps, Math.max(1, Math.ceil(Math.abs(turn) * (Math.sqrt(r2) + R) / (.5 * R))));
        if (bladeSweep) {
          const flags=bladeSweep.walk(p,p.previousX,p.previousZ,R,steps,tip*dt/steps,dt/steps,p.state);
          if (flags & 1) p.hitBlade=true;
          if (flags & 2) this.crossExit(p,gate);
        } else {
          const moveX = (p.x - p.previousX) / steps, moveZ = (p.z - p.previousZ) / steps;
          const stepTime = dt / steps;
          p.x = p.previousX; p.z = p.previousZ;
          for (let k = 1; k <= steps; k++) {
            const oldX = p.x, oldZ = p.z;
            p.x += moveX; p.z += moveZ;
            if (gate.contact.sweptBlade(p,R,steps,k,tip*stepTime,stepTime)) p.hitBlade = true;
            const crossedExit = gate.contact.wallsAt(p, R, oldX, oldZ, p.state);
            if (p.state === 'drum' && crossedExit) {
              this.crossExit(p,gate);
              break;
            }
          }
        }
      }
      if (!p.stairs && !p.boardingPath && p.x*p.x+p.z*p.z < (gate.radius+1)**2)
        this.drumBodies.push(p);
    }
    if (bladeSweep) bladeSweep.contacts(this.drumBodies,mask,true,gate.offsetX,gate.offsetZ);
    else this.settleDrum(gate);
  }

  private finishStep(gate: Gate, dt: number, tip: number, pivot: number, minSpawnDistance: number, result?: Float64Array, fallsAdvanced = false) {
    const leaveFrom = gate.radius + exitFadeStart;
    if (result) {
      const offset = this.people.length * movementStride;
      this.bounds.min.fromArray(result, offset);
      this.bounds.max.fromArray(result, offset + 3);
    } else this.bounds.makeEmpty();
    let contacts = 0;
    this.riderTipLeft = 0;
    this.outsideGuests = 0;
    this.waitingOutside = 0;
    this.waitingFigures = 0;
    this.approaching = 0;

    for (let i = 0; i < this.people.length; i++) {
      const p = this.people[i];
      if (p.retired) continue;
      // Commit appearance with the solved position so pending frames keep the last exit scale.
      p.age = Math.min(APPEAR_TICKS, p.age + 1);
      p.appearance = p.age / APPEAR_TICKS;
      if (p.tumble) {
        if (fallsAdvanced ? p.recovered : this.advanceFall(p, gate, pivot, dt)) {
          p.yaw = p.previousYaw = p.tumble.recoveryYaw;
          this.spareFalls.push(p.tumble);
          p.tumble = undefined;
          p.state = 'leaving';
          p.leaveFrom = Math.max(leaveFrom, Math.sqrt(p.x*p.x + p.z*p.z) + 3);
          p.vx = p.vz = p.struckTicks = 0;
          p.setPoseVelocity(0, 0);
        }
        this.includeWalker(p);
        continue;
      }
      const speed = result ? readGroundMotion(result, i * movementStride, p) : p.finishMotion(dt);
      // Commit the same shoreline constraint for the worker and synchronous solvers.
      if (this.quay && p.state === 'arrival' && !p.boardingPath && !p.stairs && this.quay.keepOnQuay(p, R) && result)
        this.includeWalker(p);
      p.struckTicks = Math.max(0,p.struckTicks-1);
      if (p.hitBlade) { p.struckTicks = 21; contacts++; }
      const impact = Math.min(speed, tip * 1.15);
      // The demo rolls once, on admission across the far side of the drum.
      if (p.crossedExit && p.kind !== Visitor.Robot && p.struckTicks && impact > 4.5 && this.random() < (impact - 4.5) / 3) {
        const recycled = this.spareFalls.pop();
        if (recycled) recycled.launch(p, p.vx, p.vz, p.yaw, tip, pivot, p.phase, this.random);
        p.tumble = recycled ?? new Tumble(p, p.vx, p.vz, p.yaw, tip, pivot, p.phase, this.random);
      }
      // Present the exit after the fling decision so one voice can match takeoff or walking.
      if (p.crossedExit) {
        p.goldenExit = gate.goldenDoorActive;
        this.onExit?.(p, p.kind, !!p.tumble);
      }
      if (p.kind && p.state !== 'leaving') this.outsideGuests |= 1 << p.kind;
      if (p.state === 'arrival') { this.waitingOutside += p.weight; this.waitingFigures++; }
      if (p.state !== 'leaving') this.approaching++;
      if (p.kind === Visitor.Rider && p.state !== 'leaving')
        this.riderTipLeft = Math.max(this.riderTipLeft, balance.riderWindow - p.travelTime);
      if (p.crossedExit && p.weight > 0) {
        p.exitFling = !!p.tumble;
        if (!p.wheelMembers) {
          p.unpaidAtExit = false;
          this.onAdmission?.(p.exitX,p.exitZ,p.exitFling,p);
        }
      }
      if (p.state === 'leaving' && !p.tumble) {
        if (!p.leaveFrom) p.leaveFrom = leaveFrom;
        const remaining = p.leaveFrom + exitFadeLength - Math.sqrt(p.x*p.x + p.z*p.z);
        p.appearance = Math.min(p.appearance, Math.max(0, remaining / exitFadeLength));
        if (remaining <= 0 && this.onAdmission) {
          p.retired = true;
          if (p.weight > 0) this.liveWalkers--;
          continue;
        }
        if (remaining <= 0) {
          const queueDepth = Math.sqrt(this.people.length / (1.2 * Math.PI));
          this.placeStreet(p, Math.max(minSpawnDistance, gate.radius + queueDepth + 1.5) + this.random() * 2.5);
          if (result) this.includeWalker(p);
        }
      }
      if (!result || p.tumble) this.includeWalker(p);
    }
    this.wheelPassengers.tick(gate, dt, this.walkMultiplier, this.pressure);
    if (this.onAdmission) {
      for (let i = this.people.length - 1; i >= 0; i--) {
        const p = this.people[i];
        if (p.unpaidAtExit && !p.wheelMembers) {
          p.unpaidAtExit = false;
          this.onAdmission(p.exitX, p.exitZ, p.exitFling, p);
        }
        if (!p.retired || p.unpaidAtExit) continue;
        this.spareWalkers.push(this.people[i]);
        this.people[i] = this.people[this.people.length - 1];
        this.people.pop();
      }
    }
    this.bounds.expandByScalar(2);
    this.load = Math.min(2, contacts * .08);
  }
}
