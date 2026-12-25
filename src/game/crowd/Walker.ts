import { Visitor } from '#rules/arrivals/Visitors';
import { wrapAngle } from '../gate/GateContact';
import type { PassengerFare } from '../economy/PassengerFares';
import type { BoardingPath, StationExit } from '../stations/StationLayout';
import type { Tumble } from './Tumble';
import { advanceWalkPhase } from './bakedWalk';

export class Walker {
  x = 0; z = 0;
  previousX = 0; previousZ = 0;
  vx = 0; vz = 0;
  poseVx = 0; poseVz = 0;
  yaw = 0; previousYaw = 0;
  phase = 0; gaitSpeed = 0;
  state: 'arrival' | 'drum' | 'leaving' = 'arrival';
  kind = Visitor.Walker;
  weight = 1;
  fare?: PassengerFare;
  farePaid = false;
  additionalFares?: PassengerFare[];
  wheelGroup = false;
  wheelMembers = 0;
  unpaidAtExit = false;
  exitX = 0; exitZ = 0; exitFling = false;
  entryLane?: number;
  station = -1;
  stairs?: StationExit;
  boardingPath?: BoardingPath;
  boardingProgress = 0;
  floorY = 0; previousFloorY = 0;
  travelTime = 0;
  retired = false;
  struckTicks = 0;
  hitBlade = false; crossedExit = false;
  goldenExit = false;
  contactX = 0; contactZ = 0;
  age = 0;
  leaveFrom = 0;
  appearance = 1;
  previousAppearance = 1;
  tumble?: Tumble;
  recovered = false;
  pace: number;
  constructor(public lane: number, readonly naturalPace: number) { this.pace = naturalPace; }

  setPoseVelocity(vx: number, vz: number) {
    this.poseVx = vx; this.poseVz = vz;
    this.gaitSpeed = Math.sqrt(vx*vx + vz*vz);
  }

  finishMotion(dt: number) {
    this.vx = (this.x - this.previousX) / dt;
    this.vz = (this.z - this.previousZ) / dt;
    const speed = Math.sqrt(this.vx*this.vx + this.vz*this.vz);
    if (speed > 9) { this.vx *= 9 / speed; this.vz *= 9 / speed; }
    this.updateWalkPose(dt);
    this.phase = advanceWalkPhase(this.phase, speed, dt);
    return speed;
  }

  updateWalkPose(dt: number) {
    // In a packed compartment contacts can move a body a few millimetres
    // back and forth. Average the velocity vector so those steps cancel.
    const blend = this.state === 'drum' ? Math.min(1, dt / .1) : 1;
    this.setPoseVelocity(this.poseVx + (this.vx - this.poseVx) * blend,
      this.poseVz + (this.vz - this.poseVz) * blend);
    if (this.gaitSpeed <= .08) { this.gaitSpeed = 0; return; }
    this.yaw += wrapAngle(Math.atan2(-this.poseVx, -this.poseVz) - this.yaw) * Math.min(1, 14 * dt);
  }
}
