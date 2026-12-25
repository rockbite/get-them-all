import type { GateContact } from '../gate/GateContact';
import type { TrafficGate, Walker } from './DoorTraffic';

export const movementStride = 15;
// Six trailing values enclose the previous and solved ground poses for culling.
export const boundsSize = 6;
export const groundStates = ['arrival', 'drum', 'leaving'] as const;
export type WheelLayout = ReturnType<GateContact['movementLayout']>;
export interface WheelJob {
  id: number;
  count: number;
  buffer: ArrayBuffer;
  gate: Omit<TrafficGate, 'contact'>;
  push: number;
  pump: number;
  dt: number;
  tip: number;
  pressure: number;
  viewReach: number;
  mask: number;
  entrancePull: number;
  walkMultiplier: number;
  terminalOpen: boolean;
  managers?: readonly { x: number; z: number }[];
}
export interface WheelResult { id: number; buffer: ArrayBuffer }

export function writeWalker(slots: Float64Array, i: number, p: Walker) {
  const k = i * movementStride;
  if (p.retired || p.tumble) { slots[k+7] = -1; return; }
  slots[k] = p.x; slots[k+1] = p.z;
  slots[k+2] = p.vx; slots[k+3] = p.vz;
  slots[k+4] = p.pace; slots[k+5] = p.lane; slots[k+6] = p.entryLane ?? NaN;
  slots[k+7] = p.kind * 3 + (p.state === 'arrival' ? 0 : p.state === 'drum' ? 1 : 2);
  slots[k+8] = p.yaw; slots[k+9] = p.phase;
  slots[k+10] = p.poseVx; slots[k+11] = p.poseVz; slots[k+12] = p.floorY;
}

export function readGroundMotion(out: Float64Array, k: number, p: Walker) {
  p.x = out[k]; p.z = out[k+1]; p.state = groundStates[out[k+2]];
  p.hitBlade = !!out[k+3];
  if (out[k+4]) {
    p.crossedExit = true; p.unpaidAtExit = p.weight > 0;
    p.exitX = out[k+5]; p.exitZ = out[k+6];
  }
  p.vx = out[k+7]; p.vz = out[k+8];
  p.yaw = out[k+9]; p.phase = out[k+10];
  p.poseVx = out[k+11]; p.poseVz = out[k+12]; p.gaitSpeed = out[k+13];
  return out[k+14];
}
