import type { ParkAttraction } from './ParkCatalog';
import type { Tumble } from '../crowd/Tumble';

export type ParkAnimation = 'idle' | 'walk' | 'sit' | 'jump' | 'cheer' | 'slide';
export type ParkVisitorPhase = 'idle' | 'arriving' | 'queue' | 'boarding' | 'riding' | 'exiting' | 'returning' | 'gateQueue' | 'gate' | 'gateExit';
export interface ParkPose {
  x: number; y: number; z: number; yaw: number;
  animation: ParkAnimation; animationTime: number;
  /** Lean around the body's own centre, arm raise, and the surface that catches this person's shadow. */
  pitch: number; arms: number; floor: number;
}
export interface ParkVisitor extends ParkPose {
  readonly id: number;
  phase: ParkVisitorPhase;
  rideId: number;
  slot: number;
  progress: number;
  walking: boolean;
  gateGaitSpeed?: number;
  gateFall?: Tumble;
  loopCount: number;
  interactions: number;
  elapsed: number;
  rideStartAngle: number;
  path: Float64Array;
  pathCount: number;
  pathIndex: number;
  targetX: number;
  targetZ: number;
  boardingStage: number;
  /** Hop on and off rides: launch point, progress and duration. */
  hopX: number; hopY: number; hopZ: number; hopYaw: number; hop: number; hopTime: number;
  /** Seconds of visible delight left after a ride, a gate pass or a grand opening. */
  /** Jam relief: the point being walked to, the closest approach so far, time without progress, time left to squeeze by. */
  goalX: number; goalZ: number; nearest: number; stalled: number; squeeze: number;
  joy: number;
  queueIndex: number;
  /** Returning visitors first clear the queue's side, then walk to its moving rear. */
  queueEntryStage: number;
  rewardGiven: boolean;
}

export interface ParkRideRuntime {
  readonly definition: ParkAttraction;
  readonly id: number;
  operational: boolean;
  phase: 'loading' | 'running' | 'unloading';
  clock: number;
  elapsed: number;
  progress: number;
  angle: number;
  occupied: number;
  readonly slots: Int32Array;
  queue: Int32Array;
  queueCount: number;
  stationSlot: number;
  stationary: boolean;
}
