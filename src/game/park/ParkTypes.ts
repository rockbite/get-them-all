import type { ParkAttraction } from './ParkCatalog';
import type { Tumble } from '../crowd/Tumble';

export type ParkAnimation = 'idle' | 'walk' | 'sit' | 'jump' | 'cheer' | 'slide';
export type ParkVisitorPhase = 'idle' | 'queue' | 'boarding' | 'riding' | 'exiting' | 'returning' | 'gateQueue' | 'gate' | 'gateExit';
export interface ParkPose {
  x: number; y: number; z: number; yaw: number;
  animation: ParkAnimation; animationTime: number;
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
  queueIndex: number;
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
