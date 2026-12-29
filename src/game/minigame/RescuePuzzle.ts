import { BigNumber } from '../../game-data/BigNumber';
import { balance } from '#rules/UpgradeCatalog';
import { ratedAngularSpeed } from '../gate/BladeProfile';
import { HandCrankDrive, type HandCrankSettings } from '../gate/HandCrankDrive';
import { rescueLayout, validateRescueLayout, type RescueLayout, type RescueRoomLayout } from './RescueLayout';
export type { RescueLayout, RescueWheelLayout } from './RescueLayout';
import { referenceSettings } from '../settings';
import { RescueTraffic } from './RescueTraffic';
import { RescueEncounters } from './RescueEncounters';
import { RescueEnergy } from './RescueEnergy';
import { rescueTrapped, RescueRust, rescueWaysOut } from './RescueRust';

// Count a drag once the door itself has turned one detent (22.5°) from the grip point.
const moveThreshold = 2 * Math.PI / 16;
/** With no energy left or every way out rusted shut, people already on their way may still get out. The attempt ends once everyone has stood still this long. */
const strandedDelay = 1.1;
const strandedLimit = 10;

export type RescueState = 'walking' | 'rescued' | 'lost';
export type RescueArea = 'people' | 'zombies' | 'holding' | 'wheel' | 'exit';
type RescueMotion = 'queue' | 'entering' | 'riding' | 'walking' | 'hunt' | 'safe' | 'attacking' | 'bitten';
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
  /** Present on a rusty door. */
  readonly rust?: RescueRust;
}

/** Each door and passenger advances continuously; an open mouth, never a completed turn, permits passage. */
export class RescuePuzzle {
  readonly survivors: RescueActor[] = [];
  readonly zombies: RescueActor[] = [];
  readonly actors: RescueActor[] = [];
  readonly wheels: RescueWheel[];
  readonly reward = new BigNumber();
  readonly rewardPerSurvivor: BigNumber;
  /** Present on levels where turning doors costs energy. */
  readonly energy?: RescueEnergy;
  private readonly traffic: RescueTraffic;
  private readonly encounters: RescueEncounters;
  private draggingWheel = -1;
  private dragStartAngle = 0;
  private dragCounted = false;
  private still = 0;
  /** The doors can no longer save the people still inside: no energy, or rusted shut. */
  stranded = false;
  /** People still inside whom the rusty doors have cut off from the exit. */
  trapped = 0;
  private readonly rusty: boolean;
  private trappedFor = 0;
  private ways: boolean[][] = [];
  private waysFor = -1;
  moveCount = 0;
  rescued = 0;
  lost = 0;

  constructor(readonly layout: RescueLayout = rescueLayout(),
    readonly crank: HandCrankSettings = { gearRatio: balance.gearRatios[0],
      rating: ratedAngularSpeed(0, referenceSettings.radius) },
    wingThickness = .29, wallThickness = .23) {
    this.validate();
    this.wheels = layout.wheels.map(({ rust }) => ({ angle: 0, previousAngle: 0, angularSpeed: 0, drive: new HandCrankDrive(),
      ...(rust ? { rust: new RescueRust(rust) } : {}) }));
    this.rusty = this.wheels.some(wheel => wheel.rust);
    this.rewardPerSurvivor = new BigNumber(layout.rewardPerSurvivor);
    if (layout.energy) this.energy = new RescueEnergy(layout.energy);
    layout.rooms.forEach((room, i) => this.spawn(room, i));
    for (const group of layout.wheelPassengers ?? []) this.spawn({
      kind: group.kind, wheel: group.wheel, port: group.pocket, spawn: layout.wheels[group.wheel].center,
      count: group.count, columns: 2, wheelCount: group.count,
    }, -1);
    this.traffic = new RescueTraffic(this, wingThickness, wallThickness);
    this.encounters = new RescueEncounters(this);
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
        const angle = room.port * Math.PI / 2 + actor.across;
        actor.x = wheel.center[0] + Math.sin(angle) * actor.radial;
        actor.z = wheel.center[1] - Math.cos(angle) * actor.radial;
      }
      this.actors.push(actor);
      (zombie ? this.zombies : this.survivors).push(actor);
    }
  }

  get finished() { return this.rescued + this.lost === this.survivors.length; }
  /** The door under the player's finger, or -1. */
  get heldWheel() { return this.draggingWheel; }
  get encountersAnimating() { return this.encounters.active; }
  get rotating() {
    for (const wheel of this.wheels) if (Math.abs(wheel.angularSpeed) > .001) return true;
    return false;
  }
  get busy() {
    if (this.draggingWheel >= 0 || this.rotating) return true;
    for (const actor of this.actors) if (actor.moving) return true;
    return false;
  }
  get angularSpeed() {
    let speed = 0;
    for (const wheel of this.wheels) speed = Math.max(speed, Math.abs(wheel.angularSpeed));
    return speed;
  }

  beginDrag(wheel: number) {
    if (this.draggingWheel >= 0 || this.finished || this.energy?.empty || !Number.isInteger(wheel) || wheel < 0 || wheel >= this.wheels.length
      || this.wheels[wheel].rust?.remaining === 0) return false;
    this.draggingWheel = wheel;
    this.dragStartAngle = this.wheels[wheel].angle;
    this.dragCounted = false;
    return true;
  }

  drag(radians: number, seconds: number) {
    if (this.draggingWheel < 0 || this.finished || !Number.isFinite(radians) || !Number.isFinite(seconds)) return;
    this.wheels[this.draggingWheel].drive.crank(radians, seconds, this.crank.gearRatio);
  }

  endDrag() {
    if (this.draggingWheel >= 0) {
      const wheel = this.wheels[this.draggingWheel];
      wheel.drive.reset(); wheel.angularSpeed = 0;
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
    // The same small physics steps keep openings and blade clearance stable during fast swipes.
    while (remaining > .000001) {
      const dt = Math.min(1 / 120, remaining); remaining -= dt;
      for (const actor of this.actors) {
        if (actor.state === 'lost' && actor.motion !== 'bitten' && !this.stranded) actor.fade = Math.max(0, actor.fade - dt * 3);
        actor.celebration = Math.max(0, actor.celebration - dt * 1.3);
      }
      this.encounters.advance(dt);
      for (const wheel of this.wheels) {
        wheel.previousAngle = wheel.angle;
        // Only sampled drag input turns a puzzle door, with no flywheel buildup or coasting.
        wheel.angularSpeed = wheel.drive.step(dt, 0, Math.min(this.crank.rating, this.layout.maxAngularSpeed ?? Infinity), 0, false);
        const turn = wheel.angularSpeed * dt;
        if (wheel.rust) this.turnRusty(wheel, wheel.rust, turn, dt);
        else wheel.angle += this.energy ? this.energy.spend(turn) : turn;
      }
      if (this.draggingWheel >= 0 && !this.dragCounted &&
        Math.abs(this.wheels[this.draggingWheel].angle - this.dragStartAngle) >= moveThreshold) {
        this.dragCounted = true;
        this.moveCount++;
      }
      this.traffic.step(dt);
      this.resolve();
      if (this.finished) this.stopDoors();
      else if (this.energy?.empty) this.runDown(this.energy, dt);
      else if (this.rusty) this.checkTrapped(dt);
    }
  }

  private turnRusty(wheel: RescueWheel, rust: RescueRust, turn: number, dt: number) {
    const before = wheel.angle;
    wheel.angle = rust.advance(before, turn, dt);
    if (rust.remaining > 0) return;
    // The last turn slips from the hand; the door swings to its final stop by itself.
    wheel.drive.reset();
    wheel.angularSpeed = (wheel.angle - before) / dt;
    if (this.draggingWheel >= 0 && this.wheels[this.draggingWheel] === wheel) {
      if (!this.dragCounted) this.moveCount++;
      this.draggingWheel = -1;
    }
  }

  private checkTrapped(dt: number) {
    const turnsLeft = this.wheels.reduce((sum, wheel) => sum + (wheel.rust?.remaining ?? 0), 0);
    if (turnsLeft !== this.waysFor) { this.waysFor = turnsLeft; this.ways = rescueWaysOut(this.layout, this.wheels.map(wheel => wheel.rust)); }
    this.trapped = rescueTrapped(this, this.ways);
    // Someone who can still get out keeps the attempt going, even when others are cut off.
    if (!this.trapped || this.trapped < this.survivors.length - this.rescued - this.lost) { this.trappedFor = this.still = 0; return; }
    this.trappedFor += dt;
    this.awaitStillness(dt, this.trappedFor);
  }

  private runDown(energy: RescueEnergy, dt: number) {
    if (!energy.emptyFor) this.stopDoors();
    energy.emptyFor += dt;
    this.awaitStillness(dt, energy.emptyFor);
  }

  private awaitStillness(dt: number, elapsed: number) {
    // Someone past the last door is as good as out, even while the others make room for them.
    const underway = this.encounters.active || this.actors.some(actor => actor.moving
      || !actor.zombie && actor.state === 'walking' && actor.area === 'exit');
    this.still = underway ? 0 : this.still + dt;
    if (this.still >= strandedDelay || elapsed >= strandedLimit) this.stranded = true;
  }

  private stopDoors() {
    this.draggingWheel = -1;
    for (const wheel of this.wheels) { wheel.drive.reset(); wheel.angularSpeed = 0; }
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
