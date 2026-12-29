import { BigNumber } from '../../game-data/BigNumber';
import { balance } from '#rules/UpgradeCatalog';
import { ratedAngularSpeed } from '../gate/BladeProfile';
import { HandCrankDrive, type HandCrankSettings } from '../gate/HandCrankDrive';
import { rescueLayout, validateRescueLayout, type RescueLayout, type RescueRoomLayout } from './RescueLayout';
export type { RescueLayout, RescueWheelLayout } from './RescueLayout';
import { referenceSettings } from '../settings';
import { RescueTraffic } from './RescueTraffic';
import { RescueEncounters } from './RescueEncounters';
import { RescueRoomThreats } from './RescueRoomThreats';
import { RescueDelayedDrive, delayedDriveStep, type RescueDelayedDriveState } from './RescueDelayedDrive';
import { RescueCrankDecoy, type RescueDecoyTarget } from './RescueCrankDecoy';

// Count a drag once the door itself has turned one detent (22.5°) from the grip point.
const moveThreshold = 2 * Math.PI / 16;

export type RescueState = 'walking' | 'rescued' | 'lost';
export type RescueArea = 'people' | 'zombies' | 'holding' | 'wheel' | 'exit';
type RescueMotion = 'waiting' | 'queue' | 'entering' | 'riding' | 'walking' | 'hunt' | 'safe' | 'attacking' | 'bitten';
export interface RescueActor {
  readonly zombie: boolean;
  area: RescueArea;
  /** Physical room identity; several rooms can have the same purpose. */
  room: number;
  motion: RescueMotion;
  resumeMotion: RescueMotion;
  partner?: RescueActor;
  encounterAge: number;
  wheel: number;
  pocket: number;
  slot: number;
  lane: number;
  queueRank: number;
  queueWheel: number;
  queuePort: number;
  port: number;
  radial: number;
  across: number;
  x: number;
  z: number;
  previousX: number;
  previousZ: number;
  poseVx: number;
  poseVz: number;
  gaitSpeed: number;
  phase: number;
  yaw: number;
  moving: boolean;
  state: RescueState;
  fade: number;
  celebration: number;
  readonly path: Float32Array;
  pathLength: number;
  pathCursor: number;
}
export interface RescueWheel {
  angle: number;
  previousAngle: number;
  angularSpeed: number;
  readonly drive: HandCrankDrive;
}

/** Each door and passenger advances continuously; an open mouth, never a completed turn, permits passage. */
export class RescuePuzzle {
  readonly survivors: RescueActor[] = [];
  readonly zombies: RescueActor[] = [];
  readonly actors: RescueActor[] = [];
  readonly wheels: RescueWheel[];
  readonly reward = new BigNumber();
  readonly rewardPerSurvivor: BigNumber;
  private readonly traffic: RescueTraffic;
  private readonly encounters: RescueEncounters;
  private readonly roomThreats?: RescueRoomThreats;
  private readonly counterRotationPartners: Int32Array;
  private readonly delayedDrive?: RescueDelayedDrive;
  readonly delayedDrives: readonly RescueDelayedDriveState[];
  private readonly crankDecoy?: RescueCrankDecoy;
  readonly decoyTargets: readonly RescueDecoyTarget[];
  private delayedRemainder = 0;
  private draggingWheel = -1;
  private dragStartAngle = 0;
  private dragCounted = false;
  moveCount = 0;
  rescued = 0;
  lost = 0;

  constructor(readonly layout: RescueLayout = rescueLayout(),
    readonly crank: HandCrankSettings = { gearRatio: balance.gearRatios[0],
      rating: ratedAngularSpeed(0, referenceSettings.radius) },
    wingThickness = .29, wallThickness = .23) {
    this.validate();
    this.wheels = layout.wheels.map(wheel => ({ angle: wheel.initialAngle ?? 0,
      previousAngle: wheel.initialAngle ?? 0, angularSpeed: 0, drive: new HandCrankDrive() }));
    this.counterRotationPartners = new Int32Array(this.wheels.length).fill(-1);
    for (const [a, b] of layout.counterRotationPairs ?? []) {
      this.counterRotationPartners[a] = b; this.counterRotationPartners[b] = a;
    }
    if (layout.delayedDrives?.length) this.delayedDrive = new RescueDelayedDrive(layout.delayedDrives, this.wheels.length);
    this.delayedDrives = this.delayedDrive?.states ?? [];
    this.rewardPerSurvivor = new BigNumber(layout.rewardPerSurvivor);
    layout.rooms.forEach((room, i) => this.spawn(room, i));
    for (const group of layout.wheelPassengers ?? []) this.spawn({
      kind: group.kind, wheel: group.wheel, port: group.pocket, spawn: layout.wheels[group.wheel].center,
      count: group.count, columns: 2, wheelCount: group.count,
    }, -1);
    this.spawnRoomThreats();
    this.spawnDecoys();
    if (layout.crankDecoy) this.crankDecoy = new RescueCrankDecoy(this);
    this.decoyTargets = this.crankDecoy?.targets ?? [];
    this.traffic = new RescueTraffic(this, wingThickness, wallThickness);
    this.encounters = new RescueEncounters(this);
    if (layout.roomThreats?.length) this.roomThreats = new RescueRoomThreats(this);
  }

  private validate() {
    validateRescueLayout(this.layout);
    if (![this.crank.gearRatio, this.crank.rating].every(n => Number.isFinite(n) && n > 0)) throw Error('Invalid rescue crank');
  }

  private spawn(room: Pick<RescueRoomLayout, 'kind' | 'wheel' | 'port' | 'spawn' | 'count' | 'columns' | 'wheelCount'>, roomIndex: number) {
    const zombie = room.kind === 'zombies';
    const [centerX, centerZ] = room.spawn, columns = room.columns;
    for (let i = 0; i < room.count; i++) {
      const rowLane = zombie && !this.layout.wheels[room.wheel].outlets
        ? Number(Math.floor(i / columns) > 0) : Number(i % columns >= columns / 2);
      const lane = room.port === 3 ? 1 - rowLane : rowLane;
      const actor: RescueActor = { zombie, area: room.kind, room: roomIndex, motion: 'queue', wheel: -1, pocket: -1, slot: i, lane, queueRank: 0,
        resumeMotion: 'queue', encounterAge: 0,
        queueWheel: room.wheel, queuePort: room.port,
        port: 0, radial: 0, across: 0, previousX: 0, previousZ: 0, poseVx: 0, poseVz: 0, gaitSpeed: 0,
        x: centerX + (i % columns - (columns - 1) / 2) * .72,
        z: centerZ + (Math.floor(i / columns) - .5) * .75,
        phase: i * .17, yaw: zombie ? Math.PI / 2 : Math.PI, moving: false, state: 'walking', fade: 1, celebration: 0,
        path: new Float32Array(16), pathLength: 0, pathCursor: 0 };
      if (i < (room.wheelCount ?? 0)) {
        const wheel = this.layout.wheels[room.wheel];
        actor.area = 'wheel'; actor.motion = 'riding'; actor.wheel = room.wheel;
        actor.port = actor.pocket = room.port;
        actor.radial = wheel.radius * (i < 2 ? .46 : .74);
        actor.across = (i % 2 ? 1 : -1) * .28;
        const angle = this.wheels[room.wheel].angle + room.port * Math.PI / 2 + actor.across;
        actor.x = wheel.center[0] + Math.sin(angle) * actor.radial;
        actor.z = wheel.center[1] - Math.cos(angle) * actor.radial;
      }
      this.actors.push(actor);
      (zombie ? this.zombies : this.survivors).push(actor);
    }
  }

  private spawnRoomThreats() {
    for (const group of this.layout.roomThreats ?? []) {
      const room = this.layout.rooms[group.room], first = this.actors.length;
      this.spawn({ ...room, kind: 'zombies', spawn: group.spawn, count: group.count, columns: 1, wheelCount: 0 }, group.room);
      const wheel = this.layout.wheels[room.wheel];
      for (let i = first; i < this.actors.length; i++) {
        const actor = this.actors[i];
        actor.area = room.kind; actor.motion = 'waiting'; actor.wheel = room.wheel;
        const angle = room.port * Math.PI / 2 + (actor.lane ? .12 : -.12);
        actor.path[0] = wheel.center[0] + Math.sin(angle) * (wheel.radius + .6);
        actor.path[1] = wheel.center[1] - Math.cos(angle) * (wheel.radius + .6);
        actor.pathLength = 2;
      }
    }
  }

  private spawnDecoys() {
    for (const group of this.layout.crankDecoy?.spawns ?? []) {
      const room = this.layout.rooms[group.room], first = this.actors.length;
      const columns = Math.min(2, group.count), rows = Math.ceil(group.count / columns);
      this.spawn({ ...room, kind: 'zombies', spawn: group.spawn, count: group.count, columns, wheelCount: 0 }, group.room);
      for (let index = 0; index < group.count; index++) {
        const actor = this.actors[first + index];
        actor.area = room.kind; actor.motion = 'hunt'; actor.wheel = room.wheel;
        actor.z = group.spawn[1] + (Math.floor(index / columns) - (rows - 1) / 2) * .75;
      }
    }
  }

  get finished() { return this.rescued + this.lost === this.survivors.length; }
  get encountersAnimating() { return this.encounters.active; }
  get rotating() {
    for (const wheel of this.wheels) if (Math.abs(wheel.angularSpeed) > .001) return true;
    return false;
  }
  get busy() {
    if (this.draggingWheel >= 0 || this.rotating || this.delayedDrive?.pending || this.crankDecoy?.active) return true;
    for (const actor of this.actors) if (actor.moving) return true;
    return false;
  }
  get angularSpeed() {
    let speed = 0;
    for (const wheel of this.wheels) speed = Math.max(speed, Math.abs(wheel.angularSpeed));
    return speed;
  }

  beginDrag(wheel: number) {
    if (this.draggingWheel >= 0 || this.finished || !Number.isInteger(wheel) || wheel < 0 || wheel >= this.wheels.length
      || this.delayedDrive?.isFollower(wheel)) return false;
    this.draggingWheel = wheel;
    this.dragStartAngle = this.wheels[wheel].angle;
    this.dragCounted = false;
    return true;
  }

  drag(radians: number, seconds: number) {
    if (this.draggingWheel < 0 || this.finished || !Number.isFinite(radians) || !Number.isFinite(seconds)) return;
    this.wheels[this.draggingWheel].drive.crank(radians, seconds, this.crank.gearRatio);
    const partner = this.counterRotationPartners[this.draggingWheel];
    // Both normal drives are sampled before the shared physics step advances traffic.
    if (partner >= 0) this.wheels[partner].drive.crank(-radians, seconds, this.crank.gearRatio);
  }

  endDrag() {
    if (this.draggingWheel >= 0) {
      const wheel = this.wheels[this.draggingWheel];
      wheel.drive.reset(); wheel.angularSpeed = 0;
      const partner = this.counterRotationPartners[this.draggingWheel];
      if (partner >= 0) {
        this.wheels[partner].drive.reset(); this.wheels[partner].angularSpeed = 0;
      }
    }
    this.draggingWheel = -1;
  }

  private resolve() {
    for (const actor of this.survivors) {
      if (actor.state !== 'walking' || actor.motion === 'bitten') continue;
      if (actor.area === 'exit' && Math.hypot(actor.x - this.layout.exit[0], actor.z - this.layout.exit[1]) < this.layout.safeRadius - .15) {
        actor.state = 'rescued'; this.rescued++; this.reward.add(this.rewardPerSurvivor);
        actor.celebration = 1;
      }
    }
    this.encounters.meet();
  }

  update(delta: number) {
    let remaining = Math.max(0, Math.min(.1, delta));
    if (this.delayedDrive) {
      this.delayedRemainder += remaining;
      remaining = Math.floor((this.delayedRemainder + 1e-10) / delayedDriveStep) * delayedDriveStep;
      this.delayedRemainder = Math.max(0, this.delayedRemainder - remaining);
    }
    // The same small physics steps keep openings and blade clearance stable during fast swipes.
    while (remaining > .000001) {
      const dt = this.delayedDrive ? delayedDriveStep : Math.min(1 / 120, remaining); remaining -= dt;
      for (const actor of this.actors) {
        if (actor.state === 'lost' && actor.motion !== 'bitten') actor.fade = Math.max(0, actor.fade - dt * 3);
        actor.celebration = Math.max(0, actor.celebration - dt * 1.3);
      }
      this.encounters.advance(dt);
      this.roomThreats?.update();
      for (const wheel of this.wheels) {
        wheel.previousAngle = wheel.angle;
        // Ordinary doors stop on release. Driven followers receive their committed motion below.
        wheel.angularSpeed = wheel.drive.step(dt, 0, Math.min(this.crank.rating, this.layout.maxAngularSpeed ?? Infinity), 0, false);
        wheel.angle += wheel.angularSpeed * dt;
      }
      this.delayedDrive?.step(this.wheels);
      this.crankDecoy?.update(dt);
      if (this.draggingWheel >= 0 && !this.dragCounted &&
        Math.abs(this.wheels[this.draggingWheel].angle - this.dragStartAngle) >= moveThreshold) {
        this.dragCounted = true;
        this.moveCount++;
      }
      this.traffic.step(dt);
      this.resolve();
      if (this.finished) this.stopDoors();
    }
  }

  private stopDoors() {
    this.draggingWheel = -1;
    for (const wheel of this.wheels) { wheel.drive.reset(); wheel.angularSpeed = 0; }
    this.delayedDrive?.clear();
    this.crankDecoy?.clear();
    this.delayedRemainder = 0;
  }

  /** Developer shortcut: everyone still inside reaches the exit at once. */
  debugRescueAll() {
    for (const actor of this.survivors) if (actor.state === 'walking') {
      actor.state = 'rescued'; actor.area = 'exit'; actor.moving = false;
      this.rescued++; this.reward.add(this.rewardPerSurvivor);
    }
    this.stopDoors();
  }

  finish() {
    for (const actor of this.survivors) if (actor.state === 'walking') { actor.state = 'lost'; actor.moving = false; this.lost++; }
    this.stopDoors();
  }
}

/** Retrying can improve the displayed prize, never accumulate the same rescue twice. */
export class RescueBestReward {
  readonly amount = new BigNumber();
  record(puzzle: RescuePuzzle) {
    if (puzzle.reward.compareTo(this.amount) > 0) this.amount.set(puzzle.reward);
  }
}
