import type { BoatSwim } from './BoatSwim';
import type { PassengerFare } from '../economy/PassengerFares';
import type { BoardingPath } from '../stations/StationLayout';
import type { RestSpot } from './StationSleepers';
import type { PackedApproach } from './PackedApproach';
import { PavementBody } from './PavementBodies';
import { advanceWalkPhase } from './bakedWalk';

export const stages = { emerge: 0, walk: 1, wait: 2, resting: 3, diverted: 4 } as const;

export function arrivalScale(appearedAt: number, renderTime: number) {
  const t = Math.min(1, Math.max(0, (renderTime - appearedAt) / .6));
  return t * t * (3 - 2 * t);
}

export class Passenger {
  fare?: PassengerFare;
  station = 0; stage = 0; phase = 0; lane = 0; speed = 0; gaitSpeed = 0; scale = 1;
  x = 0; z = 0; y = 0; px = 0; pz = 0; py = 0; yaw = 0;
  restSpot?: RestSpot;
  swim?: BoatSwim;
  walkingToRest = false;
  wadingAshore = false;
  wakeUntil = 0;
  path?: BoardingPath;
  startX = 0; startZ = 0; startY = 0; endX = 0; endZ = 0;
  readonly localBody = new PavementBody();
  packedSlot = -1;
  packed?: PackedApproach<Passenger>;
  get body(): PavementBody { return this.packedSlot >= 0 ? this.packed!.read(this) : this.localBody; }
  laneIndex = 0; laneSlot = -1;
  index = 0; serial = 0;
  diversionTone = 0; diversionIndex = -1; wanderingIndex = -1;
  recovering = false;
  duration = 0; progress = 0; appearedAt = -1; stillTime = 0;
  /** Doorway an overflow passenger is drawn running out of, and for how long. Zero when unused. */
  doorX = 0; doorY = 0; doorZ = 0; emergeSeconds = 0;

  beginExit() {
    this.scale = 1; this.yaw = 0;
    this.restSpot = undefined; this.swim = undefined;
    this.walkingToRest = this.wadingAshore = false;
    this.wakeUntil = 0;
    this.stage = stages.emerge; this.appearedAt = -1;
    this.stillTime = this.emergeSeconds = 0;
  }

  startWandering(group: Passenger[]) {
    this.wanderingIndex = group.length;
    group.push(this);
    this.stage = stages.diverted;
    this.path = undefined; this.walkingToRest = false;
    const b = this.localBody;
    b.previousX = b.x; b.previousY = b.y; b.previousZ = b.z;
    b.previousYaw = b.yaw; b.phase = b.endPhase;
  }

  leaveWanderingGroup(group: Passenger[]) {
    const last = group.pop()!;
    if (last !== this) {
      group[this.wanderingIndex] = last;
      last.wanderingIndex = this.wanderingIndex;
    }
    this.wanderingIndex = -1;
  }

  place(alpha: number, renderTime: number, dt: number) {
    if (this.packedSlot >= 0) {
      const b = this.packed!.read(this, alpha);
      this.x = this.px = b.x; this.z = this.pz = b.z; this.y = this.py = 0;
      this.phase = b.endPhase; this.yaw = b.yaw; this.gaitSpeed = b.gaitSpeed;
      this.scale = arrivalScale(this.appearedAt, renderTime);
      this.runFromDoor(renderTime);
      return;
    }
    const b = this.body, dx = b.x-b.previousX, dz = b.z-b.previousZ;
    this.x = b.previousX + dx*alpha; this.z = b.previousZ + dz*alpha;
    this.y = b.previousY + (b.y-b.previousY)*alpha;
    this.gaitSpeed = b.previousGaitSpeed + (b.gaitSpeed-b.previousGaitSpeed)*alpha;
    if (this.appearedAt >= 0) this.scale = arrivalScale(this.appearedAt, renderTime);
    this.yaw = b.previousYaw + (b.yaw-b.previousYaw)*alpha;
    this.phase = advanceWalkPhase(b.phase,b.speed,alpha*dt);
    this.runFromDoor(renderTime);
    // Public diagnostic coordinates are already at the interpolated display time.
    this.px = this.x; this.py = this.y; this.pz = this.z;
  }

  /** Draw an overflow passenger between their doorway and the body that already holds
   * their place on the pavement. The body keeps walking; only the drawn figure catches up. */
  private runFromDoor(renderTime: number) {
    if (!this.emergeSeconds || this.appearedAt < 0) return;
    const t = Math.min(1, Math.max(0, (renderTime-this.appearedAt)/this.emergeSeconds));
    if (t === 1) return;
    const left = 1-t*t*(3-2*t), grow = Math.min(1,t*5);
    const dx = this.doorX-this.startX, dz = this.doorZ-this.startZ;
    this.x += dx*left; this.z += dz*left; this.y += this.doorY*left;
    this.px = this.x; this.py = this.y; this.pz = this.z;
    this.scale = grow*grow*(3-2*grow);
    if (t < .85) this.yaw = Math.atan2(dx,dz);
  }
}

/** Each route aims at a different part of the entrance. A waiting person
 * occupies their actual shoulder-width of pavement in front of the next row. */
export class EntranceLane {
  readonly people: Passenger[] = [];
  x=0; z=0;
}
