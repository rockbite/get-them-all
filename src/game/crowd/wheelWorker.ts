import { GateContact } from '../gate/GateContact';
import { ManagerClearance } from '../managers/ManagerClearance';
import { DoorTraffic, Walker } from './DoorTraffic';
import { groundStates, movementStride, type WheelJob, type WheelLayout, type WheelResult } from './wheelMovementData';

const traffic = new DoorTraffic();
const managers = new ManagerClearance();
const spare: Walker[] = [];
let contact: GateContact;

onmessage = ({ data }: MessageEvent<WheelLayout | WheelJob>) => {
  if ('walls' in data) {
    contact = GateContact.fromMovementLayout(data);
    return;
  }
  const slots = new Float64Array(data.buffer);
  const people = traffic.people;
  while (people.length > data.count) spare.push(people.pop()!);
  while (people.length < data.count) people.push(spare.pop() ?? new Walker(0, 1));
  for (let i = 0; i < people.length; i++) {
    const p = people[i], k = i * movementStride, code = slots[k+7];
    p.retired = code < 0;
    if (p.retired) continue;
    p.previousX = p.x = slots[k]; p.previousZ = p.z = slots[k+1];
    p.vx = slots[k+2]; p.vz = slots[k+3];
    p.pace = slots[k+4]; p.lane = slots[k+5];
    p.entryLane = Number.isNaN(slots[k+6]) ? undefined : slots[k+6];
    p.yaw = slots[k+8]; p.phase = slots[k+9]; p.floorY = slots[k+12];
    p.poseVx = slots[k+10]; p.poseVz = slots[k+11];
    p.state = groundStates[code % 3];
    p.kind = Math.floor(code / 3);
    p.hitBlade = p.crossedExit = false;
  }
  contact.setOpenings(data.gate.entryHalfGap, data.gate.exitHalfGap);
  contact.push = data.push; contact.pump = data.pump;
  managers.centers = data.managers ?? [];
  traffic.managerClearance = managers.centers.length ? managers : undefined;
  traffic.terminalOpen = data.terminalOpen;
  traffic.entrancePull = data.entrancePull;
  traffic.walkMultiplier = data.walkMultiplier;
  traffic.moveGround({ ...data.gate, contact }, data.dt, data.tip, data.pressure, data.viewReach, data.mask);
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (let i = 0; i < people.length; i++) {
    const p = people[i], k = i * movementStride;
    if (p.retired) continue;
    minX = Math.min(minX, p.x, p.previousX); maxX = Math.max(maxX, p.x, p.previousX);
    minZ = Math.min(minZ, p.z, p.previousZ); maxZ = Math.max(maxZ, p.z, p.previousZ);
    minY = Math.min(minY, p.floorY + .68); maxY = Math.max(maxY, p.floorY + .68);
    slots[k+14] = p.finishMotion(data.dt);
    slots[k] = p.x; slots[k+1] = p.z;
    slots[k+2] = groundStates.indexOf(p.state);
    slots[k+3] = Number(p.hitBlade);
    slots[k+4] = Number(p.crossedExit);
    slots[k+5] = p.exitX; slots[k+6] = p.exitZ;
    slots[k+7] = p.vx; slots[k+8] = p.vz;
    slots[k+9] = p.yaw; slots[k+10] = p.phase;
    slots[k+11] = p.poseVx; slots[k+12] = p.poseVz; slots[k+13] = p.gaitSpeed;
  }
  slots.set([minX, minY, minZ, maxX, maxY, maxZ], data.count * movementStride);
  const reply: WheelResult = { id: data.id, buffer: data.buffer };
  self.postMessage(reply, { transfer: [data.buffer] });
};
self.postMessage('ready');
